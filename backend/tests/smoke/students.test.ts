import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { asAdmin, asStaff, resetIdentities } from '../helpers/auth.js';

vi.mock('../../src/modules/student/student.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');
vi.mock('../../src/modules/branch/branch.repository.js');

const studentRepo = await import('../../src/modules/student/student.repository.js');
const organizationRepo =
  await import('../../src/modules/organization/organization.repository.js');
const branchRepo = await import('../../src/modules/branch/branch.repository.js');

const app = createApp();
const ORG = randomUUID();
const BRANCH = randomUUID();

const organization = {
  id: ORG,
  name: 'Melody Music School',
  slug: 'melody-music-school',
  status: 'active' as const,
  plan: 'free',
  billing_exempt: false,
  timezone: 'Asia/Manila',
  currency: 'PHP',
  locale: 'en-PH',
  default_country: 'Philippines',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const student = {
  id: randomUUID(),
  organization_id: ORG,
  first_name: 'Ana',
  middle_name: null,
  last_name: 'Reyes',
  phone_no: '+639171234567',
  birthdate: '2012-05-04',
  school: 'Sacred Heart',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  resetIdentities();

  vi.mocked(organizationRepo.findOrganizationById).mockResolvedValue(organization);
  vi.mocked(branchRepo.findExistingBranchIds).mockResolvedValue([BRANCH]);
  vi.mocked(studentRepo.listEnrollments).mockResolvedValue([]);
  vi.mocked(studentRepo.listGuardiansForStudent).mockResolvedValue([]);
});

describe('POST /api/v1/students', () => {
  it('creates a student and returns 201 with a Location header', async () => {
    vi.mocked(studentRepo.insertStudent).mockResolvedValue(student);

    const response = await request(app)
      .post('/api/v1/students')
      .set(asAdmin(ORG))
      .send({ first_name: 'Ana', last_name: 'Reyes', phone_no: '+639171234567' });

    expect(response.status).toBe(201);
    expect(response.headers.location).toBe(`/api/v1/students/${student.id}`);
    expect(response.body.data.first_name).toBe('Ana');
  });

  it('rejects a missing last_name with a 400 naming the field', async () => {
    const response = await request(app)
      .post('/api/v1/students')
      .set(asAdmin(ORG))
      .send({ first_name: 'Ana' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(response.body.error.details)).toContain('body.last_name');
  });

  it('rejects an unknown key rather than silently dropping it', async () => {
    const response = await request(app)
      .post('/api/v1/students')
      .set(asAdmin(ORG))
      .send({ first_name: 'Ana', last_name: 'Reyes', nickname: 'Anya' });

    expect(response.status).toBe(400);
  });

  it('refuses an organization_id supplied by the client', async () => {
    // Tenant identifiers never come from the request. `.strict()` is what makes
    // this a 400 instead of a silently ignored field.
    const response = await request(app)
      .post('/api/v1/students')
      .set(asAdmin(ORG))
      .send({ first_name: 'Ana', last_name: 'Reyes', organization_id: randomUUID() });

    expect(response.status).toBe(400);
  });

  it('returns 401 without a token', async () => {
    const response = await request(app)
      .post('/api/v1/students')
      .send({ first_name: 'Ana', last_name: 'Reyes' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('stops staff enrolling into a branch they are not assigned to', async () => {
    const otherBranch = randomUUID();
    vi.mocked(branchRepo.findExistingBranchIds).mockResolvedValue([otherBranch]);

    const response = await request(app)
      .post('/api/v1/students')
      .set(asStaff(ORG, [BRANCH]))
      .send({ first_name: 'Ana', last_name: 'Reyes', branch_ids: [otherBranch] });

    expect(response.status).toBe(403);
    expect(studentRepo.insertStudent).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/students/:id', () => {
  it('returns 404 with code NOT_FOUND for an unknown id', async () => {
    vi.mocked(studentRepo.findStudentById).mockResolvedValue(null);

    const response = await request(app)
      .get(`/api/v1/students/${randomUUID()}`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects a non-uuid id as a 400 rather than reaching the database', async () => {
    const response = await request(app)
      .get('/api/v1/students/not-a-uuid')
      .set(asAdmin(ORG));

    expect(response.status).toBe(400);
    expect(studentRepo.findStudentById).not.toHaveBeenCalled();
  });

  it('composes branches and guardians into the detail response', async () => {
    vi.mocked(studentRepo.findStudentById).mockResolvedValue(student);
    vi.mocked(studentRepo.listEnrollments).mockResolvedValue([
      {
        id: randomUUID(),
        organization_id: ORG,
        student_id: student.id,
        branch_id: BRANCH,
        status: 'active',
        enrolled_at: '2026-01-05',
        created_at: '2026-01-05T00:00:00Z',
        updated_at: '2026-01-05T00:00:00Z',
        branch_name: 'Makati',
      },
    ]);

    const response = await request(app)
      .get(`/api/v1/students/${student.id}`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(200);
    expect(response.body.data.branches).toHaveLength(1);
    expect(response.body.data.guardians).toEqual([]);
  });
});

describe('GET /api/v1/students', () => {
  it('returns a paginated envelope', async () => {
    vi.mocked(studentRepo.listStudents).mockResolvedValue({ rows: [student], total: 1 });

    const response = await request(app)
      .get('/api/v1/students?page=1&limit=20')
      .set(asAdmin(ORG));

    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({ page: 1, limit: 20, total: 1 });
  });

  it('returns 401 for an inactive profile', async () => {
    // How offboarding takes effect: the row stays for referential integrity,
    // but the account stops working on the next request.
    const response = await request(app)
      .get('/api/v1/students')
      .set(asAdmin(ORG, { profileStatus: 'inactive' }));

    expect(response.status).toBe(401);
  });

  it('serves a suspended organization normally — suspension is advisory', async () => {
    vi.mocked(studentRepo.listStudents).mockResolvedValue({ rows: [], total: 0 });

    const response = await request(app)
      .get('/api/v1/students')
      .set(asAdmin(ORG, { organizationStatus: 'suspended' }));

    expect(response.status).toBe(200);
  });

  it('caps limit so a client cannot ask for an unbounded page', async () => {
    const response = await request(app)
      .get('/api/v1/students?limit=5000')
      .set(asAdmin(ORG));

    expect(response.status).toBe(400);
  });
});
