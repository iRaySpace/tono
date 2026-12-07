import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { asAdmin, asStaff, resetIdentities } from '../helpers/auth.js';
import { aBranch, aSchool, aStudent, anEnrollment } from '../helpers/school.js';

vi.mock('../../src/modules/student/student.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');
vi.mock('../../src/modules/branch/branch.repository.js');

const studentRepo = await import('../../src/modules/student/student.repository.js');
const organizationRepo =
  await import('../../src/modules/organization/organization.repository.js');
const branchRepo = await import('../../src/modules/branch/branch.repository.js');
const profileRepo = await import('../../src/modules/profile/profile.repository.js');

const app = createApp();

let ORG: string;
let BRANCH: string;
let STUDENT: string;
let ENROLLMENT: string;

const DAY = '2026-11-03';
const markUrl = (date = DAY, student = STUDENT, branch = BRANCH) =>
  `/api/v1/branches/${branch}/attendance/${date}/students/${student}`;
const dayUrl = (date = DAY) => `/api/v1/branches/${BRANCH}/attendance?date=${date}`;

beforeEach(() => {
  vi.resetAllMocks();
  resetIdentities();

  ORG = randomUUID();
  BRANCH = randomUUID();
  STUDENT = randomUUID();
  ENROLLMENT = randomUUID();

  vi.mocked(organizationRepo.findOrganizationById).mockResolvedValue(aSchool(ORG));
  vi.mocked(branchRepo.findExistingBranchIds).mockImplementation(
    async (_ctx, ids) => ids,
  );
  vi.mocked(branchRepo.findBranchById).mockResolvedValue(aBranch(ORG, BRANCH, 'Main'));
  vi.mocked(studentRepo.findStudentById).mockResolvedValue(aStudent(ORG, STUDENT));
  vi.mocked(studentRepo.findEnrollment).mockResolvedValue(
    anEnrollment(ORG, STUDENT, BRANCH, ENROLLMENT),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('PUT /branches/:branchId/attendance/:date/students/:studentId', () => {
  it('records a mark with the names resolved server-side', async () => {
    const response = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'present' });

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      organization_id: ORG,
      enrollment_id: ENROLLMENT,
      student_id: STUDENT,
      branch_id: BRANCH,
      date: DAY,
      status: 'present',
      note: null,
      student_first_name: 'Ana',
      student_last_name: 'Reyes',
    });
  });

  it('says who marked it', async () => {
    vi.mocked(profileRepo.findProfileById).mockResolvedValue({
      first_name: 'Rosa',
      last_name: 'Cruz',
    } as never);

    const response = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'present' });

    expect(response.body.data.marked_by_name).toBe('Rosa Cruz');
  });

  it('records one mark for a double-pressed Check in', async () => {
    const headers = asAdmin(ORG);
    const first = await request(app)
      .put(markUrl())
      .set(headers)
      .send({ status: 'present' });
    const second = await request(app)
      .put(markUrl())
      .set(headers)
      .send({ status: 'present' });

    expect(second.status).toBe(200);
    expect(second.body.data.id).toBe(first.body.data.id);

    const day = await request(app).get(dayUrl()).set(headers);
    expect(day.body.data).toHaveLength(1);
  });

  it('keeps the check-in time when only the note is edited', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-11-03T01:00:00Z');
    const headers = asAdmin(ORG);
    const first = await request(app)
      .put(markUrl())
      .set(headers)
      .send({ status: 'present' });

    vi.setSystemTime('2026-11-03T02:00:00Z');
    const edited = await request(app)
      .put(markUrl())
      .set(headers)
      .send({ status: 'present', note: '  Came late  ' });

    expect(edited.body.data.note).toBe('Came late');
    expect(edited.body.data.marked_at).toBe(first.body.data.marked_at);
    expect(edited.body.data.updated_at).not.toBe(first.body.data.updated_at);
  });

  it('moves the time and the marker when the status changes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-11-03T01:00:00Z');
    const first = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'present' });

    vi.setSystemTime('2026-11-03T02:00:00Z');
    const changed = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'excused', note: 'Parent called' });

    expect(changed.body.data.id).toBe(first.body.data.id);
    expect(changed.body.data.marked_at).toBe('2026-11-03T02:00:00.000Z');
    expect(changed.body.data.marked_by).not.toBe(first.body.data.marked_by);
  });

  it('replaces the whole mark, so an absent note clears it', async () => {
    const headers = asAdmin(ORG);
    await request(app)
      .put(markUrl())
      .set(headers)
      .send({ status: 'absent', note: 'Sick' });

    const replaced = await request(app)
      .put(markUrl())
      .set(headers)
      .send({ status: 'absent' });

    expect(replaced.body.data.note).toBeNull();
  });

  it('allows today at the school while the server’s day is still yesterday', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-11-07T16:30:00Z');

    const today = await request(app)
      .put(markUrl('2026-11-08'))
      .set(asAdmin(ORG))
      .send({ status: 'present' });
    const tomorrow = await request(app)
      .put(markUrl('2026-11-09'))
      .set(asAdmin(ORG))
      .send({ status: 'present' });

    expect(today.status).toBe(200);
    expect(tomorrow.status).toBe(400);
    expect(tomorrow.body.error.details[0].path).toBe('params.date');
  });

  it('refuses a date that does not exist', async () => {
    const response = await request(app)
      .put(markUrl('2026-02-30'))
      .set(asAdmin(ORG))
      .send({ status: 'present' });

    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body.error.details)).toContain('params.date');
  });

  it('refuses an unknown status and an unknown key', async () => {
    const badStatus = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'late' });
    const extraKey = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'present', organization_id: randomUUID() });

    expect(badStatus.status).toBe(400);
    expect(badStatus.body.error.details[0].path).toBe('body.status');
    expect(extraKey.status).toBe(400);
    expect(extraKey.body.error.details[0].path).toBe('body');
  });

  it('answers 404 for a student not enrolled at this branch', async () => {
    vi.mocked(studentRepo.findEnrollment).mockResolvedValue(null);

    const response = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'present' });

    expect(response.status).toBe(404);
  });

  it('answers 409 when that enrollment is not active', async () => {
    vi.mocked(studentRepo.findEnrollment).mockResolvedValue(
      anEnrollment(ORG, STUDENT, BRANCH, ENROLLMENT, { status: 'inactive' }),
    );

    const response = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'present' });

    expect(response.status).toBe(409);
  });

  it('stops staff marking at a branch they are not assigned to', async () => {
    const response = await request(app)
      .put(markUrl())
      .set(asStaff(ORG, [randomUUID()]))
      .send({ status: 'present' });

    expect(response.status).toBe(403);
  });

  it('answers 404 for another school’s branch', async () => {
    vi.mocked(branchRepo.findExistingBranchIds).mockResolvedValue([]);

    const response = await request(app)
      .put(markUrl())
      .set(asAdmin(ORG))
      .send({ status: 'present' });

    expect(response.status).toBe(404);
  });

  it('returns 401 without a token', async () => {
    expect((await request(app).put(markUrl()).send({ status: 'present' })).status).toBe(
      401,
    );
  });
});

describe('GET /branches/:branchId/attendance', () => {
  it('returns the day newest first, unpaginated', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-11-03T01:00:00Z');
    const other = randomUUID();
    const headers = asAdmin(ORG);

    await request(app).put(markUrl()).set(headers).send({ status: 'present' });
    vi.setSystemTime('2026-11-03T02:00:00Z');
    await request(app).put(markUrl(DAY, other)).set(headers).send({ status: 'absent' });

    const response = await request(app).get(dayUrl()).set(headers);

    expect(response.status).toBe(200);
    expect(response.body.meta).toBeUndefined();
    expect(
      response.body.data.map((mark: { student_id: string }) => mark.student_id),
    ).toEqual([other, STUDENT]);
  });

  it('only returns that day', async () => {
    const headers = asAdmin(ORG);
    await request(app)
      .put(markUrl('2026-11-02'))
      .set(headers)
      .send({ status: 'present' });

    expect((await request(app).get(dayUrl()).set(headers)).body.data).toEqual([]);
  });

  it('requires a date', async () => {
    const response = await request(app)
      .get(`/api/v1/branches/${BRANCH}/attendance`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].path).toBe('query.date');
  });

  it('answers 404 for a branch the caller cannot see', async () => {
    vi.mocked(branchRepo.findBranchById).mockResolvedValue(null);

    expect(
      (
        await request(app)
          .get(dayUrl())
          .set(asStaff(ORG, [randomUUID()]))
      ).status,
    ).toBe(404);
  });

  it('never shows one school’s marks to another', async () => {
    await request(app).put(markUrl()).set(asAdmin(ORG)).send({ status: 'present' });

    const otherSchool = await request(app).get(dayUrl()).set(asAdmin(randomUUID()));

    expect(otherSchool.body.data).toEqual([]);
  });
});

describe('DELETE /branches/:branchId/attendance/:date/students/:studentId', () => {
  it('clears the mark', async () => {
    const headers = asAdmin(ORG);
    await request(app).put(markUrl()).set(headers).send({ status: 'present' });

    expect((await request(app).delete(markUrl()).set(headers)).status).toBe(204);
    expect((await request(app).get(dayUrl()).set(headers)).body.data).toEqual([]);
  });

  it('answers 204 when there was no mark, so a racing Undo cannot fail', async () => {
    expect((await request(app).delete(markUrl()).set(asAdmin(ORG))).status).toBe(204);
  });

  it('stops staff clearing at a branch they are not assigned to', async () => {
    expect(
      (
        await request(app)
          .delete(markUrl())
          .set(asStaff(ORG, [randomUUID()]))
      ).status,
    ).toBe(403);
  });
});

describe('in production', () => {
  it('is not mounted, because a restart would lose what it was given', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    vi.resetModules();
    const { createApp: create } = await import('../../src/app.js');
    process.env.NODE_ENV = previous;
    vi.resetModules();

    const response = await request(create()).get(dayUrl()).set(asAdmin(ORG));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
