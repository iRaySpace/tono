import { db } from '../../db/supabase.js';
import { translateDbError } from '../../db/errors.js';
import { escapeLikePattern } from '../../db/filters.js';
import type { Paginated, PageParams } from '../../common/pagination.js';
import { toRange } from '../../common/pagination.js';
import type { Organization, PlatformOrganizationFilters } from './organization.types.js';

const ORGANIZATION_COLUMNS =
  'id, name, slug, status, plan, billing_exempt, timezone, currency, locale, default_country, created_at, updated_at';

export type ProvisionOrganizationInput = {
  userId: string;
  email: string;
  name: string;
  timezone: string;
  currency: string;
  locale: string;
  defaultCountry: string;
  firstName?: string | null;
  lastName?: string | null;
};

/**
 * Organization row plus the caller's admin profile, in one transaction.
 *
 * If the profile insert fails — most often because the caller already has one —
 * the organization insert rolls back with it. An organization with no admin is
 * unrecoverable without support intervention, which is why this is an RPC
 * rather than two PostgREST calls (§9, §10).
 */
export async function provisionOrganization(
  input: ProvisionOrganizationInput,
): Promise<Organization> {
  const { data, error } = await db.rpc('provision_organization', {
    p_user_id: input.userId,
    p_email: input.email,
    p_name: input.name,
    p_timezone: input.timezone,
    p_currency: input.currency,
    p_locale: input.locale,
    p_default_country: input.defaultCountry,
    p_first_name: input.firstName ?? null,
    p_last_name: input.lastName ?? null,
  });

  if (error) {
    throw translateDbError(error, {
      conflict: 'This account already belongs to an organization',
    });
  }

  return data as unknown as Organization;
}

export async function findOrganizationById(id: string): Promise<Organization | null> {
  const { data, error } = await db
    .from('organizations')
    .select(ORGANIZATION_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Organization | null) ?? null;
}

/**
 * The billable metric, defined once by the view so the dashboard and a future
 * invoice can never disagree.
 */
export async function countActiveStudents(organizationId: string): Promise<number> {
  const { data, error } = await db
    .from('organization_active_students')
    .select('active_students')
    .eq('organization_id', organizationId)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return data?.active_students ?? 0;
}

export type OrganizationPatch = Partial<
  Pick<
    Organization,
    | 'name'
    | 'timezone'
    | 'currency'
    | 'locale'
    | 'default_country'
    | 'status'
    | 'plan'
    | 'billing_exempt'
  >
>;

export async function updateOrganization(
  id: string,
  patch: OrganizationPatch,
): Promise<Organization | null> {
  const { data, error } = await db
    .from('organizations')
    .update(patch)
    .eq('id', id)
    .select(ORGANIZATION_COLUMNS)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Organization | null) ?? null;
}

/** Platform-admin only: every tenant, across all organizations. */
export async function listOrganizations(
  filters: PlatformOrganizationFilters,
  page: PageParams,
): Promise<Paginated<Organization>> {
  let query = db
    .from('organizations')
    .select(ORGANIZATION_COLUMNS, { count: 'exact' })
    .order('created_at', { ascending: false });

  if (filters.status) query = query.eq('status', filters.status);
  if (filters.q) {
    const term = `%${escapeLikePattern(filters.q)}%`;
    query = query.or(`name.ilike.${term},slug.ilike.${term}`);
  }

  const { from, to } = toRange(page);
  const { data, error, count } = await query.range(from, to);

  if (error) throw translateDbError(error);

  return { rows: (data ?? []) as Organization[], total: count ?? 0 };
}
