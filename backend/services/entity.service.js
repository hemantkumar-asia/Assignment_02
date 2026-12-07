const { randomUUID } = require('node:crypto');
const {
  Entity,
  EntityAlias,
  EntityRelationship,
  CanonicalTransaction,
  DecisionEvidence,
  UserFeedback,
  AuditLog,
  User,
} = require('../models');
const { ConflictError, ForbiddenError, NotFoundError, ValidationError } = require('../utils/errors');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const {
  DEFAULT_FUZZY_THRESHOLDS,
  TokenSetLevenshteinMatcher,
  normalizeEntityText,
} = require('./fuzzy-matcher');

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const fuzzyMatcher = new TokenSetLevenshteinMatcher();

async function requireActiveUser(userId) {
  const user = await User.findById(userId).lean();
  if (!user) throw new NotFoundError('User', userId);
  return toApiDoc(user);
}

async function recognizeForTransaction(params) {
  await requireActiveUser(params.userId);
  const aliasesRaw = await EntityAlias.find({
    isActive: true,
    userId: { $in: [null, params.userId] },
  }).lean();
  const aliases = toApiDocs(aliasesRaw);

  const entityIds = Array.from(new Set(aliases.map((a) => a.entityId)));
  const entitiesList = await Entity.find({ _id: { $in: entityIds } }).lean();
  const entityMap = new Map(toApiDocs(entitiesList).map((e) => [e.id, e]));
  const aliasById = new Map(aliases.map((a) => [a.id, a]));
  const now = new Date();

  const recordEvidence = async (result) => {
    if (params.persistEvidence !== false) {
      await DecisionEvidence.create({
        _id: randomUUID(),
        userId: params.userId,
        canonicalTransactionId: params.canonicalTransactionId ?? null,
        sourceTransactionId: null,
        stage: 'ENTITY_RECOGNITION',
        decisionMade: result.entity
          ? `Recognized entity ${result.entity.canonicalName} via ${result.matchMethod}`
          : 'Entity unknown',
        status: result.status,
        evidenceUsed: result.evidence,
        matchingRuleId: null,
        matchingRuleVersionId: null,
        entityId: result.entity?.id ?? null,
        classificationResult: result.entity
          ? { entityId: result.entity.id, entityType: result.entity.entityType }
          : null,
        confidenceScore: result.confidenceScore,
        requiresUserConfirmation: result.requiresUserConfirmation,
        decidedAt: now,
      });
    }
    return result;
  };

  // 1. Exact VPA match (user-specific VPA takes precedence)
  if (params.counterpartyVpa) {
    const vpaNorm = params.counterpartyVpa.trim().toLowerCase();
    const vpaAliases = aliases
      .filter((a) => a.matchType === 'VPA' && a.normalizedAlias.toLowerCase() === vpaNorm)
      .sort((a, b) => (a.userId ? -1 : 1) - (b.userId ? -1 : 1));
    const hit = vpaAliases[0];
    if (hit) {
      const entity = entityMap.get(hit.entityId) ?? null;
      if (entity) {
        return recordEvidence({
          entity,
          matchedAlias: hit,
          matchMethod: 'VPA_EXACT',
          status: hit.isUserConfirmed ? 'VERIFIED' : 'MATCHED',
          confidenceScore: '0.9900',
          requiresUserConfirmation: false,
          fuzzyCandidates: [],
          evidence: {
            method: 'VPA_EXACT',
            vpa: vpaNorm,
            aliasId: hit.id,
            userScoped: hit.userId !== null,
          },
        });
      }
    }
  }

  const candidateInputs = [];
  if (params.counterpartyRaw?.trim()) {
    candidateInputs.push(params.counterpartyRaw.trim());
  }
  if (
    params.rawDescription.trim() &&
    !candidateInputs.some((c) => c.toUpperCase() === params.rawDescription.trim().toUpperCase())
  ) {
    candidateInputs.push(params.rawDescription.trim());
  }
  if (candidateInputs.length === 0) candidateInputs.push('');

  const primaryCandidate = candidateInputs[0];
  const primaryCleanedCandidate = normalizeEntityText(primaryCandidate);

  // 2. Exact alias match
  for (const candidateText of candidateInputs) {
    const upperCandidate = candidateText.toUpperCase();
    const cleanedCandidate = normalizeEntityText(candidateText);
    const exactHits = aliases
      .filter(
        (a) =>
          a.matchType === 'EXACT' &&
          (a.normalizedAlias.toUpperCase() === upperCandidate ||
            a.normalizedAlias.toUpperCase() === cleanedCandidate),
      )
      .sort((a, b) => (a.userId ? -1 : 1) - (b.userId ? -1 : 1));
    if (exactHits[0]) {
      const entity = entityMap.get(exactHits[0].entityId) ?? null;
      if (entity) {
        return recordEvidence({
          entity,
          matchedAlias: exactHits[0],
          matchMethod: 'EXACT_ALIAS',
          status: exactHits[0].isUserConfirmed ? 'VERIFIED' : 'MATCHED',
          confidenceScore: '0.9800',
          requiresUserConfirmation: false,
          fuzzyCandidates: [],
          evidence: {
            method: 'EXACT_ALIAS',
            alias: exactHits[0].aliasRaw,
            aliasId: exactHits[0].id,
            userScoped: exactHits[0].userId !== null,
          },
        });
      }
    }
  }

  // 3. Normalized alias match
  const normalizedAliases = aliases
    .filter((a) => a.matchType === 'NORMALIZED' || a.matchType === 'EXACT')
    .sort((a, b) => {
      const userOrder = (a.userId ? -1 : 1) - (b.userId ? -1 : 1);
      if (userOrder !== 0) return userOrder;
      return b.normalizedAlias.length - a.normalizedAlias.length;
    });

  for (const candidateText of candidateInputs) {
    const cleanedCandidate = normalizeEntityText(candidateText);
    for (const alias of normalizedAliases) {
      const normAlias = normalizeEntityText(alias.normalizedAlias);
      if (!normAlias || normAlias.length < 3) continue;
      const exactNormMatch = cleanedCandidate === normAlias;
      const boundedContains = new RegExp(`(?:^|\\s)${escapeRegExp(normAlias)}(?:\\s|$)`).test(
        cleanedCandidate,
      );
      if (exactNormMatch || boundedContains) {
        const entity = entityMap.get(alias.entityId) ?? null;
        if (entity) {
          return recordEvidence({
            entity,
            matchedAlias: alias,
            matchMethod: 'NORMALIZED_ALIAS',
            status: exactNormMatch && alias.isUserConfirmed ? 'VERIFIED' : 'MATCHED',
            confidenceScore: exactNormMatch ? '0.9500' : '0.9000',
            requiresUserConfirmation: false,
            fuzzyCandidates: [],
            evidence: {
              method: 'NORMALIZED_ALIAS',
              cleanedInput: cleanedCandidate,
              matchedAlias: normAlias,
              aliasId: alias.id,
              exactNormMatch,
            },
          });
        }
      }
    }
  }

  // 4. Pattern alias match
  for (const alias of aliases
    .filter((a) => a.matchType === 'PATTERN')
    .sort((a, b) => (a.userId ? -1 : 1) - (b.userId ? -1 : 1))) {
    try {
      const re = new RegExp(alias.aliasRaw, 'i');
      const hitText =
        candidateInputs.some((c) => re.test(c) || re.test(normalizeEntityText(c))) ||
        re.test(params.rawDescription) ||
        (params.counterpartyVpa ? re.test(params.counterpartyVpa) : false);
      if (hitText) {
        const entity = entityMap.get(alias.entityId) ?? null;
        if (entity) {
          return recordEvidence({
            entity,
            matchedAlias: alias,
            matchMethod: 'PATTERN_ALIAS',
            status: 'MATCHED',
            confidenceScore: '0.8800',
            requiresUserConfirmation: false,
            fuzzyCandidates: [],
            evidence: {
              method: 'PATTERN_ALIAS',
              pattern: alias.aliasRaw,
              aliasId: alias.id,
            },
          });
        }
      }
    } catch {
      // ignore invalid regex
    }
  }

  // 5. Fuzzy matching (SUGGESTED / NEEDS_REVIEW only, never auto-verifies)
  const fuzzyCandidates = aliases
    .filter((a) => a.matchType !== 'PATTERN' && a.matchType !== 'VPA')
    .map((a) => ({
      id: a.id,
      entityId: a.entityId,
      text: a.aliasRaw,
      normalizedText: normalizeEntityText(a.normalizedAlias),
    }));

  const thresholds = { ...DEFAULT_FUZZY_THRESHOLDS, ...(params.thresholds || {}) };
  const fuzzyOutcome = fuzzyMatcher.matchBest(primaryCleanedCandidate, fuzzyCandidates, thresholds);

  if (fuzzyOutcome.matched && fuzzyOutcome.bestMatch) {
    const entity = entityMap.get(fuzzyOutcome.bestMatch.entityId) ?? null;
    if (entity) {
      const fuzzyStatus = fuzzyOutcome.status === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : 'SUGGESTED';
      return recordEvidence({
        entity,
        matchedAlias: aliasById.get(fuzzyOutcome.bestMatch.candidateId) ?? null,
        matchMethod: 'FUZZY',
        status: fuzzyStatus,
        confidenceScore: fuzzyOutcome.bestMatch.score.toFixed(4),
        requiresUserConfirmation: true,
        fuzzyCandidates:
          fuzzyOutcome.ambiguousCandidates.length > 0
            ? fuzzyOutcome.ambiguousCandidates.map((c) => ({
                entityId: c.entityId,
                candidateText: c.candidateText,
                score: c.score,
              }))
            : [
                {
                  entityId: fuzzyOutcome.bestMatch.entityId,
                  candidateText: fuzzyOutcome.bestMatch.candidateText,
                  score: fuzzyOutcome.bestMatch.score,
                },
              ],
        evidence: {
          method: 'FUZZY',
          ...fuzzyOutcome.evidence,
          matchedTokens: fuzzyOutcome.bestMatch.matchedTokens,
          note: 'Fuzzy similarity is never proof of identity; user confirmation required',
        },
      });
    }
  }

  return recordEvidence({
    entity: null,
    matchedAlias: null,
    matchMethod: 'NONE',
    status: 'UNKNOWN',
    confidenceScore: '0.0000',
    requiresUserConfirmation: true,
    fuzzyCandidates: [],
    evidence: {
      method: 'NONE',
      cleanedInput: primaryCleanedCandidate,
      reason: 'No exact, normalized, VPA, or above-threshold fuzzy entity match found',
    },
  });
}

async function createEntity(input) {
  if (input.userId) await requireActiveUser(input.userId);
  const normalizedName = input.canonicalName.trim().toUpperCase();
  if (!normalizedName) throw new ValidationError('Entity canonicalName is required');

  const scopeKey = input.userId ?? 'GLOBAL';
  const existing = await Entity.findOne({
    scopeKey,
    entityType: input.entityType,
    normalizedName,
  }).lean();
  if (existing) {
    throw new ConflictError(`Entity '${input.canonicalName}' already exists in scope`);
  }

  const doc = await Entity.create({
    _id: randomUUID(),
    userId: input.userId,
    scopeKey,
    entityType: input.entityType,
    canonicalName: input.canonicalName.trim(),
    normalizedName,
    defaultEventType: input.entityType === 'MERCHANT' ? 'EXPENSE' : null,
    isSystem: input.userId === null,
    isVerified: input.isVerified ?? input.userId !== null,
    metadata: null,
  });
  return toApiDoc(doc);
}

async function listEntities(userId, filters = {}) {
  await requireActiveUser(userId);
  const queryFilter = {
    userId: { $in: [null, userId] },
    ...(filters.entityType ? { entityType: filters.entityType } : {}),
  };
  const entities = toApiDocs(await Entity.find(queryFilter).lean());
  const q = filters.query?.trim().toUpperCase();
  if (!q) return entities;

  const matchingAliases = await EntityAlias.find({
    userId: { $in: [null, userId] },
    normalizedAlias: { $regex: escapeRegExp(q), $options: 'i' },
  }).lean();
  const matchedAliasEntityIds = new Set(matchingAliases.map((a) => a.entityId));

  return entities.filter(
    (e) => e.normalizedName.includes(q) || matchedAliasEntityIds.has(e.id),
  );
}

async function getEntityById(userId, entityId) {
  await requireActiveUser(userId);
  const ent = await Entity.findById(entityId).lean();
  if (!ent) throw new NotFoundError('Entity', entityId);
  if (ent.userId !== null && ent.userId !== userId) {
    throw new ForbiddenError('Entity belongs to another user');
  }
  return toApiDoc(ent);
}

async function listAliases(userId, entityId) {
  await getEntityById(userId, entityId);
  const rows = await EntityAlias.find({
    entityId,
    userId: { $in: [null, userId] },
  }).lean();
  return toApiDocs(rows);
}

async function addAlias(input) {
  await getEntityById(input.userId, input.entityId);
  const trimmed = input.aliasRaw.trim();
  if (!trimmed) throw new ValidationError('aliasRaw is required');

  const normalizedAlias =
    input.matchType === 'VPA' ? trimmed.toLowerCase() : normalizeEntityText(trimmed);
  const scopeKey = input.userId;

  const existing = await EntityAlias.findOne({
    scopeKey,
    normalizedAlias,
    matchType: input.matchType,
  }).lean();
  if (existing) {
    throw new ConflictError(`Alias '${trimmed}' already exists for this user`);
  }

  const doc = await EntityAlias.create({
    _id: randomUUID(),
    userId: input.userId,
    scopeKey,
    entityId: input.entityId,
    aliasRaw: trimmed,
    normalizedAlias,
    matchType: input.matchType,
    isUserConfirmed: input.isUserConfirmed ?? true,
    isActive: true,
    confidenceScore: '1.0000',
  });
  return toApiDoc(doc);
}

async function deleteAlias(userId, entityId, aliasId) {
  await getEntityById(userId, entityId);
  const alias = await EntityAlias.findById(aliasId).lean();
  if (!alias || alias.entityId !== entityId) {
    throw new NotFoundError('EntityAlias', aliasId);
  }
  if (alias.userId !== userId) {
    throw new ForbiddenError('Cannot delete global or another user entity alias');
  }
  await EntityAlias.deleteOne({ _id: aliasId });
}

async function confirmTransactionEntity(params) {
  const txn = await CanonicalTransaction.findById(params.canonicalTransactionId);
  if (!txn) throw new NotFoundError('CanonicalTransaction', params.canonicalTransactionId);
  if (txn.userId !== params.userId) {
    throw new ForbiddenError('Transaction belongs to another user');
  }
  const entity = await getEntityById(params.userId, params.entityId);
  const prevEntityId = txn.entityId;
  const now = new Date();

  txn.entityId = entity.id;
  await txn.save();

  if (params.createAlias) {
    const normalized = normalizeEntityText(txn.originalDescription);
    if (normalized.length >= 3) {
      const exists = await EntityAlias.findOne({
        scopeKey: params.userId,
        normalizedAlias: normalized,
      }).lean();
      if (!exists) {
        await addAlias({
          userId: params.userId,
          entityId: entity.id,
          aliasRaw: txn.originalDescription,
          matchType: 'NORMALIZED',
          isUserConfirmed: true,
        });
      }
    }
  }

  await UserFeedback.create({
    _id: randomUUID(),
    userId: params.userId,
    canonicalTransactionId: txn._id,
    createdRuleId: null,
    actionType: 'CONFIRM_ENTITY_MATCH',
    previousState: { entityId: prevEntityId },
    newState: { entityId: entity.id },
    notes: null,
    createdAt: now,
  });

  await AuditLog.create({
    _id: randomUUID(),
    userId: params.userId,
    actor: params.userId,
    action: 'CONFIRM_ENTITY_MATCH',
    targetTable: 'canonical_transactions',
    targetId: txn._id,
    beforeState: { primaryEntityId: prevEntityId },
    afterState: { primaryEntityId: entity.id },
    createdAt: now,
  });

  return toApiDoc(txn);
}

async function rejectTransactionEntity(params) {
  const txn = await CanonicalTransaction.findById(params.canonicalTransactionId);
  if (!txn) throw new NotFoundError('CanonicalTransaction', params.canonicalTransactionId);
  if (txn.userId !== params.userId) {
    throw new ForbiddenError('Transaction belongs to another user');
  }
  const prevEntityId = txn.entityId;
  let newEntityId = null;
  if (params.replacementEntityId) {
    newEntityId = (await getEntityById(params.userId, params.replacementEntityId)).id;
  }
  txn.entityId = newEntityId;
  await txn.save();

  await UserFeedback.create({
    _id: randomUUID(),
    userId: params.userId,
    canonicalTransactionId: txn._id,
    createdRuleId: null,
    actionType: 'REJECT_ENTITY_MATCH',
    previousState: { entityId: prevEntityId },
    newState: { entityId: newEntityId },
    notes: null,
  });

  return toApiDoc(txn);
}

module.exports = {
  recognizeForTransaction,
  createEntity,
  listEntities,
  getEntityById,
  listAliases,
  addAlias,
  deleteAlias,
  confirmTransactionEntity,
  rejectTransactionEntity,
  EntityRelationship,
};
