import { describe, expect, it } from 'vitest';
import type { PostgrestError } from '@supabase/supabase-js';
import { translateDbError, translatePgError } from '../../src/db/errors.js';
import {
  ConflictError,
  InternalError,
  NotFoundError,
  UnprocessableError,
  ValidationError,
} from '../../src/common/errors.js';

function pgError(code: string, message = 'boom', details = ''): PostgrestError {
  return { code, message, details, hint: '' } as PostgrestError;
}

/**
 * The §8 translation table. This is the boundary that keeps PostgREST shapes
 * out of the service layer, so each row of that table gets a test.
 */
describe('translateDbError', () => {
  it('maps a unique violation to 409', () => {
    const error = translateDbError(pgError('23505'));

    expect(error).toBeInstanceOf(ConflictError);
    expect(error.status).toBe(409);
  });

  it('maps a foreign key violation to 422', () => {
    const error = translateDbError(pgError('23503'));

    expect(error).toBeInstanceOf(UnprocessableError);
    expect(error.status).toBe(422);
  });

  it('maps a check violation to 400', () => {
    const error = translateDbError(pgError('23514'));

    expect(error).toBeInstanceOf(ValidationError);
    expect(error.status).toBe(400);
  });

  it('maps a not-null violation to 400', () => {
    expect(translateDbError(pgError('23502'))).toBeInstanceOf(ValidationError);
  });

  it('maps no-rows-from-single to 404', () => {
    const error = translateDbError(pgError('PGRST116'));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.status).toBe(404);
  });

  it('maps anything unrecognized to a 500', () => {
    const error = translateDbError(pgError('08006', 'connection failure'));

    expect(error).toBeInstanceOf(InternalError);
    expect(error.status).toBe(500);
  });

  it('uses the caller message rather than the raw constraint text', () => {
    const error = translateDbError(pgError('23503'), {
      reference: 'That branch does not exist in this organization',
    });

    expect(error.message).toBe('That branch does not exist in this organization');
  });

  it('surfaces the constraint name in details for logs and tests', () => {
    const error = translateDbError(
      pgError('23505', 'duplicate key', 'Key already exists in "branches_name_per_org"'),
    );

    expect(error.details).toEqual({ constraint: 'branches_name_per_org' });
  });
});

/**
 * The transactional writes go through `pg` rather than PostgREST, so the same
 * table has a second entry point. Different error shape, same domain errors —
 * a service must not be able to tell which client produced the failure.
 */
describe('translatePgError', () => {
  function pgDriverError(code: string, constraint?: string, message = 'boom'): Error {
    return Object.assign(new Error(message), { code, constraint });
  }

  it('maps the same codes as the PostgREST path', () => {
    expect(translatePgError(pgDriverError('23505'))).toBeInstanceOf(ConflictError);
    expect(translatePgError(pgDriverError('23503'))).toBeInstanceOf(UnprocessableError);
    expect(translatePgError(pgDriverError('23514'))).toBeInstanceOf(ValidationError);
    expect(translatePgError(pgDriverError('23502'))).toBeInstanceOf(ValidationError);
    expect(translatePgError(pgDriverError('08006'))).toBeInstanceOf(InternalError);
  });

  it('takes the constraint name from the driver instead of scraping the message', () => {
    const error = translatePgError(pgDriverError('23505', 'organizations_slug_key'));

    expect(error.details).toEqual({ constraint: 'organizations_slug_key' });
  });

  it('uses the caller message', () => {
    const error = translatePgError(pgDriverError('23503'), {
      reference: 'One or more branches do not exist in this organization',
    });

    expect(error.message).toBe('One or more branches do not exist in this organization');
  });

  it('maps a connection failure — which has no code — to a 500', () => {
    const error = translatePgError(new Error('pool is draining'));

    expect(error).toBeInstanceOf(InternalError);
    expect(error.status).toBe(500);
  });
});
