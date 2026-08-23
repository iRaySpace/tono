import { db } from '../../db/supabase.js';
import { requireRow, type Tx, withTransaction } from '../../db/pool.js';
import { translateDbError } from '../../db/errors.js';
import { AppError, NotFoundError, ValidationError } from '../../common/errors.js';
import { ROLES, type TenantRole } from '../../common/roles.js';
import type { AuthContext } from '../../auth/auth.types.js';
import type { TenantContext } from '../../common/tenant.js';
import type {
  Profile,
  ProfileListFilters,
  ProfileWithBranches,
} from './profile.types.js';

const PROFILE_COLUMNS =
  'id, organization_id, first_name, middle_name, last_name, phone_no, email, role, status, created_at, updated_at';

/**
 * Everything `requireAuth` needs, in two queries.
 *
 * The plan sketches this as a single query embedding `profile_branches`. It is
 * split because that embed traverses a *composite* foreign key, and this runs
 * on the authentication path where a resolution failure would take down every
 * route at once rather than one endpoint. The result is cached (see
 * `auth/profile-cache.ts`), so the second round-trip is amortized to near zero.
 * Collapse it once the embed is confirmed against a live PostgREST.
 */
export async function findAuthContext(userId: string): Promise<AuthContext | null> {
  const { data, error } = await db
    .from('profiles')
    .select(`${PROFILE_COLUMNS}, organizations(status)`)
    .eq('id', userId)
    .maybeSingle();

  if (error) throw translateDbError(error);
  if (!data) return null;

  const organization = data.organizations as { status: 'active' | 'suspended' } | null;

  // Admins aren't branch-scoped and platform admins have no organization, so
  // neither needs the second query.
  const branchIds = data.role === ROLES.STAFF ? await findBranchIdsForProfile(userId) : [];

  return {
    userId: data.id,
    email: data.email,
    role: data.role,
    organizationId: data.organization_id,
    organizationStatus: organization?.status ?? null,
    profileStatus: data.status,
    branchIds,
  };
}

export async function findBranchIdsForProfile(profileId: string): Promise<string[]> {
  const { data, error } = await db
    .from('profile_branches')
    .select('branch_id')
    .eq('profile_id', profileId);

  if (error) throw translateDbError(error);

  return (data ?? []).map((row) => row.branch_id);
}

export async function listProfiles(
  ctx: TenantContext,
  filters: ProfileListFilters,
): Promise<ProfileWithBranches[]> {
  let query = db
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('organization_id', ctx.organizationId)
    .order('last_name', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });

  if (filters.role) query = query.eq('role', filters.role);
  if (filters.status) query = query.eq('status', filters.status);

  if (filters.branchId) {
    // Which profiles work at this branch. A separate lookup rather than an
    // embedded filter, because admins legitimately have no rows in
    // profile_branches and an inner join would drop them silently.
    const assigned = await findProfileIdsForBranch(ctx, filters.branchId);
    if (assigned.length === 0) return [];
    query = query.in('id', assigned);
  }

  const { data, error } = await query;
  if (error) throw translateDbError(error);

  return attachBranchIds(ctx, (data ?? []) as Profile[]);
}

async function findProfileIdsForBranch(
  ctx: TenantContext,
  branchId: string,
): Promise<string[]> {
  const { data, error } = await db
    .from('profile_branches')
    .select('profile_id')
    .eq('organization_id', ctx.organizationId)
    .eq('branch_id', branchId);

  if (error) throw translateDbError(error);

  return (data ?? []).map((row) => row.profile_id);
}

/** One round-trip for the whole page rather than one per profile. */
async function attachBranchIds(
  ctx: TenantContext,
  profiles: Profile[],
): Promise<ProfileWithBranches[]> {
  if (profiles.length === 0) return [];

  const { data, error } = await db
    .from('profile_branches')
    .select('profile_id, branch_id')
    .eq('organization_id', ctx.organizationId)
    .in(
      'profile_id',
      profiles.map((profile) => profile.id),
    );

  if (error) throw translateDbError(error);

  const byProfile = new Map<string, string[]>();
  for (const row of data ?? []) {
    const existing = byProfile.get(row.profile_id);
    if (existing) existing.push(row.branch_id);
    else byProfile.set(row.profile_id, [row.branch_id]);
  }

  return profiles.map((profile) => ({
    ...profile,
    branch_ids: byProfile.get(profile.id) ?? [],
  }));
}

/**
 * Scoped to the caller's organization, so another school's profile id is
 * indistinguishable from one that doesn't exist — it returns null and the
 * service turns that into a 404. See §5.
 */
export async function findProfileById(
  ctx: TenantContext,
  id: string,
): Promise<ProfileWithBranches | null> {
  const { data, error } = await db
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .maybeSingle();

  if (error) throw translateDbError(error);
  if (!data) return null;

  const [withBranches] = await attachBranchIds(ctx, [data as Profile]);
  return withBranches ?? null;
}

export async function findProfileByEmail(
  ctx: TenantContext,
  email: string,
): Promise<Profile | null> {
  const { data, error } = await db
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('organization_id', ctx.organizationId)
    .eq('email', email)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Profile | null) ?? null;
}

/** Exists in any organization, or none — used to detect a half-finished signup. */
export async function findAnyProfileById(id: string): Promise<Profile | null> {
  const { data, error } = await db
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Profile | null) ?? null;
}

/**
 * Sends the Supabase invite email and returns the resulting `auth.users` id.
 *
 * Supabase owns the email and the eventual password set, exactly as it owns
 * self-serve signup — we never handle credentials. If the address already has
 * an account (someone who worked at another school, or a re-invite), the
 * existing user id comes back and the caller decides what that means.
 */
export async function inviteAuthUser(
  email: string,
): Promise<{ userId: string; alreadyExisted: boolean }> {
  const { data, error } = await db.auth.admin.inviteUserByEmail(email);

  if (!error && data?.user) {
    return { userId: data.user.id, alreadyExisted: false };
  }

  // Supabase reports an existing address as a 422. Resolve the id instead of
  // failing, so re-inviting someone isn't a dead end.
  const existing = await findAuthUserByEmail(email);

  if (existing) {
    return { userId: existing, alreadyExisted: true };
  }

  throw new AppError(
    'INVITE_FAILED',
    502,
    `Could not send the invite: ${error?.message ?? 'unknown error'}`,
  );
}

/**
 * `auth.users` is not exposed through PostgREST, so this goes through the Admin
 * API. Paged rather than filtered because `listUsers` has no email predicate.
 */
async function findAuthUserByEmail(email: string): Promise<string | null> {
  const target = email.trim().toLowerCase();

  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });

    if (error) return null;

    const match = data.users.find((user) => user.email?.toLowerCase() === target);
    if (match) return match.id;

    if (data.users.length < 200) return null;
  }

  return null;
}

export type ProvisionStaffInput = {
  userId: string;
  organizationId: string;
  email: string;
  role: TenantRole;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  phoneNo?: string | null;
  branchIds: string[];
};

/**
 * Profile row and branch assignments in one transaction — see §10.
 *
 * A staff account that exists but is assigned nowhere matches zero students and
 * looks broken to whoever just accepted the invite email, so both inserts land
 * or neither does. The service checks the same rules before getting here; this
 * is the layer that cannot be skipped by a future caller.
 */
export async function provisionStaffProfile(
  input: ProvisionStaffInput,
): Promise<Profile> {
  if (input.role !== ROLES.ADMIN && input.role !== ROLES.STAFF) {
    throw new ValidationError(`Cannot invite role ${input.role}`);
  }

  if (input.role === ROLES.STAFF && input.branchIds.length === 0) {
    throw new ValidationError('A staff member must be assigned at least one branch');
  }

  return withTransaction(
    async (tx) => {
      const { rows } = await tx.query<Profile>(
        `insert into profiles (
           id, organization_id, first_name, middle_name, last_name,
           phone_no, email, role, status
         )
         values ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
         returning ${PROFILE_COLUMNS}`,
        [
          input.userId,
          input.organizationId,
          input.firstName ?? null,
          input.middleName ?? null,
          input.lastName ?? null,
          input.phoneNo ?? null,
          input.email,
          input.role,
        ],
      );

      await insertProfileBranches(
        tx,
        input.organizationId,
        input.userId,
        input.branchIds,
      );

      return requireRow(rows, 'profile insert');
    },
    {
      conflict: 'This user already has a profile',
      reference: 'One or more branches do not exist in this organization',
    },
  );
}

/**
 * The composite FK on (branch_id, organization_id) rejects any branch from
 * another organization, whatever the service layer believed — which is why the
 * organization id is written rather than looked up from the branch.
 */
async function insertProfileBranches(
  tx: Tx,
  organizationId: string,
  profileId: string,
  branchIds: string[],
): Promise<void> {
  if (branchIds.length === 0) return;

  await tx.query(
    `insert into profile_branches (organization_id, profile_id, branch_id)
     select $1, $2, unnest($3::uuid[])
     on conflict do nothing`,
    [organizationId, profileId, branchIds],
  );
}

export type ProfilePatch = Partial<
  Pick<
    Profile,
    'first_name' | 'middle_name' | 'last_name' | 'phone_no' | 'email' | 'role' | 'status'
  >
>;

export async function updateProfile(
  ctx: TenantContext,
  id: string,
  patch: ProfilePatch,
): Promise<Profile | null> {
  const { data, error } = await db
    .from('profiles')
    .update(patch)
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .select(PROFILE_COLUMNS)
    .maybeSingle();

  if (error) {
    throw translateDbError(error, { conflict: 'A profile with these details exists' });
  }

  return (data as Profile | null) ?? null;
}

/** What `PATCH /me` may touch — no `role`, no `status`, no `email`. */
export type OwnProfilePatch = Partial<
  Pick<Profile, 'first_name' | 'middle_name' | 'last_name' | 'phone_no'>
>;

/**
 * The self-service patch behind `PATCH /me`.
 *
 * Scoped by id alone rather than by organization, because a platform admin has
 * no organization to scope by and the id here is always the caller's own — it
 * comes from the verified token, never from a path parameter. `OwnProfilePatch`
 * is what keeps that safe: authority columns aren't in the type, so no caller
 * can widen this into an unscoped role change.
 */
export async function updateOwnProfile(
  userId: string,
  patch: OwnProfilePatch,
): Promise<Profile | null> {
  const { data, error } = await db
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select(PROFILE_COLUMNS)
    .maybeSingle();

  if (error) {
    throw translateDbError(error, { conflict: 'A profile with these details exists' });
  }

  return (data as Profile | null) ?? null;
}

/**
 * Replaces a profile's branch set wholesale — the operation behind
 * `PUT /profiles/:id/branches`. A checkbox list submits the complete selection,
 * so the delete and the re-insert have to be one transaction: between them the
 * profile is assigned nowhere, and a failure in the middle would leave it that
 * way.
 */
export async function replaceProfileBranches(
  ctx: TenantContext,
  profileId: string,
  branchIds: string[],
): Promise<void> {
  await withTransaction(
    async (tx) => {
      // Locking the profile row keeps two concurrent replacements from
      // interleaving their delete and insert halves.
      const { rows } = await tx.query<{ role: string }>(
        `select role from profiles
         where id = $1 and organization_id = $2
         for update`,
        [profileId, ctx.organizationId],
      );

      const profile = rows[0];

      if (!profile) {
        throw new NotFoundError('Profile not found');
      }

      if (profile.role === ROLES.STAFF && branchIds.length === 0) {
        throw new ValidationError('A staff member must be assigned at least one branch');
      }

      await tx.query(
        'delete from profile_branches where profile_id = $1 and organization_id = $2',
        [profileId, ctx.organizationId],
      );

      await insertProfileBranches(tx, ctx.organizationId, profileId, branchIds);
    },
    { reference: 'One or more branches do not exist in this organization' },
  );
}

/** How many staff are still assigned to a branch — blocks branch deletion. */
export async function countProfilesAtBranch(
  ctx: TenantContext,
  branchId: string,
): Promise<number> {
  const { count, error } = await db
    .from('profile_branches')
    .select('profile_id', { head: true, count: 'exact' })
    .eq('organization_id', ctx.organizationId)
    .eq('branch_id', branchId);

  if (error) throw translateDbError(error);
  return count ?? 0;
}
