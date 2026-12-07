import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { branchScope } from '../../src/common/scope.js';
import { ForbiddenError } from '../../src/common/errors.js';
import type { TenantContext } from '../../src/common/tenant.js';

const BRANCH_A = randomUUID();
const BRANCH_B = randomUUID();

const context = (branchIds: string[] | null): TenantContext => ({
  organizationId: randomUUID(),
  branchIds,
  role: branchIds === null ? 'admin' : 'staff',
  userId: randomUUID(),
});

describe('branchScope', () => {
  it('lets an admin see every branch', () => {
    const visible = branchScope(context(null));

    expect(visible(BRANCH_A)).toBe(true);
    expect(visible(BRANCH_B)).toBe(true);
  });

  it('limits staff to their assignments', () => {
    const visible = branchScope(context([BRANCH_A]));

    expect(visible(BRANCH_A)).toBe(true);
    expect(visible(BRANCH_B)).toBe(false);
  });

  it('narrows to a named branch, for an admin too', () => {
    const visible = branchScope(context(null), BRANCH_A);

    expect(visible(BRANCH_A)).toBe(true);
    expect(visible(BRANCH_B)).toBe(false);
  });

  it('never widens staff to a branch they name but are not assigned to', () => {
    const visible = branchScope(context([BRANCH_A]), BRANCH_B);

    expect(visible(BRANCH_A)).toBe(false);
    expect(visible(BRANCH_B)).toBe(false);
  });

  it('fails closed for staff with no assignments', () => {
    expect(() => branchScope(context([]))).toThrow(ForbiddenError);
  });
});
