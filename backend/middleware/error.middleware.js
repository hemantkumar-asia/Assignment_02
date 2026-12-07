const { MulterError } = require('multer');
const { ZodError } = require('zod');
const { AppError } = require('../utils/errors');
const logger = require('../utils/logger');

function errorHandler(err, _req, res, _next) {
  if (err instanceof MulterError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.message,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: err.issues,
      },
    });
    return;
  }

  // Handle MongoDB duplicate key error cleanly as 409 CONFLICT
  if (err && (err.code === 11000 || err.name === 'MongoServerError' && err.code === 11000)) {
    res.status(409).json({
      success: false,
      error: {
        code: 'CONFLICT',
        message: 'Resource already exists (unique constraint violation)',
        details: err.keyValue || undefined,
      },
    });
    return;
  }

  logger.error('Unhandled API error', {
    error: err instanceof Error ? err.message : String(err),
  });
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    },
  });
}

module.exports = { errorHandler };
