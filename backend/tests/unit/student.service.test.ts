import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, ForbiddenError, NotFoundError } from '../../src/common/errors.js';
import type { TenantContext } from '../../src/common/tenant.js';

vi.mock('../../src/modules/student/student.repository.js');
vi.mock('../../src/modules/guardian/guardian.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');
vi.mock('../../src/modules/branch/branch.repository.js');

const repository = await import('../../src/modules/student/student.repository.js');
const guardianRepository =
  await import('../../src/modules/guardian/guardian.repository.js');
const organizationRepository =
  await import('../../src/modules/organization/organization.repository.js');
const branchRepository = await import('../../src/modules/branch/branch.repository.js');
const service = await import('../../src/modules/student/student.service.js');

const ORG = randomUUID();
const BRANCH_A = randomUUID();
const BRANCH_B = randomUUID();
const STUDENT = randomUUID();
const GUARDIAN = randomUUID();

const adminCtx: TenantContext = {
  organizationId: ORG,
  branchIds: null,
  role: 'admin',
  userId: randomUUID(),
};

const staffCtx: TenantContext = {
  organizationId: ORG,
  branchIds: [BRANCH_A],
  role: 'staff',
  userId: randomUUID(),
};

const student = {
  id: STUDENT,
  organization_id: ORG,
  first_name: 'Ana',
  middle_name: null,
  last_name: 'Reyes',
  phone_no: null,
  birthdate: null,
  school: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const guardian = {
  id: GUARDIAN,
  organization_id: ORG,
  first_name: 'Maria',
  middle_name: null,
  last_name: 'Reyes',
  phone_no: '+639171234567',
  email: null,
  line_1: null,
  line_2: null,
  city_town: null,
  province: null,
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

  vi.mocked(branchRepository.findExistingBranchIds).mockImplementation(
    async (_ctx, ids) => ids,
  );
  vi.mocked(repository.listEnrollments).mockResolvedValue([]);
  vi.mocked(repository.listGuardiansForStudent).mockResolvedValue([]);
  vi.mocked(repository.findStudentById).mockResolvedValue(student);
});

describe('createStudent', () => {
  it('normalizes phone_no to E.164 before calling the repository', async () => {
    vi.mocked(repository.insertStudent).mockResolvedValue(student);

    await service.createStudent(adminCtx, {
      first_name: 'Ana',
      last_name: 'Reyes',
      phone_no: '0917 123 4567',
    });

    expect(vi.mocked(repository.insertStudent).mock.calls[0]?.[0].phone_no).toBe(
      '+639171234567',
    );
  });

  it('stamps the organization from the context, never from input', async () => {
    vi.mocked(repository.insertStudent).mockResolvedValue(student);

    await service.createStudent(adminCtx, { first_name: 'Ana', last_name: 'Reyes' });

    expect(vi.mocked(repository.insertStudent).mock.calls[0]?.[0].organization_id).toBe(
      ORG,
    );
  });

  it('validates branches before creating the student', async () => {
    // A student who exists but failed to enrol is a worse outcome than a
    // rejected request, so nothing is written until the branches check out.
    vi.mocked(branchRepository.findExistingBranchIds).mockResolvedValue([]);

    await expect(
      service.createStudent(adminCtx, {
        first_name: 'Ana',
        last_name: 'Reyes',
        branch_ids: [randomUUID()],
      }),
    ).rejects.toThrow(NotFoundError);

    expect(repository.insertStudent).not.toHaveBeenCalled();
  });

  it('stops staff enrolling into a branch they do not work at', async () => {
    await expect(
      service.createStudent(staffCtx, {
        first_name: 'Ana',
        last_name: 'Reyes',
        branch_ids: [BRANCH_B],
      }),
    ).rejects.toThrow(ForbiddenError);

    expect(repository.insertStudent).not.toHaveBeenCalled();
  });

  it('enrols the student at each requested branch', async () => {
    vi.mocked(repository.insertStudent).mockResolvedValue(student);

    await service.createStudent(adminCtx, {
      first_name: 'Ana',
      last_name: 'Reyes',
      branch_ids: [BRANCH_A, BRANCH_B],
    });

    expect(repository.insertEnrollment).toHaveBeenCalledTimes(2);
  });
});

describe('enrollStudent', () => {
  it('rejects a duplicate enrollment with ConflictError', async () => {
    vi.mocked(repository.findEnrollment).mockResolvedValue({
      id: randomUUID(),
      organization_id: ORG,
      student_id: STUDENT,
      branch_id: BRANCH_A,
      status: 'active',
      enrolled_at: '2026-01-01',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });

    await expect(
      service.enrollStudent(adminCtx, STUDENT, { branch_id: BRANCH_A }),
    ).rejects.toThrow(ConflictError);
  });

  it('refuses a staff enrollment into an unassigned branch', async () => {
    vi.mocked(repository.findEnrollment).mockResolvedValue(null);

    await expect(
      service.enrollStudent(staffCtx, STUDENT, { branch_id: BRANCH_B }),
    ).rejects.toThrow(ForbiddenError);

    expect(repository.insertEnrollment).not.toHaveBeenCalled();
  });

  it('404s for a student the caller cannot see, before touching branches', async () => {
    vi.mocked(repository.findStudentById).mockResolvedValue(null);

    await expect(
      service.enrollStudent(adminCtx, STUDENT, { branch_id: BRANCH_A }),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('attachGuardian', () => {
  beforeEach(() => {
    vi.mocked(guardianRepository.findGuardianById).mockResolvedValue(guardian);
    vi.mocked(repository.listGuardiansForStudent).mockResolvedValue([
      { ...guardian, relationship: 'mother', is_primary: false },
    ]);
  });

  it('rejects a duplicate link with ConflictError', async () => {
    vi.mocked(repository.findGuardianLink).mockResolvedValue({
      organization_id: ORG,
      student_id: STUDENT,
      guardian_id: GUARDIAN,
      relationship: 'mother',
      is_primary: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });

    await expect(
      service.attachGuardian(adminCtx, STUDENT, { guardian_id: GUARDIAN }),
    ).rejects.toThrow(ConflictError);

    expect(repository.linkGuardian).not.toHaveBeenCalled();
  });

  it('404s when the guardian belongs to another organization', async () => {
    vi.mocked(repository.findGuardianLink).mockResolvedValue(null);
    vi.mocked(guardianRepository.findGuardianById).mockResolvedValue(null);

    await expect(
      service.attachGuardian(adminCtx, STUDENT, { guardian_id: randomUUID() }),
    ).rejects.toThrow(NotFoundError);
  });

  it('defaults the relationship rather than requiring one', async () => {
    vi.mocked(repository.findGuardianLink).mockResolvedValue(null);

    await service.attachGuardian(adminCtx, STUDENT, { guardian_id: GUARDIAN });

    expect(vi.mocked(repository.linkGuardian).mock.calls[0]?.[3]).toBe('guardian');
  });

  it('creates a guardian inline and links it in one call', async () => {
    vi.mocked(repository.findGuardianLink).mockResolvedValue(null);
    vi.mocked(guardianRepository.insertGuardian).mockResolvedValue(guardian);

    await service.attachGuardian(adminCtx, STUDENT, {
      guardian: {
        first_name: 'Maria',
        last_name: 'Reyes',
        phone_no: '0917 123 4567',
      },
      relationship: 'mother',
    });

    // Inline creation goes through the same normalization as a direct POST.
    expect(vi.mocked(guardianRepository.insertGuardian).mock.calls[0]?.[0].phone_no).toBe(
      '+639171234567',
    );
    expect(repository.linkGuardian).toHaveBeenCalled();
  });
});

describe('updateGuardianLink', () => {
  it('promotes a new primary through the write that demotes the old one', async () => {
    // `student_guardians_one_primary` is a partial unique index, so demote and
    // promote have to happen in one transaction — there is no ordering of two
    // statements that avoids either a failure or a two-primary window.
    vi.mocked(repository.findGuardianLink).mockResolvedValue({
      organization_id: ORG,
      student_id: STUDENT,
      guardian_id: GUARDIAN,
      relationship: 'mother',
      is_primary: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });
    vi.mocked(repository.listGuardiansForStudent).mockResolvedValue([
      { ...guardian, relationship: 'mother', is_primary: true },
    ]);

    await service.updateGuardianLink(adminCtx, STUDENT, GUARDIAN, { is_primary: true });

    expect(vi.mocked(repository.linkGuardian).mock.calls[0]?.[4]).toBe(true);
  });

  it('keeps the existing relationship when only is_primary changes', async () => {
    vi.mocked(repository.findGuardianLink).mockResolvedValue({
      organization_id: ORG,
      student_id: STUDENT,
      guardian_id: GUARDIAN,
      relationship: 'father',
      is_primary: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });
    vi.mocked(repository.listGuardiansForStudent).mockResolvedValue([
      { ...guardian, relationship: 'father', is_primary: true },
    ]);

    await service.updateGuardianLink(adminCtx, STUDENT, GUARDIAN, { is_primary: true });

    expect(vi.mocked(repository.linkGuardian).mock.calls[0]?.[3]).toBe('father');
  });

  it('404s when the guardian is not linked to this student', async () => {
    vi.mocked(repository.findGuardianLink).mockResolvedValue(null);

    await expect(
      service.updateGuardianLink(adminCtx, STUDENT, GUARDIAN, { is_primary: true }),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('deleteStudent', () => {
  it('soft deletes rather than removing the row', async () => {
    vi.mocked(repository.softDeleteStudent).mockResolvedValue(true);

    await service.deleteStudent(adminCtx, STUDENT);

    expect(repository.softDeleteStudent).toHaveBeenCalledWith(adminCtx, STUDENT);
  });

  it('404s for a student the caller cannot see', async () => {
    vi.mocked(repository.findStudentById).mockResolvedValue(null);

    await expect(service.deleteStudent(adminCtx, STUDENT)).rejects.toThrow(NotFoundError);
    expect(repository.softDeleteStudent).not.toHaveBeenCalled();
  });
});
