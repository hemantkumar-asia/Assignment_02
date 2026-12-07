const { randomUUID } = require('node:crypto');
const { Account, AccountRelationship } = require('../models');
const { ConflictError, ForbiddenError, NotFoundError, ValidationError } = require('../utils/errors');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const { getRequestUserId } = require('../middleware/auth.middleware');

async function requireOwnedAccount(userId, accountId) {
  const account = await Account.findById(accountId).lean();
  if (!account) throw new NotFoundError('Account', accountId);
  if (account.userId !== userId) throw new ForbiddenError('Account belongs to another user');
  return toApiDoc(account);
}

async function listAccounts(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const accounts = await Account.find({ userId }).sort({ createdAt: 1 }).lean();
    res.json({ success: true, data: toApiDocs(accounts) });
  } catch (err) {
    next(err);
  }
}

async function createAccount(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const existing = await Account.findOne({
      userId,
      providerCode: req.body.providerCode,
      externalAccountRef: req.body.externalAccountRef,
    }).lean();
    if (existing) {
      throw new ConflictError('An account with this providerCode and externalAccountRef already exists');
    }

    const now = new Date();
    const account = await Account.create({
      _id: randomUUID(),
      userId,
      name: req.body.name,
      accountType: req.body.accountType,
      providerCode: req.body.providerCode,
      externalAccountRef: req.body.externalAccountRef,
      maskedNumber: req.body.maskedNumber ?? null,
      currency: req.body.currency || 'INR',
      isOwnedByUser: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    res.status(201).json({ success: true, data: toApiDoc(account) });
  } catch (err) {
    next(err);
  }
}

async function getAccountById(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const account = await requireOwnedAccount(userId, String(req.params.id));
    res.json({ success: true, data: account });
  } catch (err) {
    next(err);
  }
}

async function linkAccounts(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const { sourceAccountId, targetAccountId, relationshipType } = req.body;
    if (sourceAccountId === targetAccountId) {
      throw new ValidationError('sourceAccountId and targetAccountId must be different');
    }

    await requireOwnedAccount(userId, sourceAccountId);
    await requireOwnedAccount(userId, targetAccountId);

    const existing = await AccountRelationship.findOne({
      userId,
      sourceAccountId,
      targetAccountId,
      relationshipType,
    }).lean();
    if (existing) {
      throw new ConflictError('Account relationship already exists');
    }

    const now = new Date();
    const rel = await AccountRelationship.create({
      _id: randomUUID(),
      userId,
      sourceAccountId,
      targetAccountId,
      relationshipType,
      isConfirmed: true,
      createdAt: now,
      updatedAt: now,
    });
    res.status(201).json({ success: true, data: toApiDoc(rel) });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  requireOwnedAccount,
  listAccounts,
  createAccount,
  getAccountById,
  linkAccounts,
};
