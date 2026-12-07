class AppError extends Error {
  constructor(message, statusCode, code, details) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message, details) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'Missing or invalid user authentication context') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'Access denied to the requested resource') {
    super(message, 403, 'FORBIDDEN');
  }
}

class NotFoundError extends AppError {
  constructor(resource, id) {
    super(id ? `${resource} '${id}' not found` : `${resource} not found`, 404, 'NOT_FOUND', {
      resource,
      id,
    });
  }
}

class ConflictError extends AppError {
  constructor(message, details) {
    super(message, 409, 'CONFLICT', details);
  }
}

class InvalidLifecycleTransitionError extends AppError {
  constructor(fromStatus, toStatus, transactionId) {
    super(
      `Invalid transaction lifecycle transition from ${fromStatus} to ${toStatus}`,
      422,
      'INVALID_LIFECYCLE_TRANSITION',
      { fromStatus, toStatus, transactionId },
    );
  }
}

class DatabaseError extends AppError {
  constructor(message, details) {
    super(message, 500, 'DATABASE_ERROR', details);
  }
}

class PdfPasswordRequiredError extends AppError {
  constructor(
    message = 'This PDF statement is password-protected. Please enter the PDF password to unlock it.',
  ) {
    super(message, 422, 'PDF_PASSWORD_REQUIRED');
  }
}

class PdfIncorrectPasswordError extends AppError {
  constructor(
    message = 'Incorrect PDF password. Please check the password and try again.',
  ) {
    super(message, 422, 'PDF_INCORRECT_PASSWORD');
  }
}

module.exports = {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  InvalidLifecycleTransitionError,
  DatabaseError,
  PdfPasswordRequiredError,
  PdfIncorrectPasswordError,
};
