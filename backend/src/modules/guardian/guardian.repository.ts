import { db } from '../../db/supabase.js';
import { translateDbError } from '../../db/errors.js';
import { escapeLikePattern } from '../../db/filters.js';
import { dedupeById } from '../../common/scope.js';
import { isBranchScoped, type TenantContext } from '../../common/tenant.js';
import { toRange, type PageParams, type Paginated } from '../../common/pagination.js';
import type { GuardianRelationship } from '../../db/database.types.js';
import type { Guardian, GuardianListFilters, LinkedStudent } from './guardian.types.js';

const GUARDIAN_COLUMNS =
  'id, organization_id, first_name, middle_name, last_name, phone_no, email, line_1, line_2, city_town, province, zip_code, country, created_at, updated_at';

/**
 * A guardian has no branch of its own — it is visible to a staff member when it
 * is linked to a student enrolled at one of their branches. That two-hop
 * relationship lives in the `guardian_branch_access` view, so this resolves the
 * visible ids first and then filters, rather than nesting two embeds three
 * levels deep.
 *
 * Cost: one extra round-trip for branch-scoped callers, and an `in` list whose
 * size tracks the branch's guardian count. Fine at music-school scale; the fix
 * when it isn't is to move the whole query onto the direct connection.
 */
async function visibleGuardianIds(ctx: TenantContext): Promise<string[]> {
  const branchIds = ctx.branchIds ?? [];

  const { data, error } = await db
    .from('guardian_branch_access')
    .select('guardian_id')
    .eq('organization_id', ctx.organizationId)
    .in('branch_id', branchIds);

  if (error) throw translateDbError(error);

  return [
    ...new Set(
      (data ?? [])
        .map((row) => row.guardian_id)
        .filter((id): id is string => id !== null),
    ),
  ];
}

export async function listGuardians(
  ctx: TenantContext,
  filters: GuardianListFilters,
  page: PageParams,
): Promise<Paginated<Guardian>> {
  let query = db
    .from('guardians')
    .select(GUARDIAN_COLUMNS, { count: 'exact' })
    .eq('organization_id', ctx.organizationId)
    .is('deleted_at', null)
    .order('last_name', { ascending: true })
    .order('first_name', { ascending: true });

  if (filters.q) {
    const term = `%${escapeLikePattern(filters.q)}%`;
    query = query.or(
      `first_name.ilike.${term},last_name.ilike.${term},email.ilike.${term},phone_no.ilike.${term}`,
    );
  }

  if (isBranchScoped(ctx)) {
    const visible = await visibleGuardianIds(ctx);
    if (visible.length === 0) return { rows: [], total: 0 };
    query = query.in('id', visible);
  }

  const { from, to } = toRange(page);
  const { data, error, count } = await query.range(from, to);

  if (error) throw translateDbError(error);

  return { rows: dedupeById((data ?? []) as Guardian[]), total: count ?? 0 };
}

/**
 * Null for another organization's guardian, and for one a staff member can't
 * reach through any of their branches — both become a 404 (§5).
 */
export async function findGuardianById(
  ctx: TenantContext,
  id: string,
): Promise<Guardian | null> {
  let query = db
    .from('guardians')
    .select(GUARDIAN_COLUMNS)
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .is('deleted_at', null);

  if (isBranchScoped(ctx)) {
    const visible = await visibleGuardianIds(ctx);
    if (!visible.includes(id)) return null;
    query = query.in('id', visible);
  }

  const { data, error } = await query.maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Guardian | null) ?? null;
}

export async function listStudentsForGuardian(
  ctx: TenantContext,
  guardianId: string,
): Promise<LinkedStudent[]> {
  const { data, error } = await db
    .from('student_guardians')
    .select(
      'relationship, is_primary, students!student_guardians_student_fkey(id, first_name, middle_name, last_name, deleted_at)',
    )
    .eq('organization_id', ctx.organizationId)
    .eq('guardian_id', guardianId);

  if (error) throw translateDbError(error);

  return (data ?? [])
    .map((row) => {
      const typed = row as {
        relationship: GuardianRelationship;
        is_primary: boolean;
        students: {
          id: string;
          first_name: string;
          middle_name: string | null;
          last_name: string;
          deleted_at: string | null;
        } | null;
      };

      if (!typed.students || typed.students.deleted_at) return null;

      return {
        id: typed.students.id,
        first_name: typed.students.first_name,
        middle_name: typed.students.middle_name,
        last_name: typed.students.last_name,
        relationship: typed.relationship,
        is_primary: typed.is_primary,
      };
    })
    .filter((student): student is LinkedStudent => student !== null);
}

export type GuardianInsert = {
  organization_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  phone_no: string | null;
  email: string | null;
  line_1: string | null;
  line_2: string | null;
  city_town: string | null;
  province: string | null;
  zip_code: string | null;
  country: string | null;
};

export async function insertGuardian(input: GuardianInsert): Promise<Guardian> {
  const { data, error } = await db
    .from('guardians')
    .insert(input)
    .select(GUARDIAN_COLUMNS)
    .single();

  if (error) throw translateDbError(error);
  return data as Guardian;
}

export type GuardianPatch = Partial<Omit<GuardianInsert, 'organization_id'>>;

export async function updateGuardian(
  ctx: TenantContext,
  id: string,
  patch: GuardianPatch,
): Promise<Guardian | null> {
  const { data, error } = await db
    .from('guardians')
    .update(patch)
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .is('deleted_at', null)
    .select(GUARDIAN_COLUMNS)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Guardian | null) ?? null;
}

/** Soft delete — link rows stay so a student's history still resolves. */
export async function softDeleteGuardian(
  ctx: TenantContext,
  id: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('guardians')
    .update({ deleted_at: new Date().toISOString() })
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .is('deleted_at', null)
    .select('id');

  if (error) throw translateDbError(error);
  return (data ?? []).length > 0;
}
