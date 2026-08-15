import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { applyScope, assertBranchAccess, dedupeById } from '../../src/common/scope.js';
import { ForbiddenError, InternalError } from '../../src/common/errors.js';
import type { TenantContext } from '../../src/common/tenant.js';

const ORG = randomUUID();
const BRANCH_A = randomUUID();
const BRANCH_B = randomUUID();

/** Records the filters a query builder would have received. */
function fakeQuery() {
  const calls: Array<{ method: string; column: string; value: unknown }> = [];

  const builder = {
    calls,
    eq(column: string, value: unknown) {
      calls.push({ method: 'eq', column, value });
      return builder;
    },
    in(column: string, value: readonly unknown[]) {
      calls.push({ method: 'in', column, value });
      return builder;
    },
  };

  return builder;
}

const adminCtx: TenantContext = {
  organizationId: ORG,
  branchIds: null,
  role: 'admin',
  userId: randomUUID(),
};

const staffCtx: TenantContext = {
  organizationId: ORG,
  branchIds: [BRANCH_A, BRANCH_B],
  role: 'staff',
  userId: randomUUID(),
};

describe('applyScope', () => {
  it('always filters by organization', () => {
    const query = fakeQuery();
    applyScope(query, adminCtx);

    expect(query.calls[0]).toEqual({
      method: 'eq',
      column: 'organization_id',
      value: ORG,
    });
  });

  it('leaves an admin unrestricted across their branches', () => {
    const query = fakeQuery();
    applyScope(query, adminCtx, { branchColumn: 'id' });

    expect(query.calls).toHaveLength(1);
  });

  it('narrows a staff query to their assigned branches', () => {
    const query = fakeQuery();
    applyScope(query, staffCtx, { branchColumn: 'student_branches.branch_id' });

    expect(query.calls[1]).toEqual({
      method: 'in',
      column: 'student_branches.branch_id',
      value: [BRANCH_A, BRANCH_B],
    });
  });

  it('intersects a ?branch_id= filter with what staff can already see', () => {
    const query = fakeQuery();
    applyScope(query, staffCtx, { branchColumn: 'branch_id', branchId: BRANCH_A });

    expect(query.calls[1]).toEqual({
      method: 'in',
      column: 'branch_id',
      value: [BRANCH_A],
    });
  });

  it('returns nothing when staff filter by a branch they are not assigned to', () => {
    // The filter narrows within what they can see; it can never widen it.
    const query = fakeQuery();
    applyScope(query, staffCtx, { branchColumn: 'branch_id', branchId: randomUUID() });

    expect(query.calls[1]?.method).toBe('in');
    expect(query.calls[1]?.value).toEqual(['00000000-0000-0000-0000-000000000000']);
  });

  it('lets an admin narrow to one branch', () => {
    const query = fakeQuery();
    applyScope(query, adminCtx, { branchColumn: 'branch_id', branchId: BRANCH_A });

    expect(query.calls[1]).toEqual({
      method: 'eq',
      column: 'branch_id',
      value: BRANCH_A,
    });
  });

  it('fails closed for a staff member with no branch assignments', () => {
    // The invite service is supposed to make this unreachable. If it ever
    // isn't, matching nothing is the only acceptable failure.
    const query = fakeQuery();
    const orphaned: TenantContext = { ...staffCtx, branchIds: [] };

    expect(() => applyScope(query, orphaned, { branchColumn: 'branch_id' })).toThrow(
      ForbiddenError,
    );
  });

  it('refuses to run a branch-scoped query with no branch column configured', () => {
    // Silently returning the whole organization would be the dangerous outcome.
    const query = fakeQuery();

    expect(() => applyScope(query, staffCtx)).toThrow(InternalError);
  });
});

describe('assertBranchAccess', () => {
  it('allows an admin any branch in their organization', () => {
    expect(() => assertBranchAccess(adminCtx, randomUUID())).not.toThrow();
  });

  it('allows staff their own branches', () => {
    expect(() => assertBranchAccess(staffCtx, BRANCH_B)).not.toThrow();
  });

  it('refuses staff a branch they do not work at', () => {
    expect(() => assertBranchAccess(staffCtx, randomUUID())).toThrow(ForbiddenError);
  });

  it('refuses a staff member with no assignments', () => {
    expect(() => assertBranchAccess({ ...staffCtx, branchIds: [] }, BRANCH_A)).toThrow(
      ForbiddenError,
    );
  });
});

describe('dedupeById', () => {
  it('keeps a student enrolled at two branches once', () => {
    const id = randomUUID();
    const rows = [{ id, name: 'Ana' }, { id, name: 'Ana' }, { id: randomUUID() }];

    expect(dedupeById(rows)).toHaveLength(2);
  });

  it('preserves order', () => {
    const first = randomUUID();
    const second = randomUUID();

    expect(dedupeById([{ id: first }, { id: second }, { id: first }])).toEqual([
      { id: first },
      { id: second },
    ]);
  });
});
