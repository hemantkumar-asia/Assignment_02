const { createHmac, randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');
const { UnauthorizedError, ValidationError } = require('./errors');

const TOKEN_ISSUER = 'smartspend-engine';
const DEFAULT_TTL_SECONDS = 60 * 60 * 24;
const DEV_FALLBACK_SECRET = 'smartspend-dev-only-secret-change-in-production-32chars';

function getAuthSecret() {
  const secret = process.env.AUTH_SECRET?.trim();
  if (secret && secret.length >= 32) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET environment variable (min 32 chars) is required in production');
  }
  return DEV_FALLBACK_SECRET;
}

function hashPassword(password) {
  if (!password || password.length < 8) {
    throw new ValidationError('Password must be at least 8 characters long');
  }
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const actualBuf = scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function signAuthToken(user, ttlSeconds = DEFAULT_TTL_SECONDS) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      iss: TOKEN_ISSUER,
      iat: nowSec,
      exp: nowSec + ttlSeconds,
    }),
  );

  const signingInput = `${header}.${payload}`;
  const sig = base64UrlEncode(
    createHmac('sha256', getAuthSecret()).update(signingInput).digest(),
  );
  return `${signingInput}.${sig}`;
}

function verifyAuthToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) {
    throw new UnauthorizedError('Malformed bearer token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;

  const expectedSig = base64UrlEncode(
    createHmac('sha256', getAuthSecret()).update(signingInput).digest(),
  );

  const actualSigBuf = Buffer.from(sigB64, 'utf8');
  const expectedSigBuf = Buffer.from(expectedSig, 'utf8');
  if (
    actualSigBuf.length !== expectedSigBuf.length ||
    !timingSafeEqual(actualSigBuf, expectedSigBuf)
  ) {
    throw new UnauthorizedError('Invalid token signature');
  }

  let parsedHeader;
  let parsedPayload;
  try {
    parsedHeader = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    parsedPayload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new UnauthorizedError('Invalid token encoding');
  }

  if (parsedHeader.alg !== 'HS256' || parsedPayload.iss !== TOKEN_ISSUER || !parsedPayload.sub) {
    throw new UnauthorizedError('Invalid token claims');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof parsedPayload.exp !== 'number' || parsedPayload.exp <= nowSec) {
    throw new UnauthorizedError('Token expired');
  }

  return parsedPayload;
}

module.exports = {
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
};
