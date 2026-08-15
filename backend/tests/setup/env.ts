/**
 * Runs before any test file imports `src/config/env.ts`, which parses
 * `process.env` at import time and throws on a missing key.
 *
 * The isolation suite talks to a real `supabase start`, so it takes whatever is
 * already in the environment; the defaults below are only for the unit and
 * smoke suites, which never open a connection.
 */
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL ??= 'silent';
process.env.SUPABASE_URL ??= 'http://127.0.0.1:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test-service-role-key';
// The transactional writes use a direct connection. Unit and smoke never open
// one — the pool is lazy — but env parsing still demands the key.
process.env.DATABASE_URL ??= 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
process.env.CORS_ORIGINS ??= '*';

// Caching a profile across tests would leak one test's identity into the next.
process.env.PROFILE_CACHE_TTL_MS = '0';
