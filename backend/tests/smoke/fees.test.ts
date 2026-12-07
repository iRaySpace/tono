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
const ITEMS = '/api/v1/price-items';

let ORG: string;
let BRANCH_A: string;
let BRANCH_B: string;
let STUDENT: string;
let ENROLLMENT_A: string;
let ENROLLMENT_B: string;

const chargesUrl = () => `/api/v1/students/${STUDENT}/charges`;
const balanceUrl = () => `/api/v1/students/${STUDENT}/balance`;
const paymentsUrl = () => `/api/v1/students/${STUDENT}/payments`;
const markUrl = (date: string) =>
  `/api/v1/branches/${BRANCH_A}/attendance/${date}/students/${STUDENT}`;

const PACKAGE = { kind: 'package', name: '8 lessons', price: '4500', lessons: 8 };
const FEE = { kind: 'fee', name: 'Registration', price: '1500' };

async function anItem(item: Record<string, unknown>): Promise<string> {
  const response = await request(app).post(ITEMS).set(asAdmin(ORG)).send(item);
  expect(response.status).toBe(201);
  return response.body.data.id;
}

async function charge(itemId: string, overrides: Record<string, unknown> = {}) {
  return request(app)
    .post(chargesUrl())
    .set(asAdmin(ORG))
    .send({
      enrollment_id: ENROLLMENT_A,
      price_item_id: itemId,
      amount: '4500',
      charged_on: '2026-01-05',
      ...overrides,
    });
}

const aPackageCharge = (itemId: string, overrides: Record<string, unknown> = {}) =>
  charge(itemId, { lessons: 2, expires_on: null, ...overrides });

const present = (date: string) =>
  request(app).put(markUrl(date)).set(asAdmin(ORG)).send({ status: 'present' });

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
  vi.mocked(branchRepo.findExistingBranchIds).mockImplementation(
    async (_ctx, ids) => ids,
  );
  vi.mocked(branchRepo.findBranchById).mockResolvedValue(aBranch(ORG, BRANCH_A, 'Main'));
  vi.mocked(studentRepo.findStudentById).mockResolvedValue(aStudent(ORG, STUDENT));
  vi.mocked(studentRepo.findEnrollment).mockResolvedValue(
    anEnrollment(ORG, STUDENT, BRANCH_A, ENROLLMENT_A),
  );
  vi.mocked(studentRepo.findEnrollmentById).mockImplementation(
    async (_ctx, _student, id) => {
      if (id === ENROLLMENT_A) return anEnrollment(ORG, STUDENT, BRANCH_A, ENROLLMENT_A);
      if (id === ENROLLMENT_B) return anEnrollment(ORG, STUDENT, BRANCH_B, ENROLLMENT_B);
      return null;
    },
  );
  vi.mocked(studentRepo.listEnrollments).mockImplementation(async (ctx) =>
    [
      anEnrollment(ORG, STUDENT, BRANCH_A, ENROLLMENT_A),
      anEnrollment(ORG, STUDENT, BRANCH_B, ENROLLMENT_B),
    ].filter(
      (enrollment) => !ctx.branchIds || ctx.branchIds.includes(enrollment.branch_id),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the price list', () => {
  it('adds a package, with the school’s currency and no charges yet', async () => {
    const response = await request(app)
      .post(ITEMS)
      .set(asAdmin(ORG))
      .send({ ...PACKAGE, valid_for: 2, valid_unit: 'months' });

    expect(response.status).toBe(201);
    expect(response.headers.location).toBe(`${ITEMS}/${response.body.data.id}`);
    expect(response.body.data).toMatchObject({
      organization_id: ORG,
      kind: 'package',
      price: '4500.00',
      currency: 'PHP',
      lessons: 8,
      valid_for: 2,
      valid_unit: 'months',
      charge_count: 0,
      archived_at: null,
    });
  });

  it('refuses staff before looking at what they sent', async () => {
    const response = await request(app)
      .post(ITEMS)
      .set(asStaff(ORG, [BRANCH_A]))
      .send({ nonsense: true });

    expect(response.status).toBe(403);
  });

  it.each([
    ['a fee with lessons', { ...FEE, lessons: 4 }, 'body.lessons'],
    ['a fee with a validity', { ...FEE, valid_for: 2 }, 'body.valid_for'],
    [
      'a package without lessons',
      { kind: 'package', name: 'P', price: '1' },
      'body.lessons',
    ],
    ['a validity without a unit', { ...PACKAGE, valid_for: 2 }, 'body.valid_unit'],
    ['a unit without a validity', { ...PACKAGE, valid_unit: 'weeks' }, 'body.valid_unit'],
    ['101 lessons', { ...PACKAGE, lessons: 101 }, 'body.lessons'],
    ['a client currency', { ...FEE, currency: 'USD' }, 'body'],
  ])('refuses %s', async (_label, item, path) => {
    const response = await request(app).post(ITEMS).set(asAdmin(ORG)).send(item);

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].path).toBe(path);
  });

  it('refuses a name already on the list, ignoring case', async () => {
    await anItem(FEE);

    const response = await request(app)
      .post(ITEMS)
      .set(asAdmin(ORG))
      .send({ ...FEE, name: 'REGISTRATION' });

    expect(response.status).toBe(409);
  });

  it('lets only one of two simultaneous adds take a name', async () => {
    const headers = asAdmin(ORG);

    const results = await Promise.all([
      request(app).post(ITEMS).set(headers).send(FEE),
      request(app).post(ITEMS).set(headers).send(FEE),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  });

  it('lists packages first, then fees, each by name, without archived ones', async () => {
    await anItem({ ...FEE, name: 'Zither fee' });
    await anItem({ ...FEE, name: 'Book' });
    await anItem(PACKAGE);
    const archived = await anItem({ ...FEE, name: 'Old' });
    await request(app).post(`${ITEMS}/${archived}/archive`).set(asAdmin(ORG));

    const response = await request(app)
      .get(ITEMS)
      .set(asStaff(ORG, [BRANCH_A]));

    expect(response.body.data.map((item: { name: string }) => item.name)).toEqual([
      '8 lessons',
      'Book',
      'Zither fee',
    ]);
  });

  it('reads include_archived as the flag it is, so false means false', async () => {
    const archived = await anItem(FEE);
    await request(app).post(`${ITEMS}/${archived}/archive`).set(asAdmin(ORG));

    const off = await request(app)
      .get(`${ITEMS}?include_archived=false`)
      .set(asAdmin(ORG));
    const on = await request(app).get(`${ITEMS}?include_archived=true`).set(asAdmin(ORG));

    expect(off.body.meta.total).toBe(0);
    expect(on.body.meta.total).toBe(1);
  });

  it('refuses staff with no branches, as on every list', async () => {
    expect((await request(app).get(ITEMS).set(asStaff(ORG, []))).status).toBe(403);
  });

  it('keeps what a partial edit does not mention', async () => {
    const id = await anItem({ ...PACKAGE, valid_for: 2, valid_unit: 'months' });

    const response = await request(app)
      .patch(`${ITEMS}/${id}`)
      .set(asAdmin(ORG))
      .send({ price: '5000' });

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      price: '5000.00',
      name: '8 lessons',
      lessons: 8,
      valid_for: 2,
      valid_unit: 'months',
    });
  });

  it('clears the expiry when the edit form leaves it out', async () => {
    const id = await anItem({ ...PACKAGE, valid_for: 2, valid_unit: 'months' });

    const response = await request(app)
      .patch(`${ITEMS}/${id}`)
      .set(asAdmin(ORG))
      .send({ kind: 'package', name: '8 lessons', price: '4500', lessons: 8 });

    expect(response.status).toBe(200);
    expect(response.body.data.valid_for).toBeNull();
    expect(response.body.data.valid_unit).toBeNull();
  });

  it('refuses package fields on a stored fee', async () => {
    const id = await anItem(FEE);

    const response = await request(app)
      .patch(`${ITEMS}/${id}`)
      .set(asAdmin(ORG))
      .send({ lessons: 4 });

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].path).toBe('body.lessons');
  });

  it('refuses an empty edit', async () => {
    const id = await anItem(FEE);

    expect(
      (await request(app).patch(`${ITEMS}/${id}`).set(asAdmin(ORG)).send({})).status,
    ).toBe(400);
  });

  it('refuses a kind change on an item that has been charged', async () => {
    const id = await anItem(FEE);
    await charge(id, { amount: '1500' });

    const response = await request(app)
      .patch(`${ITEMS}/${id}`)
      .set(asAdmin(ORG))
      .send({ kind: 'package', lessons: 4 });

    expect(response.status).toBe(409);
  });

  it('archives and restores idempotently', async () => {
    const id = await anItem(FEE);
    const headers = asAdmin(ORG);

    const archived = await request(app).post(`${ITEMS}/${id}/archive`).set(headers);
    const again = await request(app).post(`${ITEMS}/${id}/archive`).set(headers);
    const restored = await request(app).post(`${ITEMS}/${id}/restore`).set(headers);

    expect(archived.body.data.archived_at).toEqual(expect.any(String));
    expect(again.body.data.archived_at).toBe(archived.body.data.archived_at);
    expect(restored.body.data.archived_at).toBeNull();
  });

  it('refuses to restore an item whose name has been taken', async () => {
    const id = await anItem(FEE);
    await request(app).post(`${ITEMS}/${id}/archive`).set(asAdmin(ORG));
    await anItem(FEE);

    expect(
      (await request(app).post(`${ITEMS}/${id}/restore`).set(asAdmin(ORG))).status,
    ).toBe(409);
  });

  it('answers 404 for another school’s item', async () => {
    const id = await anItem(FEE);

    expect(
      (await request(app).post(`${ITEMS}/${id}/archive`).set(asAdmin(randomUUID())))
        .status,
    ).toBe(404);
  });
});

describe('POST /students/:id/charges', () => {
  it('copies the name and kind, and keeps what was agreed at the desk', async () => {
    const id = await anItem(PACKAGE);

    const response = await aPackageCharge(id, {
      amount: '4000',
      lessons: 6,
      expires_on: '2026-12-31',
    });

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      enrollment_id: ENROLLMENT_A,
      price_item_id: id,
      kind: 'package',
      name: '8 lessons',
      amount: '4000.00',
      currency: 'PHP',
      lessons: 6,
      expires_on: '2026-12-31',
      lessons_used: 0,
      lessons_left: 6,
      expired: false,
    });
  });

  it('is not rewritten by a later price change', async () => {
    const id = await anItem(FEE);
    await charge(id, { amount: '1500' });
    await request(app).patch(`${ITEMS}/${id}`).set(asAdmin(ORG)).send({ price: '9999' });

    const list = await request(app).get(chargesUrl()).set(asAdmin(ORG));
    const item = await request(app).get(ITEMS).set(asAdmin(ORG));

    expect(list.body.data[0].amount).toBe('1500.00');
    expect(item.body.data[0].charge_count).toBe(1);
  });

  it.each([
    ['lessons', { lessons: 2 }],
    ['an expiry', { expires_on: '2026-03-01' }],
  ])('refuses a fee carrying %s', async (_label, extra) => {
    const id = await anItem(FEE);

    expect((await charge(id, extra)).status).toBe(400);
  });

  it('requires a package to say when it expires, even if never', async () => {
    const id = await anItem(PACKAGE);

    const response = await charge(id, { lessons: 2 });

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].path).toBe('body.expires_on');
  });

  it('requires an expiry after the date charged', async () => {
    const id = await anItem(PACKAGE);

    const response = await aPackageCharge(id, { expires_on: '2026-01-05' });

    expect(response.body.error.details[0].path).toBe('body.expires_on');
  });

  it('refuses a charge dated after today at the school', async () => {
    const id = await anItem(FEE);

    const response = await charge(id, { charged_on: '2026-11-09' });

    expect(response.body.error.details[0].path).toBe('body.charged_on');
  });

  it('answers 404 for an unknown item and 409 for an archived one', async () => {
    const id = await anItem(FEE);
    await request(app).post(`${ITEMS}/${id}/archive`).set(asAdmin(ORG));

    expect((await charge(randomUUID())).status).toBe(404);
    expect((await charge(id)).status).toBe(409);
  });

  it('answers 403 for staff at another branch and 404 for another student’s enrollment', async () => {
    const id = await anItem(FEE);
    const body = {
      price_item_id: id,
      amount: '1500',
      charged_on: '2026-01-05',
    };

    const forbidden = await request(app)
      .post(chargesUrl())
      .set(asStaff(ORG, [BRANCH_A]))
      .send({ ...body, enrollment_id: ENROLLMENT_B });
    const missing = await request(app)
      .post(chargesUrl())
      .set(asAdmin(ORG))
      .send({ ...body, enrollment_id: randomUUID() });

    expect(forbidden.status).toBe(403);
    expect(missing.status).toBe(404);
  });
});

describe('lessons, from attendance', () => {
  it('uses a lesson per present mark and gives it back when the mark is cleared', async () => {
    const id = await anItem(PACKAGE);
    await aPackageCharge(id);
    await present('2026-01-10');
    await present('2026-01-11');

    const before = await request(app).get(chargesUrl()).set(asAdmin(ORG));
    await request(app).delete(markUrl('2026-01-11')).set(asAdmin(ORG));
    const after = await request(app).get(chargesUrl()).set(asAdmin(ORG));

    expect(before.body.data[0]).toMatchObject({ lessons_used: 2, lessons_left: 0 });
    expect(after.body.data[0]).toMatchObject({ lessons_used: 1, lessons_left: 1 });
  });

  it('does not use a lesson for absent or excused', async () => {
    const id = await anItem(PACKAGE);
    await aPackageCharge(id);
    await request(app)
      .put(markUrl('2026-01-10'))
      .set(asAdmin(ORG))
      .send({ status: 'absent' });

    const response = await request(app).get(chargesUrl()).set(asAdmin(ORG));

    expect(response.body.data[0].lessons_used).toBe(0);
  });

  it('moves marks to the next package when one is voided, and nulls its counts', async () => {
    const id = await anItem(PACKAGE);
    const first = await aPackageCharge(id, { charged_on: '2026-01-01' });
    const second = await aPackageCharge(id, { charged_on: '2026-01-02' });
    await present('2026-01-10');

    const voided = await request(app)
      .post(`${chargesUrl()}/${first.body.data.id}/void`)
      .set(asAdmin(ORG))
      .send({ reason: 'Refunded' });

    const list = await request(app).get(chargesUrl()).set(asAdmin(ORG));
    const next = list.body.data.find((c: { id: string }) => c.id === second.body.data.id);

    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ lessons_used: null, lessons_left: null });
    expect(next.lessons_used).toBe(1);
  });

  it('answers 409 voiding a charge twice', async () => {
    const id = await anItem(FEE);
    const made = await charge(id, { amount: '1500' });
    const url = `${chargesUrl()}/${made.body.data.id}/void`;
    await request(app).post(url).set(asAdmin(ORG)).send({ reason: 'x' });

    expect(
      (await request(app).post(url).set(asAdmin(ORG)).send({ reason: 'y' })).status,
    ).toBe(409);
  });

  it('marks a package expired only while it has lessons left', async () => {
    const id = await anItem(PACKAGE);
    await aPackageCharge(id, { expires_on: '2026-02-01' });

    const response = await request(app).get(chargesUrl()).set(asAdmin(ORG));

    expect(response.body.data[0].expired).toBe(true);
  });
});

describe('GET /students/:id/balance', () => {
  const pay = (amount: string, enrollment = ENROLLMENT_A) =>
    request(app).post(paymentsUrl()).set(asAdmin(ORG)).send({
      enrollment_id: enrollment,
      amount,
      paid_on: '2026-01-06',
      method: 'cash',
    });

  it('is charges minus payments, per enrollment and summed', async () => {
    const id = await anItem(FEE);
    await charge(id, { amount: '1500' });
    await charge(id, { amount: '1000', enrollment_id: ENROLLMENT_B });
    await pay('500');

    const response = await request(app).get(balanceUrl()).set(asAdmin(ORG));

    expect(response.status).toBe(200);
    expect(response.body.data.currency).toBe('PHP');
    expect(response.body.data.owes).toBe('2000.00');
    expect(response.body.data.enrollments).toEqual([
      {
        enrollment_id: ENROLLMENT_A,
        charged: '1500.00',
        paid: '500.00',
        owes: '1000.00',
        lessons_left: 0,
        next_expiry: null,
      },
      {
        enrollment_id: ENROLLMENT_B,
        charged: '1000.00',
        paid: '0.00',
        owes: '1000.00',
        lessons_left: 0,
        next_expiry: null,
      },
    ]);
  });

  it('shows a credit as a negative amount', async () => {
    await pay('500');

    const response = await request(app).get(balanceUrl()).set(asAdmin(ORG));

    expect(response.body.data.owes).toBe('-500.00');
  });

  it('leaves out void charges and void payments', async () => {
    const id = await anItem(FEE);
    const made = await charge(id, { amount: '1500' });
    const paid = await pay('500');
    await request(app)
      .post(`${chargesUrl()}/${made.body.data.id}/void`)
      .set(asAdmin(ORG))
      .send({ reason: 'x' });
    await request(app)
      .post(`${paymentsUrl()}/${paid.body.data.id}/void`)
      .set(asAdmin(ORG))
      .send({ reason: 'x' });

    const response = await request(app).get(balanceUrl()).set(asAdmin(ORG));

    expect(response.body.data.owes).toBe('0.00');
  });

  it('counts only live packages in lessons left, with the soonest expiry', async () => {
    const id = await anItem(PACKAGE);
    await aPackageCharge(id, { lessons: 3, expires_on: '2026-12-31' });
    await aPackageCharge(id, { lessons: 2, expires_on: '2026-12-01' });
    await aPackageCharge(id, { lessons: 9, expires_on: '2026-02-01' });

    const response = await request(app).get(balanceUrl()).set(asAdmin(ORG));

    expect(response.body.data.enrollments[0]).toMatchObject({
      lessons_left: 5,
      next_expiry: '2026-12-01',
    });
  });

  it('gives staff the sum of what they can see', async () => {
    const id = await anItem(FEE);
    await charge(id, { amount: '1500' });
    await charge(id, { amount: '1000', enrollment_id: ENROLLMENT_B });

    const response = await request(app)
      .get(balanceUrl())
      .set(asStaff(ORG, [BRANCH_A]));

    expect(response.body.data.owes).toBe('1500.00');
    expect(response.body.data.enrollments).toHaveLength(1);
  });

  it('answers 404 for a student the caller cannot see', async () => {
    vi.mocked(studentRepo.findStudentById).mockResolvedValue(null);

    expect((await request(app).get(balanceUrl()).set(asAdmin(ORG))).status).toBe(404);
  });

  it('takes no query parameters', async () => {
    expect((await request(app).get(`${balanceUrl()}?x=1`).set(asAdmin(ORG))).status).toBe(
      400,
    );
  });
});

describe('GET /balances', () => {
  const BALANCES = '/api/v1/balances';
  let OTHER: string;
  let OTHER_ENROLLMENT: string;

  beforeEach(() => {
    OTHER = randomUUID();
    OTHER_ENROLLMENT = randomUUID();

    vi.mocked(studentRepo.listEnrollmentsInScope).mockResolvedValue([
      {
        id: ENROLLMENT_A,
        student_id: STUDENT,
        branch_id: BRANCH_A,
        branch_name: 'Annex',
        first_name: 'Ana',
        middle_name: null,
        last_name: 'Reyes',
      },
      {
        id: ENROLLMENT_B,
        student_id: STUDENT,
        branch_id: BRANCH_B,
        branch_name: 'Main',
        first_name: 'Ana',
        middle_name: null,
        last_name: 'Reyes',
      },
      {
        id: OTHER_ENROLLMENT,
        student_id: OTHER,
        branch_id: BRANCH_A,
        branch_name: 'Annex',
        first_name: 'Ben',
        middle_name: 'Peña',
        last_name: 'Abad',
      },
    ]);
  });

  it('adds each student up over their enrollments in scope', async () => {
    const id = await anItem(FEE);
    await charge(id, { amount: '1500' });
    await charge(id, { amount: '1000', enrollment_id: ENROLLMENT_B });
    await request(app).post(paymentsUrl()).set(asAdmin(ORG)).send({
      enrollment_id: ENROLLMENT_A,
      amount: '200',
      paid_on: '2026-02-01',
      method: 'card',
    });

    const response = await request(app).get(BALANCES).set(asAdmin(ORG));

    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(response.body.data[0]).toEqual({
      student_id: STUDENT,
      first_name: 'Ana',
      middle_name: null,
      last_name: 'Reyes',
      branches: [
        { branch_id: BRANCH_A, branch_name: 'Annex' },
        { branch_id: BRANCH_B, branch_name: 'Main' },
      ],
      currency: 'PHP',
      owes: '2300.00',
      lessons_left: 0,
      next_expiry: null,
      lessons_expired: 0,
      packages: 0,
      last_payment: { paid_on: '2026-02-01', amount: '200.00' },
    });
  });

  it('counts packages and expired lessons', async () => {
    const id = await anItem(PACKAGE);
    await aPackageCharge(id, { lessons: 3, expires_on: '2026-02-01' });
    await aPackageCharge(id, { lessons: 2, expires_on: null });

    const response = await request(app).get(BALANCES).set(asAdmin(ORG));

    expect(response.body.data[0]).toMatchObject({
      student_id: STUDENT,
      packages: 2,
      lessons_left: 2,
      lessons_expired: 3,
    });
  });

  it('sorts by most owed by default, then by name on request', async () => {
    const id = await anItem(FEE);
    await charge(id, { amount: '1500' });

    const owed = await request(app).get(BALANCES).set(asAdmin(ORG));
    const named = await request(app).get(`${BALANCES}?sort=name`).set(asAdmin(ORG));

    const ids = (body: { data: { student_id: string }[] }) =>
      body.data.map((r) => r.student_id);
    expect(ids(owed.body)).toEqual([STUDENT, OTHER]);
    expect(ids(named.body)).toEqual([OTHER, STUDENT]);
  });

  it('keeps only students who owe more than nothing when asked', async () => {
    const id = await anItem(FEE);
    await charge(id, { amount: '1500' });

    const response = await request(app).get(`${BALANCES}?owing=true`).set(asAdmin(ORG));

    expect(response.body.meta.total).toBe(1);
    expect(response.body.data[0].student_id).toBe(STUDENT);
  });

  it('reads owing=false as no filter', async () => {
    expect(
      (await request(app).get(`${BALANCES}?owing=false`).set(asAdmin(ORG))).body.meta
        .total,
    ).toBe(2);
  });

  it('searches first, middle and last names, ignoring case', async () => {
    const byLast = await request(app).get(`${BALANCES}?q=abad`).set(asAdmin(ORG));
    const byMiddle = await request(app).get(`${BALANCES}?q=PEÑA`).set(asAdmin(ORG));

    expect(byLast.body.data[0].student_id).toBe(OTHER);
    expect(byMiddle.body.data[0].student_id).toBe(OTHER);
  });

  it('passes the branch filter to the scoped query', async () => {
    await request(app).get(`${BALANCES}?branch_id=${BRANCH_B}`).set(asAdmin(ORG));

    expect(studentRepo.listEnrollmentsInScope).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG }),
      BRANCH_B,
    );
  });

  it('pages after working everything out', async () => {
    const response = await request(app)
      .get(`${BALANCES}?page=2&limit=1`)
      .set(asAdmin(ORG));

    expect(response.body.data).toHaveLength(1);
    expect(response.body.meta).toEqual({ page: 2, limit: 1, total: 2 });
  });

  it('refuses an unknown sort and an unknown parameter', async () => {
    expect(
      (await request(app).get(`${BALANCES}?sort=age`).set(asAdmin(ORG))).status,
    ).toBe(400);
    expect((await request(app).get(`${BALANCES}?x=1`).set(asAdmin(ORG))).status).toBe(
      400,
    );
  });
});

describe('PATCH /organization and the currency lock', () => {
  it('refuses a new currency once a price list exists', async () => {
    await anItem(FEE);
    vi.mocked(organizationRepo.updateOrganization).mockResolvedValue(aSchool(ORG));

    const response = await request(app)
      .patch('/api/v1/organization')
      .set(asAdmin(ORG))
      .send({ currency: 'USD' });

    expect(response.status).toBe(409);
    expect(organizationRepo.updateOrganization).not.toHaveBeenCalled();
  });

  it('still allows sending the same currency', async () => {
    await anItem(FEE);
    vi.mocked(organizationRepo.updateOrganization).mockResolvedValue(aSchool(ORG));
    vi.mocked(organizationRepo.countActiveStudents).mockResolvedValue(0);

    const response = await request(app)
      .patch('/api/v1/organization')
      .set(asAdmin(ORG))
      .send({ currency: 'PHP' });

    expect(response.status).toBe(200);
  });

  it('allows a new currency while no money exists', async () => {
    vi.mocked(organizationRepo.updateOrganization).mockResolvedValue(aSchool(ORG));
    vi.mocked(organizationRepo.countActiveStudents).mockResolvedValue(0);

    const response = await request(app)
      .patch('/api/v1/organization')
      .set(asAdmin(ORG))
      .send({ currency: 'USD' });

    expect(response.status).toBe(200);
  });
});
