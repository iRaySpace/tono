import { randomUUID } from 'node:crypto';
import type { AuthContext } from '../../src/auth/auth.types.js';
import { ROLES, type Role } from '../../src/common/roles.js';
import type { SupabaseJwtPayload } from '../../src/auth/jwt.js';

/**
 * Header builders for the smoke suite.
 *
 * Real token verification is mocked out (see `tests/setup/smoke.ts`); a test
 * token is just its payload, base64url-encoded, and the mocked
 * `verifyAccessToken` decodes it. What is *not* mocked is everything after
 * verification — `requireAuth`'s profile lookup, the status checks, and every
 * role gate all run for real, which is the part worth testing.
 */

export type TestIdentity = {
  userId: string;
  email: string;
  role: Role;
  organizationId: string | null;
  branchIds: string[];
  profileStatus: 'active' | 'inactive';
  organizationStatus: 'active' | 'suspended' | null;
  emailConfirmed: boolean;
  /** When true, the token verifies but no profile exists — a half-done signup. */
  unprovisioned: boolean;
};

const identities = new Map<string, TestIdentity>();

export function resetIdentities(): void {
  identities.clear();
}

function register(identity: TestIdentity): Record<string, string> {
  identities.set(identity.userId, identity);

  const payload: Partial<SupabaseJwtPayload> = {
    sub: identity.userId,
    email: identity.email,
    ...(identity.emailConfirmed ? { email_confirmed_at: '2026-01-01T00:00:00Z' } : {}),
  };

  const token = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { Authorization: `Bearer ${token}` };
}

export function decodeTestToken(token: string): SupabaseJwtPayload {
  return JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
}

/**
 * A bearer header for a real `auth.users` id, with no in-memory identity behind
 * it. Used by the isolation suite, where the profile is a live database row and
 * only the signature check is faked.
 */
export function tokenFor(
  userId: string,
  email: string,
  options: { emailConfirmed?: boolean } = {},
): Record<string, string> {
  const payload: Partial<SupabaseJwtPayload> = {
    sub: userId,
    email,
    ...(options.emailConfirmed === false
      ? {}
      : { email_confirmed_at: '2026-01-01T00:00:00Z' }),
  };

  return {
    Authorization: `Bearer ${Buffer.from(JSON.stringify(payload)).toString('base64url')}`,
  };
}

/** What the mocked `findAuthContext` resolves. Null models "no profile row". */
export function lookupIdentity(userId: string): AuthContext | null {
  const identity = identities.get(userId);
  if (!identity || identity.unprovisioned) return null;

  return {
    userId: identity.userId,
    email: identity.email,
    role: identity.role,
    organizationId: identity.organizationId,
    organizationStatus: identity.organizationStatus,
    profileStatus: identity.profileStatus,
    branchIds: identity.branchIds,
  };
}

type Overrides = Partial<TestIdentity>;

function base(overrides: Overrides): TestIdentity {
  return {
    userId: randomUUID(),
    email: 'someone@example.com',
    role: ROLES.STAFF,
    organizationId: null,
    branchIds: [],
    profileStatus: 'active',
    organizationStatus: 'active',
    emailConfirmed: true,
    unprovisioned: false,
    ...overrides,
  };
}

/** Us: support and oversight across tenants, belonging to no organization. */
export function asPlatformAdmin(overrides: Overrides = {}): Record<string, string> {
  return register(
    base({
      role: ROLES.PLATFORM_ADMIN,
      organizationId: null,
      organizationStatus: null,
      ...overrides,
    }),
  );
}

/** Whole school, every branch. `branchIds` stays empty — admins aren't scoped. */
export function asAdmin(
  organizationId: string,
  overrides: Overrides = {},
): Record<string, string> {
  return register(base({ role: ROLES.ADMIN, organizationId, branchIds: [], ...overrides }));
}

/** Front desk or teacher: exactly the branches they're assigned to. */
export function asStaff(
  organizationId: string,
  branchIds: string[],
  overrides: Overrides = {},
): Record<string, string> {
  return register(base({ role: ROLES.STAFF, organizationId, branchIds, ...overrides }));
}

/** A confirmed Supabase account with no profile — the only state signup accepts. */
export function asUnprovisioned(overrides: Overrides = {}): Record<string, string> {
  return register(base({ unprovisioned: true, organizationStatus: null, ...overrides }));
}
