import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import { normalizePhone } from '../../common/phone.js';
import { ROLES } from '../../common/roles.js';
import type { TenantContext } from '../../common/tenant.js';
import type { AuthContext } from '../../auth/auth.types.js';
import { invalidateProfile } from '../../auth/profile-cache.js';
import { findOrganizationById } from '../organization/organization.repository.js';
import { assertBranchesExist, dialingCode } from '../branch/branch.service.js';
import type {
  InviteProfileInput,
  ReplaceBranchesInput,
  UpdateMeInput,
  UpdateProfileInput,
} from './profile.schema.js';
import type {
  Me,
  Profile,
  ProfileListFilters,
  ProfileWithBranches,
} from './profile.types.js';
import * as repository from './profile.repository.js';

/** "Ana Reyes", or `null` for a profile with no name yet: who a record says did it. */
export async function profileDisplayName(
  ctx: TenantContext,
  id: string,
): Promise<string | null> {
  const profile = await repository.findProfileById(ctx, id);
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');

  return name || null;
}

/** `GET /me` — identity, role, org, and branches in one call. */
export async function getMe(auth: AuthContext): Promise<Me> {
  const profile = await repository.findAnyProfileById(auth.userId);

  if (!profile) {
    throw new NotFoundError('Profile not found');
  }

  return toMe(profile);
}

/**
 * `PATCH /me` — the one write anyone may make without `requireAdmin`.
 *
 * Only contact details: `updateMeSchema` has no `role`, `status` or `email`, so
 * nothing here can change the caller's own authority and the cached
 * `AuthContext` stays correct without an invalidation.
 */
export async function updateMe(auth: AuthContext, input: UpdateMeInput): Promise<Me> {
  const patch: repository.OwnProfilePatch = {};

  if (input.first_name !== undefined) patch.first_name = input.first_name;
  if (input.middle_name !== undefined) patch.middle_name = input.middle_name ?? null;
  if (input.last_name !== undefined) patch.last_name = input.last_name;
  if (input.phone_no !== undefined) {
    // A platform admin has no organization, so a local number has no dialing
    // code to expand against and normalizePhone rejects it — write it in E.164.
    const organization = auth.organizationId
      ? await findOrganizationById(auth.organizationId)
      : null;

    patch.phone_no = normalizePhone(
      input.phone_no,
      dialingCode(organization?.default_country),
    );
  }

  const updated = await repository.updateOwnProfile(auth.userId, patch);

  if (!updated) {
    throw new NotFoundError('Profile not found');
  }

  return toMe(updated);
}

/** The `/me` payload, built the same way for both the read and the write. */
async function toMe(profile: Profile): Promise<Me> {
  const branchIds =
    profile.role === ROLES.STAFF
      ? await repository.findBranchIdsForProfile(profile.id)
      : [];

  const organization = profile.organization_id
    ? await findOrganizationById(profile.organization_id)
    : null;

  return {
    profile: { ...profile, branch_ids: branchIds },
    organization: organization
      ? {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          // The frontend renders its suspension banner off this. No middleware
          // acts on it — suspension is advisory (§10).
          status: organization.status,
          timezone: organization.timezone,
          currency: organization.currency,
          locale: organization.locale,
        }
      : null,
  };
}

export function listProfiles(
  ctx: TenantContext,
  filters: ProfileListFilters,
): Promise<ProfileWithBranches[]> {
  return repository.listProfiles(ctx, filters);
}

export async function getProfile(
  ctx: TenantContext,
  id: string,
): Promise<ProfileWithBranches> {
  const profile = await repository.findProfileById(ctx, id);

  if (!profile) {
    throw new NotFoundError('Profile not found');
  }

  return profile;
}

/**
 * Invite a staff member or a second admin.
 *
 * Supabase sends the email and owns the credential; we create the profile row
 * and the branch assignments together in one transaction. A staff account that exists
 * but is assigned nowhere sees nothing and looks broken to whoever just
 * accepted the invite, so partial success isn't an acceptable outcome.
 */
export async function inviteProfile(
  ctx: TenantContext,
  input: InviteProfileInput,
): Promise<ProfileWithBranches> {
  const branchIds = [...new Set(input.branch_ids)];

  // Every branch id is checked against the caller's own organization before
  // anything is written, so a cross-tenant id is a 404 rather than a foreign
  // key error surfacing later.
  if (branchIds.length > 0) {
    await assertBranchesExist(ctx, branchIds);
  }

  if (input.role === ROLES.STAFF && branchIds.length === 0) {
    throw new ForbiddenError('A staff member must be assigned at least one branch');
  }

  const duplicate = await repository.findProfileByEmail(ctx, input.email);

  if (duplicate) {
    throw new ConflictError('Someone with this email already has a profile here');
  }

  const { userId } = await repository.inviteAuthUser(input.email);

  // auth.users is global across tenants: one email is one Supabase user. If
  // this person already works for another school, they already have a profile
  // and the schema has nowhere to put a second one. Rare enough to reject
  // clearly rather than model around.
  const existingProfile = await repository.findAnyProfileById(userId);

  if (existingProfile) {
    throw new ConflictError(
      'This email already belongs to an account in another organization',
    );
  }

  const organization = await findOrganizationById(ctx.organizationId);

  const profile = await repository.provisionStaffProfile({
    userId,
    organizationId: ctx.organizationId,
    email: input.email,
    role: input.role,
    firstName: input.first_name,
    middleName: input.middle_name ?? null,
    lastName: input.last_name,
    phoneNo: normalizePhone(input.phone_no, dialingCode(organization?.default_country)),
    branchIds,
  });

  return { ...profile, branch_ids: branchIds };
}

export async function updateProfile(
  ctx: TenantContext,
  id: string,
  input: UpdateProfileInput,
): Promise<ProfileWithBranches> {
  const existing = await getProfile(ctx, id);
  const organization = await findOrganizationById(ctx.organizationId);

  // Demoting the last admin would leave the school with nobody who can invite,
  // manage branches, or change settings — a state only support could undo.
  if (
    (input.role !== undefined && input.role !== ROLES.ADMIN) ||
    input.status === 'inactive'
  ) {
    await assertNotLastAdmin(ctx, existing);
  }

  const patch: repository.ProfilePatch = {};

  if (input.first_name !== undefined) patch.first_name = input.first_name;
  if (input.middle_name !== undefined) patch.middle_name = input.middle_name ?? null;
  if (input.last_name !== undefined) patch.last_name = input.last_name;
  if (input.phone_no !== undefined) {
    patch.phone_no = normalizePhone(
      input.phone_no,
      dialingCode(organization?.default_country),
    );
  }
  if (input.email !== undefined) patch.email = input.email;
  if (input.role !== undefined) patch.role = input.role;
  if (input.status !== undefined) patch.status = input.status;

  const updated = await repository.updateProfile(ctx, id, patch);

  if (!updated) {
    throw new NotFoundError('Profile not found');
  }

  // Role or status may have changed; a cached AuthContext would keep the old
  // authority alive for a TTL. Deactivation has to bite on the next request.
  invalidateProfile(id);

  const branchIds = await repository.findBranchIdsForProfile(id);
  return { ...updated, branch_ids: branchIds };
}

export async function replaceBranches(
  ctx: TenantContext,
  id: string,
  input: ReplaceBranchesInput,
): Promise<ProfileWithBranches> {
  const profile = await getProfile(ctx, id);
  const branchIds = [...new Set(input.branch_ids)];

  if (branchIds.length > 0) {
    await assertBranchesExist(ctx, branchIds);
  }

  if (profile.role === ROLES.STAFF && branchIds.length === 0) {
    throw new ForbiddenError('A staff member must be assigned at least one branch');
  }

  await repository.replaceProfileBranches(ctx, id, branchIds);

  // Branch reassignment changes what this person can see, so the cache has to
  // be dropped here too — not just on profile updates (§10).
  invalidateProfile(id);

  return { ...profile, branch_ids: branchIds };
}

/**
 * `DELETE /profiles/:id` deactivates rather than deleting. Classes, sessions,
 * and attendance will all reference profiles, and "Miss Reyes taught this class
 * in March" has to stay true after she leaves. Access is revoked on the next
 * request either way.
 */
export async function deactivateProfile(ctx: TenantContext, id: string): Promise<void> {
  const existing = await getProfile(ctx, id);

  if (existing.status === 'inactive') return;

  await assertNotLastAdmin(ctx, existing);

  const updated = await repository.updateProfile(ctx, id, { status: 'inactive' });

  if (!updated) {
    throw new NotFoundError('Profile not found');
  }

  invalidateProfile(id);
}

async function assertNotLastAdmin(
  ctx: TenantContext,
  profile: ProfileWithBranches,
): Promise<void> {
  if (profile.role !== ROLES.ADMIN || profile.status !== 'active') return;

  const admins = await repository.listProfiles(ctx, {
    role: ROLES.ADMIN,
    status: 'active',
  });

  if (admins.length <= 1) {
    throw new ConflictError(
      'This is the only active admin. Promote someone else before changing this account.',
    );
  }
}
