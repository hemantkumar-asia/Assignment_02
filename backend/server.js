const { connectDB, disconnectDB } = require('./config/db');
const env = require('./config/env');
const { seedSystemData } = require('./scripts/seed');
const logger = require('./utils/logger');
const { createApp } = require('./app');

async function startServer() {
  await connectDB();
  await seedSystemData();

  const app = createApp();
  const server = app.listen(env.port, () => {
    logger.info('SmartSpend MERN server listening', {
      port: env.port,
      mongoUri: env.mongoUri.replace(/\/\/[^@]+@/, '//***@'),
      env: env.nodeEnv,
    });
  });

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down gracefully`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  logger.error('Failed to start SmartSpend MERN server', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
