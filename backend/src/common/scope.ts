import { ForbiddenError, InternalError } from './errors.js';
import { type TenantContext, isBranchScoped } from './tenant.js';

/**
 * The structural slice of a PostgREST filter builder that scoping needs.
 * The builders' real signatures are keyed to the row type, which doesn't
 * survive a generic helper — so the cast is confined to this file and the
 * caller's own type is handed straight back.
 */
type RawFilter = {
  eq(column: string, value: unknown): RawFilter;
  in(column: string, values: readonly unknown[]): RawFilter;
};

export type ScopeOptions = {
  /**
   * Column holding the branch a row belongs to, used to narrow staff queries.
   * For an embedded resource this is the PostgREST path, e.g.
   * `student_branches.branch_id`, and the select must use `!inner`.
   *
   * Omit when a table has no branch dimension — org scoping still applies.
   */
  branchColumn?: string;

  /**
   * Narrow further to a single branch, from a `?branch_id=` filter. This can
   * only ever shrink what the caller already sees: a staff member naming a
   * branch they aren't assigned to gets an empty list, not a wider one.
   */
  branchId?: string | null;
};

/**
 * Applies organization scoping — and, for staff, branch scoping — to a query.
 *
 * Every list query goes through here rather than repeating `.eq()` chains, so
 * there is one place to audit and one place to fix.
 */
export function applyScope<Q>(
  query: Q,
  ctx: TenantContext,
  options: ScopeOptions = {},
): Q {
  const filter = query as RawFilter;

  let scoped = filter.eq('organization_id', ctx.organizationId);

  if (isBranchScoped(ctx)) {
    const branchIds = ctx.branchIds ?? [];

    if (!options.branchColumn) {
      // A branch-scoped caller reached a table we don't know how to narrow.
      // Failing loudly beats silently returning the whole organization.
      throw new InternalError(
        'Branch-scoped context used on a query with no branchColumn configured',
      );
    }

    if (branchIds.length === 0) {
      // Staff with zero assignments. The invite service is supposed to prevent
      // this; if it ever doesn't, the query must match nothing rather than
      // everything. Fail closed.
      throw new ForbiddenError('Account has no branch assignments');
    }

    const visible = options.branchId
      ? branchIds.filter((id) => id === options.branchId)
      : branchIds;

    if (visible.length === 0) {
      // Asked for a branch they aren't assigned to: an impossible filter, which
      // yields an empty list rather than an error. See §5.
      scoped = scoped.in(options.branchColumn, [IMPOSSIBLE_UUID]);
    } else {
      scoped = scoped.in(options.branchColumn, visible);
    }
  } else if (options.branchId && options.branchColumn) {
    scoped = scoped.eq(options.branchColumn, options.branchId);
  }

  return scoped as Q;
}

/**
 * `applyScope`'s rule for records held in process memory rather than behind
 * PostgREST: a predicate over a row's branch id. It goes when those records get
 * tables and their queries can use `applyScope` itself.
 *
 * Organization scoping is the caller's own filter; this is the branch half.
 * Staff with no assignments fail closed here exactly as they do there.
 */
export function branchScope(
  ctx: TenantContext,
  branchId?: string | null,
): (rowBranchId: string) => boolean {
  const assigned = ctx.branchIds;

  if (assigned !== null && assigned.length === 0) {
    throw new ForbiddenError('Account has no branch assignments');
  }

  return (rowBranchId) =>
    (assigned === null || assigned.includes(rowBranchId)) &&
    (!branchId || rowBranchId === branchId);
}

/**
 * A uuid no row will ever have, used to express "match nothing" without a
 * second code path. PostgREST has no literal false predicate.
 */
const IMPOSSIBLE_UUID = '00000000-0000-0000-0000-000000000000';

/**
 * The write-side mirror of `applyScope`, called in the service layer before any
 * change that names a branch — so a staff member can't enroll a student into a
 * branch they don't work at.
 */
export function assertBranchAccess(ctx: TenantContext, branchId: string): void {
  if (!isBranchScoped(ctx)) return;

  const branchIds = ctx.branchIds ?? [];

  if (branchIds.length === 0) {
    throw new ForbiddenError('Account has no branch assignments');
  }

  if (!branchIds.includes(branchId)) {
    // 403 rather than 404: the branch is in the caller's own organization, they
    // just aren't assigned to it. Cross-org ids never reach here — those fail
    // the org lookup first and surface as 404.
    throw new ForbiddenError('You do not have access to this branch');
  }
}

/**
 * De-duplicates rows by id. A `!inner` embed with `.in()` returns one parent row
 * per matching child, so a student enrolled at two of a staff member's branches
 * would otherwise appear twice.
 */
export function dedupeById<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];

  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }

  return out;
}
