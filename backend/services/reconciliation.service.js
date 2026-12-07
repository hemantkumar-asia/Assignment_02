const { randomUUID } = require('node:crypto');
const Decimal = require('decimal.js');
const {
  Account,
  AccountRelationship,
  AuditLog,
  CanonicalTransaction,
  DecisionEvidence,
  TransactionLifecycleHistory,
  TransactionRelationship,
  User,
  UserFeedback,
} = require('../models');
const { addMoney, eqMoney, formatMoney, ltMoney, parseMoney, subtractMoney } = require('../utils/decimal');
const { ConflictError, ForbiddenError, NotFoundError, ValidationError } = require('../utils/errors');
const { canTransitionLifecycle } = require('../utils/lifecycle');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const { TokenSetLevenshteinMatcher } = require('./fuzzy-matcher');
const { EXCLUDED_FROM_SPEND_EVENTS } = require('./understanding.service');

const INACTIVE_REL_STATUSES = ['UNKNOWN', 'REJECTED'];

function daysDiff(a, b) {
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86400000;
}

function extractNumericRefs(text) {
  const matches = String(text || '').match(/\b\d{8,22}\b/g);
  if (!matches) return [];
  return Array.from(new Set(matches.map((m) => m.replace(/^0+/, '') || m)));
}

function sharesStrongNumericRef(a, b) {
  if (a.paymentReference && b.paymentReference && a.paymentReference === b.paymentReference) {
    return true;
  }
  const refsA = new Set(
    [
      ...(a.paymentReference ? [a.paymentReference.replace(/^0+/, '')] : []),
      ...extractNumericRefs(`${a.originalDescription || ''} ${a.normalizedDescription || ''}`),
    ].filter(Boolean),
  );
  if (refsA.size === 0) return false;
  const refsB = [
    ...(b.paymentReference ? [b.paymentReference.replace(/^0+/, '')] : []),
    ...extractNumericRefs(`${b.originalDescription || ''} ${b.normalizedDescription || ''}`),
  ].filter(Boolean);
  return refsB.some((r) => refsA.has(r));
}

class ReconciliationService {
  constructor() {
    this.matcher = new TokenSetLevenshteinMatcher();
  }

  async relationshipExistsAnyStatus(sourceCanonicalId, targetCanonicalId, relationshipType) {
    const existing = await TransactionRelationship.findOne({
      $or: [
        { sourceCanonicalId, targetCanonicalId, relationshipType },
        { sourceCanonicalId: targetCanonicalId, targetCanonicalId: sourceCanonicalId, relationshipType },
      ],
    }).lean();
    return Boolean(existing);
  }

  async getAllocatedTotalForTarget(userId, targetCanonicalId, types) {
    const rels = await TransactionRelationship.find({
      userId,
      targetCanonicalId,
      relationshipType: { $in: types },
      status: { $nin: INACTIVE_REL_STATUSES },
    }).lean();

    let total = new Decimal(0);
    for (const r of rels) {
      total = addMoney(total, r.allocatedAmount);
    }
    return total;
  }

  async isAlreadyMatchedTransferLeg(userId, canonicalId) {
    const hit = await TransactionRelationship.findOne({
      userId,
      relationshipType: { $in: ['INTERNAL_TRANSFER', 'BANK_TO_UPI'] },
      status: { $nin: INACTIVE_REL_STATUSES },
      $or: [{ sourceCanonicalId: canonicalId }, { targetCanonicalId: canonicalId }],
    }).lean();
    return Boolean(hit);
  }

  async isAlreadyMatchedReversalLeg(userId, canonicalId) {
    const hit = await TransactionRelationship.findOne({
      userId,
      relationshipType: 'REVERSAL',
      status: { $nin: INACTIVE_REL_STATUSES },
      $or: [{ sourceCanonicalId: canonicalId }, { targetCanonicalId: canonicalId }],
    }).lean();
    return Boolean(hit);
  }

  async createRelationshipIfMissing({
    userId,
    sourceCanonicalId,
    targetCanonicalId,
    relationshipType,
    allocatedAmount,
    currency,
    status,
    confidenceScore,
    evidenceSummary,
    isUserConfirmed = false,
  }) {
    if (await this.relationshipExistsAnyStatus(sourceCanonicalId, targetCanonicalId, relationshipType)) {
      return null;
    }

    const now = new Date();
    const id = randomUUID();
    const formattedAmount = formatMoney(parseMoney(allocatedAmount), 4);
    const created = await TransactionRelationship.create({
      _id: id,
      userId,
      sourceCanonicalId,
      targetCanonicalId,
      relationshipType,
      allocatedAmount: formattedAmount,
      currency,
      status,
      confidenceScore,
      evidenceSummary,
      isUserConfirmed,
      createdAt: now,
      updatedAt: now,
    });

    await DecisionEvidence.create({
      _id: randomUUID(),
      userId,
      canonicalTransactionId: sourceCanonicalId,
      sourceTransactionId: null,
      stage: 'RECONCILIATION',
      decisionMade: `Linked ${relationshipType} (${formattedAmount} ${currency}) to ${targetCanonicalId}`,
      status,
      evidenceUsed: evidenceSummary || {},
      matchingRuleId: null,
      matchingRuleVersionId: null,
      entityId: null,
      classificationResult: {
        relationshipId: id,
        relationshipType,
        targetCanonicalId,
      },
      confidenceScore,
      requiresUserConfirmation: status === 'SUGGESTED' || status === 'NEEDS_REVIEW',
      decidedAt: now,
    });

    return toApiDoc(created);
  }

  async applyReversalLifecycle(userId, targetCanonicalId, reversalCanonicalId, relationshipId) {
    const orig = await CanonicalTransaction.findById(targetCanonicalId).lean();
    if (!orig) return;
    const check = canTransitionLifecycle(orig.lifecycleStatus, 'REVERSED');
    if (!check.allowed || check.isIdempotent) return;

    const now = new Date();
    await CanonicalTransaction.findByIdAndUpdate(orig._id, {
      $set: {
        lifecycleStatus: 'REVERSED',
        lifecycleUpdatedAt: now,
        isExcludedFromSpend: true,
        updatedAt: now,
      },
    });
    await TransactionLifecycleHistory.create({
      _id: randomUUID(),
      userId,
      canonicalTransactionId: orig._id,
      sourceTransactionId: null,
      referenceTransactionId: reversalCanonicalId,
      previousStatus: orig.lifecycleStatus,
      newStatus: 'REVERSED',
      reason: `Linked reversal transaction ${reversalCanonicalId}`,
      metadata: { relationshipId },
      changedBy: 'RECONCILIATION_ENGINE',
      changedAt: now,
    });
  }

  async reconcileTransaction(userId, canonical) {
    const created = [];
    if (canonical.lifecycleStatus === 'FAILED' || canonical.lifecycleStatus === 'CANCELLED') {
      return created;
    }

    const canonId = canonical.id || canonical._id;
    const [userAccounts, accountRels, candidates] = await Promise.all([
      Account.find({ userId, isActive: true }).lean(),
      AccountRelationship.find({ userId }).lean(),
      CanonicalTransaction.find({
        userId,
        _id: { $ne: canonId },
        currency: canonical.currency,
        lifecycleStatus: { $nin: ['FAILED', 'CANCELLED'] },
      })
        .sort({ transactionDate: 1 })
        .lean(),
    ]);

    const accountMap = new Map(userAccounts.map((a) => [a._id, a]));
    const sourceAcc = accountMap.get(canonical.accountId);
    const upperDesc = `${canonical.originalDescription || ''} ${canonical.normalizedDescription || ''}`.toUpperCase();

    // 1. Reversal matching (handles BOTH CREDIT and DEBIT reversals within 14 days)
    const isReversalEvent =
      canonical.eventType === 'REVERSAL' || /\b(REVERSAL|REVERSED|REV-IMPS|REV\s+UPI)\b/i.test(upperDesc);
    if (isReversalEvent && !(await this.isAlreadyMatchedReversalLeg(userId, canonId))) {
      const sortedRevPeers = [...candidates]
        .filter((c) => {
          if (c.lifecycleStatus === 'REVERSED') return false;
          if (!eqMoney(c.amount, canonical.amount)) return false;
          if (daysDiff(c.transactionDate, canonical.transactionDate) > 14) return false;
          return true;
        })
        .sort((a, b) => {
          const aOpposite = a.direction !== canonical.direction ? 0 : 1;
          const bOpposite = b.direction !== canonical.direction ? 0 : 1;
          if (aOpposite !== bOpposite) return aOpposite - bOpposite;
          return daysDiff(a.transactionDate, canonical.transactionDate) - daysDiff(b.transactionDate, canonical.transactionDate);
        });

      for (const peer of sortedRevPeers) {
        if (await this.isAlreadyMatchedReversalLeg(userId, peer._id)) continue;

        const sameRef = sharesStrongNumericRef(canonical, peer);
        const sameEntity = Boolean(canonical.entityId && peer.entityId && canonical.entityId === peer.entityId);
        const sim = this.matcher.score(canonical.normalizedDescription, peer.normalizedDescription);
        const oppositeDir = peer.direction !== canonical.direction;

        // Require opposite direction + ref/entity/sim, OR explicit shared reference when bank statement reversed under same column
        if ((oppositeDir && (sameRef || sameEntity || sim >= 0.55)) || (sameRef && sim >= 0.55)) {
          const status = oppositeDir && sameRef ? 'MATCHED' : 'SUGGESTED';
          const confidenceScore = oppositeDir && sameRef ? '0.9700' : sameRef ? '0.8600' : '0.8200';
          const rel = await this.createRelationshipIfMissing({
            userId,
            sourceCanonicalId: canonId,
            targetCanonicalId: peer._id,
            relationshipType: 'REVERSAL',
            allocatedAmount: canonical.amount,
            currency: canonical.currency,
            status,
            confidenceScore,
            evidenceSummary: {
              sameRef,
              sameEntity,
              oppositeDirection: oppositeDir,
              similarity: Number(sim.toFixed(4)),
              amountMatched: true,
            },
          });
          if (rel) {
            created.push(rel);
            if (status === 'MATCHED') {
              await this.applyReversalLifecycle(userId, peer._id, canonId, rel.id);
            }
            break;
          }
        }
      }
    }

    // 2. Refund matching (strictly CREDIT refund -> earlier DEBIT EXPENSE within 90 days, tracking remaining balance)
    const isRefundEvent =
      canonical.direction === 'CREDIT' &&
      created.length === 0 &&
      (canonical.eventType === 'REFUND' || /\b(REFUND|CHARGEBACK|CASHBACK\s*REV|RETURN)\b/i.test(upperDesc));

    if (isRefundEvent) {
      const canonMs = new Date(canonical.transactionDate).getTime();
      const refundCandidates = candidates
        .filter(
          (c) =>
            c.direction === 'DEBIT' &&
            c.eventType === 'EXPENSE' &&
            c.lifecycleStatus !== 'REVERSED' &&
            new Date(c.transactionDate).getTime() <= canonMs &&
            daysDiff(c.transactionDate, canonical.transactionDate) <= 90,
        )
        .sort((a, b) => new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime());

      for (const orig of refundCandidates) {
        const alreadyRefunded = await this.getAllocatedTotalForTarget(userId, orig._id, ['REFUND']);
        const remaining = subtractMoney(orig.amount, alreadyRefunded);
        if (remaining.lte(0) || ltMoney(remaining, canonical.amount)) continue;

        const sameRef = sharesStrongNumericRef(canonical, orig);
        const sameEntity = Boolean(canonical.entityId && orig.entityId && canonical.entityId === orig.entityId);
        const sim = this.matcher.score(canonical.normalizedDescription, orig.normalizedDescription);
        const isExact = eqMoney(orig.amount, canonical.amount);

        if (sameRef || sameEntity || sim >= 0.50) {
          const status = sameRef || (sameEntity && isExact) ? 'MATCHED' : 'SUGGESTED';
          const rel = await this.createRelationshipIfMissing({
            userId,
            sourceCanonicalId: canonId,
            targetCanonicalId: orig._id,
            relationshipType: 'REFUND',
            allocatedAmount: canonical.amount,
            currency: canonical.currency,
            status,
            confidenceScore: sameRef ? '0.9600' : sameEntity ? '0.8800' : '0.7800',
            evidenceSummary: {
              sameRef,
              sameEntity,
              similarity: Number(sim.toFixed(4)),
              isPartialRefund: !isExact,
              originalAmount: orig.amount,
              refundAmount: canonical.amount,
            },
          });
          if (rel) {
            created.push(rel);
            break;
          }
        }
      }
    }

    // 3. Internal Transfer & Bank-to-UPI matching (1-to-1 leg guard, owned accounts only, explicit evidence)
    const looksLikeTransfer =
      canonical.eventType === 'INTERNAL_TRANSFER' ||
      canonical.paymentMethod === 'UPI' ||
      /\b(SELF|INTERNAL|OWN\s*ACCOUNT|WALLET\s*TOPUP|TRANSFERRED\s*TO\s*SELF)\b/i.test(upperDesc);

    if (
      looksLikeTransfer &&
      sourceAcc &&
      sourceAcc.isOwnedByUser &&
      !(await this.isAlreadyMatchedTransferLeg(userId, canonId))
    ) {
      const transferPeers = candidates
        .filter((peer) => {
          if (peer.accountId === canonical.accountId) return false;
          if (peer.direction === canonical.direction) return false;
          if (!eqMoney(peer.amount, canonical.amount)) return false;
          if (daysDiff(peer.transactionDate, canonical.transactionDate) > 3) return false;
          if (
            canonical.paymentReference &&
            peer.paymentReference &&
            canonical.paymentReference !== peer.paymentReference
          ) {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          const aRef = sharesStrongNumericRef(canonical, a) ? 0 : 1;
          const bRef = sharesStrongNumericRef(canonical, b) ? 0 : 1;
          if (aRef !== bRef) return aRef - bRef;
          return daysDiff(a.transactionDate, canonical.transactionDate) - daysDiff(b.transactionDate, canonical.transactionDate);
        });

      for (const peer of transferPeers) {
        if (await this.isAlreadyMatchedTransferLeg(userId, peer._id)) continue;
        const peerAcc = accountMap.get(peer.accountId);
        if (!peerAcc || !peerAcc.isOwnedByUser) continue;

        const hasAccountRel = accountRels.some(
          (ar) =>
            (ar.sourceAccountId === sourceAcc._id && ar.targetAccountId === peerAcc._id) ||
            (ar.sourceAccountId === peerAcc._id && ar.targetAccountId === sourceAcc._id),
        );
        const sameRef = sharesStrongNumericRef(canonical, peer);
        const mentionsPeerRef =
          (peerAcc.externalAccountRef &&
            canonical.normalizedDescription.includes(peerAcc.externalAccountRef.toUpperCase())) ||
          (sourceAcc.externalAccountRef &&
            peer.normalizedDescription.includes(sourceAcc.externalAccountRef.toUpperCase()));
        const bothTransferEvents =
          canonical.eventType === 'INTERNAL_TRANSFER' && peer.eventType === 'INTERNAL_TRANSFER';
        const peerUpper = `${peer.originalDescription || ''} ${peer.normalizedDescription || ''}`.toUpperCase();
        const selfKeyword =
          /\b(SELF|INTERNAL|OWN\s*ACCOUNT|WALLET\s*TOPUP)\b/i.test(upperDesc) ||
          /\b(SELF|INTERNAL|OWN\s*ACCOUNT|WALLET\s*TOPUP)\b/i.test(peerUpper);

        if (sameRef || hasAccountRel || mentionsPeerRef || bothTransferEvents || selfKeyword) {
          const isBankToUpi =
            hasAccountRel &&
            (sourceAcc.accountType === 'UPI_WALLET' || peerAcc.accountType === 'UPI_WALLET');
          const relType = isBankToUpi ? 'BANK_TO_UPI' : 'INTERNAL_TRANSFER';
          const debitLegId = canonical.direction === 'DEBIT' ? canonId : peer._id;
          const creditLegId = canonical.direction === 'CREDIT' ? canonId : peer._id;

          const rel = await this.createRelationshipIfMissing({
            userId,
            sourceCanonicalId: debitLegId,
            targetCanonicalId: creditLegId,
            relationshipType: relType,
            allocatedAmount: canonical.amount,
            currency: canonical.currency,
            status: sameRef || mentionsPeerRef || hasAccountRel ? 'MATCHED' : 'SUGGESTED',
            confidenceScore: sameRef ? '0.9600' : '0.8800',
            evidenceSummary: {
              sameUserOwnedAccounts: true,
              hasAccountRel,
              sameRef,
              mentionsPeerRef,
              debitAccount: accountMap.get(canonical.direction === 'DEBIT' ? sourceAcc._id : peerAcc._id)?.name,
              creditAccount: accountMap.get(canonical.direction === 'CREDIT' ? sourceAcc._id : peerAcc._id)?.name,
            },
          });
          if (rel) {
            created.push(rel);
            break;
          }
        }
      }
    }

    // 4. Credit Card Settlement matching (4a Bank->CC credit leg pair + 4b FIFO allocation across unsettled CC expenses)
    if (canonical.eventType === 'CREDIT_CARD_SETTLEMENT' && canonical.direction === 'DEBIT') {
      for (const peer of candidates) {
        const peerAcc = accountMap.get(peer.accountId);
        if (
          peerAcc &&
          peerAcc.accountType === 'CREDIT_CARD' &&
          peer.direction === 'CREDIT' &&
          peer.eventType === 'CREDIT_CARD_SETTLEMENT' &&
          eqMoney(peer.amount, canonical.amount) &&
          daysDiff(peer.transactionDate, canonical.transactionDate) <= 5
        ) {
          const rel = await this.createRelationshipIfMissing({
            userId,
            sourceCanonicalId: canonId,
            targetCanonicalId: peer._id,
            relationshipType: 'CREDIT_CARD_SETTLEMENT',
            allocatedAmount: canonical.amount,
            currency: canonical.currency,
            status: 'MATCHED',
            confidenceScore: '0.9400',
            evidenceSummary: {
              settlementLegPair: true,
              bankAccountId: canonical.accountId,
              cardAccountId: peer.accountId,
            },
          });
          if (rel) created.push(rel);
        }
      }

      // 4b: FIFO partial/full allocation across unsettled CREDIT_CARD DEBIT expenses
      let remainingSettlement = parseMoney(canonical.amount);
      const canonMs = new Date(canonical.transactionDate).getTime();
      const ccExpenses = candidates
        .filter((c) => {
          const acc = accountMap.get(c.accountId);
          return (
            acc &&
            acc.accountType === 'CREDIT_CARD' &&
            c.direction === 'DEBIT' &&
            c.eventType === 'EXPENSE' &&
            c.lifecycleStatus !== 'REVERSED' &&
            c.lifecycleStatus !== 'CANCELLED' &&
            new Date(c.transactionDate).getTime() <= canonMs
          );
        })
        .sort((a, b) => new Date(a.transactionDate).getTime() - new Date(b.transactionDate).getTime());

      for (const exp of ccExpenses) {
        if (remainingSettlement.lte(0)) break;
        const alreadySettled = await this.getAllocatedTotalForTarget(userId, exp._id, [
          'CREDIT_CARD_SETTLEMENT',
          'PARTIAL_SETTLEMENT',
        ]);
        const unsettled = subtractMoney(exp.amount, alreadySettled);
        if (unsettled.lte(0)) continue;

        const toAllocate = Decimal.min(remainingSettlement, unsettled);
        const isPartial = ltMoney(toAllocate, exp.amount);
        const relType = isPartial ? 'PARTIAL_SETTLEMENT' : 'CREDIT_CARD_SETTLEMENT';

        const rel = await this.createRelationshipIfMissing({
          userId,
          sourceCanonicalId: canonId,
          targetCanonicalId: exp._id,
          relationshipType: relType,
          allocatedAmount: toAllocate.toFixed(4),
          currency: canonical.currency,
          status: eqMoney(toAllocate, exp.amount) ? 'MATCHED' : 'SUGGESTED',
          confidenceScore: eqMoney(toAllocate, exp.amount) ? '0.9200' : '0.8400',
          evidenceSummary: {
            settlementAllocation: true,
            isPartial,
            expenseAmount: exp.amount,
            allocatedAmount: toAllocate.toFixed(4),
          },
        });
        if (rel) {
          created.push(rel);
          remainingSettlement = subtractMoney(remainingSettlement, toAllocate);
        }
      }
    }

    return created;
  }

  async previewMatchesForTransaction(userId, tempCanonical, pendingTempCanonicals = []) {
    const existing = await CanonicalTransaction.find({
      userId,
      currency: tempCanonical.currency,
      lifecycleStatus: { $nin: ['FAILED', 'CANCELLED', 'REVERSED'] },
    })
      .sort({ transactionDate: -1 })
      .lean();

    const accounts = await Account.find({ userId }).lean();
    const accountMap = new Map(accounts.map((a) => [a._id, a]));
    const pool = [...pendingTempCanonicals, ...existing];
    const upperDesc = `${tempCanonical.originalDescription || ''} ${tempCanonical.normalizedDescription || ''}`.toUpperCase();

    if (tempCanonical.eventType === 'REVERSAL') {
      const revPeer = pool.find(
        (candidate) =>
          (candidate.id || candidate._id) !== tempCanonical.id &&
          eqMoney(candidate.amount, tempCanonical.amount) &&
          daysDiff(candidate.transactionDate, tempCanonical.transactionDate) <= 14 &&
          ((candidate.direction !== tempCanonical.direction &&
            (sharesStrongNumericRef(tempCanonical, candidate) ||
              (tempCanonical.entityId && candidate.entityId === tempCanonical.entityId))) ||
            sharesStrongNumericRef(tempCanonical, candidate)),
      );
      if (revPeer) {
        return {
          relationshipType: 'REVERSAL',
          pairedDescription: revPeer.originalDescription,
          pairedDate: new Date(revPeer.transactionDate).toISOString(),
          pairedAmount: String(revPeer.amount),
          status: sharesStrongNumericRef(tempCanonical, revPeer) ? 'MATCHED' : 'SUGGESTED',
        };
      }
    }

    if (tempCanonical.eventType === 'REFUND' && tempCanonical.direction === 'CREDIT') {
      const tempMs = new Date(tempCanonical.transactionDate).getTime();
      const refPeer = pool.find((orig) => {
        if ((orig.id || orig._id) === tempCanonical.id) return false;
        if (orig.direction !== 'DEBIT' || orig.eventType !== 'EXPENSE') return false;
        if (new Date(orig.transactionDate).getTime() > tempMs) return false;
        if (daysDiff(orig.transactionDate, tempCanonical.transactionDate) > 90) return false;
        if (ltMoney(orig.amount, tempCanonical.amount)) return false;
        return (
          sharesStrongNumericRef(tempCanonical, orig) ||
          Boolean(tempCanonical.entityId && orig.entityId === tempCanonical.entityId) ||
          this.matcher.score(tempCanonical.normalizedDescription, orig.normalizedDescription) >= 0.50
        );
      });
      if (refPeer) {
        return {
          relationshipType: 'REFUND',
          pairedDescription: refPeer.originalDescription,
          pairedDate: new Date(refPeer.transactionDate).toISOString(),
          pairedAmount: String(refPeer.amount),
          status: sharesStrongNumericRef(tempCanonical, refPeer) ? 'MATCHED' : 'SUGGESTED',
        };
      }
    }

    if (
      tempCanonical.eventType === 'INTERNAL_TRANSFER' ||
      tempCanonical.paymentMethod === 'UPI' ||
      /\b(SELF|INTERNAL|OWN\s*ACCOUNT)\b/i.test(upperDesc)
    ) {
      const sourceAcc = accountMap.get(tempCanonical.accountId);
      const transferPeer = pool.find((peer) => {
        if ((peer.id || peer._id) === tempCanonical.id) return false;
        if (peer.accountId === tempCanonical.accountId || peer.direction === tempCanonical.direction) return false;
        if (!eqMoney(peer.amount, tempCanonical.amount) || daysDiff(peer.transactionDate, tempCanonical.transactionDate) > 3) {
          return false;
        }
        const peerAcc = accountMap.get(peer.accountId);
        if (!peerAcc || !peerAcc.isOwnedByUser || !sourceAcc || !sourceAcc.isOwnedByUser) return false;
        return (
          sharesStrongNumericRef(tempCanonical, peer) ||
          (tempCanonical.eventType === 'INTERNAL_TRANSFER' && peer.eventType === 'INTERNAL_TRANSFER')
        );
      });
      if (transferPeer) {
        const peerAcc = accountMap.get(transferPeer.accountId);
        const relType =
          (sourceAcc && sourceAcc.accountType === 'UPI_WALLET') ||
          (peerAcc && peerAcc.accountType === 'UPI_WALLET')
            ? 'BANK_TO_UPI'
            : 'INTERNAL_TRANSFER';
        return {
          relationshipType: relType,
          pairedDescription: transferPeer.originalDescription,
          pairedDate: new Date(transferPeer.transactionDate).toISOString(),
          pairedAmount: String(transferPeer.amount),
          status: sharesStrongNumericRef(tempCanonical, transferPeer) ? 'MATCHED' : 'SUGGESTED',
        };
      }
    }

    if (tempCanonical.eventType === 'CREDIT_CARD_SETTLEMENT' && tempCanonical.direction === 'DEBIT') {
      const ccPeer = pool.find((peer) => {
        const peerAcc = accountMap.get(peer.accountId);
        return (
          peerAcc &&
          peerAcc.accountType === 'CREDIT_CARD' &&
          peer.direction === 'CREDIT' &&
          peer.eventType === 'CREDIT_CARD_SETTLEMENT' &&
          eqMoney(peer.amount, tempCanonical.amount) &&
          daysDiff(peer.transactionDate, tempCanonical.transactionDate) <= 5
        );
      });
      if (ccPeer) {
        return {
          relationshipType: 'CREDIT_CARD_SETTLEMENT',
          pairedDescription: ccPeer.originalDescription,
          pairedDate: new Date(ccPeer.transactionDate).toISOString(),
          pairedAmount: String(ccPeer.amount),
          status: 'MATCHED',
        };
      }
    }

    return null;
  }

  async runControlledReconciliation(userId) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);

    const txns = await CanonicalTransaction.find({
      userId,
      lifecycleStatus: { $nin: ['FAILED', 'CANCELLED'] },
    })
      .sort({ transactionDate: 1, createdAt: 1 })
      .lean();

    const createdRelationships = [];
    for (const doc of txns) {
      const canonical = toApiDoc(doc);
      const rels = await this.reconcileTransaction(userId, canonical);
      createdRelationships.push(...rels);
    }

    return {
      createdRelationships,
      evaluatedCount: txns.length,
    };
  }

  async createSplitOrPartialLink({
    userId,
    sourceCanonicalId,
    targetCanonicalId,
    relationshipType,
    allocatedAmount,
  }) {
    if (sourceCanonicalId === targetCanonicalId) {
      throw new ValidationError('Source and target canonical transactions must differ');
    }

    const [src, dst] = await Promise.all([
      CanonicalTransaction.findById(sourceCanonicalId).lean(),
      CanonicalTransaction.findById(targetCanonicalId).lean(),
    ]);
    if (!src) throw new NotFoundError('CanonicalTransaction', sourceCanonicalId);
    if (!dst) throw new NotFoundError('CanonicalTransaction', targetCanonicalId);
    if (src.userId !== userId || dst.userId !== userId) {
      throw new ForbiddenError('Transactions belong to another user');
    }
    if (src.currency !== dst.currency) {
      throw new ValidationError('Cannot link transactions with different currencies');
    }

    const allocDec = parseMoney(allocatedAmount, 'allocatedAmount');
    if (allocDec.lte(0)) {
      throw new ValidationError('allocatedAmount must be positive');
    }
    if (allocDec.gt(parseMoney(src.amount))) {
      throw new ValidationError('allocatedAmount exceeds source transaction amount');
    }

    const existingAllocated = await this.getAllocatedTotalForTarget(userId, targetCanonicalId, [relationshipType]);
    const newTotal = addMoney(existingAllocated, allocDec);
    if (ltMoney(dst.amount, newTotal)) {
      throw new ValidationError('Allocated split/partial sum exceeds target transaction amount');
    }

    const existing = await TransactionRelationship.findOne({
      userId,
      sourceCanonicalId,
      targetCanonicalId,
      relationshipType,
    });
    if (existing && !INACTIVE_REL_STATUSES.includes(existing.status)) {
      throw new ConflictError('Active relationship already exists between these transactions');
    }

    const now = new Date();
    let savedDoc;
    if (existing) {
      existing.allocatedAmount = formatMoney(allocDec, 4);
      existing.status = 'VERIFIED';
      existing.confidenceScore = '1.0000';
      existing.evidenceSummary = { reason: 'User-linked manual/split reconciliation' };
      existing.isUserConfirmed = true;
      existing.updatedAt = now;
      await existing.save();
      savedDoc = existing;
    } else {
      savedDoc = await TransactionRelationship.create({
        _id: randomUUID(),
        userId,
        sourceCanonicalId,
        targetCanonicalId,
        relationshipType,
        allocatedAmount: formatMoney(allocDec, 4),
        currency: src.currency,
        status: 'VERIFIED',
        confidenceScore: '1.0000',
        evidenceSummary: { reason: 'User-linked manual/split reconciliation' },
        isUserConfirmed: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (relationshipType === 'REVERSAL') {
      await this.applyReversalLifecycle(userId, targetCanonicalId, sourceCanonicalId, savedDoc._id);
    }

    return toApiDoc(savedDoc);
  }

  async resolveRelationship({ userId, relationshipId, action, notes }) {
    const rel = await TransactionRelationship.findById(relationshipId);
    if (!rel) throw new NotFoundError('TransactionRelationship', relationshipId);
    if (rel.userId !== userId) {
      throw new ForbiddenError('Relationship belongs to another user');
    }

    const now = new Date();
    const prevStatus = rel.status;
    const nextStatus = action === 'CONFIRM' ? 'VERIFIED' : 'UNKNOWN';
    rel.status = nextStatus;
    rel.isUserConfirmed = action === 'CONFIRM';
    rel.updatedAt = now;
    await rel.save();

    if (rel.relationshipType === 'REVERSAL') {
      if (action === 'CONFIRM') {
        await this.applyReversalLifecycle(
          userId,
          rel.targetCanonicalId,
          rel.sourceCanonicalId,
          rel._id,
        );
      } else {
        // Restore original transaction lifecycle if this reversal link had flipped it to REVERSED
        const targetTxn = await CanonicalTransaction.findById(rel.targetCanonicalId).lean();
        if (targetTxn && targetTxn.lifecycleStatus === 'REVERSED') {
          await CanonicalTransaction.findByIdAndUpdate(targetTxn._id, {
            $set: {
              lifecycleStatus: 'POSTED',
              lifecycleUpdatedAt: now,
              isExcludedFromSpend: EXCLUDED_FROM_SPEND_EVENTS.has(targetTxn.eventType),
              updatedAt: now,
            },
          });
          await TransactionLifecycleHistory.create({
            _id: randomUUID(),
            userId,
            canonicalTransactionId: targetTxn._id,
            sourceTransactionId: null,
            referenceTransactionId: rel.sourceCanonicalId,
            previousStatus: 'REVERSED',
            newStatus: 'POSTED',
            reason: 'Restored after rejection of proposed reversal relationship',
            metadata: { relationshipId: rel._id },
            changedBy: `USER:${userId}`,
            changedAt: now,
          });
        }
      }
    }

    await UserFeedback.create({
      _id: randomUUID(),
      userId,
      canonicalTransactionId: rel.sourceCanonicalId,
      createdRuleId: null,
      actionType: action === 'CONFIRM' ? 'CONFIRM_RELATIONSHIP' : 'REJECT_RELATIONSHIP',
      previousState: { status: prevStatus },
      newState: { status: nextStatus },
      notes: notes || null,
      createdAt: now,
    });

    await AuditLog.create({
      _id: randomUUID(),
      userId,
      actor: `USER:${userId}`,
      action: action === 'CONFIRM' ? 'CONFIRM_RELATIONSHIP' : 'REJECT_RELATIONSHIP',
      targetTable: 'transaction_relationships',
      targetId: rel._id,
      beforeState: { status: prevStatus },
      afterState: { status: nextStatus, notes: notes || null },
      createdAt: now,
    });

    return toApiDoc(rel);
  }

  async listRelationships(userId, status) {
    const filter = status
      ? { userId, status }
      : { userId, status: { $nin: INACTIVE_REL_STATUSES } };
    const rows = await TransactionRelationship.find(filter).sort({ createdAt: -1 }).lean();
    return toApiDocs(rows);
  }

  async getRelationshipsForTransaction(userId, canonicalId) {
    const rows = await TransactionRelationship.find({
      userId,
      status: { $nin: INACTIVE_REL_STATUSES },
      $or: [{ sourceCanonicalId: canonicalId }, { targetCanonicalId: canonicalId }],
    })
      .sort({ createdAt: -1 })
      .lean();
    return toApiDocs(rows);
  }

  async computeNetSpendByCurrency(userId) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);

    const [expenses, refundRels] = await Promise.all([
      CanonicalTransaction.find({
        userId,
        eventType: 'EXPENSE',
        direction: 'DEBIT',
        isExcludedFromSpend: false,
        lifecycleStatus: { $nin: ['FAILED', 'REVERSED', 'CANCELLED'] },
      }).lean(),
      TransactionRelationship.find({
        userId,
        relationshipType: { $in: ['REFUND', 'REVERSAL'] },
        status: { $in: ['CONFIRMED', 'VERIFIED', 'MATCHED'] },
      }).lean(),
    ]);

    const refundByTarget = new Map();
    for (const r of refundRels) {
      const prev = refundByTarget.get(r.targetCanonicalId) || new Decimal(0);
      refundByTarget.set(r.targetCanonicalId, prev.plus(parseMoney(r.allocatedAmount)));
    }

    const totalsByCurrency = new Map();
    for (const txn of expenses) {
      const gross = parseMoney(txn.amount);
      const offset = refundByTarget.get(txn._id) || new Decimal(0);
      const net = Decimal.max(new Decimal(0), gross.minus(offset));
      const curTotal = totalsByCurrency.get(txn.currency) || new Decimal(0);
      totalsByCurrency.set(txn.currency, curTotal.plus(net));
    }

    const out = {};
    for (const [currency, dec] of totalsByCurrency.entries()) {
      out[currency] = formatMoney(dec, 2);
    }
    return out;
  }
}

module.exports = { ReconciliationService };
