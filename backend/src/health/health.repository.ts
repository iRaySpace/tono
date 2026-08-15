import { db } from '../db/supabase.js';
import { pool } from '../db/pool.js';

/**
 * Both clients, because either one being down takes half the API with it and a
 * green check that only covers PostgREST would hide it.
 *
 * The report keeps a single `database` entry: they talk to the same Postgres,
 * and a caller deciding whether to route traffic here has nothing to do with
 * the distinction.
 */
export async function pingDatabase(): Promise<void> {
  await Promise.all([pingPostgrest(), pingPool()]);
}

/**
 * Cheapest query that proves PostgREST is reachable and the schema is there:
 * a HEAD count against a table that always exists.
 */
async function pingPostgrest(): Promise<void> {
  const { error } = await db
    .from('organizations')
    .select('id', { head: true, count: 'exact' })
    .limit(1);

  if (error) {
    throw new Error(`postgrest ${error.code ?? 'unknown'}: ${error.message}`);
  }
}

/** Proves a connection can still be checked out of the pool. */
async function pingPool(): Promise<void> {
  try {
    await pool.query('select 1');
  } catch (error) {
    throw new Error(
      `postgres ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }
}
