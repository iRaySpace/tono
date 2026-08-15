import { env } from '../config/env.js';
import type { AuthContext } from './auth.types.js';

type Entry = { value: AuthContext; expiresAt: number };

/**
 * In-process cache of the per-request profile lookup, keyed by auth user id.
 *
 * A role change taking a few seconds to propagate is fine, which is what the
 * TTL buys. What is *not* fine is deactivating someone and having them keep
 * working — so every write that changes authority calls `invalidateProfile`,
 * making revocation immediate rather than eventually-consistent. That includes
 * branch reassignment, not just profile updates (§10).
 *
 * Per-process, so a multi-instance deployment holds one cache per instance.
 * With a TTL this short that's an acceptable staleness window; if it ever isn't,
 * this is the seam to swap for Redis.
 */
const cache = new Map<string, Entry>();

export function getCachedProfile(userId: string): AuthContext | null {
  const entry = cache.get(userId);
  if (!entry) return null;

  if (entry.expiresAt <= Date.now()) {
    cache.delete(userId);
    return null;
  }

  return entry.value;
}

export function setCachedProfile(userId: string, value: AuthContext): void {
  if (env.PROFILE_CACHE_TTL_MS === 0) return;

  cache.set(userId, {
    value,
    expiresAt: Date.now() + env.PROFILE_CACHE_TTL_MS,
  });
}

/** Call after any write that changes a profile's role, status, or branches. */
export function invalidateProfile(userId: string): void {
  cache.delete(userId);
}

/**
 * Call when a change affects many profiles at once — a branch being deleted,
 * an organization's status flipping. Cheaper to reason about than tracking
 * which users were affected.
 */
export function invalidateAllProfiles(): void {
  cache.clear();
}
