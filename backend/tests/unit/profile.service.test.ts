import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, ForbiddenError, NotFoundError } from '../../src/common/errors.js';
import type { TenantContext } from '../../src/common/tenant.js';

vi.mock('../../src/modules/profile/profile.repository.js');
vi.mock('../../src/modules/branch/branch.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');
vi.mock('../../src/auth/profile-cache.js');

const repository = await import('../../src/modules/profile/profile.repository.js');
const branchRepository = await import('../../src/modules/branch/branch.repository.js');
const organizationRepository =
  await import('../../src/modules/organization/organization.repository.js');
const cache = await import('../../src/auth/profile-cache.js');
const service = await import('../../src/modules/profile/profile.service.js');

const ORG = randomUUID();
const BRANCH = randomUUID();
const PROFILE = randomUUID();

const ctx: TenantContext = {
  organizationId: ORG,
  branchIds: null,
  role: 'admin',
  userId: randomUUID(),
};

const staffProfile = {
  id: PROFILE,
  organization_id: ORG,
  first_name: 'Liza',
  middle_name: null,
  last_name: 'Santos',
  phone_no: null,
  email: 'liza@melody.ph',
  role: 'staff' as const,
  status: 'active' as const,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  branch_ids: [BRANCH],
};

beforeEach(() => {
  vi.resetAllMocks();

  vi.mocked(branchRepository.findExistingBranchIds).mockImplementation(
    async (_ctx, ids) => ids,
  );
  vi.mocked(repository.findProfileByEmail).mockResolvedValue(null);
  vi.mocked(repository.findAnyProfileById).mockResolvedValue(null);
  vi.mocked(repository.findBranchIdsForProfile).mockResolvedValue([BRANCH]);
  vi.mocked(organizationRepository.findOrganizationById).mockResolvedValue({
    id: ORG,
    name: 'Melody Music School',
    slug: 'melody-music-school',
    status: 'active',
    plan: 'free',
    billing_exempt: false,
    timezone: 'Asia/Manila',
    currency: 'PHP',
    locale: 'en-PH',
    default_country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });
});

describe('inviteProfile', () => {
  it('checks branches before sending the invite email', async () => {
    // An invite email for an account that then fails to provision is not
    // something we can un-send.
    vi.mocked(branchRepository.findExistingBranchIds).mockResolvedValue([]);

    await expect(
      service.inviteProfile(ctx, {
        email: 'new@melody.ph',
        first_name: 'New',
        last_name: 'Hire',
        role: 'staff',
        branch_ids: [randomUUID()],
      }),
    ).rejects.toThrow(NotFoundError);

    expect(repository.inviteAuthUser).not.toHaveBeenCalled();
  });

  it('refuses a staff invite with no branches', async () => {
    await expect(
      service.inviteProfile(ctx, {
        email: 'new@melody.ph',
        first_name: 'New',
        last_name: 'Hire',
        role: 'staff',
        branch_ids: [],
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('allows an admin invite with no branches — admins are not branch-scoped', async () => {
    const userId = randomUUID();
    vi.mocked(repository.inviteAuthUser).mockResolvedValue({
      userId,
      alreadyExisted: false,
    });
    vi.mocked(repository.provisionStaffProfile).mockResolvedValue({
      ...staffProfile,
      id: userId,
      role: 'admin',
    });

    await expect(
      service.inviteProfile(ctx, {
        email: 'boss@melody.ph',
        first_name: 'Second',
        last_name: 'Admin',
        role: 'admin',
        branch_ids: [],
      }),
    ).resolves.toMatchObject({ role: 'admin' });
  });

  it('rejects an email that already has a profile in this school', async () => {
    vi.mocked(repository.findProfileByEmail).mockResolvedValue(staffProfile);

    await expect(
      service.inviteProfile(ctx, {
        email: 'liza@melody.ph',
        first_name: 'Liza',
        last_name: 'Santos',
        role: 'staff',
        branch_ids: [BRANCH],
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('rejects an address that already belongs to another school', async () => {
    // auth.users is global across tenants: one email is one Supabase user, and
    // the schema has nowhere to put a second profile for it.
    const userId = randomUUID();
    vi.mocked(repository.inviteAuthUser).mockResolvedValue({
      userId,
      alreadyExisted: true,
    });
    vi.mocked(repository.findAnyProfileById).mockResolvedValue({
      ...staffProfile,
      organization_id: randomUUID(),
    });

    await expect(
      service.inviteProfile(ctx, {
        email: 'shared@example.com',
        first_name: 'Shared',
        last_name: 'Person',
        role: 'staff',
        branch_ids: [BRANCH],
      }),
    ).rejects.toThrow(ConflictError);

    expect(repository.provisionStaffProfile).not.toHaveBeenCalled();
  });

  it('takes the organization from the context, not the request', async () => {
    const userId = randomUUID();
    vi.mocked(repository.inviteAuthUser).mockResolvedValue({
      userId,
      alreadyExisted: false,
    });
    vi.mocked(repository.provisionStaffProfile).mockResolvedValue(staffProfile);

    await service.inviteProfile(ctx, {
      email: 'new@melody.ph',
      first_name: 'New',
      last_name: 'Hire',
      role: 'staff',
      branch_ids: [BRANCH],
    });

    expect(vi.mocked(repository.provisionStaffProfile).mock.calls[0]?.[0]).toMatchObject({
      organizationId: ORG,
    });
  });
});

describe('updateMe', () => {
  const auth = {
    userId: PROFILE,
    email: 'liza@melody.ph',
    role: 'staff' as const,
    organizationId: ORG,
    organizationStatus: 'active' as const,
    profileStatus: 'active' as const,
    branchIds: [BRANCH],
  };

  it('patches the caller’s own row and normalizes the phone number', async () => {
    vi.mocked(repository.updateOwnProfile).mockResolvedValue(staffProfile);

    const result = await service.updateMe(auth, {
      first_name: 'Elizabeth',
      phone_no: '0917 123 4567',
    });

    expect(repository.updateOwnProfile).toHaveBeenCalledWith(PROFILE, {
      first_name: 'Elizabeth',
      phone_no: '+639171234567',
    });
    expect(result.profile.branch_ids).toEqual([BRANCH]);
    expect(result.organization?.id).toBe(ORG);
  });

  it('never touches authority, so the profile cache stays valid', async () => {
    // Nothing updateMeSchema accepts appears in AuthContext; an invalidation
    // here would be dropping a cache entry for a field it doesn't hold.
    vi.mocked(repository.updateOwnProfile).mockResolvedValue(staffProfile);

    await service.updateMe(auth, { last_name: 'Santos-Reyes' });

    expect(cache.invalidateProfile).not.toHaveBeenCalled();
  });

  it('clears middle_name when sent empty', async () => {
    vi.mocked(repository.updateOwnProfile).mockResolvedValue(staffProfile);

    await service.updateMe(auth, { middle_name: null });

    expect(repository.updateOwnProfile).toHaveBeenCalledWith(PROFILE, {
      middle_name: null,
    });
  });

  it('throws 404 when the profile is gone', async () => {
    vi.mocked(repository.updateOwnProfile).mockResolvedValue(null);

    await expect(service.updateMe(auth, { first_name: 'Elizabeth' })).rejects.toThrow(
      NotFoundError,
    );
  });

  it('skips the organization lookup for a platform admin', async () => {
    vi.mocked(repository.updateOwnProfile).mockResolvedValue({
      ...staffProfile,
      organization_id: null,
      role: 'platform_admin',
    });

    const result = await service.updateMe(
      { ...auth, role: 'platform_admin', organizationId: null },
      { first_name: 'Ray' },
    );

    expect(organizationRepository.findOrganizationById).not.toHaveBeenCalled();
    expect(result.organization).toBeNull();
  });
});

describe('replaceBranches', () => {
  it('invalidates the cached profile so the change is immediate', async () => {
    // Branch reassignment changes what someone can see. Waiting out a TTL here
    // would leave them looking at a branch they were just pulled off.
    vi.mocked(repository.findProfileById).mockResolvedValue(staffProfile);

    await service.replaceBranches(ctx, PROFILE, { branch_ids: [BRANCH] });

    expect(cache.invalidateProfile).toHaveBeenCalledWith(PROFILE);
  });

  it('refuses to leave a staff member with no branches', async () => {
    vi.mocked(repository.findProfileById).mockResolvedValue(staffProfile);

    await expect(
      service.replaceBranches(ctx, PROFILE, { branch_ids: [] }),
    ).rejects.toThrow(ForbiddenError);
  });
});

describe('deactivateProfile', () => {
  it('sets status inactive rather than deleting the row', async () => {
    vi.mocked(repository.findProfileById).mockResolvedValue(staffProfile);
    vi.mocked(repository.updateProfile).mockResolvedValue({
      ...staffProfile,
      status: 'inactive',
    });

    await service.deactivateProfile(ctx, PROFILE);

    expect(vi.mocked(repository.updateProfile).mock.calls[0]?.[2]).toEqual({
      status: 'inactive',
    });
    expect(cache.invalidateProfile).toHaveBeenCalledWith(PROFILE);
  });

  it('refuses to deactivate the last active admin', async () => {
    const adminProfile = { ...staffProfile, role: 'admin' as const };
    vi.mocked(repository.findProfileById).mockResolvedValue(adminProfile);
    vi.mocked(repository.listProfiles).mockResolvedValue([adminProfile]);

    await expect(service.deactivateProfile(ctx, PROFILE)).rejects.toThrow(ConflictError);
  });

  it('is a no-op for an already inactive profile', async () => {
    vi.mocked(repository.findProfileById).mockResolvedValue({
      ...staffProfile,
      status: 'inactive',
    });

    await service.deactivateProfile(ctx, PROFILE);

    expect(repository.updateProfile).not.toHaveBeenCalled();
  });
});
