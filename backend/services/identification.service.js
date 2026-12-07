const { randomUUID } = require('node:crypto');
const {
  Account,
  AuditLog,
  CanonicalTransaction,
  DecisionEvidence,
  SourceTransaction,
  TransactionIdentifier,
  TransactionLifecycleHistory,
  TransactionSourceLink,
} = require('../models');
const { parseMoney, eqMoney } = require('../utils/decimal');
const { ConflictError, ForbiddenError, NotFoundError } = require('../utils/errors');
const { assertLifecycleTransition, canTransitionLifecycle } = require('../utils/lifecycle');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const { TokenSetLevenshteinMatcher } = require('./fuzzy-matcher');

const DEFAULT_IDENTIFICATION_CONFIG = {
  sameAccountDateWindowDays: 3,
  crossSourceDateWindowDays: 2,
  semanticReviewThreshold: 0.72,
};

const userLocks = new Map();

function withUserLock(userId, task) {
  const prev = userLocks.get(userId) || Promise.resolve();
  const next = prev.catch(() => undefined).then(() => task());
  const tail = next.catch(() => undefined).finally(() => {
    if (userLocks.get(userId) === tail) {
      userLocks.delete(userId);
    }
  });
  userLocks.set(userId, tail);
  return next;
}

function daysBetween(a, b) {
  const msA = new Date(a).getTime();
  const msB = new Date(b).getTime();
  return Math.abs(msA - msB) / 86400000;
}

function isReversalOrRefundNarration(text) {
  return /(?:^|\b)(?:REV(?:ERSAL|ERSED)?|REFUND|CHARGEBACK|REV-IMPS|REV-UPI|REV-NEFT)(?:\b|-|$)/i.test(
    String(text || ''),
  );
}

function sanitizeSourceTransactionPayload(rawDoc) {
  const doc = toApiDoc(rawDoc);
  if (!doc) return null;
  if (doc.normalizedDesc !== undefined && doc.normalizedDescription === undefined) {
    doc.normalizedDescription = doc.normalizedDesc;
  }
  return doc;
}

class IdentificationService {
  constructor() {
    this.matcher = new TokenSetLevenshteinMatcher();
  }

  /**
   * Dry-run 7-tier identification against existing MongoDB records for a user.
   */
  async dryRunIdentify(normalized, configOverride = {}) {
    const cfg = { ...DEFAULT_IDENTIFICATION_CONFIG, ...configOverride };
    const userId = normalized.userId;

    // Tier 1: Exact strict fingerprint on same user + account -> repeated upload / idempotent replay
    const dupSource = await SourceTransaction.findOne({
      userId,
      accountId: normalized.accountId,
      strictFingerprint: normalized.strictFingerprint,
    }).lean();

    if (dupSource) {
      const existingLink = await TransactionSourceLink.findOne({
        userId,
        sourceTransactionId: dupSource._id,
        linkStatus: { $in: ['LINKED', 'PENDING_REVIEW'] },
      }).lean();

      if (existingLink) {
        return {
          decision: 'EXISTING_TRANSACTION',
          isRepeatedUpload: true,
          matchTier: 1,
          confidenceScore: '1.0000',
          matchedCanonicalId: existingLink.canonicalTransactionId,
          matchedSourceId: dupSource._id,
          evidence: {
            reason: 'Strict fingerprint already ingested for this account',
            strictFingerprint: normalized.strictFingerprint,
          },
        };
      }
    }

    // Tier 2: Strong payment reference / identifier match (UTR / RRN / BankRef / AuthCode)
    const refValues = Array.from(
      new Set(
        [
          normalized.paymentReference,
          ...(Array.isArray(normalized.identifiers)
            ? normalized.identifiers.map((i) => i.normalizedValue || i.value)
            : []),
        ]
          .filter((v) => typeof v === 'string' && v.trim().length >= 5)
          .map((v) => v.trim().toUpperCase()),
      ),
    );

    if (refValues.length > 0) {
      const matchedIdents = await TransactionIdentifier.find({
        userId,
        normalizedValue: { $in: refValues },
        canonicalTransactionId: { $ne: null },
      }).lean();

      const incomingRev = isReversalOrRefundNarration(normalized.rawDescription);
      for (const ident of matchedIdents) {
        const canon = await CanonicalTransaction.findById(ident.canonicalTransactionId).lean();
        if (!canon || canon.userId !== userId) continue;
        if (incomingRev !== isReversalOrRefundNarration(canon.originalDescription)) continue;
        if (
          canon.currency === normalized.currency &&
          eqMoney(canon.amount, normalized.amount)
        ) {
          const sameAccount = canon.accountId === normalized.accountId;
          return {
            decision: 'EXISTING_TRANSACTION',
            isRepeatedUpload: false,
            matchTier: 2,
            confidenceScore: sameAccount ? '0.9900' : '0.9700',
            matchedCanonicalId: canon._id,
            matchedSourceId: ident.sourceTransactionId || null,
            evidence: {
              reason: `Strong identifier match on ${ident.idType}: ${ident.normalizedValue}`,
              identifierValue: ident.normalizedValue,
              sameAccount,
            },
          };
        }
      }

      const refCanon = await CanonicalTransaction.findOne({
        userId,
        paymentReference: { $in: refValues },
        currency: normalized.currency,
      }).lean();

      if (
        refCanon &&
        eqMoney(refCanon.amount, normalized.amount) &&
        incomingRev === isReversalOrRefundNarration(refCanon.originalDescription)
      ) {
        return {
          decision: 'EXISTING_TRANSACTION',
          isRepeatedUpload: false,
          matchTier: 2,
          confidenceScore: '0.9800',
          matchedCanonicalId: refCanon._id,
          matchedSourceId: refCanon.primarySourceTransactionId || null,
          evidence: {
            reason: `Strong paymentReference match: ${refCanon.paymentReference}`,
          },
        };
      }
    }

    // Load user's canonicals for Tiers 3-6 (filtered by same amount & currency)
    const candidates = await CanonicalTransaction.find({
      userId,
      currency: normalized.currency,
      direction: normalized.direction,
    })
      .sort({ transactionDate: -1 })
      .lean();

    const sameAmountCandidates = candidates.filter(
      (c) =>
        eqMoney(c.amount, normalized.amount) &&
        isReversalOrRefundNarration(normalized.rawDescription) ===
          isReversalOrRefundNarration(c.originalDescription),
    );

    // Tier 3: Same-account amount + date window + fuzzy description
    for (const c of sameAmountCandidates) {
      if (c.accountId !== normalized.accountId) continue;
      const diffDays = daysBetween(c.transactionDate, normalized.transactionDate);
      if (diffDays > cfg.sameAccountDateWindowDays) continue;

      const fuzzyScore = this.matcher.score(c.normalizedDescription, normalized.normalizedDescription);
      if (fuzzyScore >= 0.90 && diffDays <= 1) {
        return {
          decision: 'EXISTING_TRANSACTION',
          isRepeatedUpload: false,
          matchTier: 3,
          confidenceScore: fuzzyScore.toFixed(4),
          matchedCanonicalId: c._id,
          matchedSourceId: c.primarySourceTransactionId || null,
          evidence: {
            reason: 'Same account, same amount, near-identical description within 1 day',
            similarity: fuzzyScore,
            diffDays,
          },
        };
      }
      if (fuzzyScore >= 0.78) {
        return {
          decision: 'POTENTIAL_DUPLICATE',
          isRepeatedUpload: false,
          matchTier: 3,
          confidenceScore: fuzzyScore.toFixed(4),
          matchedCanonicalId: c._id,
          matchedSourceId: c.primarySourceTransactionId || null,
          evidence: {
            reason: 'Same account & amount with high description similarity; confirm duplicate or separate purchase',
            similarity: fuzzyScore,
            diffDays,
          },
        };
      }
    }

    // Tier 4: Cross-source enrichment (different account or different source document/type)
    for (const c of sameAmountCandidates) {
      const diffDays = daysBetween(c.transactionDate, normalized.transactionDate);
      if (diffDays > cfg.crossSourceDateWindowDays) continue;

      const fuzzyScore = this.matcher.score(c.normalizedDescription, normalized.normalizedDescription);
      if (c.accountId !== normalized.accountId && fuzzyScore >= 0.72) {
        return {
          decision: fuzzyScore >= 0.85 ? 'EXISTING_TRANSACTION' : 'POTENTIAL_DUPLICATE',
          isRepeatedUpload: false,
          matchTier: 4,
          confidenceScore: fuzzyScore.toFixed(4),
          matchedCanonicalId: c._id,
          matchedSourceId: c.primarySourceTransactionId || null,
          evidence: {
            reason: 'Cross-source matching amount & counterparty within window',
            similarity: fuzzyScore,
            diffDays,
          },
        };
      }
    }

    // Tier 5: Lifecycle correlation (PENDING -> SETTLED / FAILED / REVERSED within 5 days on same account)
    for (const c of sameAmountCandidates) {
      if (c.accountId !== normalized.accountId) continue;
      if (c.lifecycleStatus === normalized.reportedLifecycle) continue;
      const diffDays = daysBetween(c.transactionDate, normalized.transactionDate);
      if (diffDays > 5) continue;

      if (canTransitionLifecycle(c.lifecycleStatus, normalized.reportedLifecycle)) {
        const fuzzyScore = this.matcher.score(c.normalizedDescription, normalized.normalizedDescription);
        if (fuzzyScore >= 0.60) {
          return {
            decision: 'EXISTING_TRANSACTION',
            isRepeatedUpload: false,
            matchTier: 5,
            confidenceScore: '0.8800',
            matchedCanonicalId: c._id,
            matchedSourceId: c.primarySourceTransactionId || null,
            evidence: {
              reason: `Lifecycle correlation ${c.lifecycleStatus} -> ${normalized.reportedLifecycle}`,
              similarity: fuzzyScore,
              diffDays,
            },
          };
        }
      }
    }

    // Tier 6: Semantic / near-amount ambiguous review (same account + date window, moderate similarity)
    for (const c of sameAmountCandidates) {
      const diffDays = daysBetween(c.transactionDate, normalized.transactionDate);
      if (diffDays > cfg.sameAccountDateWindowDays) continue;
      const fuzzyScore = this.matcher.score(c.normalizedDescription, normalized.normalizedDescription);
      if (fuzzyScore >= cfg.semanticReviewThreshold) {
        return {
          decision: 'NEEDS_MANUAL_REVIEW',
          isRepeatedUpload: false,
          matchTier: 6,
          confidenceScore: fuzzyScore.toFixed(4),
          matchedCanonicalId: c._id,
          matchedSourceId: c.primarySourceTransactionId || null,
          evidence: {
            reason: 'Ambiguous similarity requires manual duplicate review',
            similarity: fuzzyScore,
            diffDays,
          },
        };
      }
    }

    // Tier 7: Brand new transaction
    return {
      decision: 'NEW_TRANSACTION',
      isRepeatedUpload: false,
      matchTier: 7,
      confidenceScore: '1.0000',
      matchedCanonicalId: null,
      matchedSourceId: null,
      evidence: {
        reason: 'No matching existing transaction or strong identifier found',
      },
    };
  }

  /**
   * Persist identification results atomically per-user via Mongoose queries.
   */
  async identifyAndPersist(normalized, configOverride = {}) {
    return withUserLock(normalized.userId, async () => {
      const account = await Account.findById(normalized.accountId).lean();
      if (!account) {
        throw new NotFoundError('Account', normalized.accountId);
      }
      if (account.userId !== normalized.userId) {
        throw new ForbiddenError('Account belongs to another user');
      }

      const dryRun = await this.dryRunIdentify(normalized, configOverride);

      // Idempotent repeated upload: return existing canonical and link without duplicating source row
      if (dryRun.isRepeatedUpload && dryRun.matchedSourceId && dryRun.matchedCanonicalId) {
        const [existingSource, existingLink, existingCanonical] = await Promise.all([
          SourceTransaction.findById(dryRun.matchedSourceId).lean(),
          TransactionSourceLink.findOne({
            userId: normalized.userId,
            sourceTransactionId: dryRun.matchedSourceId,
          }).lean(),
          CanonicalTransaction.findById(dryRun.matchedCanonicalId).lean(),
        ]);

        return {
          decision: dryRun.decision,
          isRepeatedUpload: true,
          matchTier: dryRun.matchTier,
          confidenceScore: dryRun.confidenceScore,
          sourceTransaction: sanitizeSourceTransactionPayload(existingSource),
          canonicalTransaction: toApiDoc(existingCanonical),
          sourceLink: toApiDoc(existingLink),
          lifecycleTransition: null,
          evidence: dryRun.evidence,
        };
      }

      const now = new Date();
      const sourceTxId = randomUUID();
      const createdSourceDoc = await SourceTransaction.create({
        _id: sourceTxId,
        userId: normalized.userId,
        accountId: normalized.accountId,
        sourceDocumentId: normalized.sourceDocumentId || null,
        sourceRowRef: normalized.sourceRowRef || null,
        sourceType: normalized.sourceType,
        rawDescription: normalized.rawDescription,
        normalizedDesc: normalized.normalizedDescription,
        rawDate:
          normalized.rawDate ||
          new Date(normalized.transactionDate || normalized.postedDate || now).toISOString().slice(0, 10),
        occurredAt: normalized.occurredAt || normalized.transactionDate || normalized.postedDate || now,
        postedDate: normalized.postedDate || normalized.transactionDate || now,
        amount: normalized.amount,
        currency: normalized.currency,
        direction: normalized.direction,
        paymentMethod: normalized.paymentMethod || null,
        reportedLifecycle: normalized.reportedLifecycle,
        paymentReference: normalized.paymentReference || null,
        counterpartyRaw: normalized.counterpartyRaw || null,
        counterpartyVpa: normalized.counterpartyVpa || null,
        providerCode: normalized.providerCode || null,
        strictFingerprint: normalized.strictFingerprint,
        semanticFingerprint: normalized.semanticFingerprint,
        rawPayload: normalized.rawPayload || {},
        createdAt: now,
      });

      const identifiersToCreate = [];
      const seenIdentKeys = new Set();
      if (Array.isArray(normalized.identifiers)) {
        for (const ident of normalized.identifiers) {
          const normVal = String(ident.normalizedValue || ident.value || '').trim().toUpperCase();
          if (!normVal) continue;
          const idType = ident.idType || 'BANK_REF';
          const key = `${idType}:${normVal}`;
          if (seenIdentKeys.has(key)) continue;
          seenIdentKeys.add(key);
          identifiersToCreate.push({
            _id: randomUUID(),
            userId: normalized.userId,
            sourceTransactionId: sourceTxId,
            canonicalTransactionId: null,
            idType,
            rawValue: String(ident.rawValue || ident.value || normVal),
            normalizedValue: normVal,
            contextScope: normalized.accountId,
            createdAt: now,
          });
        }
      }
      if (normalized.paymentReference) {
        const normRef = normalized.paymentReference.trim().toUpperCase();
        const key = `PAYMENT_REF:${normRef}`;
        if (!seenIdentKeys.has(key)) {
          seenIdentKeys.add(key);
          identifiersToCreate.push({
            _id: randomUUID(),
            userId: normalized.userId,
            sourceTransactionId: sourceTxId,
            canonicalTransactionId: null,
            idType: 'PAYMENT_REF',
            rawValue: normalized.paymentReference,
            normalizedValue: normRef,
            contextScope: normalized.accountId,
            createdAt: now,
          });
        }
      }

      let canonicalDoc = null;
      let linkDoc = null;
      let lifecycleTransition = null;

      if (dryRun.decision === 'EXISTING_TRANSACTION' && dryRun.matchedCanonicalId) {
        const existingCanonical = await CanonicalTransaction.findById(dryRun.matchedCanonicalId);
        if (!existingCanonical) {
          throw new NotFoundError('CanonicalTransaction', dryRun.matchedCanonicalId);
        }

        const updates = { updatedAt: now };
        if (!existingCanonical.paymentReference && normalized.paymentReference) {
          updates.paymentReference = normalized.paymentReference;
        }
        if (!existingCanonical.paymentMethod && normalized.paymentMethod) {
          updates.paymentMethod = normalized.paymentMethod;
        }
        if (
          existingCanonical.lifecycleStatus !== normalized.reportedLifecycle &&
          canTransitionLifecycle(existingCanonical.lifecycleStatus, normalized.reportedLifecycle)
        ) {
          const prevStatus = existingCanonical.lifecycleStatus;
          updates.lifecycleStatus = normalized.reportedLifecycle;
          updates.lifecycleUpdatedAt = now;
          lifecycleTransition = {
            from: prevStatus,
            to: normalized.reportedLifecycle,
            updated: true,
          };
          await TransactionLifecycleHistory.create({
            _id: randomUUID(),
            userId: normalized.userId,
            canonicalTransactionId: existingCanonical._id,
            sourceTransactionId: sourceTxId,
            referenceTransactionId: null,
            previousStatus: prevStatus,
            newStatus: normalized.reportedLifecycle,
            reason: `Updated from matched ${normalized.sourceType} source`,
            metadata: { matchTier: dryRun.matchTier },
            changedBy: 'SYSTEM',
            changedAt: now,
          });
        }

        canonicalDoc = await CanonicalTransaction.findByIdAndUpdate(
          existingCanonical._id,
          { $set: updates },
          { new: true },
        ).lean();

        linkDoc = await TransactionSourceLink.create({
          _id: randomUUID(),
          userId: normalized.userId,
          sourceTransactionId: sourceTxId,
          canonicalTransactionId: existingCanonical._id,
          linkStatus: 'LINKED',
          decision: 'EXISTING_TRANSACTION',
          matchTier: dryRun.matchTier,
          confidenceScore: dryRun.confidenceScore,
          matchEvidence: dryRun.evidence,
          resolvedByUser: false,
          resolvedAt: null,
          createdAt: now,
        });
      } else if (
        (dryRun.decision === 'POTENTIAL_DUPLICATE' || dryRun.decision === 'NEEDS_MANUAL_REVIEW') &&
        dryRun.matchedCanonicalId
      ) {
        canonicalDoc = await CanonicalTransaction.findById(dryRun.matchedCanonicalId).lean();
        linkDoc = await TransactionSourceLink.create({
          _id: randomUUID(),
          userId: normalized.userId,
          sourceTransactionId: sourceTxId,
          canonicalTransactionId: dryRun.matchedCanonicalId,
          linkStatus: 'PENDING_REVIEW',
          decision: dryRun.decision,
          matchTier: dryRun.matchTier,
          confidenceScore: dryRun.confidenceScore,
          matchEvidence: dryRun.evidence,
          resolvedByUser: false,
          resolvedAt: null,
          createdAt: now,
        });
      } else {
        const canonicalId = randomUUID();
        canonicalDoc = (
          await CanonicalTransaction.create({
            _id: canonicalId,
            userId: normalized.userId,
            accountId: normalized.accountId,
            primarySourceTransactionId: sourceTxId,
            entityId: null,
            categoryId: null,
            transactionDate: normalized.transactionDate,
            postedDate: normalized.postedDate,
            amount: normalized.amount,
            currency: normalized.currency,
            direction: normalized.direction,
            originalDescription: normalized.rawDescription,
            normalizedDescription: normalized.normalizedDescription,
            paymentReference: normalized.paymentReference || null,
            paymentMethod: normalized.paymentMethod || null,
            eventType: 'UNKNOWN',
            lifecycleStatus: normalized.reportedLifecycle,
            lifecycleUpdatedAt: now,
            status: 'UNKNOWN',
            isUserConfirmed: false,
            isExcludedFromSpend: false,
            createdAt: now,
            updatedAt: now,
          })
        ).toObject();

        linkDoc = await TransactionSourceLink.create({
          _id: randomUUID(),
          userId: normalized.userId,
          sourceTransactionId: sourceTxId,
          canonicalTransactionId: canonicalId,
          linkStatus: 'LINKED',
          decision: 'NEW_TRANSACTION',
          matchTier: dryRun.matchTier,
          confidenceScore: dryRun.confidenceScore,
          matchEvidence: dryRun.evidence,
          resolvedByUser: false,
          resolvedAt: null,
          createdAt: now,
        });

        await TransactionLifecycleHistory.create({
          _id: randomUUID(),
          userId: normalized.userId,
          canonicalTransactionId: canonicalId,
          sourceTransactionId: sourceTxId,
          referenceTransactionId: null,
          previousStatus: null,
          newStatus: normalized.reportedLifecycle,
          reason: `Initial ingestion from ${normalized.sourceType}`,
          metadata: {},
          changedBy: 'SYSTEM',
          changedAt: now,
        });
      }

      const finalCanonicalId = canonicalDoc ? (canonicalDoc._id || canonicalDoc.id) : null;
      if (identifiersToCreate.length > 0) {
        for (const item of identifiersToCreate) {
          item.canonicalTransactionId = finalCanonicalId;
          await TransactionIdentifier.findOneAndUpdate(
            {
              userId: item.userId,
              idType: item.idType,
              normalizedValue: item.normalizedValue,
              contextScope: item.contextScope,
            },
            { $setOnInsert: item },
            { upsert: true, new: true },
          );
        }
      }

      if (finalCanonicalId) {
        await DecisionEvidence.create({
          _id: randomUUID(),
          userId: normalized.userId,
          canonicalTransactionId: finalCanonicalId,
          sourceTransactionId: sourceTxId,
          stage: 'IDENTIFICATION',
          decisionMade: `${dryRun.decision} (Tier ${dryRun.matchTier})`,
          status:
            dryRun.decision === 'POTENTIAL_DUPLICATE' || dryRun.decision === 'NEEDS_MANUAL_REVIEW'
              ? 'NEEDS_REVIEW'
              : 'MATCHED',
          evidenceUsed: dryRun.evidence,
          matchingRuleId: null,
          matchingRuleVersionId: null,
          entityId: null,
          classificationResult: null,
          confidenceScore: dryRun.confidenceScore,
          requiresUserConfirmation:
            dryRun.decision === 'POTENTIAL_DUPLICATE' || dryRun.decision === 'NEEDS_MANUAL_REVIEW',
          decidedAt: now,
        });
      }

      return {
        decision: dryRun.decision,
        isRepeatedUpload: false,
        matchTier: dryRun.matchTier,
        confidenceScore: dryRun.confidenceScore,
        sourceTransaction: sanitizeSourceTransactionPayload(createdSourceDoc),
        canonicalTransaction: toApiDoc(canonicalDoc),
        sourceLink: toApiDoc(linkDoc),
        lifecycleTransition,
        evidence: dryRun.evidence,
      };
    });
  }

  async listPendingDuplicates(userId) {
    const links = await TransactionSourceLink.find({
      userId,
      linkStatus: 'PENDING_REVIEW',
    })
      .sort({ createdAt: -1 })
      .lean();

    if (links.length === 0) return [];

    const sourceIds = links.map((l) => l.sourceTransactionId);
    const canonIds = links.map((l) => l.canonicalTransactionId);

    const [sources, canonicals] = await Promise.all([
      SourceTransaction.find({ _id: { $in: sourceIds } }).lean(),
      CanonicalTransaction.find({ _id: { $in: canonIds } }).lean(),
    ]);

    const srcMap = new Map(sources.map((s) => [s._id, sanitizeSourceTransactionPayload(s)]));
    const canonMap = new Map(canonicals.map((c) => [c._id, toApiDoc(c)]));

    return links
      .map((link) => ({
        link: toApiDoc(link),
        sourceTransaction: srcMap.get(link.sourceTransactionId) || null,
        candidateCanonical: canonMap.get(link.canonicalTransactionId) || null,
      }))
      .filter((item) => item.sourceTransaction && item.candidateCanonical);
  }

  async resolveDuplicateLink({ userId, linkId, action, notes }) {
    const link = await TransactionSourceLink.findById(linkId);
    if (!link) throw new NotFoundError('TransactionSourceLink', linkId);
    if (link.userId !== userId) {
      throw new ForbiddenError('Duplicate link belongs to another user');
    }
    if (link.linkStatus !== 'PENDING_REVIEW') {
      throw new ConflictError(`Duplicate link is already resolved with status ${link.linkStatus}`);
    }

    const now = new Date();
    if (action === 'CONFIRM') {
      const updatedLink = await TransactionSourceLink.findByIdAndUpdate(
        link._id,
        {
          $set: {
            linkStatus: 'LINKED',
            decision: 'EXISTING_TRANSACTION',
            resolvedByUser: true,
            resolvedAt: now,
          },
        },
        { new: true },
      ).lean();

      const canonical = await CanonicalTransaction.findById(link.canonicalTransactionId).lean();
      await AuditLog.create({
        _id: randomUUID(),
        userId,
        actor: `USER:${userId}`,
        action: 'DUPLICATE_LINK_CONFIRMED',
        targetTable: 'transaction_source_links',
        targetId: link._id,
        beforeState: { linkStatus: link.linkStatus },
        afterState: { linkStatus: 'LINKED', notes: notes || null },
        createdAt: now,
      });

      return {
        link: toApiDoc(updatedLink),
        canonicalTransaction: toApiDoc(canonical),
      };
    }

    // REJECT -> not a duplicate; create a brand-new CanonicalTransaction from the sourceTransaction
    const src = await SourceTransaction.findById(link.sourceTransactionId).lean();
    if (!src) throw new NotFoundError('SourceTransaction', link.sourceTransactionId);

    const newCanonicalId = randomUUID();
    const newCanonical = await CanonicalTransaction.create({
      _id: newCanonicalId,
      userId,
      accountId: src.accountId,
      primarySourceTransactionId: src._id,
      entityId: null,
      categoryId: null,
      transactionDate: src.occurredAt || src.postedDate,
      postedDate: src.postedDate,
      amount: src.amount,
      currency: src.currency,
      direction: src.direction,
      originalDescription: src.rawDescription,
      normalizedDescription: src.normalizedDesc,
      paymentReference: src.paymentReference || null,
      paymentMethod: src.paymentMethod || null,
      eventType: 'UNKNOWN',
      lifecycleStatus: src.reportedLifecycle || 'POSTED',
      lifecycleUpdatedAt: now,
      status: 'UNKNOWN',
      isUserConfirmed: false,
      isExcludedFromSpend: false,
      createdAt: now,
      updatedAt: now,
    });

    await TransactionLifecycleHistory.create({
      _id: randomUUID(),
      userId,
      canonicalTransactionId: newCanonicalId,
      sourceTransactionId: src._id,
      referenceTransactionId: null,
      previousStatus: null,
      newStatus: src.reportedLifecycle || 'POSTED',
      reason: 'Split from rejected duplicate candidate link',
      metadata: { rejectedLinkId: link._id },
      changedBy: `USER:${userId}`,
      changedAt: now,
    });

    const updatedLink = await TransactionSourceLink.findByIdAndUpdate(
      link._id,
      {
        $set: {
          canonicalTransactionId: newCanonicalId,
          linkStatus: 'REJECTED',
          decision: 'NEW_TRANSACTION',
          resolvedByUser: true,
          resolvedAt: now,
        },
      },
      { new: true },
    ).lean();

    await AuditLog.create({
      _id: randomUUID(),
      userId,
      actor: `USER:${userId}`,
      action: 'DUPLICATE_LINK_REJECTED',
      targetTable: 'transaction_source_links',
      targetId: link._id,
      beforeState: { canonicalTransactionId: link.canonicalTransactionId, linkStatus: link.linkStatus },
      afterState: { canonicalTransactionId: newCanonicalId, linkStatus: 'REJECTED', notes: notes || null },
      createdAt: now,
    });

    return {
      link: toApiDoc(updatedLink),
      canonicalTransaction: toApiDoc(newCanonical),
    };
  }

  async transitionCanonicalLifecycle({
    userId,
    canonicalTransactionId,
    newStatus,
    reason,
    sourceTransactionId = null,
    referenceTransactionId = null,
    changedBy,
  }) {
    const canon = await CanonicalTransaction.findById(canonicalTransactionId).lean();
    if (!canon) throw new NotFoundError('CanonicalTransaction', canonicalTransactionId);
    if (canon.userId !== userId) {
      throw new ForbiddenError('Transaction belongs to another user');
    }

    assertLifecycleTransition(canon.lifecycleStatus, newStatus);
    const now = new Date();
    const shouldExclude = newStatus === 'FAILED' || newStatus === 'REVERSED' || newStatus === 'CANCELLED';

    const updated = await CanonicalTransaction.findByIdAndUpdate(
      canonicalTransactionId,
      {
        $set: {
          lifecycleStatus: newStatus,
          lifecycleUpdatedAt: now,
          updatedAt: now,
          ...(shouldExclude ? { isExcludedFromSpend: true } : {}),
        },
      },
      { new: true },
    ).lean();

    const history = await TransactionLifecycleHistory.create({
      _id: randomUUID(),
      userId,
      canonicalTransactionId,
      sourceTransactionId,
      referenceTransactionId,
      previousStatus: canon.lifecycleStatus,
      newStatus,
      reason: reason || `Lifecycle changed to ${newStatus}`,
      metadata: {},
      changedBy: changedBy || `USER:${userId}`,
      changedAt: now,
    });

    return {
      canonicalTransaction: toApiDoc(updated),
      lifecycleHistory: toApiDoc(history),
    };
  }
}

module.exports = { IdentificationService, DEFAULT_IDENTIFICATION_CONFIG };
