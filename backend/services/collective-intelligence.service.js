const { randomUUID } = require('node:crypto');
const {
  AuditLog,
  CollectiveContribution,
  CollectiveGraphEdge,
  CollectiveGraphNode,
  CollectiveGraphVersion,
  Entity,
  TransactionCategory,
  User,
  UserPreference,
} = require('../models');
const { gteMoney, parseMoney } = require('../utils/decimal');
const { ForbiddenError, NotFoundError } = require('../utils/errors');
const { toApiDoc } = require('../utils/mongo-helpers');
const {
  computeContributionDedupKey,
  deriveContributionScopeAndContext,
  derivePseudonymousContributorKey,
} = require('./collective-privacy');

const COLLECTIVE_CONSENT_PREFERENCE_KEY = 'collectiveIntelligenceConsent';
const HARD_MIN_DISTINCT_CONTRIBUTORS = 5;

const DEFAULT_COLLECTIVE_CONFIG = {
  minEvidenceQuality: '0.5000',
  maxContributionsPerUser: 200,
  maxContributionsPerUserPerScopeKey: 3,
  minDistinctContributorsToPublish: 5,
  contributorKeyVersion: 1,
};

function toSupportBand(distinctContributors) {
  if (distinctContributors >= 25) return '25+';
  if (distinctContributors >= 10) return '10-24';
  return '5-9';
}

class CollectiveIntelligenceService {
  constructor(config = DEFAULT_COLLECTIVE_CONFIG) {
    this.config = { ...DEFAULT_COLLECTIVE_CONFIG, ...config };
  }

  async requireUser(userId) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);
    return user;
  }

  async getConsent(userId) {
    await this.requireUser(userId);
    const pref = await UserPreference.findOne({
      userId,
      preferenceKey: COLLECTIVE_CONSENT_PREFERENCE_KEY,
    }).lean();

    if (!pref) {
      return {
        optedIn: false,
        consentVersion: 0,
        updatedAt: new Date(0).toISOString(),
        withdrawnAt: null,
        reason: null,
      };
    }

    const val = pref.preferenceValue || {};
    return {
      optedIn: Boolean(val.optedIn),
      consentVersion: typeof val.consentVersion === 'number' ? val.consentVersion : 1,
      updatedAt:
        typeof val.updatedAt === 'string'
          ? val.updatedAt
          : (pref.updatedAt ? new Date(pref.updatedAt).toISOString() : new Date().toISOString()),
      withdrawnAt: typeof val.withdrawnAt === 'string' ? val.withdrawnAt : null,
      reason: typeof val.reason === 'string' ? val.reason : null,
    };
  }

  async setConsent({ userId, optedIn, reason }) {
    await this.requireUser(userId);
    const contributorKey = derivePseudonymousContributorKey(userId, this.config.contributorKeyVersion);

    const now = new Date();
    const current = await this.getConsent(userId);
    const nextVersion = current.consentVersion + 1;

    const nextConsent = {
      optedIn,
      consentVersion: nextVersion,
      updatedAt: now.toISOString(),
      withdrawnAt: optedIn ? null : now.toISOString(),
      reason: reason && reason.trim() ? reason.trim() : null,
    };

    await UserPreference.findOneAndUpdate(
      { userId, preferenceKey: COLLECTIVE_CONSENT_PREFERENCE_KEY },
      {
        $set: {
          preferenceValue: nextConsent,
          updatedAt: now,
        },
        $setOnInsert: {
          _id: randomUUID(),
          createdAt: now,
        },
      },
      { upsert: true, new: true },
    );

    let withdrawnContributionsCount = 0;
    if (!optedIn) {
      const result = await CollectiveContribution.updateMany(
        {
          contributorKey,
          eligibilityStatus: { $in: ['ELIGIBLE', 'INELIGIBLE'] },
        },
        {
          $set: {
            eligibilityStatus: 'WITHDRAWN',
            withdrawnAt: now,
            withdrawalReason: reason && reason.trim() ? reason.trim() : 'User withdrew collective intelligence consent',
            eligibilityReason: 'Withdrawn by contributor consent opt-out',
          },
        },
      );
      withdrawnContributionsCount = result.modifiedCount || 0;
    }

    return {
      consent: nextConsent,
      withdrawnContributionsCount,
    };
  }

  async recordEligibleContribution(input) {
    await this.requireUser(input.userId);

    const byEvent = await CollectiveContribution.findOne({ eventId: input.eventId }).lean();
    if (byEvent) {
      return {
        recorded: false,
        deduplicated: true,
        supersededPreviousCount: 0,
        contribution: toApiDoc(byEvent),
        reason: 'Duplicate contribution eventId ignored idempotently',
      };
    }

    const consent = await this.getConsent(input.userId);
    if (!consent.optedIn) {
      return {
        recorded: false,
        deduplicated: false,
        supersededPreviousCount: 0,
        contribution: null,
        reason: 'User has not enabled collective intelligence consent',
      };
    }

    if (!input.isExplicitConfirmation) {
      return {
        recorded: false,
        deduplicated: false,
        supersededPreviousCount: 0,
        contribution: null,
        reason: 'Automatic predictions without explicit confirmation are ineligible',
      };
    }

    const globalCat = await TransactionCategory.findById(input.categoryId).lean();
    if (!globalCat || !globalCat.isActive || globalCat.isCustom || globalCat.userId !== null || globalCat.scopeKey !== 'GLOBAL') {
      return {
        recorded: false,
        deduplicated: false,
        supersededPreviousCount: 0,
        contribution: null,
        reason: 'Category is custom, inactive, or outside global taxonomy',
      };
    }

    const qualityDec = parseMoney(input.evidenceQuality, 'evidenceQuality');
    if (qualityDec.lt(0) || qualityDec.gt(1)) {
      return {
        recorded: false,
        deduplicated: false,
        supersededPreviousCount: 0,
        contribution: null,
        reason: 'Evidence quality must lie in [0, 1]',
      };
    }
    if (!gteMoney(qualityDec, this.config.minEvidenceQuality)) {
      return {
        recorded: false,
        deduplicated: false,
        supersededPreviousCount: 0,
        contribution: null,
        reason: `Evidence quality ${qualityDec.toFixed(4)} below minimum threshold ${this.config.minEvidenceQuality}`,
      };
    }

    let globalEntity = null;
    if (input.entityId) {
      const ent = await Entity.findById(input.entityId).lean();
      if (ent && ent.isActive && ent.userId === null && ent.scopeKey === 'GLOBAL') {
        globalEntity = ent;
      }
    }

    const normalizedMerchantKey =
      (input.normalizedMerchantKey && input.normalizedMerchantKey.trim().toUpperCase()) ||
      (globalEntity ? globalEntity.normalizedName : null);

    const { scope, contextKey } = deriveContributionScopeAndContext({
      normalizedMerchantKey,
      rawDescription: input.rawDescription,
      normalizedDescription: input.normalizedDescription,
      productSlug: input.productSlug || null,
      requestedScope: input.requestedScope,
    });

    const contributorKey = derivePseudonymousContributorKey(input.userId, this.config.contributorKeyVersion);
    const dedupKey = computeContributionDedupKey({
      contributorKey,
      canonicalTransactionId: input.canonicalTransactionId,
      categoryId: globalCat._id,
      contributionScope: scope,
      contextKey,
    });

    const byDedup = await CollectiveContribution.findOne({
      dedupKey,
      eligibilityStatus: 'ELIGIBLE',
    }).lean();
    if (byDedup) {
      return {
        recorded: false,
        deduplicated: true,
        supersededPreviousCount: 0,
        contribution: toApiDoc(byDedup),
        reason: 'Duplicate active contribution pattern for same transaction and category ignored idempotently',
      };
    }

    const priorLogs = await AuditLog.find({
      userId: input.userId,
      action: 'COLLECTIVE_CONTRIBUTION_RECORDED',
      targetId: input.canonicalTransactionId,
    }).lean();

    const priorContribIds = Array.from(
      new Set(
        priorLogs
          .map((l) => (l.afterState && typeof l.afterState.contributionId === 'string' ? l.afterState.contributionId : null))
          .filter(Boolean),
      ),
    );

    const priorEligibleForTxn =
      priorContribIds.length > 0
        ? await CollectiveContribution.find({
            _id: { $in: priorContribIds },
            contributorKey,
            eligibilityStatus: 'ELIGIBLE',
          }).lean()
        : [];

    const [netAllForUser, netScopeForUser] = await Promise.all([
      CollectiveContribution.countDocuments({ contributorKey, eligibilityStatus: 'ELIGIBLE' }),
      CollectiveContribution.countDocuments({ contributorKey, eligibilityStatus: 'ELIGIBLE', contextKey }),
    ]);

    if (priorEligibleForTxn.length === 0 && netAllForUser >= this.config.maxContributionsPerUser) {
      return {
        recorded: false,
        deduplicated: false,
        supersededPreviousCount: 0,
        contribution: null,
        reason: `Per-user total contribution cap (${this.config.maxContributionsPerUser}) reached`,
      };
    }

    const supersedesSameContext = priorEligibleForTxn.some((p) => p.contextKey === contextKey);
    if (!supersedesSameContext && netScopeForUser >= this.config.maxContributionsPerUserPerScopeKey) {
      return {
        recorded: false,
        deduplicated: false,
        supersededPreviousCount: 0,
        contribution: null,
        reason: `Per-user contribution cap (${this.config.maxContributionsPerUserPerScopeKey}) reached for context "${contextKey}"`,
      };
    }

    const now = new Date();
    const contribId = randomUUID();
    const contribution = await CollectiveContribution.create({
      _id: contribId,
      eventId: input.eventId,
      contributorKey,
      contributorKeyVersion: this.config.contributorKeyVersion,
      entityId: globalEntity ? globalEntity._id : null,
      normalizedMerchantKey,
      contextKey,
      productSlug: input.productSlug || null,
      categoryId: globalCat._id,
      eventType: input.eventType,
      evidenceQuality: qualityDec.toFixed(4),
      contributionScope: scope,
      isExplicitConfirmation: true,
      confirmedAt: input.confirmedAt || now,
      eligibilityStatus: 'ELIGIBLE',
      eligibilityReason: 'Explicitly confirmed global-taxonomy contribution with active user consent',
      dedupKey,
      supersededById: null,
      withdrawnAt: null,
      withdrawalReason: null,
      createdAt: now,
    });

    let supersededPreviousCount = 0;
    if (priorEligibleForTxn.length > 0) {
      const priorIds = priorEligibleForTxn.map((p) => p._id);
      const res = await CollectiveContribution.updateMany(
        { _id: { $in: priorIds } },
        {
          $set: {
            eligibilityStatus: 'SUPERSEDED',
            supersededById: contribId,
            eligibilityReason: `Superseded by contribution ${contribId}`,
          },
        },
      );
      supersededPreviousCount = res.modifiedCount || priorIds.length;
    }

    await AuditLog.create({
      _id: randomUUID(),
      userId: input.userId,
      actor: input.userId,
      action: 'COLLECTIVE_CONTRIBUTION_RECORDED',
      targetTable: 'canonical_transactions',
      targetId: input.canonicalTransactionId,
      beforeState:
        priorEligibleForTxn.length > 0 ? { supersededIds: priorEligibleForTxn.map((p) => p._id) } : null,
      afterState: {
        contributionId: contribId,
        categoryId: globalCat._id,
        scope,
        contextKey,
      },
      createdAt: now,
    });

    return {
      recorded: true,
      deduplicated: false,
      supersededPreviousCount,
      contribution: toApiDoc(contribution),
      reason: 'Recorded eligible collective contribution',
    };
  }

  async getUserContributionSummary(userId) {
    const consent = await this.getConsent(userId);
    const contributorKey = derivePseudonymousContributorKey(userId, this.config.contributorKeyVersion);
    const rows = await CollectiveContribution.find({ contributorKey }).select('eligibilityStatus').lean();

    const counts = { eligible: 0, withdrawn: 0, superseded: 0, ineligible: 0 };
    for (const c of rows) {
      if (c.eligibilityStatus === 'ELIGIBLE') counts.eligible++;
      else if (c.eligibilityStatus === 'WITHDRAWN') counts.withdrawn++;
      else if (c.eligibilityStatus === 'SUPERSEDED') counts.superseded++;
      else counts.ineligible++;
    }
    return { consent, counts };
  }

  async listPublicGraphVersions() {
    const versions = await CollectiveGraphVersion.find({ status: { $ne: 'DRAFT_CANDIDATE' } })
      .sort({ versionNumber: -1 })
      .lean();

    const results = [];
    for (const v of versions) {
      const qualifyingEdges = await CollectiveGraphEdge.find({
        versionId: v._id,
        isActive: true,
        distinctContributorCount: { $gte: HARD_MIN_DISTINCT_CONTRIBUTORS },
      }).lean();

      const referencedNodeIds = new Set();
      for (const e of qualifyingEdges) {
        referencedNodeIds.add(e.sourceNodeId);
        referencedNodeIds.add(e.targetNodeId);
      }

      results.push({
        id: v._id,
        versionNumber: v.versionNumber,
        status: v.status,
        publishedAt: v.publishedAt ? new Date(v.publishedAt).toISOString() : null,
        qualifyingNodeCount: referencedNodeIds.size,
        qualifyingEdgeCount: qualifyingEdges.length,
      });
    }
    return results;
  }

  async getPublicGraphVersionDetails(versionId) {
    const version = await CollectiveGraphVersion.findById(versionId).lean();
    if (!version) throw new NotFoundError('CollectiveGraphVersion', versionId);
    if (version.status === 'DRAFT_CANDIDATE') {
      throw new ForbiddenError('Unpublished draft collective graphs are restricted to internal operators');
    }

    const qualifyingEdges = await CollectiveGraphEdge.find({
      versionId,
      isActive: true,
      distinctContributorCount: { $gte: HARD_MIN_DISTINCT_CONTRIBUTORS },
    }).lean();

    const referencedNodeIds = Array.from(
      new Set(qualifyingEdges.flatMap((e) => [e.sourceNodeId, e.targetNodeId])),
    );

    const qualifyingNodes =
      referencedNodeIds.length > 0
        ? await CollectiveGraphNode.find({
            versionId,
            isActive: true,
            _id: { $in: referencedNodeIds },
          }).lean()
        : [];

    return {
      version: {
        id: version._id,
        versionNumber: version.versionNumber,
        status: version.status,
        publishedAt: version.publishedAt ? new Date(version.publishedAt).toISOString() : null,
        qualifyingNodeCount: qualifyingNodes.length,
        qualifyingEdgeCount: qualifyingEdges.length,
      },
      nodes: qualifyingNodes.map((n) => ({
        id: n._id,
        nodeType: n.nodeType,
        nodeKey: n.nodeKey,
        label: n.label,
        categoryId: n.categoryId,
        productId: n.productId,
      })),
      edges: qualifyingEdges.map((e) => ({
        id: e._id,
        edgeType: e.edgeType,
        sourceNodeId: e.sourceNodeId,
        targetNodeId: e.targetNodeId,
        categoryShare: e.categoryShare,
        evidenceQuality: e.evidenceQuality,
        contributorSupportBand: toSupportBand(e.distinctContributorCount),
        meetsMinimumContributors: true,
      })),
    };
  }

  async getPublicActiveGraph() {
    const active = await CollectiveGraphVersion.findOne({ status: 'ACTIVE' })
      .sort({ versionNumber: -1 })
      .lean();
    if (!active) return null;
    return this.getPublicGraphVersionDetails(active._id);
  }
}

module.exports = {
  CollectiveIntelligenceService,
  COLLECTIVE_CONSENT_PREFERENCE_KEY,
  DEFAULT_COLLECTIVE_CONFIG,
  HARD_MIN_DISTINCT_CONTRIBUTORS,
};
