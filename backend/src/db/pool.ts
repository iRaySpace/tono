import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from '../common/logger.js';
import { InternalError, isAppError } from '../common/errors.js';
import { type DbErrorContext, translatePgError } from './errors.js';

const { Pool, types } = pg;

/**
 * The driver hands back `Date` objects for timestamps; PostgREST hands back
 * strings. Two shapes for the same column depending on which client fetched it
 * would be a trap, and `database.types.ts` calls them `string`, so timestamps
 * are normalized to ISO here. Sub-millisecond precision is dropped in the
 * process — nothing in this schema reads it.
 */
for (const oid of [types.builtins.TIMESTAMPTZ, types.builtins.TIMESTAMP]) {
  types.setTypeParser(oid, (value: string) => new Date(value).toISOString());
}

types.setTypeParser(types.builtins.DATE, (value: string) => value);

/**
 * A direct connection to Postgres, alongside the PostgREST client.
 *
 * Two clients, on purpose. PostgREST is a fine fit for single-statement reads
 * and writes and gives us generated types for free, but it cannot open a
 * transaction: every call is its own implicit one. The writes that must not
 * half-apply -- an organization and its first admin, a profile and its branch
 * assignments -- run here instead, so their rules live in TypeScript where they
 * can be read, stepped through, and unit tested, rather than in a plpgsql
 * function that only shows up in a migration.
 */
export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: env.DATABASE_POOL_MAX,
  // A transaction holds its rows locked until it ends; a query that hangs
  // forever would hold them forever.
  statement_timeout: env.DATABASE_STATEMENT_TIMEOUT_MS,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

/**
 * An idle client dropped by the server (a pooler restart, a network blip)
 * emits here. Without a listener this is an unhandled `error` event, which
 * takes the process down.
 */
pool.on('error', (error) => {
  logger.error({ err: error }, 'idle postgres client error');
});

/** The single client handed to a transaction body. */
export type Tx = pg.PoolClient;

/**
 * Runs `fn` inside `begin`/`commit`, rolling back on any throw.
 *
 * Domain errors thrown by `fn` -- the business rules, which is the whole point
 * of these living here -- pass through untouched. Anything Postgres raised is
 * translated at this boundary so nothing driver-shaped reaches a service, the
 * same contract `translateDbError` gives the PostgREST paths.
 */
export async function withTransaction<T>(
  fn: (tx: Tx) => Promise<T>,
  context?: DbErrorContext,
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    // A failed rollback means the connection is already gone; the original
    // error is the one worth reporting, so it is only logged.
    await client.query('rollback').catch((rollbackError: unknown) => {
      logger.error({ err: rollbackError }, 'rollback failed');
    });

    if (isAppError(error)) throw error;
    throw translatePgError(error, context);
  } finally {
    client.release();
  }
}

/** Called from the shutdown path so in-flight transactions finish first. */
export async function closePool(): Promise<void> {
  await pool.end();
}

/**
 * The row a `returning` clause is guaranteed to produce.
 *
 * `noUncheckedIndexedAccess` types `rows[0]` as possibly undefined and it is
 * right to: an insert that returned nothing means a rule silently swallowed the
 * write, which is a bug worth a 500 rather than a null flowing onward.
 */
export function requireRow<T>(rows: T[], what: string): T {
  const row = rows[0];

  if (!row) {
    throw new InternalError(`${what} returned no row`);
  }

  return row;
}
