import { db } from '../../db/supabase.js';
import { requireRow, type Tx, withTransaction } from '../../db/pool.js';
import { translateDbError } from '../../db/errors.js';
import { nextAvailableSlug, slugBase } from '../../common/slug.js';
import { ConflictError } from '../../common/errors.js';
import { ROLES } from '../../common/roles.js';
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
 * How many times a slug collision is worth retrying before giving up. Only a
 * genuine race gets here: the candidate was free when it was computed and taken
 * by the time the insert landed.
 */
const SLUG_ATTEMPTS = 5;

/**
 * Slugs already in use that could collide with this name — the base itself and
 * anything wearing a numeric suffix.
 *
 * `slugBase` only ever returns `[a-z0-9-]`, so there is nothing in the pattern
 * for `like` to interpret and nothing to escape.
 */
async function takenSlugs(tx: Tx, name: string): Promise<string[]> {
  const base = slugBase(name);

  const { rows } = await tx.query<{ slug: string }>(
    'select slug from organizations where slug = $1 or slug like $2',
    [base, `${base}-%`],
  );

  return rows.map((row) => row.slug);
}

/**
 * Organization row plus the caller's admin profile, in one transaction.
 *
 * If the profile insert fails — most often because the caller already has one —
 * the organization insert rolls back with it. An organization with no admin is
 * unrecoverable without support intervention, which is why this holds a real
 * transaction on the direct connection rather than making two PostgREST calls
 * (§9, §10).
 */
export async function provisionOrganization(
  input: ProvisionOrganizationInput,
): Promise<Organization> {
  return withTransaction(
    async (tx) => {
      const organization = await insertOrganization(tx, input);

      // profiles.id is the auth user id and is the primary key, so a second
      // signup by the same user violates it here and takes the organization with
      // it.
      await tx.query(
        `insert into profiles (
         id, organization_id, first_name, last_name, email, role, status
       )
       values ($1, $2, $3, $4, $5, $6, 'active')`,
        [
          input.userId,
          organization.id,
          input.firstName ?? null,
          input.lastName ?? null,
          input.email,
          ROLES.ADMIN,
        ],
      );

      return organization;
    },
    { conflict: 'This account already belongs to an organization' },
  );
}

/**
 * The insert, retried on slug collision.
 *
 * Each attempt runs inside a savepoint: a failed statement aborts the whole
 * transaction otherwise, and there would be nothing left to retry into.
 */
async function insertOrganization(
  tx: Tx,
  input: ProvisionOrganizationInput,
): Promise<Organization> {
  for (let attempt = 1; attempt <= SLUG_ATTEMPTS; attempt += 1) {
    const slug = nextAvailableSlug(input.name, await takenSlugs(tx, input.name));

    await tx.query('savepoint organization_insert');

    try {
      const { rows } = await tx.query<Organization>(
        `insert into organizations (
           name, slug, timezone, currency, locale, default_country
         )
         values ($1, $2, $3, $4, $5, $6)
         returning ${ORGANIZATION_COLUMNS}`,
        [
          input.name,
          slug,
          input.timezone,
          input.currency,
          input.locale,
          input.defaultCountry,
        ],
      );

      await tx.query('release savepoint organization_insert');
      return requireRow(rows, 'organization insert');
    } catch (error) {
      await tx.query('rollback to savepoint organization_insert');

      // Only the slug is unique on this table, so a unique violation here is
      // always two schools registering the same name in the same instant.
      if (!isUniqueViolation(error)) throw error;
    }
  }

  throw new ConflictError('Could not derive a unique handle for this school name');
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === '23505';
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
