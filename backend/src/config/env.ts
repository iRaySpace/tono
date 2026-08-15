import { z } from 'zod';

/**
 * process.env parsed once, at import time. A missing key fails at boot rather
 * than on the first request that happens to need it.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  /**
   * Direct Postgres connection, used for the writes that span more than one
   * statement. PostgREST has no transaction, so those cannot go through the
   * Supabase client -- see `src/db/pool.ts`. Everything single-statement still
   * goes through PostgREST.
   */
  DATABASE_URL: z.string().url(),

  /**
   * Pool ceiling per process. Supabase's session pooler has its own, much
   * lower, limit -- overshooting it turns into connection errors under load
   * rather than queueing, so this stays small.
   */
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

  /**
   * Only set when the Supabase project still signs tokens with the legacy
   * shared HS256 secret. When absent we verify against the project's JWKS,
   * which is the intended setup — see §10 of the plan.
   */
  SUPABASE_JWT_SECRET: z.string().min(1).optional(),

  /** Comma-separated allowlist. `*` allows any origin (dev only). */
  CORS_ORIGINS: z.string().default('*'),

  /** TTL for the per-request profile lookup cache, in milliseconds. */
  PROFILE_CACHE_TTL_MS: z.coerce.number().int().nonnegative().default(30_000),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  SIGNUP_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(3_600_000),
  SIGNUP_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  return parsed.data;
}

export const env = loadEnv();

export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
export const isDevelopment = env.NODE_ENV === 'development';

/** `*` means "any origin"; otherwise an explicit list. */
export const corsOrigins: string[] | '*' =
  env.CORS_ORIGINS.trim() === '*'
    ? '*'
    : env.CORS_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
