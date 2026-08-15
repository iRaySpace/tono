import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { env } from '../config/env.js';
import { UnauthorizedError } from '../common/errors.js';

const ISSUER = `${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1`;

/**
 * `createRemoteJWKSet` caches the key set in memory and refetches on rotation,
 * so verification costs zero network round-trips on the hot path. The
 * alternative — `supabase.auth.getUser(token)` per request — adds a round-trip
 * to every single API call for no additional safety.
 */
const jwks = env.SUPABASE_JWT_SECRET
  ? null
  : createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`));

/**
 * Set only when the project still uses the legacy shared HS256 secret rather
 * than asymmetric signing keys. Migrating to signing keys is a backlog item —
 * same local-verification story, different key material.
 */
const hsSecret = env.SUPABASE_JWT_SECRET
  ? new TextEncoder().encode(env.SUPABASE_JWT_SECRET)
  : null;

export type SupabaseJwtPayload = JWTPayload & {
  sub: string;
  email?: string;
  phone?: string;
  role?: string;
  session_id?: string;
  is_anonymous?: boolean;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  user_metadata?: Record<string, unknown> & { email_verified?: boolean };
  app_metadata?: Record<string, unknown>;
};

export async function verifyAccessToken(token: string): Promise<SupabaseJwtPayload> {
  try {
    const { payload } = hsSecret
      ? await jwtVerify(token, hsSecret, { issuer: ISSUER })
      : await jwtVerify(token, jwks!, { issuer: ISSUER });

    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new UnauthorizedError('Token is missing a subject claim');
    }

    return payload as SupabaseJwtPayload;
  } catch (error) {
    if (error instanceof UnauthorizedError) throw error;

    // Expired, wrong signature, wrong issuer, malformed — all 401. The client's
    // move is the same in every case: refresh the session and retry.
    const reason = error instanceof Error ? error.message : 'unknown';
    throw new UnauthorizedError('Invalid or expired access token', { reason });
  }
}

/** Pulls the bearer token out of the Authorization header. */
export function extractBearerToken(header: string | undefined): string {
  if (!header) {
    throw new UnauthorizedError('Missing Authorization header');
  }

  const [scheme, token] = header.split(' ');

  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    throw new UnauthorizedError('Authorization header must be "Bearer <token>"');
  }

  return token.trim();
}

/**
 * Supabase has moved the confirmation marker around between versions, so check
 * every place it has lived. Only `POST /organizations` depends on this — it's
 * the guard that stops someone provisioning tenants under an address they
 * don't own.
 */
export function isEmailConfirmed(payload: SupabaseJwtPayload): boolean {
  if (payload.email_confirmed_at) return true;
  if (payload.confirmed_at) return true;
  if (payload.user_metadata?.email_verified === true) return true;
  return false;
}
