const {
  CanonicalTransaction,
  DecisionEvidence,
  TransactionLifecycleHistory,
  AuditLog,
  User,
} = require('../models');
const { ForbiddenError, NotFoundError } = require('../utils/errors');
const { toApiDocs } = require('../utils/mongo-helpers');

async function getEvidenceForTransaction(userId, canonicalTransactionId, stage) {
  const txn = await CanonicalTransaction.findById(canonicalTransactionId).lean();
  if (!txn) throw new NotFoundError('CanonicalTransaction', canonicalTransactionId);
  if (txn.userId !== userId) {
    throw new ForbiddenError('Transaction belongs to another user');
  }

  const filter = {
    userId,
    canonicalTransactionId,
    ...(stage ? { stage } : {}),
  };
  const rows = await DecisionEvidence.find(filter).sort({ decidedAt: 1 }).lean();
  return toApiDocs(rows);
}

async function getLifecycleHistoryForTransaction(userId, canonicalTransactionId) {
  const txn = await CanonicalTransaction.findById(canonicalTransactionId).lean();
  if (!txn) throw new NotFoundError('CanonicalTransaction', canonicalTransactionId);
  if (txn.userId !== userId) {
    throw new ForbiddenError('Transaction belongs to another user');
  }

  const rows = await TransactionLifecycleHistory.find({
    userId,
    canonicalTransactionId,
  })
    .sort({ changedAt: 1 })
    .lean();
  return toApiDocs(rows);
}

async function getAuditLogsForUser(userId, targetId) {
  const user = await User.findById(userId).lean();
  if (!user) throw new NotFoundError('User', userId);
  const rows = await AuditLog.find({
    userId,
    ...(targetId ? { targetId } : {}),
  })
    .sort({ createdAt: 1 })
    .lean();
  return toApiDocs(rows);
}

module.exports = {
  getEvidenceForTransaction,
  getLifecycleHistoryForTransaction,
  getAuditLogsForUser,
};
