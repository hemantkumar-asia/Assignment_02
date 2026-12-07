const mongoose = require('mongoose');
const config = require('./env');
const logger = require('../utils/logger');

let connectedPromise = null;

async function connectDB(uri = config.mongoUri) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (!connectedPromise) {
    mongoose.set('strictQuery', true);
    connectedPromise = mongoose
      .connect(uri, {
        autoIndex: true,
      })
      .then((conn) => {
        logger.info('Connected to MongoDB via Mongoose', {
          host: conn.connection.host,
          port: conn.connection.port,
          name: conn.connection.name,
        });
        return conn.connection;
      })
      .catch((err) => {
        connectedPromise = null;
        throw err;
      });
  }
  return connectedPromise;
}

async function disconnectDB() {
  connectedPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  mongoose,
};
