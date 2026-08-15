import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { tenantFromAuthContext } from '../../src/common/tenant.js';
import { ForbiddenError, UnauthorizedError } from '../../src/common/errors.js';
import type { AuthContext } from '../../src/auth/auth.types.js';

const ORG = randomUUID();
const BRANCH = randomUUID();

function auth(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: randomUUID(),
    email: 'someone@example.com',
    role: 'staff',
    organizationId: ORG,
    organizationStatus: 'active',
    profileStatus: 'active',
    branchIds: [BRANCH],
    ...overrides,
  };
}

/**
 * The `branchIds: null` sentinel means *unrestricted*, so getting this mapping
 * wrong widens a staff member's access to the whole school. It is built in
 * exactly one place, and this is that place's test.
 */
describe('tenantFromAuthContext', () => {
  it('gives an admin the unrestricted sentinel, not an empty array', () => {
    const ctx = tenantFromAuthContext(auth({ role: 'admin', branchIds: [] }));

    expect(ctx.branchIds).toBeNull();
  });

  it('gives staff their concrete branch list', () => {
    const ctx = tenantFromAuthContext(auth());

    expect(ctx.branchIds).toEqual([BRANCH]);
  });

  it('does not widen a staff member who happens to have no branches', () => {
    // An empty array stays an empty array. Turning it into null here would be
    // the exact bug the sentinel invites.
    const ctx = tenantFromAuthContext(auth({ branchIds: [] }));

    expect(ctx.branchIds).toEqual([]);
  });

  it('refuses a platform admin, who has no organization to scope to', () => {
    expect(() =>
      tenantFromAuthContext(auth({ role: 'platform_admin', organizationId: null })),
    ).toThrow(ForbiddenError);
  });

  it('refuses a profile with no organization', () => {
    expect(() => tenantFromAuthContext(auth({ organizationId: null }))).toThrow(
      UnauthorizedError,
    );
  });

  it('carries the organization id through unchanged', () => {
    expect(tenantFromAuthContext(auth()).organizationId).toBe(ORG);
  });
});
