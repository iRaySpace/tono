/**
 * Domain errors. Thrown anywhere below the controller layer; the error handler
 * middleware is the only thing that turns them into HTTP responses.
 */
export class AppError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    Error.captureStackTrace?.(this, new.target);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Request validation failed', details?: unknown) {
    super('VALIDATION_ERROR', 400, message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required', details?: unknown) {
    super('UNAUTHORIZED', 401, message, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Insufficient permissions', details?: unknown) {
    super('FORBIDDEN', 403, message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', details?: unknown) {
    super('NOT_FOUND', 404, message, details);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', details?: unknown) {
    super('CONFLICT', 409, message, details);
  }
}

export class UnprocessableError extends AppError {
  constructor(message = 'Request could not be processed', details?: unknown) {
    super('UNPROCESSABLE', 422, message, details);
  }
}

export class InternalError extends AppError {
  constructor(message = 'Internal server error', details?: unknown) {
    super('INTERNAL_ERROR', 500, message, details);
  }
}

/**
 * One entry of a `ValidationError`'s details, for a rule Zod cannot check on its
 * own (today at the school, the currency's decimals). Shaped like the issues
 * `validate` raises, so a form puts it on the same control.
 */
export type FieldIssue = { path: string; message: string; code: string };

export function fieldIssue(path: string, message: string): FieldIssue {
  return { path, message, code: 'custom' };
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
