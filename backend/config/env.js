const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const config = {
  port: Number(process.env.PORT || 3000),
  mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/smartspend',
  nodeEnv: process.env.NODE_ENV || 'development',
  logLevel: process.env.LOG_LEVEL || 'info',
  authSecret: process.env.AUTH_SECRET || 'smartspend-local-dev-secret-key-please-change-in-prod-32',
  collectiveSecret:
    process.env.COLLECTIVE_PSEUDONYM_SECRET ||
    'smartspend-collective-hmac-dev-secret-separate-from-auth-32',
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  uploadDir: process.env.UPLOAD_DIR || null,
};

module.exports = config;
