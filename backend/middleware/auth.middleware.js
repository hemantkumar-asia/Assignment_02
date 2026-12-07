const { verifyAuthToken } = require('../utils/auth');
const { ForbiddenError, UnauthorizedError } = require('../utils/errors');
const User = require('../models/User.model');

async function requireAuth(req, _res, next) {
  try {
    const authHeader = req.header('authorization')?.trim();
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
      throw new UnauthorizedError('Authorization Bearer token is required');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedError('Authorization Bearer token is empty');
    }

    const payload = verifyAuthToken(token);

    const spoofedHeader = req.header('x-user-id')?.trim();
    if (spoofedHeader && spoofedHeader !== payload.sub) {
      throw new ForbiddenError('x-user-id header does not match authenticated token subject');
    }

    const user = await User.findById(payload.sub).lean();
    if (!user || !user.isActive) {
      throw new UnauthorizedError('Authenticated user does not exist or is inactive');
    }

    req.userId = user._id;
    req.authUser = {
      id: user._id,
      email: user.email,
      displayName: user.displayName,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
    next();
  } catch (err) {
    next(err);
  }
}

function getRequestUserId(req) {
  return req.userId;
}

module.exports = {
  requireAuth,
  getRequestUserId,
};
