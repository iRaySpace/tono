import {
  ConflictError,
  NotFoundError,
  ValidationError,
  fieldIssue,
  type FieldIssue,
} from '../../common/errors.js';
import { fromMinor, minorUnits, normalizeAmount, toMinor } from '../../common/money.js';
import type { PageParams, Paginated } from '../../common/pagination.js';
import { assertBranchAccess, branchScope } from '../../common/scope.js';
import { todayIn } from '../../common/school-day.js';
import type { TenantContext } from '../../common/tenant.js';
import * as attendanceRepository from '../attendance/attendance.repository.js';
import { requireOrganization } from '../organization/organization.service.js';
import type { VoidInput } from '../payment/payment.schema.js';
import {
  amountIssues,
  notAfterTodayIssues,
  resolveEnrollment,
} from '../payment/payment.service.js';
import * as paymentRepository from '../payment/payment.repository.js';
import type { Payment } from '../payment/payment.types.js';
import { profileDisplayName } from '../profile/profile.service.js';
import * as studentRepository from '../student/student.repository.js';
import { getStudent } from '../student/student.service.js';
import type {
  BalancesQuery,
  CreateChargeInput,
  CreatePriceItemInput,
  UpdatePriceItemInput,
} from './fee.schema.js';
import type {
  BalanceRow,
  Charge,
  ChargeRecord,
  FeeKind,
  PriceItem,
  StudentBalance,
  ValidUnit,
} from './fee.types.js';
import * as repository from './fee.repository.js';

/* The price list --------------------------------------------------------- */

export async function listItems(
  ctx: TenantContext,
  includeArchived: boolean,
  page: PageParams,
): Promise<Paginated<PriceItem>> {
  // One list for the whole school, but staff with no branches fail as on every list.
  branchScope(ctx);

  return repository.listPriceItems(ctx, { includeArchived }, page);
}

/** What the sale-level fields look like once a kind has been settled. */
type PackageFields = {
  lessons: number | undefined;
  validFor: number | undefined;
  validUnit: ValidUnit | undefined;
};

function itemIssues(
  kind: FeeKind,
  sent: Pick<CreatePriceItemInput, 'lessons' | 'valid_for' | 'valid_unit'>,
  fields: PackageFields,
): FieldIssue[] {
  if (kind === 'fee') {
    return (['lessons', 'valid_for', 'valid_unit'] as const)
      .filter((key) => sent[key] !== undefined)
      .map((key) => fieldIssue(`body.${key}`, 'Only a lesson package has this'));
  }

  const issues: FieldIssue[] = [];

  if (fields.lessons === undefined) {
    issues.push(fieldIssue('body.lessons', 'A whole number from 1 to 100'));
  }

  if ((fields.validFor === undefined) !== (fields.validUnit === undefined)) {
    issues.push(fieldIssue('body.valid_unit', 'Comes with valid_for, and only with it'));
  }

  return issues;
}

function packageValues(kind: FeeKind, fields: PackageFields) {
  const isPackage = kind === 'package';

  return {
    lessons: isPackage ? (fields.lessons ?? null) : null,
    valid_for: isPackage ? (fields.validFor ?? null) : null,
    valid_unit: isPackage ? (fields.validUnit ?? null) : null,
  };
}

export async function createItem(
  ctx: TenantContext,
  input: CreatePriceItemInput,
): Promise<PriceItem> {
  const { currency } = await requireOrganization(ctx);
  const fields = {
    lessons: input.lessons,
    validFor: input.valid_for,
    validUnit: input.valid_unit,
  };

  const issues = [
    ...amountIssues('body.price', input.price, currency),
    ...itemIssues(input.kind, input, fields),
  ];

  if (issues.length > 0) throw new ValidationError(undefined, issues);

  return repository.insertPriceItem(ctx, {
    kind: input.kind,
    name: input.name,
    price: normalizeAmount(input.price, currency),
    currency,
    ...packageValues(input.kind, fields),
  });
}

/**
 * Only the keys sent change, with one exception: a body that names `kind`
 * describes the whole item, so package fields it leaves out are cleared. That is
 * how the edit form takes a package's expiry away: it sends `kind` every time
 * and omits a validity that was removed.
 */
export async function updateItem(
  ctx: TenantContext,
  id: string,
  input: UpdatePriceItemInput,
): Promise<PriceItem> {
  const current = await requireItem(ctx, id);
  const { currency } = await requireOrganization(ctx);

  const kind = input.kind ?? current.kind;
  const stored = input.kind === undefined ? current : null;
  const fields: PackageFields = {
    lessons: input.lessons ?? stored?.lessons ?? undefined,
    validFor: input.valid_for ?? stored?.valid_for ?? undefined,
    validUnit: input.valid_unit ?? stored?.valid_unit ?? undefined,
  };

  const issues = [
    ...(input.price === undefined
      ? []
      : amountIssues('body.price', input.price, currency)),
    ...itemIssues(kind, input, fields),
  ];

  if (issues.length > 0) throw new ValidationError(undefined, issues);

  const updated = await repository.updatePriceItem(ctx, id, {
    kind,
    name: input.name ?? current.name,
    price:
      input.price === undefined ? current.price : normalizeAmount(input.price, currency),
    currency: input.price === undefined ? current.currency : currency,
    ...packageValues(kind, fields),
  });

  if (!updated) throw new NotFoundError('Price item not found');
  return updated;
}

export async function setItemArchived(
  ctx: TenantContext,
  id: string,
  archived: boolean,
): Promise<PriceItem> {
  const item = await repository.setPriceItemArchived(ctx, id, archived);

  if (!item) throw new NotFoundError('Price item not found');
  return item;
}

async function requireItem(ctx: TenantContext, id: string): Promise<PriceItem> {
  const item = await repository.findPriceItem(ctx, id);

  if (!item) throw new NotFoundError('Price item not found');
  return item;
}

/* Lessons ---------------------------------------------------------------- */

/**
 * Which lessons each package has used (roadmap D7). Every present mark at the
 * enrollment, in date order, takes one lesson from the oldest non-void package
 * that was charged by that day, had not expired by it, and has one left. A mark
 * with no such package takes nothing.
 *
 * `packages` are one enrollment's, oldest made first, so sorting by `charged_on`
 * leaves same-day packages in the order they were made.
 */
export function lessonsUsed(
  packages: ChargeRecord[],
  presentDates: string[],
): Map<string, number> {
  const used = new Map<string, number>();
  const live = packages
    .filter((charge) => charge.kind === 'package' && !charge.voided_at)
    .sort((a, b) => a.charged_on.localeCompare(b.charged_on));

  for (const date of [...presentDates].sort()) {
    const taker = live.find(
      (charge) =>
        charge.charged_on <= date &&
        (charge.expires_on === null || date <= charge.expires_on) &&
        (used.get(charge.id) ?? 0) < (charge.lessons ?? 0),
    );

    if (taker) used.set(taker.id, (used.get(taker.id) ?? 0) + 1);
  }

  return used;
}

function withLessons(
  charge: ChargeRecord,
  used: Map<string, number>,
  today: string,
): Charge {
  if (charge.kind !== 'package' || charge.voided_at) {
    return { ...charge, lessons_used: null, lessons_left: null, expired: false };
  }

  const lessonsUsedOf = used.get(charge.id) ?? 0;
  const left = (charge.lessons ?? 0) - lessonsUsedOf;

  return {
    ...charge,
    lessons_used: lessonsUsedOf,
    lessons_left: left,
    expired: charge.expires_on !== null && charge.expires_on < today && left > 0,
  };
}

/* What is owed ----------------------------------------------------------- */

/** One school's money, grouped by enrollment, for working out balances. */
type Ledger = {
  charges: Map<string, ChargeRecord[]>;
  payments: Map<string, Payment[]>;
  used: Map<string, number>;
};

function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();

  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group) group.push(row);
    else groups.set(keyOf(row), [row]);
  }

  return groups;
}

async function loadLedger(ctx: TenantContext): Promise<Ledger> {
  const [allCharges, standing, present] = await Promise.all([
    repository.listAllCharges(ctx),
    paymentRepository.listStandingPayments(ctx),
    attendanceRepository.listPresentDatesByEnrollment(ctx),
  ]);

  const charges = groupBy(allCharges, (charge) => charge.enrollment_id);
  const used = new Map<string, number>();

  for (const [enrollmentId, packages] of charges) {
    for (const [chargeId, count] of lessonsUsed(
      packages,
      present.get(enrollmentId) ?? [],
    )) {
      used.set(chargeId, count);
    }
  }

  return {
    charges,
    payments: groupBy(
      standing.map((row) => row.payment),
      (payment) => payment.enrollment_id,
    ),
    used,
  };
}

/** Everything a balance says about a set of enrollments, in integer minor units. */
function tally(enrollmentIds: string[], ledger: Ledger, today: string, digits: number) {
  const charges = enrollmentIds
    .flatMap((id) => ledger.charges.get(id) ?? [])
    .filter((charge) => !charge.voided_at);
  const payments = enrollmentIds.flatMap((id) => ledger.payments.get(id) ?? []);

  const sum = (amounts: string[]) =>
    amounts.reduce((total, amount) => total + toMinor(amount, digits), 0n);
  const charged = sum(charges.map((charge) => charge.amount));
  const paid = sum(payments.map((payment) => payment.amount));

  const packages = charges
    .filter((charge) => charge.kind === 'package')
    .map((charge) => withLessons(charge, ledger.used, today));
  const live = packages.filter(
    (charge) => !charge.expired && (charge.lessons_left ?? 0) > 0,
  );
  const lessonsLeftIn = (rows: Charge[]) =>
    rows.reduce((total, charge) => total + (charge.lessons_left ?? 0), 0);

  // Reversed first, so the sort leaves the later-recorded first within a day.
  const newestPayment = [...payments]
    .reverse()
    .sort((a, b) => b.paid_on.localeCompare(a.paid_on))[0];

  return {
    charged,
    paid,
    owes: charged - paid,
    lessonsLeft: lessonsLeftIn(live),
    nextExpiry:
      live
        .map((charge) => charge.expires_on)
        .filter((date): date is string => date !== null)
        .sort()[0] ?? null,
    lessonsExpired: lessonsLeftIn(packages.filter((charge) => charge.expired)),
    packages: packages.length,
    lastPayment: newestPayment
      ? { paid_on: newestPayment.paid_on, amount: newestPayment.amount }
      : null,
  };
}

/* Charges ---------------------------------------------------------------- */

async function studentCharge(
  ctx: TenantContext,
  charge: ChargeRecord,
  today: string,
): Promise<Charge> {
  const { used } = await loadLedger(ctx);
  return withLessons(charge, used, today);
}

export async function listCharges(
  ctx: TenantContext,
  studentId: string,
  page: PageParams,
): Promise<Paginated<Charge>> {
  const { timezone } = await requireOrganization(ctx);

  await getStudent(ctx, studentId);

  const [{ rows, total }, { used }] = await Promise.all([
    repository.listCharges(ctx, studentId, page),
    loadLedger(ctx),
  ]);
  const today = todayIn(timezone);

  return { rows: rows.map((charge) => withLessons(charge, used, today)), total };
}

/** Which keys a charge may carry depends on what is being sold. */
function chargeIssues(kind: FeeKind | undefined, input: CreateChargeInput): FieldIssue[] {
  if (kind === 'fee') {
    return (['lessons', 'expires_on'] as const)
      .filter((key) => input[key] !== undefined)
      .map((key) => fieldIssue(`body.${key}`, 'Only a lesson package has this'));
  }

  if (kind !== 'package') return [];

  const issues: FieldIssue[] = [];

  if (input.lessons === undefined) {
    issues.push(fieldIssue('body.lessons', 'A whole number from 1 to 100'));
  }

  if (input.expires_on === undefined) {
    issues.push(fieldIssue('body.expires_on', 'Required: a date, or null for never'));
  } else if (input.expires_on !== null && input.expires_on <= input.charged_on) {
    issues.push(fieldIssue('body.expires_on', 'Must be after the date charged'));
  }

  return issues;
}

/**
 * The name, kind and currency come from the item and the school; the amount,
 * lessons and expiry are what was agreed at the desk (roadmap D6).
 */
export async function createCharge(
  ctx: TenantContext,
  studentId: string,
  input: CreateChargeInput,
): Promise<Charge> {
  const { currency, timezone } = await requireOrganization(ctx);
  const item = await repository.findPriceItem(ctx, input.price_item_id);

  const issues = [
    ...amountIssues('body.amount', input.amount, currency),
    ...notAfterTodayIssues('body.charged_on', input.charged_on, timezone),
    ...chargeIssues(item?.kind, input),
  ];

  if (issues.length > 0) throw new ValidationError(undefined, issues);

  await getStudent(ctx, studentId);
  const enrollment = await resolveEnrollment(ctx, studentId, input.enrollment_id);

  if (!item) throw new NotFoundError('Price item not found');
  if (item.archived_at)
    throw new ConflictError('This item is no longer on the price list');

  const isPackage = item.kind === 'package';

  const charge = await repository.insertCharge({
    organization_id: ctx.organizationId,
    enrollment_id: enrollment.id,
    price_item_id: item.id,
    kind: item.kind,
    name: item.name,
    amount: normalizeAmount(input.amount, currency),
    currency,
    charged_on: input.charged_on,
    lessons: isPackage ? (input.lessons ?? null) : null,
    expires_on: isPackage ? (input.expires_on ?? null) : null,
    note: input.note ?? null,
    charged_by: ctx.userId,
    charged_by_name: await profileDisplayName(ctx, ctx.userId),
    studentId,
    branchId: enrollment.branch_id,
  });

  return studentCharge(ctx, charge, todayIn(timezone));
}

/** Voiding a package frees its marks for the next one, on the next read. */
export async function voidCharge(
  ctx: TenantContext,
  studentId: string,
  chargeId: string,
  input: VoidInput,
): Promise<Charge> {
  const { timezone } = await requireOrganization(ctx);

  await getStudent(ctx, studentId);

  const found = await repository.findCharge(ctx, studentId, chargeId);

  if (!found) throw new NotFoundError('Charge not found');

  assertBranchAccess(ctx, found.branchId);

  const voided = await repository.markChargeVoid(chargeId, {
    voided_by: ctx.userId,
    voided_by_name: await profileDisplayName(ctx, ctx.userId),
    void_reason: input.reason,
  });

  if (!voided) throw new ConflictError('This charge is already void');

  return studentCharge(ctx, voided, todayIn(timezone));
}

/* Balances --------------------------------------------------------------- */

/** Per enrollment the caller can see, and summed. Staff see their own share (D10). */
export async function getStudentBalance(
  ctx: TenantContext,
  studentId: string,
): Promise<StudentBalance> {
  const { currency, timezone } = await requireOrganization(ctx);

  await getStudent(ctx, studentId);

  const enrollments = await studentRepository.listEnrollments(ctx, studentId);
  const ledger = await loadLedger(ctx);
  const today = todayIn(timezone);
  const digits = minorUnits(currency);

  const rows = enrollments.map((enrollment) => ({
    enrollmentId: enrollment.id,
    ...tally([enrollment.id], ledger, today, digits),
  }));

  return {
    currency,
    owes: fromMinor(
      rows.reduce((total, row) => total + row.owes, 0n),
      digits,
    ),
    enrollments: rows.map((row) => ({
      enrollment_id: row.enrollmentId,
      charged: fromMinor(row.charged, digits),
      paid: fromMinor(row.paid, digits),
      owes: fromMinor(row.owes, digits),
      lessons_left: row.lessonsLeft,
      next_expiry: row.nextExpiry,
    })),
  };
}

/**
 * Every student with an enrollment in scope, whatever its status: a student who
 * left can still owe. Worked out whole and then paged, because the order and the
 * "owing" filter are both on the computed balance.
 */
export async function listBalances(
  ctx: TenantContext,
  query: BalancesQuery,
): Promise<Paginated<BalanceRow>> {
  const { currency, timezone } = await requireOrganization(ctx);
  const enrollments = await studentRepository.listEnrollmentsInScope(
    ctx,
    query.branch_id ?? null,
  );

  const term = query.q?.toLowerCase();
  const matching = term
    ? enrollments.filter((enrollment) =>
        [enrollment.first_name, enrollment.middle_name, enrollment.last_name].some(
          (name) => name?.toLowerCase().includes(term),
        ),
      )
    : enrollments;

  const ledger = await loadLedger(ctx);
  const today = todayIn(timezone);
  const digits = minorUnits(currency);

  const students = [...groupBy(matching, (row) => row.student_id).values()].map(
    (rows) => ({
      person: rows[0]!,
      enrollments: rows,
      money: tally(
        rows.map((row) => row.id),
        ledger,
        today,
        digits,
      ),
    }),
  );
  type Student = (typeof students)[number];

  const byName = (a: Student, b: Student) =>
    a.person.last_name.localeCompare(b.person.last_name) ||
    a.person.first_name.localeCompare(b.person.first_name);
  const byOwed = (a: Student, b: Student) =>
    a.money.owes === b.money.owes ? byName(a, b) : a.money.owes > b.money.owes ? -1 : 1;

  const ordered = students
    .filter((student) => !query.owing || student.money.owes > 0n)
    .sort(query.sort === 'name' ? byName : byOwed);

  const start = (query.page - 1) * query.limit;

  return {
    total: ordered.length,
    rows: ordered
      .slice(start, start + query.limit)
      .map(({ person, enrollments: rows, money }) => ({
        student_id: person.student_id,
        first_name: person.first_name,
        middle_name: person.middle_name,
        last_name: person.last_name,
        branches: rows.map((row) => ({
          branch_id: row.branch_id,
          branch_name: row.branch_name,
        })),
        currency,
        owes: fromMinor(money.owes, digits),
        lessons_left: money.lessonsLeft,
        next_expiry: money.nextExpiry,
        lessons_expired: money.lessonsExpired,
        packages: money.packages,
        last_payment: money.lastPayment,
      })),
  };
}
