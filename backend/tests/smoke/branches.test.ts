import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { asAdmin, asPlatformAdmin, asStaff, resetIdentities } from '../helpers/auth.js';

vi.mock('../../src/modules/branch/branch.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');

const branchRepo = await import('../../src/modules/branch/branch.repository.js');
const organizationRepo =
  await import('../../src/modules/organization/organization.repository.js');

const app = createApp();
const ORG = randomUUID();
const BRANCH = randomUUID();

const branch = {
  id: BRANCH,
  organization_id: ORG,
  branch_name: 'Makati',
  phone_no: '+6328123456',
  email: 'makati@melody.ph',
  line_1: '12 Ayala Ave',
  line_2: null,
  city_town: 'Makati',
  province: 'Metro Manila',
  zip_code: '1226',
  country: 'Philippines',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  resetIdentities();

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

describe('branch role gates', () => {
  it('returns 403 when staff try to delete a branch', async () => {
    const response = await request(app)
      .delete(`/api/v1/branches/${BRANCH}`)
      .set(asStaff(ORG, [BRANCH]));

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    // 403 rather than 404: the branch is in their own school, only their role
    // is the problem. Another school's branch would be a 404.
    expect(branchRepo.deleteBranch).not.toHaveBeenCalled();
  });

  it('returns 403 when staff try to create a branch', async () => {
    const response = await request(app)
      .post('/api/v1/branches')
      .set(asStaff(ORG, [BRANCH]))
      .send({
        branch_name: 'Ortigas',
        line_1: '1 Emerald Ave',
        city_town: 'Pasig',
        province: 'Metro Manila',
      });

    expect(response.status).toBe(403);
  });

  it('lets staff read branches', async () => {
    vi.mocked(branchRepo.listBranches).mockResolvedValue({ rows: [branch], total: 1 });

    const response = await request(app)
      .get('/api/v1/branches')
      .set(asStaff(ORG, [BRANCH]));

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
  });

  it('returns 403 when a platform admin uses an organization-scoped route', async () => {
    // Platform admins have no organization, so there is no tenant context to
    // build. Their surface is /platform.
    const response = await request(app).get('/api/v1/branches').set(asPlatformAdmin());

    expect(response.status).toBe(403);
  });
});

describe('DELETE /api/v1/branches/:id', () => {
  it('returns 409 while active enrollments remain', async () => {
    vi.mocked(branchRepo.findBranchById).mockResolvedValue(branch);
    vi.mocked(branchRepo.countActiveEnrollments).mockResolvedValue(3);

    const response = await request(app)
      .delete(`/api/v1/branches/${BRANCH}`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
    expect(branchRepo.deleteBranch).not.toHaveBeenCalled();
  });

  it('deletes an empty branch', async () => {
    vi.mocked(branchRepo.findBranchById).mockResolvedValue(branch);
    vi.mocked(branchRepo.countActiveEnrollments).mockResolvedValue(0);
    vi.mocked(branchRepo.deleteBranch).mockResolvedValue(true);

    const response = await request(app)
      .delete(`/api/v1/branches/${BRANCH}`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(204);
  });

  it('returns 404 for a branch outside the caller organization', async () => {
    // The repository scopes by organization_id, so another school's branch is
    // indistinguishable from one that never existed.
    vi.mocked(branchRepo.findBranchById).mockResolvedValue(null);

    const response = await request(app)
      .delete(`/api/v1/branches/${randomUUID()}`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(404);
  });
});

describe('POST /api/v1/branches', () => {
  it('fills country from the organization default when omitted', async () => {
    vi.mocked(branchRepo.insertBranch).mockResolvedValue(branch);

    const response = await request(app).post('/api/v1/branches').set(asAdmin(ORG)).send({
      branch_name: 'Ortigas',
      line_1: '1 Emerald Ave',
      city_town: 'Pasig',
      province: 'Metro Manila',
    });

    expect(response.status).toBe(201);
    expect(vi.mocked(branchRepo.insertBranch).mock.calls[0]?.[0]).toMatchObject({
      country: 'Philippines',
      organization_id: ORG,
    });
  });

  it('normalizes a locally formatted phone number to E.164', async () => {
    vi.mocked(branchRepo.insertBranch).mockResolvedValue(branch);

    await request(app).post('/api/v1/branches').set(asAdmin(ORG)).send({
      branch_name: 'Ortigas',
      line_1: '1 Emerald Ave',
      city_town: 'Pasig',
      province: 'Metro Manila',
      phone_no: '+63 (2) 8123 456',
    });

    expect(vi.mocked(branchRepo.insertBranch).mock.calls[0]?.[0].phone_no).toBe(
      '+6328123456',
    );
  });

  it('rejects an empty PATCH body', async () => {
    const response = await request(app)
      .patch(`/api/v1/branches/${BRANCH}`)
      .set(asAdmin(ORG))
      .send({});

    expect(response.status).toBe(400);
  });
});
