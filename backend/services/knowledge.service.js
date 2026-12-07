const { randomUUID } = require('node:crypto');
const {
  AuditLog,
  CanonicalTransaction,
  Entity,
  RuleVersion,
  TransactionCategory,
  TransactionClassification,
  TransactionRule,
  User,
  UserFeedback,
} = require('../models');
const { ConflictError, ForbiddenError, NotFoundError, ValidationError } = require('../utils/errors');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const { PRIORITY_TIER_ORDER, ruleMatches } = require('./categorization.service');
const { EXCLUDED_FROM_SPEND_EVENTS } = require('./understanding.service');

class KnowledgeService {
  constructor(categoryIntelligence, collectiveIntelligence) {
    this.categoryIntelligence = categoryIntelligence;
    this.collectiveIntelligence = collectiveIntelligence;
  }

  async requireUser(userId) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);
    return user;
  }

  async createRule({
    userId,
    name,
    scope,
    priority = 100,
    conditions = {},
    targetEntityId = null,
    targetEventType = null,
    targetCategoryId = null,
    expiresAt = null,
    changeNote = 'Initial rule version',
  }) {
    await this.requireUser(userId);
    if (targetCategoryId) {
      const cat = await TransactionCategory.findById(targetCategoryId).lean();
      if (!cat) throw new NotFoundError('TransactionCategory', targetCategoryId);
    }
    if (targetEntityId) {
      const ent = await Entity.findById(targetEntityId).lean();
      if (!ent) throw new NotFoundError('Entity', targetEntityId);
    }

    const priorityTier = PRIORITY_TIER_ORDER[scope] || 2;
    const now = new Date();
    const ruleId = randomUUID();
    const versionId = randomUUID();

    await RuleVersion.create({
      _id: versionId,
      ruleId,
      versionNumber: 1,
      scope,
      priorityTier,
      priority,
      conditions,
      targetEntityId: targetEntityId || null,
      targetEventType: targetEventType || null,
      targetCategoryId: targetCategoryId || null,
      changeNote,
      createdBy: `USER:${userId}`,
      createdAt: now,
    });

    const rule = await TransactionRule.create({
      _id: ruleId,
      userId,
      name: name.trim(),
      scope,
      priorityTier,
      priority,
      conditions,
      targetEntityId: targetEntityId || null,
      targetEventType: targetEventType || null,
      targetCategoryId: targetCategoryId || null,
      isUserConfirmed: true,
      isActive: true,
      currentVersion: 1,
      currentVersionId: versionId,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      createdAt: now,
      updatedAt: now,
    });

    await AuditLog.create({
      _id: randomUUID(),
      userId,
      actor: `USER:${userId}`,
      action: 'RULE_CREATED',
      targetTable: 'transaction_rules',
      targetId: ruleId,
      beforeState: null,
      afterState: { name: rule.name, scope, version: 1 },
      createdAt: now,
    });

    return toApiDoc(rule);
  }

  async updateRule({ userId, ruleId, patch }) {
    const rule = await TransactionRule.findById(ruleId);
    if (!rule) throw new NotFoundError('TransactionRule', ruleId);
    if (rule.userId !== userId) {
      throw new ForbiddenError('Cannot modify system or another user’s rule');
    }

    const now = new Date();
    const nextVersionNumber = (rule.currentVersion || 1) + 1;
    const versionId = randomUUID();

    const nextConditions = patch.conditions !== undefined ? patch.conditions : rule.conditions;
    const nextPriority = patch.priority !== undefined ? patch.priority : rule.priority;
    const nextEntityId = patch.targetEntityId !== undefined ? patch.targetEntityId : rule.targetEntityId;
    const nextEventType = patch.targetEventType !== undefined ? patch.targetEventType : rule.targetEventType;
    const nextCategoryId = patch.targetCategoryId !== undefined ? patch.targetCategoryId : rule.targetCategoryId;

    await RuleVersion.create({
      _id: versionId,
      ruleId: rule._id,
      versionNumber: nextVersionNumber,
      scope: rule.scope,
      priorityTier: rule.priorityTier,
      priority: nextPriority,
      conditions: nextConditions,
      targetEntityId: nextEntityId,
      targetEventType: nextEventType,
      targetCategoryId: nextCategoryId,
      changeNote: patch.changeNote || `Updated to version ${nextVersionNumber}`,
      createdBy: `USER:${userId}`,
      createdAt: now,
    });

    if (patch.name !== undefined) rule.name = patch.name.trim();
    if (patch.isActive !== undefined) rule.isActive = patch.isActive;
    if (patch.expiresAt !== undefined) rule.expiresAt = patch.expiresAt;
    rule.priority = nextPriority;
    rule.conditions = nextConditions;
    rule.targetEntityId = nextEntityId;
    rule.targetEventType = nextEventType;
    rule.targetCategoryId = nextCategoryId;
    rule.currentVersion = nextVersionNumber;
    rule.currentVersionId = versionId;
    rule.updatedAt = now;
    await rule.save();

    return toApiDoc(rule);
  }

  async disableRule(userId, ruleId, reason) {
    const rule = await TransactionRule.findById(ruleId);
    if (!rule) throw new NotFoundError('TransactionRule', ruleId);
    if (rule.userId !== userId) {
      throw new ForbiddenError('Cannot disable system or another user’s rule');
    }

    const now = new Date();
    rule.isActive = false;
    rule.updatedAt = now;
    await rule.save();

    await AuditLog.create({
      _id: randomUUID(),
      userId,
      actor: `USER:${userId}`,
      action: 'RULE_DISABLED',
      targetTable: 'transaction_rules',
      targetId: rule._id,
      beforeState: { isActive: true },
      afterState: { isActive: false, reason: reason || null },
      createdAt: now,
    });

    return toApiDoc(rule);
  }

  async enableRule(userId, ruleId, reason) {
    const rule = await TransactionRule.findById(ruleId);
    if (!rule) throw new NotFoundError('TransactionRule', ruleId);
    if (rule.userId !== userId) {
      throw new ForbiddenError('Cannot enable system or another user’s rule');
    }

    const now = new Date();
    rule.isActive = true;
    rule.updatedAt = now;
    await rule.save();

    await AuditLog.create({
      _id: randomUUID(),
      userId,
      actor: `USER:${userId}`,
      action: 'RULE_ENABLED',
      targetTable: 'transaction_rules',
      targetId: rule._id,
      beforeState: { isActive: false },
      afterState: { isActive: true, reason: reason || null },
      createdAt: now,
    });

    return toApiDoc(rule);
  }

  async listRules(userId, filters = {}) {
    const query = {
      $or: [{ userId: null }, { userId }],
    };
    if (filters.isActive !== undefined) {
      query.isActive = filters.isActive;
    }
    if (filters.scope) {
      query.scope = filters.scope;
    }
    const rules = await TransactionRule.find(query)
      .sort({ priorityTier: 1, priority: 1, createdAt: -1 })
      .lean();
    return toApiDocs(rules);
  }

  async getRuleVersions(userId, ruleId) {
    const rule = await TransactionRule.findById(ruleId).lean();
    if (!rule) throw new NotFoundError('TransactionRule', ruleId);
    if (rule.userId !== null && rule.userId !== userId) {
      throw new ForbiddenError('Rule belongs to another user');
    }
    const versions = await RuleVersion.find({ ruleId })
      .sort({ versionNumber: -1 })
      .lean();
    return toApiDocs(versions);
  }

  async getClassificationHistory(userId, canonicalTransactionId) {
    const txn = await CanonicalTransaction.findById(canonicalTransactionId).lean();
    if (!txn) throw new NotFoundError('CanonicalTransaction', canonicalTransactionId);
    if (txn.userId !== userId) {
      throw new ForbiddenError('Transaction belongs to another user');
    }

    const rows = await TransactionClassification.find({
      userId,
      canonicalTransactionId,
    })
      .sort({ version: 1, createdAt: 1 })
      .lean();
    return toApiDocs(rows);
  }

  async correctClassification({
    userId,
    canonicalTransactionId,
    mode,
    categoryId,
    eventType,
    entityId,
    ruleScope = 'USER_SPECIFIC',
    ruleName,
    ruleConditions,
    notes,
  }) {
    const txnDoc = await CanonicalTransaction.findById(canonicalTransactionId);
    if (!txnDoc) throw new NotFoundError('CanonicalTransaction', canonicalTransactionId);
    if (txnDoc.userId !== userId) {
      throw new ForbiddenError('Transaction belongs to another user');
    }

    if (categoryId) {
      const cat = await TransactionCategory.findById(categoryId).lean();
      if (!cat) throw new NotFoundError('TransactionCategory', categoryId);
    }
    if (entityId) {
      const ent = await Entity.findById(entityId).lean();
      if (!ent) throw new NotFoundError('Entity', entityId);
    }

    const prevState = {
      categoryId: txnDoc.categoryId,
      eventType: txnDoc.eventType,
      entityId: txnDoc.entityId,
      status: txnDoc.status,
    };

    const now = new Date();
    const nextEventType = eventType || txnDoc.eventType || 'EXPENSE';
    const nextCategoryId = categoryId !== undefined ? categoryId : txnDoc.categoryId;
    const nextEntityId = entityId !== undefined ? entityId : txnDoc.entityId;

    txnDoc.categoryId = nextCategoryId;
    txnDoc.eventType = nextEventType;
    txnDoc.entityId = nextEntityId;
    txnDoc.isUserConfirmed = true;
    txnDoc.status = 'VERIFIED';
    txnDoc.isExcludedFromSpend = EXCLUDED_FROM_SPEND_EVENTS.has(nextEventType);
    txnDoc.updatedAt = now;
    await txnDoc.save();

    const txnApi = toApiDoc(txnDoc);
    let createdRule = null;

    if (mode === 'CREATE_REUSABLE_RULE') {
      const defaultConditions =
        ruleConditions && Object.keys(ruleConditions).length > 0
          ? ruleConditions
          : nextEntityId
            ? { entityId: nextEntityId }
            : { descriptionIncludes: [txnDoc.normalizedDescription.slice(0, 40)] };

      createdRule = await this.createRule({
        userId,
        name: ruleName || `User rule: ${txnDoc.normalizedDescription.slice(0, 36)}`,
        scope: ruleScope,
        priority: 50,
        conditions: defaultConditions,
        targetEntityId: nextEntityId,
        targetEventType: nextEventType,
        targetCategoryId: nextCategoryId,
        changeNote: notes || 'Created from transaction correction',
      });
    }

    const existingCount = await TransactionClassification.countDocuments({
      canonicalTransactionId,
    });
    await TransactionClassification.updateMany(
      { canonicalTransactionId, isCurrent: true },
      { $set: { isCurrent: false } },
    );

    const classification = await TransactionClassification.create({
      _id: randomUUID(),
      userId,
      canonicalTransactionId,
      eventType: nextEventType,
      categoryId: nextCategoryId,
      entityId: nextEntityId,
      appliedRuleId: createdRule ? createdRule.id : null,
      appliedRuleVersionId: createdRule ? createdRule.currentVersionId : null,
      status: 'VERIFIED',
      confidenceScore: '1.0000',
      isUserConfirmed: true,
      isCurrent: true,
      version: existingCount + 1,
      reason: notes || `User confirmed (${mode})`,
      createdAt: now,
    });

    await UserFeedback.create({
      _id: randomUUID(),
      userId,
      canonicalTransactionId,
      createdRuleId: createdRule ? createdRule.id : null,
      actionType:
        mode === 'CREATE_REUSABLE_RULE' ? 'CREATE_REUSABLE_RULE' : 'CORRECT_SINGLE_TRANSACTION',
      previousState: prevState,
      newState: {
        categoryId: nextCategoryId,
        eventType: nextEventType,
        entityId: nextEntityId,
        status: 'VERIFIED',
      },
      notes: notes || null,
      createdAt: now,
    });

    await AuditLog.create({
      _id: randomUUID(),
      userId,
      actor: `USER:${userId}`,
      action: 'TRANSACTION_CLASSIFICATION_CORRECTED',
      targetTable: 'canonical_transactions',
      targetId: canonicalTransactionId,
      beforeState: prevState,
      afterState: {
        categoryId: nextCategoryId,
        eventType: nextEventType,
        entityId: nextEntityId,
        ruleId: createdRule ? createdRule.id : null,
      },
      createdAt: now,
    });

    if (nextCategoryId && this.categoryIntelligence) {
      await this.categoryIntelligence.recordCorrectionFeedback({
        userId,
        canonicalTransaction: txnApi,
        confirmedCategoryId: nextCategoryId,
        confirmedEventType: nextEventType,
        confirmedEntityId: nextEntityId,
        timestamp: now,
      });

      if (this.collectiveIntelligence) {
        await this.collectiveIntelligence.recordEligibleContribution({
          userId,
          eventId: `corr:${canonicalTransactionId}:${now.getTime()}`,
          canonicalTransactionId,
          entityId: nextEntityId,
          rawDescription: txnDoc.originalDescription,
          normalizedDescription: txnDoc.normalizedDescription,
          categoryId: nextCategoryId,
          eventType: nextEventType,
          evidenceQuality: '1.0000',
          isExplicitConfirmation: true,
          confirmedAt: now,
        });
      }
    }

    return {
      transaction: txnApi,
      classification: toApiDoc(classification),
      createdRule,
    };
  }

  async bulkCorrectClassification({
    userId,
    transactionIds,
    categoryId,
    entityId,
    eventType,
    notes,
    overrideConfirmed = false,
  }) {
    const uniqueIds = Array.from(new Set(transactionIds));
    if (categoryId) {
      const cat = await TransactionCategory.findById(categoryId).lean();
      if (!cat) throw new NotFoundError('TransactionCategory', categoryId);
    }
    if (entityId) {
      const ent = await Entity.findById(entityId).lean();
      if (!ent) throw new NotFoundError('Entity', entityId);
    }

    const updatedTransactions = [];
    const updatedIds = [];
    const skippedIds = [];
    const skipped = [];
    const now = new Date();

    for (const txnId of uniqueIds) {
      const txnDoc = await CanonicalTransaction.findById(txnId);
      if (!txnDoc) throw new NotFoundError('CanonicalTransaction', txnId);
      if (txnDoc.userId !== userId) {
        throw new ForbiddenError(`Transaction ${txnId} belongs to another user`);
      }

      if (txnDoc.isUserConfirmed && !overrideConfirmed) {
        skippedIds.push(txnId);
        skipped.push({
          transactionId: txnId,
          reason: 'Already user-confirmed; set overrideConfirmed=true to modify.',
        });
        continue;
      }

      const prevState = {
        categoryId: txnDoc.categoryId,
        eventType: txnDoc.eventType,
        entityId: txnDoc.entityId,
        status: txnDoc.status,
      };

      const nextCategoryId = categoryId !== undefined ? categoryId : txnDoc.categoryId;
      const nextEntityId = entityId !== undefined ? entityId : txnDoc.entityId;
      const nextEventType = eventType !== undefined ? eventType : txnDoc.eventType;

      txnDoc.categoryId = nextCategoryId;
      txnDoc.entityId = nextEntityId;
      txnDoc.eventType = nextEventType;
      txnDoc.isExcludedFromSpend = EXCLUDED_FROM_SPEND_EVENTS.has(nextEventType);
      txnDoc.isUserConfirmed = true;
      txnDoc.status = 'VERIFIED';
      txnDoc.updatedAt = now;
      await txnDoc.save();

      const existingCount = await TransactionClassification.countDocuments({
        canonicalTransactionId: txnId,
      });
      await TransactionClassification.updateMany(
        { canonicalTransactionId: txnId, isCurrent: true },
        { $set: { isCurrent: false } },
      );

      await TransactionClassification.create({
        _id: randomUUID(),
        userId,
        canonicalTransactionId: txnId,
        eventType: nextEventType,
        categoryId: nextCategoryId,
        entityId: nextEntityId,
        appliedRuleId: null,
        appliedRuleVersionId: null,
        status: 'VERIFIED',
        confidenceScore: '1.0000',
        isUserConfirmed: true,
        isCurrent: true,
        version: existingCount + 1,
        reason: notes || 'Bulk classification update',
        createdAt: now,
      });

      await UserFeedback.create({
        _id: randomUUID(),
        userId,
        canonicalTransactionId: txnId,
        createdRuleId: null,
        actionType: 'CORRECT_SINGLE_TRANSACTION',
        previousState: prevState,
        newState: {
          categoryId: nextCategoryId,
          eventType: nextEventType,
          entityId: nextEntityId,
          status: 'VERIFIED',
        },
        notes: notes || 'Bulk correction',
        createdAt: now,
      });

      const savedApi = toApiDoc(txnDoc);
      updatedTransactions.push(savedApi);
      updatedIds.push(txnId);

      if (nextCategoryId && this.categoryIntelligence) {
        await this.categoryIntelligence.recordCorrectionFeedback({
          userId,
          canonicalTransaction: savedApi,
          confirmedCategoryId: nextCategoryId,
          confirmedEventType: nextEventType,
          confirmedEntityId: nextEntityId,
          timestamp: now,
        });
      }
    }

    return {
      requestedCount: uniqueIds.length,
      updatedCount: updatedTransactions.length,
      skippedCount: skippedIds.length,
      updatedIds,
      skippedIds,
      skipped,
      updatedTransactions,
    };
  }

  async reclassifyHistorical({ userId, ruleId, includeConfirmed = false }) {
    const rule = await TransactionRule.findById(ruleId).lean();
    if (!rule) throw new NotFoundError('TransactionRule', ruleId);
    if (rule.userId !== null && rule.userId !== userId) {
      throw new ForbiddenError('Rule belongs to another user');
    }
    if (!rule.isActive) {
      throw new ValidationError('Cannot reclassify with a disabled rule');
    }

    const candidates = await CanonicalTransaction.find({ userId }).lean();
    const now = new Date();
    let evaluated = 0;
    let updatedCount = 0;
    let skippedConfirmed = 0;

    for (const doc of candidates) {
      evaluated++;
      const apiTxn = toApiDoc(doc);
      if (!ruleMatches(rule, apiTxn)) continue;

      if (doc.isUserConfirmed && !includeConfirmed) {
        skippedConfirmed++;
        continue;
      }

      const nextCategoryId = rule.targetCategoryId !== undefined && rule.targetCategoryId !== null
        ? rule.targetCategoryId
        : doc.categoryId;
      const nextEventType = rule.targetEventType || doc.eventType;
      const nextEntityId = rule.targetEntityId !== undefined && rule.targetEntityId !== null
        ? rule.targetEntityId
        : doc.entityId;

      await CanonicalTransaction.findByIdAndUpdate(doc._id, {
        $set: {
          categoryId: nextCategoryId,
          eventType: nextEventType,
          entityId: nextEntityId,
          isExcludedFromSpend: EXCLUDED_FROM_SPEND_EVENTS.has(nextEventType),
          status: 'MATCHED',
          updatedAt: now,
        },
      });

      const existingCount = await TransactionClassification.countDocuments({
        canonicalTransactionId: doc._id,
      });
      await TransactionClassification.updateMany(
        { canonicalTransactionId: doc._id, isCurrent: true },
        { $set: { isCurrent: false } },
      );

      await TransactionClassification.create({
        _id: randomUUID(),
        userId,
        canonicalTransactionId: doc._id,
        eventType: nextEventType,
        categoryId: nextCategoryId,
        entityId: nextEntityId,
        appliedRuleId: rule._id,
        appliedRuleVersionId: rule.currentVersionId || null,
        status: 'MATCHED',
        confidenceScore: '0.9300',
        isUserConfirmed: false,
        isCurrent: true,
        version: existingCount + 1,
        reason: `Historical reclassification by rule "${rule.name}"`,
        createdAt: now,
      });

      updatedCount++;
    }

    return {
      ruleId: rule._id,
      ruleVersion: rule.currentVersion,
      evaluated,
      updated: updatedCount,
      updatedCount,
      skippedConfirmed,
    };
  }

  async submitFeedback({ userId, canonicalTransactionId = null, actionType, previousState, newState, notes = null }) {
    await this.requireUser(userId);
    const fb = await UserFeedback.create({
      _id: randomUUID(),
      userId,
      canonicalTransactionId,
      createdRuleId: null,
      actionType,
      previousState: previousState || {},
      newState: newState || {},
      notes,
      createdAt: new Date(),
    });
    return toApiDoc(fb);
  }

  async listFeedback(userId) {
    const rows = await UserFeedback.find({ userId }).sort({ createdAt: -1 }).lean();
    return toApiDocs(rows);
  }
}

module.exports = { KnowledgeService };
