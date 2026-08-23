import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { asAdmin, asPlatformAdmin, asStaff, resetIdentities } from '../helpers/auth.js';

vi.mock('../../src/modules/branch/branch.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');

const profileRepo = await import('../../src/modules/profile/profile.repository.js');
const branchRepo = await import('../../src/modules/branch/branch.repository.js');
const organizationRepo =
  await import('../../src/modules/organization/organization.repository.js');

const app = createApp();
const ORG = randomUUID();
const BRANCH = randomUUID();
const PROFILE = randomUUID();

const profile = {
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
};

beforeEach(() => {
  vi.resetAllMocks();
  resetIdentities();

  vi.mocked(branchRepo.findExistingBranchIds).mockResolvedValue([BRANCH]);
  vi.mocked(profileRepo.findBranchIdsForProfile).mockResolvedValue([BRANCH]);
  vi.mocked(profileRepo.findProfileByEmail).mockResolvedValue(null);
  vi.mocked(profileRepo.findAnyProfileById).mockResolvedValue(null);
  vi.mocked(organizationRepo.findOrganizationById).mockResolvedValue({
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

describe('GET /api/v1/me', () => {
  it('returns the caller profile, branches, and organization status', async () => {
    vi.mocked(profileRepo.findAnyProfileById).mockResolvedValue(profile);

    const response = await request(app)
      .get('/api/v1/me')
      .set(asStaff(ORG, [BRANCH], { userId: PROFILE }));

    expect(response.status).toBe(200);
    expect(response.body.data.profile.branch_ids).toEqual([BRANCH]);
    // The frontend renders its suspension banner off this field.
    expect(response.body.data.organization.status).toBe('active');
  });

  it('returns 401 without a token', async () => {
    const response = await request(app).get('/api/v1/me');

    expect(response.status).toBe(401);
  });
});

describe('PATCH /api/v1/me', () => {
  it('lets staff edit their own contact details', async () => {
    // The one write that isn't behind requireAdmin — and the row it touches is
    // the token's own, never a path parameter.
    vi.mocked(profileRepo.updateOwnProfile).mockResolvedValue({
      ...profile,
      first_name: 'Elizabeth',
      phone_no: '+639171234567',
    });

    const response = await request(app)
      .patch('/api/v1/me')
      .set(asStaff(ORG, [BRANCH], { userId: PROFILE }))
      .send({ first_name: 'Elizabeth', phone_no: '0917 123 4567' });

    expect(response.status).toBe(200);
    expect(response.body.data.profile.first_name).toBe('Elizabeth');
    expect(response.body.data.profile.branch_ids).toEqual([BRANCH]);
    expect(vi.mocked(profileRepo.updateOwnProfile).mock.calls[0]).toEqual([
      PROFILE,
      // Typed local, stored E.164 — expanded with the org's dialing code.
      { first_name: 'Elizabeth', phone_no: '+639171234567' },
    ]);
  });

  it('refuses role, status and email', async () => {
    for (const body of [{ role: 'admin' }, { status: 'inactive' }, { email: 'x@y.ph' }]) {
      const response = await request(app)
        .patch('/api/v1/me')
        .set(asStaff(ORG, [BRANCH], { userId: PROFILE }))
        .send(body);

      expect(response.status).toBe(400);
    }

    expect(profileRepo.updateOwnProfile).not.toHaveBeenCalled();
  });

  it('rejects an empty body', async () => {
    const response = await request(app)
      .patch('/api/v1/me')
      .set(asStaff(ORG, [BRANCH], { userId: PROFILE }))
      .send({});

    expect(response.status).toBe(400);
  });

  it('works for a platform admin, who has no organization', async () => {
    const userId = randomUUID();
    vi.mocked(profileRepo.updateOwnProfile).mockResolvedValue({
      ...profile,
      id: userId,
      organization_id: null,
      role: 'platform_admin',
      first_name: 'Ray',
    });

    const response = await request(app)
      .patch('/api/v1/me')
      .set(asPlatformAdmin({ userId }))
      .send({ first_name: 'Ray' });

    expect(response.status).toBe(200);
    expect(response.body.data.organization).toBeNull();
  });

  it('returns 401 without a token', async () => {
    const response = await request(app).patch('/api/v1/me').send({ first_name: 'Liza' });

    expect(response.status).toBe(401);
  });
});

describe('POST /api/v1/profiles/invite', () => {
  it('returns 403 for staff', async () => {
    const response = await request(app)
      .post('/api/v1/profiles/invite')
      .set(asStaff(ORG, [BRANCH]))
      .send({
        email: 'new@melody.ph',
        first_name: 'New',
        last_name: 'Hire',
        role: 'staff',
        branch_ids: [BRANCH],
      });

    expect(response.status).toBe(403);
  });

  it('rejects a staff invite with no branches', async () => {
    // The invariant a join table cannot express as a constraint, so it is
    // enforced in Zod, in the service, and again in the repository transaction.
    const response = await request(app)
      .post('/api/v1/profiles/invite')
      .set(asAdmin(ORG))
      .send({
        email: 'new@melody.ph',
        first_name: 'New',
        last_name: 'Hire',
        role: 'staff',
        branch_ids: [],
      });

    expect(response.status).toBe(400);
    expect(profileRepo.inviteAuthUser).not.toHaveBeenCalled();
  });

  it('returns 404 when a branch id belongs to another organization', async () => {
    vi.mocked(branchRepo.findExistingBranchIds).mockResolvedValue([]);

    const response = await request(app)
      .post('/api/v1/profiles/invite')
      .set(asAdmin(ORG))
      .send({
        email: 'new@melody.ph',
        first_name: 'New',
        last_name: 'Hire',
        role: 'staff',
        branch_ids: [randomUUID()],
      });

    expect(response.status).toBe(404);
    expect(profileRepo.inviteAuthUser).not.toHaveBeenCalled();
  });

  it('creates the profile and its branch assignments together', async () => {
    const userId = randomUUID();
    vi.mocked(profileRepo.inviteAuthUser).mockResolvedValue({
      userId,
      alreadyExisted: false,
    });
    vi.mocked(profileRepo.provisionStaffProfile).mockResolvedValue({
      ...profile,
      id: userId,
    });

    const response = await request(app)
      .post('/api/v1/profiles/invite')
      .set(asAdmin(ORG))
      .send({
        email: 'new@melody.ph',
        first_name: 'New',
        last_name: 'Hire',
        role: 'staff',
        branch_ids: [BRANCH],
      });

    expect(response.status).toBe(201);
    expect(vi.mocked(profileRepo.provisionStaffProfile).mock.calls[0]?.[0]).toMatchObject(
      {
        organizationId: ORG,
        branchIds: [BRANCH],
      },
    );
  });

  it('refuses an organization_id supplied in the body', async () => {
    const response = await request(app)
      .post('/api/v1/profiles/invite')
      .set(asAdmin(ORG))
      .send({
        email: 'new@melody.ph',
        first_name: 'New',
        last_name: 'Hire',
        role: 'staff',
        branch_ids: [BRANCH],
        organization_id: randomUUID(),
      });

    expect(response.status).toBe(400);
  });
});

describe('PUT /api/v1/profiles/:id/branches', () => {
  it('returns 404 for a branch in another organization', async () => {
    vi.mocked(profileRepo.findProfileById).mockResolvedValue({
      ...profile,
      branch_ids: [BRANCH],
    });
    vi.mocked(branchRepo.findExistingBranchIds).mockResolvedValue([]);

    const response = await request(app)
      .put(`/api/v1/profiles/${PROFILE}/branches`)
      .set(asAdmin(ORG))
      .send({ branch_ids: [randomUUID()] });

    expect(response.status).toBe(404);
    expect(profileRepo.replaceProfileBranches).not.toHaveBeenCalled();
  });

  it('refuses to leave a staff member with no branches', async () => {
    vi.mocked(profileRepo.findProfileById).mockResolvedValue({
      ...profile,
      branch_ids: [BRANCH],
    });

    const response = await request(app)
      .put(`/api/v1/profiles/${PROFILE}/branches`)
      .set(asAdmin(ORG))
      .send({ branch_ids: [] });

    expect(response.status).toBe(403);
  });

  it('replaces the whole set', async () => {
    vi.mocked(profileRepo.findProfileById).mockResolvedValue({
      ...profile,
      branch_ids: [BRANCH],
    });

    const response = await request(app)
      .put(`/api/v1/profiles/${PROFILE}/branches`)
      .set(asAdmin(ORG))
      .send({ branch_ids: [BRANCH] });

    expect(response.status).toBe(200);
    expect(profileRepo.replaceProfileBranches).toHaveBeenCalled();
  });
});

describe('DELETE /api/v1/profiles/:id', () => {
  it('deactivates rather than deleting', async () => {
    // Classes and attendance will reference profiles; the row has to survive.
    vi.mocked(profileRepo.findProfileById).mockResolvedValue({
      ...profile,
      branch_ids: [BRANCH],
    });
    vi.mocked(profileRepo.updateProfile).mockResolvedValue({
      ...profile,
      status: 'inactive',
    });

    const response = await request(app)
      .delete(`/api/v1/profiles/${PROFILE}`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(204);
    expect(vi.mocked(profileRepo.updateProfile).mock.calls[0]?.[2]).toEqual({
      status: 'inactive',
    });
  });

  it('refuses to deactivate the only active admin', async () => {
    const adminProfile = { ...profile, role: 'admin' as const, branch_ids: [] };
    vi.mocked(profileRepo.findProfileById).mockResolvedValue(adminProfile);
    vi.mocked(profileRepo.listProfiles).mockResolvedValue([adminProfile]);

    const response = await request(app)
      .delete(`/api/v1/profiles/${PROFILE}`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(409);
    expect(profileRepo.updateProfile).not.toHaveBeenCalled();
  });
});
