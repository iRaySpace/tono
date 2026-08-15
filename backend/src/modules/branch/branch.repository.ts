import { db } from '../../db/supabase.js';
import { translateDbError } from '../../db/errors.js';
import { applyScope } from '../../common/scope.js';
import type { TenantContext } from '../../common/tenant.js';
import { toRange, type PageParams, type Paginated } from '../../common/pagination.js';
import { escapeLikePattern } from '../../db/filters.js';
import type { Branch } from './branch.types.js';

const BRANCH_COLUMNS =
  'id, organization_id, branch_name, phone_no, email, line_1, line_2, city_town, province, zip_code, country, created_at, updated_at';

/**
 * Admin sees every branch in the organization; staff see only the ones they're
 * assigned to. Branch is the scoping column here, so `branchColumn` is just
 * `id`.
 */
export async function listBranches(
  ctx: TenantContext,
  filters: { q?: string | null },
  page: PageParams,
): Promise<Paginated<Branch>> {
  let query = db
    .from('branches')
    .select(BRANCH_COLUMNS, { count: 'exact' })
    .order('branch_name', { ascending: true });

  if (filters.q) {
    const term = `%${escapeLikePattern(filters.q)}%`;
    query = query.or(`branch_name.ilike.${term},city_town.ilike.${term}`);
  }

  const scoped = applyScope(query, ctx, { branchColumn: 'id' });

  const { from, to } = toRange(page);
  const { data, error, count } = await scoped.range(from, to);

  if (error) throw translateDbError(error);

  return { rows: (data ?? []) as Branch[], total: count ?? 0 };
}

/**
 * Scoped, so a branch in another organization and a branch that doesn't exist
 * are indistinguishable — both return null and become a 404. A branch in the
 * caller's own organization that a staff member isn't assigned to also returns
 * null: they can't see it, so for them it isn't there.
 */
export async function findBranchById(
  ctx: TenantContext,
  id: string,
): Promise<Branch | null> {
  const query = db.from('branches').select(BRANCH_COLUMNS).eq('id', id);
  const scoped = applyScope(query, ctx, { branchColumn: 'id' });

  const { data, error } = await scoped.maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Branch | null) ?? null;
}

export type BranchInsert = {
  organization_id: string;
  branch_name: string;
  phone_no: string | null;
  email: string | null;
  line_1: string;
  line_2: string | null;
  city_town: string;
  province: string;
  zip_code: string | null;
  country: string;
};

export async function insertBranch(input: BranchInsert): Promise<Branch> {
  const { data, error } = await db
    .from('branches')
    .insert(input)
    .select(BRANCH_COLUMNS)
    .single();

  if (error) {
    throw translateDbError(error, {
      conflict: 'A branch with this name already exists in your school',
    });
  }

  return data as Branch;
}

export type BranchPatch = Partial<Omit<BranchInsert, 'organization_id'>>;

export async function updateBranch(
  ctx: TenantContext,
  id: string,
  patch: BranchPatch,
): Promise<Branch | null> {
  const { data, error } = await db
    .from('branches')
    .update(patch)
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .select(BRANCH_COLUMNS)
    .maybeSingle();

  if (error) {
    throw translateDbError(error, {
      conflict: 'A branch with this name already exists in your school',
    });
  }

  return (data as Branch | null) ?? null;
}

/** Returns false when nothing matched, which the service turns into a 404. */
export async function deleteBranch(ctx: TenantContext, id: string): Promise<boolean> {
  const { data, error } = await db
    .from('branches')
    .delete()
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .select('id');

  if (error) {
    // The FK from student_branches is `on delete restrict`, so this is the
    // database backstop behind the service's own enrollment check.
    throw translateDbError(error, {
      reference: 'Branch still has records attached and cannot be deleted',
    });
  }

  return (data ?? []).length > 0;
}

export async function countActiveEnrollments(
  ctx: TenantContext,
  branchId: string,
): Promise<number> {
  const { count, error } = await db
    .from('student_branches')
    .select('id', { head: true, count: 'exact' })
    .eq('organization_id', ctx.organizationId)
    .eq('branch_id', branchId)
    .eq('status', 'active');

  if (error) throw translateDbError(error);
  return count ?? 0;
}

/** Validates a set of branch ids against the organization in one round-trip. */
export async function findExistingBranchIds(
  ctx: TenantContext,
  branchIds: string[],
): Promise<string[]> {
  if (branchIds.length === 0) return [];

  const { data, error } = await db
    .from('branches')
    .select('id')
    .eq('organization_id', ctx.organizationId)
    .in('id', branchIds);

  if (error) throw translateDbError(error);
  return (data ?? []).map((row) => row.id);
}
