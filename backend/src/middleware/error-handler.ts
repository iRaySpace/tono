import type { ErrorRequestHandler, Request, Response } from 'express';
import { AppError, isAppError } from '../common/errors.js';
import { isProduction } from '../config/env.js';
import { logger } from '../common/logger.js';

export type ErrorBody = {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
};

/**
 * The `@ControllerAdvice` equivalent — the one place errors become HTTP
 * responses. Mounted last.
 *
 * The full error is logged server-side; the client gets `{ code, message,
 * details }` and nothing else. No PostgREST internals, no stack traces past
 * this boundary.
 */
export const errorHandler: ErrorRequestHandler = (
  err,
  req: Request,
  res: Response,
  _next,
) => {
  const appError = toAppError(err);
  // pino-http types its request id as string | number | object; the wire format
  // is always a string.
  const requestId = req.id === undefined ? undefined : String(req.id);

  const log = {
    err,
    requestId,
    method: req.method,
    path: req.originalUrl,
    status: appError.status,
    code: appError.code,
    userId: req.auth?.userId,
    organizationId: req.auth?.organizationId,
  };

  if (appError.status >= 500) {
    logger.error(log, appError.message);
  } else {
    logger.warn(log, appError.message);
  }

  // A 500 message can carry a driver string or a constraint name, so it is
  // never echoed in production. Client-fault errors say what was wrong.
  const message =
    appError.status >= 500 && isProduction ? 'Internal server error' : appError.message;

  const body: ErrorBody = {
    error: {
      code: appError.code,
      message,
      ...(appError.details !== undefined ? { details: appError.details } : {}),
      ...(requestId ? { requestId } : {}),
    },
  };

  if (res.headersSent) {
    // Response already started (a streamed body, say). Nothing useful left to
    // send — destroy the socket so the client sees a failure rather than a
    // truncated success.
    req.destroy();
    return;
  }

  res.status(appError.status).json(body);
};

function toAppError(err: unknown): AppError {
  if (isAppError(err)) return err;

  // express.json() rejects malformed JSON with a SyntaxError carrying a status.
  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    return new AppError('INVALID_JSON', 400, 'Request body is not valid JSON');
  }

  // Anything with an http-ish status attached (raised by a library).
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number' && status >= 400 && status < 600) {
      const message = err instanceof Error ? err.message : 'Request failed';
      return new AppError('REQUEST_FAILED', status, message);
    }
  }

  const message = err instanceof Error ? err.message : 'Unexpected error';
  return new AppError('INTERNAL_ERROR', 500, message);
}
