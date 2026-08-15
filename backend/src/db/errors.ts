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
 * `context` lets a repository give the caller a message worth reading
 * ("branch does not exist") instead of the raw constraint name.
 */
export type DbErrorContext = {
  conflict?: string;
  notFound?: string;
  reference?: string;
};

/** What both drivers get reduced to before the table below is applied. */
type DbFailure = {
  code?: string;
  message: string;
  constraint?: string;
};

/**
 * Maps a Postgres failure onto a domain error, per §8.
 *
 * Repositories call this so nothing driver-shaped escapes the data layer — the
 * service layer above sees `ConflictError`, never `{ code: '23505' }`. Both
 * paths land here: PostgREST responses through `translateDbError`, and the
 * direct connection used by the transactional writes through
 * `translatePgError`.
 */
function toDomainError(failure: DbFailure, context?: DbErrorContext): AppError {
  switch (failure.code) {
    // unique_violation
    case '23505':
      return new ConflictError(context?.conflict ?? 'Resource already exists', {
        constraint: failure.constraint,
      });

    // foreign_key_violation — the row points at something that isn't there.
    // Semantically a bad reference, not a malformed request, hence 422.
    case '23503':
      return new UnprocessableError(
        context?.reference ?? 'Referenced resource does not exist',
        { constraint: failure.constraint },
      );

    // check_violation — a rule we also express in Zod, reached by a path that
    // skipped it. 400 keeps it consistent with the Zod rejection.
    case '23514':
      return new ValidationError(failure.message, {
        constraint: failure.constraint,
      });

    // not_null_violation
    case '23502':
      return new ValidationError(failure.message);

    // .single() matched zero rows
    case 'PGRST116':
      return new NotFoundError(context?.notFound ?? 'Resource not found');

    default:
      // Anything unrecognized is a bug or an outage: 500, logged with the
      // request id, and nothing internal crosses the boundary.
      return new InternalError('Database request failed', {
        code: failure.code,
        message: failure.message,
      });
  }
}

export function translateDbError(
  error: PostgrestError,
  context?: DbErrorContext,
): AppError {
  return toDomainError(
    { code: error.code, message: error.message, constraint: constraintName(error) },
    context,
  );
}

/**
 * The `pg` equivalent. Unlike PostgREST, the driver hands us `constraint` as a
 * field, so nothing has to be scraped out of the message.
 */
export function translatePgError(error: unknown, context?: DbErrorContext): AppError {
  if (!isPgDatabaseError(error)) {
    return new InternalError('Database request failed', {
      message: error instanceof Error ? error.message : String(error),
    });
  }

  return toDomainError(
    { code: error.code, message: error.message, constraint: error.constraint },
    context,
  );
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

type PgDatabaseError = Error & { code?: string; constraint?: string; detail?: string };

function isPgDatabaseError(value: unknown): value is PgDatabaseError {
  return value instanceof Error && 'code' in value;
}
