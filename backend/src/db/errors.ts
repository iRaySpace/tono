import type { PostgrestError } from '@supabase/supabase-js';
import {
  type AppError,
  ConflictError,
  InternalError,
  NotFoundError,
  UnprocessableError,
  ValidationError,
} from '../common/errors.js';

/**
 * Maps a Postgres / PostgREST failure onto a domain error, per §8.
 *
 * Repositories call this so nothing PostgREST-shaped escapes the data layer —
 * the service layer above sees `ConflictError`, never `{ code: '23505' }`.
 *
 * `context` lets a repository give the caller a message worth reading
 * ("branch does not exist") instead of the raw constraint name.
 */
export function translateDbError(
  error: PostgrestError,
  context?: { conflict?: string; notFound?: string; reference?: string },
): AppError {
  switch (error.code) {
    // unique_violation
    case '23505':
      return new ConflictError(context?.conflict ?? 'Resource already exists', {
        constraint: constraintName(error),
      });

    // foreign_key_violation — the row points at something that isn't there.
    // Semantically a bad reference, not a malformed request, hence 422.
    case '23503':
      return new UnprocessableError(
        context?.reference ?? 'Referenced resource does not exist',
        { constraint: constraintName(error) },
      );

    // check_violation — a rule we also express in Zod, reached by a path that
    // skipped it. 400 keeps it consistent with the Zod rejection.
    case '23514':
      return new ValidationError(error.message, {
        constraint: constraintName(error),
      });

    // not_null_violation
    case '23502':
      return new ValidationError(error.message);

    // .single() matched zero rows
    case 'PGRST116':
      return new NotFoundError(context?.notFound ?? 'Resource not found');

    default:
      // Anything unrecognized is a bug or an outage: 500, logged with the
      // request id, and nothing internal crosses the boundary.
      return new InternalError('Database request failed', {
        code: error.code,
        message: error.message,
      });
  }
}

/**
 * PostgREST puts the constraint name in `details` or `message` depending on the
 * error. Best-effort — it's for logs and tests, never for control flow.
 */
function constraintName(error: PostgrestError): string | undefined {
  const source = `${error.details ?? ''} ${error.message ?? ''}`;
  return /"([a-z0-9_]+)"/i.exec(source)?.[1];
}

export function isPostgrestError(value: unknown): value is PostgrestError {
  return (
    typeof value === 'object' && value !== null && 'message' in value && 'code' in value
  );
}
