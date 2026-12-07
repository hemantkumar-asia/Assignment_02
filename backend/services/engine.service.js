const { randomUUID } = require('node:crypto');
const {
  Account,
  AuditLog,
  CanonicalTransaction,
  Entity,
  ProcessingJob,
  SourceDocument,
  SourceTransaction,
  TransactionCategory,
  TransactionClassification,
  TransactionIdentifier,
  TransactionSourceLink,
  User,
  UserPreference,
} = require('../models');
const { parseMoney } = require('../utils/decimal');
const { ForbiddenError, NotFoundError } = require('../utils/errors');
const { computeDocumentChecksum } = require('../utils/hash');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const { CategorizationService } = require('./categorization.service');
const { DynamicCategoryIntelligenceService } = require('./category-intelligence.service');
const { CollectiveIntelligenceService } = require('./collective-intelligence.service');
const decisionService = require('./decision.service');
const entityService = require('./entity.service');
const { loadJobRetryPayload, saveJobRetryPayload } = require('./file-storage.service');
const { IdentificationService } = require('./identification.service');
const { KnowledgeService } = require('./knowledge.service');
const { normalizeTransaction } = require('./normalization.service');
const { ReconciliationService } = require('./reconciliation.service');
const understandingService = require('./understanding.service');

class SmartSpendEngine {
  constructor() {
    this.identification = new IdentificationService();
    this.entities = entityService;
    this.understanding = understandingService;
    this.categoryIntelligence = new DynamicCategoryIntelligenceService();
    this.collectiveIntelligence = new CollectiveIntelligenceService();
    this.categorization = new CategorizationService(this.categoryIntelligence);
    this.reconciliation = new ReconciliationService();
    this.knowledge = new KnowledgeService(this.categoryIntelligence, this.collectiveIntelligence);
    this.decisions = decisionService;
    this.pendingBatchPayloads = new Map();
  }

  async resolveIdentificationConfig(userId) {
    const pref = await UserPreference.findOne({ userId, preferenceKey: 'enginePreferences' }).lean();
    if (!pref || !pref.preferenceValue) return {};
    const val = pref.preferenceValue;
    const out = {};
    if (
      typeof val.sameAccountDateWindowDays === 'number' &&
      Number.isFinite(val.sameAccountDateWindowDays) &&
      val.sameAccountDateWindowDays >= 0 &&
      val.sameAccountDateWindowDays <= 14
    ) {
      out.sameAccountDateWindowDays = val.sameAccountDateWindowDays;
    }
    if (
      typeof val.crossSourceDateWindowDays === 'number' &&
      Number.isFinite(val.crossSourceDateWindowDays) &&
      val.crossSourceDateWindowDays >= 0 &&
      val.crossSourceDateWindowDays <= 14
    ) {
      out.crossSourceDateWindowDays = val.crossSourceDateWindowDays;
    }
    return out;
  }

  async processTransaction(input) {
    const account = await Account.findById(input.accountId).lean();
    if (!account) throw new NotFoundError('Account', input.accountId);
    if (account.userId !== input.userId) {
      throw new ForbiddenError('Account belongs to another user');
    }

    const { normalized } = normalizeTransaction(input);
    const identConfig = await this.resolveIdentificationConfig(input.userId);
    const identification = await this.identification.identifyAndPersist(normalized, identConfig);

    const status =
      identification.decision === 'POTENTIAL_DUPLICATE' || identification.decision === 'NEEDS_MANUAL_REVIEW'
        ? 'NEEDS_REVIEW'
        : 'MATCHED';
    const requiresUserConfirmation =
      identification.decision === 'POTENTIAL_DUPLICATE' || identification.decision === 'NEEDS_MANUAL_REVIEW';
    identification.status = status;
    identification.requiresUserConfirmation = requiresUserConfirmation;
    identification.matchedCanonicalId = identification.canonicalTransaction
      ? identification.canonicalTransaction.id
      : null;

    const canonical = identification.canonicalTransaction;
    if (!canonical || identification.isRepeatedUpload) {
      return {
        identification,
        canonicalTransaction: canonical,
        entityRecognition: null,
        understanding: null,
        categorization: null,
        reconciliation: [],
      };
    }

    const entityRecognition = await this.entities.recognizeForTransaction({
      userId: input.userId,
      canonicalTransactionId: canonical.id,
      rawDescription: normalized.rawDescription,
      normalizedDescription: normalized.normalizedDescription,
      counterpartyRaw: normalized.counterpartyRaw,
      counterpartyVpa: normalized.counterpartyVpa,
    });

    if (!canonical.isUserConfirmed && entityRecognition.entity && !canonical.entityId) {
      canonical.entityId = entityRecognition.entity.id;
      await CanonicalTransaction.findByIdAndUpdate(canonical.id, {
        $set: { entityId: canonical.entityId, updatedAt: new Date() },
      });
    }

    const understanding = await this.understanding.classifyEvent({
      userId: input.userId,
      canonicalTransaction: canonical,
      recognizedEntity: entityRecognition.entity,
    });

    if (!canonical.isUserConfirmed) {
      canonical.eventType = understanding.eventType;
      canonical.isExcludedFromSpend = understanding.isExcludedFromSpend;
      await CanonicalTransaction.findByIdAndUpdate(canonical.id, {
        $set: {
          eventType: understanding.eventType,
          isExcludedFromSpend: understanding.isExcludedFromSpend,
          updatedAt: new Date(),
        },
      });
    }

    const categorization = await this.categorization.categorizeTransaction({
      userId: input.userId,
      canonicalTransaction: canonical,
      counterpartyVpa: normalized.counterpartyVpa,
    });

    const reconciliation = await this.reconciliation.reconcileTransaction(input.userId, canonical);
    const latestCanonical = await CanonicalTransaction.findById(canonical.id).lean();

    return {
      identification,
      canonicalTransaction: toApiDoc(latestCanonical) || canonical,
      entityRecognition,
      understanding,
      categorization,
      reconciliation,
    };
  }

  async processBatch({
    userId,
    sourceType,
    fileName = null,
    idempotencyKey,
    documentMetadata = null,
    items,
    simulateFailureOnIndex,
  }) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);

    const checksum = computeDocumentChecksum({
      sourceType,
      items: items.map((i) => ({ ...i, sourceDocumentId: undefined })),
    });
    const resolvedKey = idempotencyKey || `${sourceType}:${checksum}`;

    const existingJob = await ProcessingJob.findOne({ userId, idempotencyKey: resolvedKey }).lean();
    if (existingJob && existingJob.status === 'COMPLETED') {
      const doc = existingJob.sourceDocumentId
        ? await SourceDocument.findById(existingJob.sourceDocumentId).lean()
        : null;
      return {
        job: toApiDoc(existingJob),
        sourceDocument: toApiDoc(doc),
        isDuplicateDocument: true,
        results: [],
        errors: [],
      };
    }

    let sourceDoc = await SourceDocument.findOne({
      userId,
      sourceType,
      contentChecksum: checksum,
    }).lean();
    const isDuplicateDocument = Boolean(sourceDoc);

    if (!sourceDoc) {
      sourceDoc = (
        await SourceDocument.create({
          _id: randomUUID(),
          userId,
          sourceType,
          fileName,
          contentChecksum: checksum,
          recordCount: items.length,
          metadata: documentMetadata,
          uploadedAt: new Date(),
        })
      ).toObject();
    } else if (documentMetadata && !sourceDoc.metadata) {
      sourceDoc = await SourceDocument.findByIdAndUpdate(
        sourceDoc._id,
        { $set: { metadata: documentMetadata } },
        { new: true },
      ).lean();
    }

    const sourceDocId = sourceDoc._id || sourceDoc.id;
    const now = new Date();
    let jobDoc;
    if (existingJob) {
      jobDoc = await ProcessingJob.findByIdAndUpdate(
        existingJob._id,
        {
          $set: {
            status: 'PROCESSING',
            startedAt: existingJob.startedAt || now,
            errorDetails: null,
          },
        },
        { new: true },
      );
    } else {
      jobDoc = await ProcessingJob.create({
        _id: randomUUID(),
        userId,
        sourceDocumentId: sourceDocId,
        idempotencyKey: resolvedKey,
        status: 'PROCESSING',
        totalItems: items.length,
        processedItems: 0,
        failedItems: 0,
        errorDetails: null,
        retryCount: 0,
        startedAt: now,
        completedAt: null,
        createdAt: now,
      });
    }

    const jobId = jobDoc._id || jobDoc.id;
    this.pendingBatchPayloads.set(jobId, items);
    saveJobRetryPayload(jobId, items);

    const results = [];
    const errors = [];
    let processedItems = 0;
    let failedItems = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      try {
        if (simulateFailureOnIndex === i) {
          throw new Error(`Simulated transient failure on row ${i}`);
        }
        const enriched = {
          ...item,
          userId,
          sourceType: item.sourceType || sourceType,
          sourceDocumentId: sourceDocId,
          sourceRowRef: item.sourceRowRef || `row-${i}`,
        };
        const out = await this.processTransaction(enriched);
        results.push(out);
        processedItems++;
      } catch (err) {
        failedItems++;
        errors.push({
          index: i,
          sourceRowRef: item.sourceRowRef || `row-${i}`,
          error: err instanceof Error ? err.message : 'Unknown processing error',
        });
      }
    }

    const finalStatus =
      errors.length === 0 ? 'COMPLETED' : results.length === 0 ? 'FAILED' : 'PARTIAL_FAILURE';

    const updatedJob = await ProcessingJob.findByIdAndUpdate(
      jobId,
      {
        $set: {
          processedItems,
          failedItems,
          errorDetails: errors.length > 0 ? { errors } : null,
          status: finalStatus,
          completedAt: new Date(),
        },
      },
      { new: true },
    ).lean();

    return {
      job: toApiDoc(updatedJob),
      sourceDocument: toApiDoc(sourceDoc),
      isDuplicateDocument,
      results,
      errors,
    };
  }

  async previewBatch({ userId, sourceType, items }) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);

    const checksum = computeDocumentChecksum({
      sourceType,
      items: items.map((i) => ({ ...i, sourceDocumentId: undefined })),
    });
    const isDuplicateDocument = Boolean(
      await SourceDocument.exists({ userId, sourceType, contentChecksum: checksum }),
    );

    const identConfig = await this.resolveIdentificationConfig(userId);
    const seenStrictFingerprints = new Map();
    const tempCanonicals = [];

    let validCount = 0;
    let errorCount = 0;
    let newCount = 0;
    let existingMatchCount = 0;
    let duplicateRiskCount = 0;
    let autoCategorizedCount = 0;
    let suggestedCount = 0;
    let needsReviewCount = 0;
    let reconciliationLinkCount = 0;

    const previewRows = [];
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const sourceRowRef = item.sourceRowRef || `row-${index + 1}`;
      try {
        const { normalized, warnings } = normalizeTransaction({
          ...item,
          userId,
          sourceType: item.sourceType || sourceType,
          sourceRowRef,
        });
        validCount++;

        const ident = await this.identification.dryRunIdentify(normalized, identConfig);
        const batchDupRef = seenStrictFingerprints.get(normalized.strictFingerprint) || null;
        seenStrictFingerprints.set(normalized.strictFingerprint, sourceRowRef);

        const matchedCanon = ident.matchedCanonicalId
          ? await CanonicalTransaction.findById(ident.matchedCanonicalId).lean()
          : null;
        const matchedAccount = matchedCanon ? await Account.findById(matchedCanon.accountId).lean() : null;
        const matchedAccountName = matchedAccount ? matchedAccount.name : 'Account';

        const mixImpact =
          ident.decision === 'EXISTING_TRANSACTION' || batchDupRef !== null
            ? 'EXISTING_MATCH'
            : ident.decision === 'POTENTIAL_DUPLICATE'
              ? 'DUPLICATE_RISK'
              : ident.decision === 'NEEDS_MANUAL_REVIEW'
                ? 'NEEDS_REVIEW'
                : 'NEW_ENTRY';

        if (mixImpact === 'EXISTING_MATCH') existingMatchCount++;
        else if (mixImpact === 'DUPLICATE_RISK' || mixImpact === 'NEEDS_REVIEW') duplicateRiskCount++;
        else newCount++;

        const now = new Date();
        const tempCanonical = {
          id: `preview-${index}-${randomUUID().slice(0, 8)}`,
          userId,
          accountId: normalized.accountId,
          primarySourceTransactionId: `preview-src-${index}`,
          amount: normalized.amount,
          currency: normalized.currency,
          direction: normalized.direction,
          transactionDate: normalized.transactionDate,
          postedDate: normalized.postedDate,
          originalDescription: normalized.rawDescription,
          normalizedDescription: normalized.normalizedDescription,
          paymentReference: normalized.paymentReference,
          paymentMethod: normalized.paymentMethod,
          entityId: null,
          eventType: 'UNKNOWN',
          categoryId: null,
          lifecycleStatus: normalized.reportedLifecycle,
          lifecycleUpdatedAt: now,
          status: 'UNKNOWN',
          isUserConfirmed: false,
          isExcludedFromSpend: false,
          createdAt: now,
          updatedAt: now,
        };

        const entityRec = await this.entities.recognizeForTransaction({
          userId,
          canonicalTransactionId: tempCanonical.id,
          rawDescription: normalized.rawDescription,
          normalizedDescription: normalized.normalizedDescription,
          counterpartyRaw: normalized.counterpartyRaw,
          counterpartyVpa: normalized.counterpartyVpa,
          persistEvidence: false,
        });
        if (entityRec.entity) tempCanonical.entityId = entityRec.entity.id;

        const understanding = await this.understanding.classifyEvent({
          userId,
          canonicalTransaction: tempCanonical,
          recognizedEntity: entityRec.entity,
          persistEvidence: false,
        });
        tempCanonical.eventType = understanding.eventType;
        tempCanonical.isExcludedFromSpend = understanding.isExcludedFromSpend;

        const catRes = await this.categorization.categorizeTransaction({
          userId,
          canonicalTransaction: tempCanonical,
          counterpartyVpa: normalized.counterpartyVpa,
          persist: false,
        });

        const reconciliationMatch =
          mixImpact === 'EXISTING_MATCH'
            ? null
            : await this.reconciliation.previewMatchesForTransaction(userId, tempCanonical, tempCanonicals);

        if (mixImpact !== 'EXISTING_MATCH') tempCanonicals.push(tempCanonical);
        if (reconciliationMatch) reconciliationLinkCount++;

        const predictedCatName = catRes.category ? catRes.category.name : null;
        const suggestedCatName =
          !predictedCatName && catRes.dynamicPrediction && catRes.dynamicPrediction.selectedCategory
            ? catRes.dynamicPrediction.selectedCategory.name
            : null;

        if (predictedCatName) autoCategorizedCount++;
        else if (suggestedCatName) suggestedCount++;
        else if (catRes.status === 'NEEDS_REVIEW' || catRes.status === 'UNKNOWN') needsReviewCount++;

        let matchedExisting = null;
        if (matchedCanon) {
          matchedExisting = {
            id: matchedCanon._id,
            description: matchedCanon.originalDescription,
            date: new Date(matchedCanon.transactionDate).toISOString(),
            amount: String(matchedCanon.amount),
            accountName: matchedAccountName,
          };
        } else if (batchDupRef) {
          const fallbackAcc = await Account.findById(normalized.accountId).lean();
          matchedExisting = {
            id: batchDupRef,
            description: `Repeated within this file (${batchDupRef})`,
            date: normalized.transactionDate.toISOString(),
            amount: String(normalized.amount),
            accountName: fallbackAcc ? fallbackAcc.name : 'Account',
          };
        }

        previewRows.push({
          index,
          sourceRowRef,
          status: 'VALID',
          date: normalized.transactionDate.toISOString(),
          rawDate: normalized.rawDate,
          description: normalized.rawDescription,
          amount: normalized.amount,
          direction: normalized.direction,
          currency: normalized.currency,
          paymentMethod: normalized.paymentMethod,
          paymentReference: normalized.paymentReference,
          warnings,
          error: null,
          mixImpact,
          matchDecision: batchDupRef ? 'EXISTING_TRANSACTION' : ident.decision,
          isRepeatedUpload: ident.isRepeatedUpload || batchDupRef !== null,
          matchedExisting,
          predictedEntity: entityRec.entity ? entityRec.entity.canonicalName : null,
          predictedEventType: catRes.eventType || understanding.eventType,
          predictedCategory: predictedCatName,
          suggestedCategory: suggestedCatName,
          classificationStatus: catRes.status,
          appliedRuleName: catRes.appliedRule ? catRes.appliedRule.name : null,
          reconciliationMatch,
        });
      } catch (err) {
        errorCount++;
        previewRows.push({
          index,
          sourceRowRef,
          status: 'ERROR',
          date: null,
          rawDate: item.date ? String(item.date) : null,
          description: item.description || item.narration || null,
          amount: item.amount ? String(item.amount) : null,
          direction: null,
          currency: item.currency || null,
          paymentMethod: item.paymentMethod || null,
          paymentReference: item.utr || item.rrn || item.bankRef || null,
          warnings: [],
          error: err instanceof Error ? err.message : 'Normalization validation failed',
        });
      }
    }

    return {
      isDuplicateDocument,
      validCount,
      errorCount,
      mixSummary: {
        newCount,
        existingMatchCount,
        duplicateRiskCount,
        autoCategorizedCount,
        suggestedCount,
        needsReviewCount,
        reconciliationLinkCount,
      },
      previewRows,
    };
  }

  async retryBatchJob(userId, jobId) {
    const job = await ProcessingJob.findById(jobId);
    if (!job) throw new NotFoundError('ProcessingJob', jobId);
    if (job.userId !== userId) throw new ForbiddenError('Processing job belongs to another user');

    const items = this.pendingBatchPayloads.get(jobId) || loadJobRetryPayload(jobId);
    if (!items) throw new NotFoundError('BatchPayload', jobId);

    const doc = job.sourceDocumentId ? await SourceDocument.findById(job.sourceDocumentId).lean() : null;
    job.retryCount += 1;
    job.processedItems = 0;
    job.failedItems = 0;
    job.errorDetails = null;
    job.status = 'PROCESSING';
    await job.save();

    return this.processBatch({
      userId,
      sourceType: doc ? doc.sourceType : 'JSON_FEED',
      fileName: doc ? doc.fileName : null,
      idempotencyKey: job.idempotencyKey,
      items,
    });
  }

  async getTransaction(userId, canonicalId) {
    const txn = await CanonicalTransaction.findById(canonicalId).lean();
    if (!txn) throw new NotFoundError('CanonicalTransaction', canonicalId);
    if (txn.userId !== userId) throw new ForbiddenError('Transaction belongs to another user');
    return toApiDoc(txn);
  }

  async getTransactionDetails(userId, canonicalId) {
    const canonical = await this.getTransaction(userId, canonicalId);
    const [links, identifiers, classifications, relationships, evidence, lifecycleHistory] =
      await Promise.all([
        TransactionSourceLink.find({ userId, canonicalTransactionId: canonicalId }).lean(),
        TransactionIdentifier.find({ userId, canonicalTransactionId: canonicalId }).lean(),
        this.knowledge.getClassificationHistory(userId, canonicalId),
        this.reconciliation.getRelationshipsForTransaction(userId, canonicalId),
        this.decisions.getEvidenceForTransaction(userId, canonicalId),
        this.decisions.getLifecycleHistoryForTransaction(userId, canonicalId),
      ]);

    const sourceIds = links.map((l) => l.sourceTransactionId);
    const sourcesRaw =
      sourceIds.length > 0 ? await SourceTransaction.find({ _id: { $in: sourceIds } }).lean() : [];
    const sources = toApiDocs(sourcesRaw).map((s) => {
      if (s.normalizedDesc !== undefined && s.normalizedDescription === undefined) {
        s.normalizedDescription = s.normalizedDesc;
      }
      return s;
    });

    return {
      canonical,
      links: toApiDocs(links),
      sources,
      identifiers: toApiDocs(identifiers),
      classifications,
      relationships,
      evidence,
      lifecycleHistory,
    };
  }

  async updateTransactionDetails({ userId, canonicalTransactionId, normalizedDescription, counterpartyRaw, notes }) {
    const txn = await CanonicalTransaction.findById(canonicalTransactionId);
    if (!txn) throw new NotFoundError('CanonicalTransaction', canonicalTransactionId);
    if (txn.userId !== userId) throw new ForbiddenError('Transaction belongs to another user');

    const prev = { normalizedDescription: txn.normalizedDescription };
    if (normalizedDescription !== undefined && normalizedDescription.trim()) {
      txn.normalizedDescription = normalizedDescription.trim().toUpperCase();
    }
    if (counterpartyRaw !== undefined && counterpartyRaw) {
      const tag = counterpartyRaw.trim().toUpperCase();
      if (tag && !txn.normalizedDescription.includes(tag)) {
        txn.normalizedDescription = `${txn.normalizedDescription} | ${tag}`;
      }
    }
    txn.updatedAt = new Date();
    await txn.save();

    if (notes !== undefined && notes && notes.trim()) {
      const latestClf = await TransactionClassification.findOne({
        userId,
        canonicalTransactionId: txn._id,
        isCurrent: true,
      });
      if (latestClf) {
        latestClf.reason = `${latestClf.reason || 'Classification'} | Note: ${notes.trim()}`;
        await latestClf.save();
      }
    }

    await AuditLog.create({
      _id: randomUUID(),
      userId,
      actor: `USER:${userId}`,
      action: 'TRANSACTION_DETAILS_UPDATED',
      targetTable: 'canonical_transactions',
      targetId: txn._id,
      beforeState: prev,
      afterState: {
        normalizedDescription: txn.normalizedDescription,
        notes: notes || null,
      },
      createdAt: new Date(),
    });

    return toApiDoc(txn);
  }

  async searchTransactions(userId, filters = {}) {
    const query = { userId };
    if (filters.accountId) query.accountId = filters.accountId;
    if (filters.direction) query.direction = filters.direction;
    if (filters.entityId) query.entityId = filters.entityId;
    if (filters.eventType) query.eventType = filters.eventType;
    if (filters.paymentMethod) query.paymentMethod = filters.paymentMethod;
    if (filters.currency) query.currency = String(filters.currency).toUpperCase();
    if (filters.status === 'PENDING_REVIEW') {
      query.status = { $in: ['NEEDS_REVIEW', 'SUGGESTED', 'UNKNOWN'] };
    } else if (filters.status) {
      query.status = filters.status;
    }
    if (filters.lifecycleStatus) query.lifecycleStatus = filters.lifecycleStatus;
    if (filters.isExcludedFromSpend !== undefined) {
      query.isExcludedFromSpend = filters.isExcludedFromSpend;
    }

    // Expand parent category filter to include all active child categories
    if (filters.categoryId) {
      if (filters.categoryId === 'UNCATEGORIZED') {
        query.categoryId = null;
      } else {
        const children = await TransactionCategory.find({ parentId: filters.categoryId }).select('_id').lean();
        const catIds = [filters.categoryId, ...children.map((c) => c._id)];
        query.categoryId = { $in: catIds };
      }
    }

    const fromDate = filters.fromDate || filters.dateFrom;
    const toDate = filters.toDate || filters.dateTo;
    if (fromDate || toDate) {
      query.transactionDate = {};
      if (fromDate) query.transactionDate.$gte = new Date(fromDate);
      if (toDate) query.transactionDate.$lte = new Date(toDate);
    }

    const sortDir = filters.sortBy === 'DATE_ASC' ? 1 : -1;
    const docs = await CanonicalTransaction.find(query)
      .sort({ transactionDate: sortDir, createdAt: sortDir })
      .lean();

    let rows = toApiDocs(docs);

    if (filters.minAmount !== undefined && filters.minAmount !== '') {
      const minDec = parseMoney(filters.minAmount);
      rows = rows.filter((t) => parseMoney(t.amount).gte(minDec));
    }
    if (filters.maxAmount !== undefined && filters.maxAmount !== '') {
      const maxDec = parseMoney(filters.maxAmount);
      rows = rows.filter((t) => parseMoney(t.amount).lte(maxDec));
    }

    const qStr = (filters.search || filters.q || '').trim().toUpperCase();
    if (qStr) {
      const [allCats, allEntities] = await Promise.all([
        TransactionCategory.find({ $or: [{ userId: null }, { userId }] }).lean(),
        Entity.find({ $or: [{ userId: null }, { userId }] }).lean(),
      ]);
      const catNames = new Map(allCats.map((c) => [c._id, (c.name || '').toUpperCase()]));
      const entityNames = new Map(allEntities.map((e) => [e._id, (e.canonicalName || '').toUpperCase()]));

      rows = rows.filter((t) => {
        const hay = [
          t.originalDescription,
          t.normalizedDescription,
          t.paymentReference,
          t.paymentMethod,
          t.categoryId ? catNames.get(t.categoryId) : '',
          t.entityId ? entityNames.get(t.entityId) : '',
        ]
          .filter(Boolean)
          .join(' ')
          .toUpperCase();
        return hay.includes(qStr);
      });
    }

    if (filters.sortBy === 'AMOUNT_DESC') {
      rows.sort((a, b) => Number(b.amount) - Number(a.amount));
    } else if (filters.sortBy === 'AMOUNT_ASC') {
      rows.sort((a, b) => Number(a.amount) - Number(b.amount));
    } else if (filters.sortBy === 'DATE_ASC') {
      rows.sort((a, b) => new Date(a.transactionDate).getTime() - new Date(b.transactionDate).getTime());
    } else {
      rows.sort((a, b) => new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime());
    }

    return rows;
  }
}

module.exports = { SmartSpendEngine };
