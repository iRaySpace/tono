import { afterAll, vi } from 'vitest';
import { decodeTestToken } from '../helpers/auth.js';

/**
 * The isolation suite runs against a real `supabase start`, so almost nothing
 * is mocked: repositories, the profile lookup, the composite foreign keys and
 * the check constraints are all the real thing. That's the point — these are
 * database guarantees, and a mocked query builder would happily return whatever
 * it was told to.
 *
 * The single exception is JWT *signature* verification. Minting real Supabase
 * access tokens per test would mean a password sign-in round-trip for every
 * identity, and it would test Supabase's auth rather than our scoping. The
 * token still carries a real `auth.users` id, and `requireAuth` still resolves
 * the profile, the status checks, and every role gate against live rows.
 */
vi.mock('../../src/auth/jwt.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/auth/jwt.js')>();

  return {
    ...actual,
    verifyAccessToken: vi.fn(async (token: string) => decodeTestToken(token)),
  };
});

// The transactional writes hold real connections. Without this the pool keeps
// the worker alive after the last assertion and vitest hangs on exit.
afterAll(async () => {
  const { closePool } = await import('../../src/db/pool.js');
  await closePool();
});
