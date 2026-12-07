const { randomUUID } = require('node:crypto');
const { User } = require('../models');
const { hashPassword, signAuthToken, verifyPassword } = require('../utils/auth');
const { ConflictError, UnauthorizedError } = require('../utils/errors');
const { toSafeUser } = require('../utils/mongo-helpers');
const { getRequestUserId } = require('../middleware/auth.middleware');

async function register(req, res, next) {
  try {
    const email = String(req.body.email).trim().toLowerCase();
    const displayName = String(req.body.displayName).trim();
    const existing = await User.findOne({ email }).lean();
    if (existing) {
      throw new ConflictError(`User with email "${email}" already exists`);
    }

    const now = new Date();
    const user = await User.create({
      _id: randomUUID(),
      email,
      displayName,
      passwordHash: hashPassword(req.body.password),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const safeUser = toSafeUser(user);
    const token = signAuthToken(safeUser);
    res.status(201).json({
      success: true,
      data: {
        ...safeUser,
        user: safeUser,
        token,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const email = String(req.body.email).trim().toLowerCase();
    const user = await User.findOne({ email, isActive: true }).lean();
    if (!user || !verifyPassword(req.body.password, user.passwordHash)) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const safeUser = toSafeUser(user);
    const token = signAuthToken(safeUser);
    res.json({
      success: true,
      data: {
        user: safeUser,
        token,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const user = await User.findById(userId).lean();
    res.json({ success: true, data: user ? [toSafeUser(user)] : [] });
  } catch (err) {
    next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const user = await User.findById(userId).lean();
    res.json({ success: true, data: user ? toSafeUser(user) : null });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  register,
  login,
  listUsers,
  getMe,
};
