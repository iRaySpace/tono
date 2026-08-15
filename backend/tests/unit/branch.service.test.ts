import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, NotFoundError } from '../../src/common/errors.js';
import type { TenantContext } from '../../src/common/tenant.js';

vi.mock('../../src/modules/branch/branch.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');

const repository = await import('../../src/modules/branch/branch.repository.js');
const organizationRepository =
  await import('../../src/modules/organization/organization.repository.js');
const service = await import('../../src/modules/branch/branch.service.js');

const ORG = randomUUID();
const BRANCH = randomUUID();

const ctx: TenantContext = {
  organizationId: ORG,
  branchIds: null,
  role: 'admin',
  userId: randomUUID(),
};

const branch = {
  id: BRANCH,
  organization_id: ORG,
  branch_name: 'Makati',
  phone_no: null,
  email: null,
  line_1: '12 Ayala Ave',
  line_2: null,
  city_town: 'Makati',
  province: 'Metro Manila',
  zip_code: null,
  country: 'Philippines',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

beforeEach(() => {
  vi.resetAllMocks();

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

describe('deleteBranch', () => {
  it('throws ConflictError when active enrollments exist', async () => {
    vi.mocked(repository.findBranchById).mockResolvedValue(branch);
    vi.mocked(repository.countActiveEnrollments).mockResolvedValue(4);

    await expect(service.deleteBranch(ctx, BRANCH)).rejects.toThrow(ConflictError);
    expect(repository.deleteBranch).not.toHaveBeenCalled();
  });

  it('deletes when nobody is enrolled', async () => {
    vi.mocked(repository.findBranchById).mockResolvedValue(branch);
    vi.mocked(repository.countActiveEnrollments).mockResolvedValue(0);
    vi.mocked(repository.deleteBranch).mockResolvedValue(true);

    await expect(service.deleteBranch(ctx, BRANCH)).resolves.toBeUndefined();
  });

  it('404s before counting anything when the branch is not visible', async () => {
    vi.mocked(repository.findBranchById).mockResolvedValue(null);

    await expect(service.deleteBranch(ctx, BRANCH)).rejects.toThrow(NotFoundError);
    expect(repository.countActiveEnrollments).not.toHaveBeenCalled();
  });
});

describe('createBranch', () => {
  it('fills country from the organization default', async () => {
    vi.mocked(repository.insertBranch).mockResolvedValue(branch);

    await service.createBranch(ctx, {
      branch_name: 'Ortigas',
      line_1: '1 Emerald Ave',
      city_town: 'Pasig',
      province: 'Metro Manila',
    });

    expect(vi.mocked(repository.insertBranch).mock.calls[0]?.[0].country).toBe(
      'Philippines',
    );
  });

  it('prefers an explicit country over the default', async () => {
    vi.mocked(repository.insertBranch).mockResolvedValue(branch);

    await service.createBranch(ctx, {
      branch_name: 'Orchard',
      line_1: '1 Orchard Rd',
      city_town: 'Singapore',
      province: 'Central',
      country: 'Singapore',
    });

    expect(vi.mocked(repository.insertBranch).mock.calls[0]?.[0].country).toBe(
      'Singapore',
    );
  });
});

describe('assertBranchesExist', () => {
  it('reports which ids were not found', async () => {
    const missing = randomUUID();
    vi.mocked(repository.findExistingBranchIds).mockResolvedValue([BRANCH]);

    await expect(service.assertBranchesExist(ctx, [BRANCH, missing])).rejects.toThrow(
      NotFoundError,
    );
  });

  it('de-duplicates before checking', async () => {
    vi.mocked(repository.findExistingBranchIds).mockResolvedValue([BRANCH]);

    await service.assertBranchesExist(ctx, [BRANCH, BRANCH]);

    expect(vi.mocked(repository.findExistingBranchIds).mock.calls[0]?.[1]).toEqual([
      BRANCH,
    ]);
  });
});

describe('dialingCode', () => {
  it('maps a known country name', () => {
    expect(service.dialingCode('Philippines')).toBe('+63');
    expect(service.dialingCode('philippines')).toBe('+63');
  });

  it('returns null for an unknown country, so local formats are rejected', () => {
    expect(service.dialingCode('Atlantis')).toBeNull();
    expect(service.dialingCode(null)).toBeNull();
  });
});
