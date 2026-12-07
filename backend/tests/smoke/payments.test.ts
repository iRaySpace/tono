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

const app = createApp();

let ORG: string;
let BRANCH_A: string;
let BRANCH_B: string;
let STUDENT: string;
let ENROLLMENT_A: string;
let ENROLLMENT_B: string;

const paymentsUrl = () => `/api/v1/students/${STUDENT}/payments`;
const body = (overrides: Record<string, unknown> = {}) => ({
  enrollment_id: ENROLLMENT_A,
  amount: '1500',
  paid_on: '2026-03-10',
  method: 'cash',
  ...overrides,
});

beforeEach(() => {
  vi.resetAllMocks();
  resetIdentities();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime('2026-11-08T04:00:00Z');

  ORG = randomUUID();
  BRANCH_A = randomUUID();
  BRANCH_B = randomUUID();
  STUDENT = randomUUID();
  ENROLLMENT_A = randomUUID();
  ENROLLMENT_B = randomUUID();

  vi.mocked(organizationRepo.findOrganizationById).mockResolvedValue(aSchool(ORG));
  vi.mocked(studentRepo.findStudentById).mockResolvedValue(aStudent(ORG, STUDENT));
  vi.mocked(studentRepo.findEnrollmentById).mockImplementation(
    async (_ctx, _student, id) => {
      if (id === ENROLLMENT_A) return anEnrollment(ORG, STUDENT, BRANCH_A, ENROLLMENT_A);
      if (id === ENROLLMENT_B) return anEnrollment(ORG, STUDENT, BRANCH_B, ENROLLMENT_B);
      return null;
    },
  );
  vi.mocked(branchRepo.listBranches).mockImplementation(async (ctx) => {
    const all = [aBranch(ORG, BRANCH_A, 'Annex'), aBranch(ORG, BRANCH_B, 'Main')];
    const rows = ctx.branchIds ? all.filter((b) => ctx.branchIds?.includes(b.id)) : all;
    return { rows, total: rows.length };
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('POST /students/:id/payments', () => {
  it('records a payment, copying the school’s currency', async () => {
    const response = await request(app)
      .post(paymentsUrl())
      .set(asAdmin(ORG))
      .send(body({ reference: ' OR-1 ', note: 'First month' }));

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      organization_id: ORG,
      enrollment_id: ENROLLMENT_A,
      amount: '1500.00',
      currency: 'PHP',
      paid_on: '2026-03-10',
      method: 'cash',
      reference: 'OR-1',
      note: 'First month',
      voided_at: null,
      voided_by: null,
      voided_by_name: null,
      void_reason: null,
    });
  });

  it.each([
    ['commas', '1,500'],
    ['zero', '0.00'],
    ['a negative', '-5'],
    ['too many digits', '12345678901'],
  ])('refuses %s at body.amount', async (_label, amount) => {
    const response = await request(app)
      .post(paymentsUrl())
      .set(asAdmin(ORG))
      .send(body({ amount }));

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].path).toBe('body.amount');
  });

  it('refuses more decimals than the currency has', async () => {
    const response = await request(app)
      .post(paymentsUrl())
      .set(asAdmin(ORG))
      .send(body({ amount: '10.123' }));

    expect(response.status).toBe(400);
    expect(response.body.error.details[0]).toMatchObject({
      path: 'body.amount',
      message: 'Use at most 2 decimal places.',
    });
  });

  it('writes a whole-unit currency without a point', async () => {
    vi.mocked(organizationRepo.findOrganizationById).mockResolvedValue(
      aSchool(ORG, { currency: 'JPY' }),
    );

    const response = await request(app)
      .post(paymentsUrl())
      .set(asAdmin(ORG))
      .send(body({ amount: '1500' }));

    expect(response.body.data.amount).toBe('1500');
  });

  it('refuses a payment dated after today at the school', async () => {
    const response = await request(app)
      .post(paymentsUrl())
      .set(asAdmin(ORG))
      .send(body({ paid_on: '2026-11-09' }));

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].path).toBe('body.paid_on');
  });

  it('reports every problem at once', async () => {
    const response = await request(app)
      .post(paymentsUrl())
      .set(asAdmin(ORG))
      .send(body({ amount: '1.234', paid_on: '2026-11-09' }));

    expect(response.body.error.details).toHaveLength(2);
  });

  it.each(['currency', 'organization_id', 'recorded_by'])(
    'refuses %s from the client',
    async (key) => {
      const response = await request(app)
        .post(paymentsUrl())
        .set(asAdmin(ORG))
        .send(body({ [key]: 'x' }));

      expect(response.status).toBe(400);
      expect(response.body.error.details[0].path).toBe('body');
    },
  );

  it('answers 404 for an enrollment that is not this student’s', async () => {
    const response = await request(app)
      .post(paymentsUrl())
      .set(asAdmin(ORG))
      .send(body({ enrollment_id: randomUUID() }));

    expect(response.status).toBe(404);
  });

  it('answers 404 for a student the caller cannot see', async () => {
    vi.mocked(studentRepo.findStudentById).mockResolvedValue(null);

    expect(
      (await request(app).post(paymentsUrl()).set(asAdmin(ORG)).send(body())).status,
    ).toBe(404);
  });

  it('answers 403 for an enrollment at a branch staff are not assigned to', async () => {
    const response = await request(app)
      .post(paymentsUrl())
      .set(asStaff(ORG, [BRANCH_A]))
      .send(body({ enrollment_id: ENROLLMENT_B }));

    expect(response.status).toBe(403);
  });
});

describe('GET /students/:id/payments', () => {
  it('orders by date paid, then latest recorded, and keeps voided ones', async () => {
    const headers = asAdmin(ORG);
    const older = await request(app).post(paymentsUrl()).set(headers).send(body());
    const newer = await request(app)
      .post(paymentsUrl())
      .set(headers)
      .send(body({ paid_on: '2026-04-01' }));
    const sameDayLater = await request(app).post(paymentsUrl()).set(headers).send(body());
    await request(app)
      .post(`${paymentsUrl()}/${older.body.data.id}/void`)
      .set(headers)
      .send({ reason: 'Mistake' });

    const response = await request(app).get(paymentsUrl()).set(headers);

    expect(response.body.meta).toEqual({ page: 1, limit: 20, total: 3 });
    expect(response.body.data.map((p: { id: string }) => p.id)).toEqual([
      newer.body.data.id,
      sameDayLater.body.data.id,
      older.body.data.id,
    ]);
  });

  it('pages', async () => {
    const headers = asAdmin(ORG);
    await request(app).post(paymentsUrl()).set(headers).send(body());
    await request(app).post(paymentsUrl()).set(headers).send(body());

    const response = await request(app)
      .get(`${paymentsUrl()}?page=2&limit=1`)
      .set(headers);

    expect(response.body.data).toHaveLength(1);
    expect(response.body.meta).toEqual({ page: 2, limit: 1, total: 2 });
  });

  it('shows staff only their own branches’ payments, with an exact total', async () => {
    const admin = asAdmin(ORG);
    await request(app).post(paymentsUrl()).set(admin).send(body());
    await request(app)
      .post(paymentsUrl())
      .set(admin)
      .send(body({ enrollment_id: ENROLLMENT_B }));

    const response = await request(app)
      .get(paymentsUrl())
      .set(asStaff(ORG, [BRANCH_A]));

    expect(response.body.meta.total).toBe(1);
    expect(response.body.data[0].enrollment_id).toBe(ENROLLMENT_A);
  });

  it('never shows one school’s payments to another', async () => {
    await request(app).post(paymentsUrl()).set(asAdmin(ORG)).send(body());

    const response = await request(app).get(paymentsUrl()).set(asAdmin(randomUUID()));

    expect(response.body.data).toEqual([]);
  });

  it('answers 404 for a student the caller cannot see', async () => {
    vi.mocked(studentRepo.findStudentById).mockResolvedValue(null);

    expect((await request(app).get(paymentsUrl()).set(asAdmin(ORG))).status).toBe(404);
  });
});

describe('POST /students/:id/payments/:paymentId/void', () => {
  async function aPayment(overrides: Record<string, unknown> = {}): Promise<string> {
    const created = await request(app)
      .post(paymentsUrl())
      .set(asAdmin(ORG))
      .send(body(overrides));
    return created.body.data.id;
  }

  it('voids the payment, keeping the row and the reason', async () => {
    const id = await aPayment();

    const response = await request(app)
      .post(`${paymentsUrl()}/${id}/void`)
      .set(asAdmin(ORG))
      .send({ reason: '  Wrong student ' });

    expect(response.status).toBe(200);
    expect(response.body.data.void_reason).toBe('Wrong student');
    expect(response.body.data.voided_at).toEqual(expect.any(String));
    expect(response.body.data.amount).toBe('1500.00');
  });

  it('answers 409 the second time', async () => {
    const id = await aPayment();
    const headers = asAdmin(ORG);
    await request(app)
      .post(`${paymentsUrl()}/${id}/void`)
      .set(headers)
      .send({ reason: 'x' });

    const again = await request(app)
      .post(`${paymentsUrl()}/${id}/void`)
      .set(headers)
      .send({ reason: 'y' });

    expect(again.status).toBe(409);
  });

  it('lets only one of two simultaneous voids win', async () => {
    const id = await aPayment();
    const headers = asAdmin(ORG);

    const results = await Promise.all([
      request(app).post(`${paymentsUrl()}/${id}/void`).set(headers).send({ reason: 'a' }),
      request(app).post(`${paymentsUrl()}/${id}/void`).set(headers).send({ reason: 'b' }),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  });

  it('answers 404 for a payment on another student', async () => {
    const id = await aPayment();

    const response = await request(app)
      .post(`/api/v1/students/${randomUUID()}/payments/${id}/void`)
      .set(asAdmin(ORG))
      .send({ reason: 'x' });

    expect(response.status).toBe(404);
  });

  it('requires a reason', async () => {
    const id = await aPayment();

    const response = await request(app)
      .post(`${paymentsUrl()}/${id}/void`)
      .set(asAdmin(ORG))
      .send({ reason: '   ' });

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].path).toBe('body.reason');
  });

  it('lets staff void at their own branch, and not at another (403)', async () => {
    const own = await aPayment();
    const other = await aPayment({ enrollment_id: ENROLLMENT_B });
    const staff = asStaff(ORG, [BRANCH_A]);

    expect(
      (
        await request(app)
          .post(`${paymentsUrl()}/${own}/void`)
          .set(staff)
          .send({ reason: 'x' })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`${paymentsUrl()}/${other}/void`)
          .set(staff)
          .send({ reason: 'x' })
      ).status,
    ).toBe(403);
  });
});

describe('GET /payments/summary', () => {
  const summaryUrl = (query = 'from=2026-01&to=2026-03') =>
    `/api/v1/payments/summary?${query}`;

  it('has every month and branch, zero where nothing was collected', async () => {
    const headers = asAdmin(ORG);
    await request(app)
      .post(paymentsUrl())
      .set(headers)
      .send(body({ amount: '0.10', paid_on: '2026-02-03' }));
    await request(app)
      .post(paymentsUrl())
      .set(headers)
      .send(body({ amount: '0.20', paid_on: '2026-02-20' }));
    await request(app)
      .post(paymentsUrl())
      .set(headers)
      .send(body({ enrollment_id: ENROLLMENT_B, amount: '5', paid_on: '2026-03-01' }));

    const response = await request(app).get(summaryUrl()).set(headers);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      currency: 'PHP',
      from: '2026-01',
      to: '2026-03',
      branches: [
        { branch_id: BRANCH_A, branch_name: 'Annex', total: '0.30' },
        { branch_id: BRANCH_B, branch_name: 'Main', total: '5.00' },
      ],
      months: [
        {
          month: '2026-01',
          total: '0.00',
          by_branch: [
            { branch_id: BRANCH_A, amount: '0.00' },
            { branch_id: BRANCH_B, amount: '0.00' },
          ],
        },
        {
          month: '2026-02',
          total: '0.30',
          by_branch: [
            { branch_id: BRANCH_A, amount: '0.30' },
            { branch_id: BRANCH_B, amount: '0.00' },
          ],
        },
        {
          month: '2026-03',
          total: '5.00',
          by_branch: [
            { branch_id: BRANCH_A, amount: '0.00' },
            { branch_id: BRANCH_B, amount: '5.00' },
          ],
        },
      ],
      total: '5.30',
    });
  });

  it('leaves out voided payments and months outside the range', async () => {
    const headers = asAdmin(ORG);
    const voided = await request(app)
      .post(paymentsUrl())
      .set(headers)
      .send(body({ paid_on: '2026-02-03' }));
    await request(app)
      .post(`${paymentsUrl()}/${voided.body.data.id}/void`)
      .set(headers)
      .send({ reason: 'x' });
    await request(app)
      .post(paymentsUrl())
      .set(headers)
      .send(body({ paid_on: '2025-12-31' }));

    expect((await request(app).get(summaryUrl()).set(headers)).body.data.total).toBe(
      '0.00',
    );
  });

  it('spans a year boundary', async () => {
    const response = await request(app)
      .get(summaryUrl('from=2025-11&to=2026-02'))
      .set(asAdmin(ORG));

    expect(response.body.data.months.map((m: { month: string }) => m.month)).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });

  it('narrows to one branch', async () => {
    const headers = asAdmin(ORG);
    await request(app)
      .post(paymentsUrl())
      .set(headers)
      .send(body({ paid_on: '2026-02-03' }));

    const response = await request(app)
      .get(summaryUrl(`from=2026-01&to=2026-03&branch_id=${BRANCH_B}`))
      .set(headers);

    expect(
      response.body.data.branches.map((b: { branch_id: string }) => b.branch_id),
    ).toEqual([BRANCH_B]);
    expect(response.body.data.total).toBe('0.00');
  });

  it('narrows to nothing for a branch the caller cannot see, without confirming it', async () => {
    const response = await request(app)
      .get(summaryUrl(`from=2026-01&to=2026-03&branch_id=${BRANCH_B}`))
      .set(asStaff(ORG, [BRANCH_A]));

    expect(response.status).toBe(200);
    expect(response.body.data.branches).toEqual([]);
    expect(response.body.data.months[0].by_branch).toEqual([]);
    expect(response.body.data.total).toBe('0.00');
  });

  it('shows staff only their own branches', async () => {
    const admin = asAdmin(ORG);
    await request(app)
      .post(paymentsUrl())
      .set(admin)
      .send(body({ paid_on: '2026-02-03' }));
    await request(app)
      .post(paymentsUrl())
      .set(admin)
      .send(body({ enrollment_id: ENROLLMENT_B, paid_on: '2026-02-03' }));

    const response = await request(app)
      .get(summaryUrl())
      .set(asStaff(ORG, [BRANCH_A]));

    expect(response.body.data.total).toBe('1500.00');
  });

  it.each([
    ['backwards', 'from=2026-03&to=2026-01', 'query.to'],
    ['over 36 months', 'from=2023-01&to=2026-01', 'query.to'],
    ['a bad month', 'from=2026-13&to=2026-14', 'query.from'],
    ['a missing end', 'from=2026-01', 'query.to'],
    ['an unknown parameter', 'from=2026-01&to=2026-02&year=2026', 'query'],
  ])('refuses %s', async (_label, query, path) => {
    const response = await request(app).get(summaryUrl(query)).set(asAdmin(ORG));

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].path).toBe(path);
  });

  it('accepts exactly 36 months', async () => {
    const response = await request(app)
      .get(summaryUrl('from=2023-01&to=2025-12'))
      .set(asAdmin(ORG));

    expect(response.status).toBe(200);
    expect(response.body.data.months).toHaveLength(36);
  });
});
