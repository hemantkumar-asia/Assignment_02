const express = require('express');
const env = require('./config/env');
const { errorHandler } = require('./middleware/error.middleware');
const apiRouter = require('./routes');

function createApp() {
  const app = express();

  const allowedOrigins = Array.isArray(env.corsOrigins)
    ? env.corsOrigins
    : String(env.corsOrigins || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-XSS-Protection', '0');

    const reqOrigin = req.headers.origin;
    const isLocalOrigin =
      typeof reqOrigin === 'string' &&
      /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(reqOrigin);

    if (allowedOrigins.length > 0 && reqOrigin) {
      if (allowedOrigins.includes(reqOrigin) || (env.nodeEnv !== 'production' && isLocalOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
      }
    } else if (reqOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-user-id');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Optional rate limiting in production or when explicitly enabled
  const rateLimitWindowMs = 60_000;
  const maxHitsPerWindow = Number(process.env.RATE_LIMIT_MAX_REQUESTS || 60);
  const rateHits = new Map();
  if (env.nodeEnv === 'production' || process.env.ENABLE_RATE_LIMIT === 'true') {
    app.use(['/api/auth/login', '/api/auth/register', '/api/statements/upload'], (req, res, next) => {
      const key = `${req.ip || 'unknown'}:${req.baseUrl}`;
      const now = Date.now();
      const recent = (rateHits.get(key) || []).filter((ts) => now - ts < rateLimitWindowMs);
      recent.push(now);
      rateHits.set(key, recent);
      if (recent.length > maxHitsPerWindow) {
        return res.status(429).json({
          success: false,
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again shortly.' },
        });
      }
      return next();
    });
  }

  app.use(express.json({ limit: '5mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      success: true,
      data: {
        status: 'ok',
        service: 'smartspend-engine',
        database: 'mongodb',
        architecture: 'mern-mvc',
      },
    });
  });

  app.use('/api', apiRouter);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
