const { randomUUID } = require('node:crypto');
const {
  CanonicalTransaction,
  DecisionEvidence,
  TransactionCategory,
  TransactionClassification,
  TransactionRule,
  User,
} = require('../models');
const { compareMoney, parseMoney } = require('../utils/decimal');
const { ConflictError, ForbiddenError, NotFoundError } = require('../utils/errors');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const { EXCLUDED_FROM_SPEND_EVENTS } = require('./understanding.service');

const PRIORITY_TIER_ORDER = {
  TRANSACTION_SPECIFIC: 1,
  USER_SPECIFIC: 2,
  USER_MERCHANT: 3,
  SYSTEM_MERCHANT: 4,
  SYSTEM_GENERAL: 5,
};

function ruleMatches(rule, txn, counterpartyVpa = null) {
  if (!rule.isActive) return false;
  if (rule.expiresAt && new Date(rule.expiresAt).getTime() <= Date.now()) return false;

  const cond = rule.conditions || {};
  if (cond.canonicalTransactionId && cond.canonicalTransactionId !== txn.id) return false;
  if (cond.entityId && cond.entityId !== txn.entityId) return false;
  if (cond.accountId && cond.accountId !== txn.accountId) return false;
  if (cond.direction && cond.direction !== txn.direction) return false;
  if (cond.paymentMethod && cond.paymentMethod !== txn.paymentMethod) return false;
  if (cond.eventType && cond.eventType !== txn.eventType) return false;
  if (cond.currency && String(cond.currency).toUpperCase() !== String(txn.currency).toUpperCase()) return false;

  if (cond.counterpartyVpa) {
    const vpa = String(counterpartyVpa || '').toUpperCase();
    if (!vpa || !vpa.includes(String(cond.counterpartyVpa).toUpperCase())) return false;
  }

  if (Array.isArray(cond.descriptionIncludes) && cond.descriptionIncludes.length > 0) {
    const haystack = `${txn.originalDescription || ''} ${txn.normalizedDescription || ''}`.toUpperCase();
    const matchedAll = cond.descriptionIncludes.every((kw) => haystack.includes(String(kw).toUpperCase()));
    if (!matchedAll) return false;
  }

  if (cond.descriptionRegex) {
    try {
      const re = new RegExp(cond.descriptionRegex, 'i');
      const haystack = `${txn.originalDescription || ''} ${txn.normalizedDescription || ''}`;
      if (!re.test(haystack)) return false;
    } catch {
      return false;
    }
  }

  if (cond.minAmount !== undefined && cond.minAmount !== null && cond.minAmount !== '') {
    if (compareMoney(txn.amount, cond.minAmount) < 0) return false;
  }
  if (cond.maxAmount !== undefined && cond.maxAmount !== null && cond.maxAmount !== '') {
    if (compareMoney(txn.amount, cond.maxAmount) > 0) return false;
  }

  return true;
}

class CategorizationService {
  constructor(categoryIntelligence) {
    this.categoryIntelligence = categoryIntelligence;
  }

  async categorizeTransaction({
    userId,
    canonicalTransaction,
    counterpartyVpa = null,
    persist = true,
  }) {
    const txn = canonicalTransaction;
    const now = new Date();

    const activeRules = await TransactionRule.find({
      isActive: true,
      $or: [{ userId: null }, { userId }],
    })
      .sort({ priorityTier: 1, priority: 1, createdAt: 1 })
      .lean();

    const matchingRules = activeRules.filter((r) => ruleMatches(r, txn, counterpartyVpa));

    if (matchingRules.length > 0) {
      const topRule = matchingRules[0];
      const sameTierPrio = matchingRules.filter(
        (r) => r.priorityTier === topRule.priorityTier && r.priority === topRule.priority,
      );

      // Conflict detection across rules with identical tier & priority pointing to different outcomes
      const distinctOutcomes = new Set(
        sameTierPrio.map((r) => `${r.targetCategoryId || ''}:${r.targetEventType || ''}`),
      );

      if (distinctOutcomes.size > 1) {
        if (persist && !txn.isUserConfirmed) {
          await CanonicalTransaction.findByIdAndUpdate(txn.id, {
            $set: { status: 'NEEDS_REVIEW', updatedAt: now },
          });
          await DecisionEvidence.create({
            _id: randomUUID(),
            userId,
            canonicalTransactionId: txn.id,
            sourceTransactionId: null,
            stage: 'CATEGORY_CLASSIFICATION',
            decisionMade: 'Rule conflict detected; manual review required',
            status: 'NEEDS_REVIEW',
            evidenceUsed: {
              conflictingRuleIds: sameTierPrio.map((r) => r._id),
              conflictingRuleNames: sameTierPrio.map((r) => r.name),
            },
            matchingRuleId: topRule._id,
            matchingRuleVersionId: topRule.currentVersionId || null,
            entityId: txn.entityId || null,
            classificationResult: { status: 'NEEDS_REVIEW', conflict: true },
            confidenceScore: '0.4500',
            requiresUserConfirmation: true,
            decidedAt: now,
          });
        }
        return {
          status: 'NEEDS_REVIEW',
          eventType: txn.eventType,
          category: null,
          appliedRule: null,
          dynamicPrediction: null,
          requiresUserConfirmation: true,
          conflicts: sameTierPrio.map((r) => ({ ruleId: r._id, ruleName: r.name })),
        };
      }

      const targetCategoryId = topRule.targetCategoryId || txn.categoryId || null;
      const targetEventType = topRule.targetEventType || txn.eventType || 'EXPENSE';
      const targetEntityId = topRule.targetEntityId || txn.entityId || null;
      const categoryDoc = targetCategoryId
        ? await TransactionCategory.findById(targetCategoryId).lean()
        : null;

      if (persist) {
        const updateFields = { updatedAt: now };
        if (!txn.isUserConfirmed) {
          updateFields.categoryId = targetCategoryId;
          updateFields.eventType = targetEventType;
          updateFields.entityId = targetEntityId;
          updateFields.isExcludedFromSpend = EXCLUDED_FROM_SPEND_EVENTS.has(targetEventType);
          updateFields.status = 'MATCHED';
        }

        await CanonicalTransaction.findByIdAndUpdate(txn.id, { $set: updateFields });
        Object.assign(txn, updateFields);

        const existingCount = await TransactionClassification.countDocuments({
          canonicalTransactionId: txn.id,
        });
        await TransactionClassification.updateMany(
          { canonicalTransactionId: txn.id, isCurrent: true },
          { $set: { isCurrent: false } },
        );

        await TransactionClassification.create({
          _id: randomUUID(),
          userId,
          canonicalTransactionId: txn.id,
          eventType: targetEventType,
          categoryId: targetCategoryId,
          entityId: targetEntityId,
          appliedRuleId: topRule._id,
          appliedRuleVersionId: topRule.currentVersionId || null,
          status: 'MATCHED',
          confidenceScore: topRule.userId ? '0.9500' : '0.8800',
          isUserConfirmed: false,
          isCurrent: true,
          version: existingCount + 1,
          reason: `Matched rule "${topRule.name}" (${topRule.scope})`,
          createdAt: now,
        });

        await DecisionEvidence.create({
          _id: randomUUID(),
          userId,
          canonicalTransactionId: txn.id,
          sourceTransactionId: null,
          stage: 'CATEGORY_CLASSIFICATION',
          decisionMade: `Applied rule "${topRule.name}" -> ${categoryDoc ? categoryDoc.name : targetEventType}`,
          status: 'MATCHED',
          evidenceUsed: {
            engine: 'DeterministicRuleEngine',
            ruleId: topRule._id,
            ruleName: topRule.name,
            scope: topRule.scope,
            conditions: topRule.conditions,
          },
          matchingRuleId: topRule._id,
          matchingRuleVersionId: topRule.currentVersionId || null,
          entityId: targetEntityId,
          classificationResult: {
            categoryId: targetCategoryId,
            eventType: targetEventType,
            status: 'MATCHED',
          },
          confidenceScore: topRule.userId ? '0.9500' : '0.8800',
          requiresUserConfirmation: false,
          decidedAt: now,
        });
      }

      return {
        status: 'MATCHED',
        eventType: targetEventType,
        category: toApiDoc(categoryDoc),
        appliedRule: toApiDoc(topRule),
        dynamicPrediction: null,
        requiresUserConfirmation: false,
        conflicts: [],
      };
    }

    // Fallback to Dynamic Category Intelligence when no deterministic rule matched
    const prediction = await this.categoryIntelligence.predictCategory({
      userId,
      canonicalTransaction: txn,
      persistEvidence: persist,
    });

    const isAutoAssigned = prediction.recommendationStatus === 'AUTO_ASSIGN';
    const predictedCategoryId = isAutoAssigned && prediction.selectedCategory
      ? prediction.selectedCategory.id
      : null;

    const categoryDoc = prediction.selectedCategory
      ? await TransactionCategory.findById(prediction.selectedCategory.id).lean()
      : null;

    if (persist) {
      if (!txn.isUserConfirmed) {
        const updateFields = {
          categoryId: predictedCategoryId,
          status: prediction.mappedDecisionStatus,
          updatedAt: now,
        };
        await CanonicalTransaction.findByIdAndUpdate(txn.id, { $set: updateFields });
        Object.assign(txn, updateFields);
      }

      const existingCount = await TransactionClassification.countDocuments({
        canonicalTransactionId: txn.id,
      });
      await TransactionClassification.updateMany(
        { canonicalTransactionId: txn.id, isCurrent: true },
        { $set: { isCurrent: false } },
      );

      await TransactionClassification.create({
        _id: randomUUID(),
        userId,
        canonicalTransactionId: txn.id,
        eventType: txn.eventType || 'EXPENSE',
        categoryId: prediction.selectedCategory ? prediction.selectedCategory.id : null,
        entityId: prediction.recognizedMerchantId || txn.entityId || null,
        appliedRuleId: null,
        appliedRuleVersionId: null,
        status: prediction.mappedDecisionStatus,
        confidenceScore: prediction.calibratedConfidence.score,
        isUserConfirmed: false,
        isCurrent: true,
        version: existingCount + 1,
        reason: prediction.selectedCategory
          ? `Dynamic Intelligence (${prediction.recommendationStatus}): ${prediction.selectedCategory.name}`
          : 'Dynamic Intelligence: Manual review required',
        createdAt: now,
      });
    }

    return {
      status: prediction.mappedDecisionStatus,
      eventType: txn.eventType,
      category: isAutoAssigned ? toApiDoc(categoryDoc) : null,
      appliedRule: null,
      dynamicPrediction: prediction,
      requiresUserConfirmation: prediction.requiresUserConfirmation,
      conflicts: prediction.conflicts || [],
    };
  }

  async getCategoryTree(userId) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);

    const docs = await TransactionCategory.find({
      isActive: true,
      $or: [{ scopeKey: 'GLOBAL', userId: null }, { userId }],
    })
      .sort({ name: 1 })
      .lean();

    const all = toApiDocs(docs);
    const byId = new Map(all.map((c) => [c.id, { ...c, children: [] }]));
    const roots = [];

    for (const node of byId.values()) {
      if (node.parentId && byId.has(node.parentId)) {
        byId.get(node.parentId).children.push(node);
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  async createCustomCategory({ userId, name, slug, parentId = null, applicableEventTypes }) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);

    const cleanName = name.trim();
    const generatedSlug =
      (slug && slug.trim().toLowerCase()) ||
      `custom-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

    const existing = await TransactionCategory.findOne({
      scopeKey: `USER:${userId}`,
      slug: generatedSlug,
    }).lean();
    if (existing) {
      throw new ConflictError(`Category slug "${generatedSlug}" already exists for this user`);
    }

    if (parentId) {
      const parent = await TransactionCategory.findById(parentId).lean();
      if (!parent) throw new NotFoundError('ParentCategory', parentId);
    }

    const now = new Date();
    const created = await TransactionCategory.create({
      _id: randomUUID(),
      userId,
      scopeKey: `USER:${userId}`,
      parentId: parentId || null,
      slug: generatedSlug,
      name: cleanName,
      applicableEventTypes:
        Array.isArray(applicableEventTypes) && applicableEventTypes.length > 0
          ? applicableEventTypes
          : ['EXPENSE'],
      isSystem: false,
      isCustom: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    return toApiDoc(created);
  }

  async updateCustomCategory({ userId, categoryId, name, isActive }) {
    const cat = await TransactionCategory.findById(categoryId);
    if (!cat) throw new NotFoundError('TransactionCategory', categoryId);
    if (cat.isSystem || cat.userId !== userId) {
      throw new ForbiddenError('Cannot modify system or another user’s category');
    }

    if (name !== undefined) cat.name = name.trim();
    if (isActive !== undefined) cat.isActive = isActive;
    cat.updatedAt = new Date();
    await cat.save();
    return toApiDoc(cat);
  }
}

module.exports = {
  CategorizationService,
  PRIORITY_TIER_ORDER,
  ruleMatches,
};
