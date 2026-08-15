import { db } from '../db/supabase.js';

/**
 * Cheapest query that proves PostgREST is reachable and the schema is there:
 * a HEAD count against a table that always exists.
 */
export async function pingDatabase(): Promise<void> {
  const { error } = await db
    .from('organizations')
    .select('id', { head: true, count: 'exact' })
    .limit(1);

  if (error) {
    throw new Error(`${error.code ?? 'unknown'}: ${error.message}`);
  }
}
