import {
  ConflictError,
  NotFoundError,
  ValidationError,
  fieldIssue,
  type FieldIssue,
} from '../../common/errors.js';
import {
  decimalsProblem,
  fromMinor,
  minorUnits,
  normalizeAmount,
  toMinor,
} from '../../common/money.js';
import type { PageParams, Paginated } from '../../common/pagination.js';
import { assertBranchAccess } from '../../common/scope.js';
import { todayIn } from '../../common/school-day.js';
import type { TenantContext } from '../../common/tenant.js';
import * as branchRepository from '../branch/branch.repository.js';
import { requireOrganization } from '../organization/organization.service.js';
import { profileDisplayName } from '../profile/profile.service.js';
import * as studentRepository from '../student/student.repository.js';
import { getStudent } from '../student/student.service.js';
import type { Enrollment } from '../student/student.types.js';
import {
  monthIndex,
  type RecordPaymentInput,
  type SummaryQuery,
  type VoidInput,
} from './payment.schema.js';
import type { Payment, PaymentSummary } from './payment.types.js';
import * as repository from './payment.repository.js';

/** More than any school has; the summary needs every branch the caller can see. */
const ALL_BRANCHES = { page: 1, limit: 1000 };

export function amountIssues(
  path: string,
  amount: string,
  currency: string,
): FieldIssue[] {
  const problem = decimalsProblem(amount, currency);
  return problem ? [fieldIssue(path, problem)] : [];
}

/** "Today" is the school's, so a payment entered just after midnight is not refused. */
export function notAfterTodayIssues(
  path: string,
  date: string,
  timeZone: string,
): FieldIssue[] {
  return date > todayIn(timeZone) ? [fieldIssue(path, 'Cannot be after today')] : [];
}

/**
 * One of this student's enrollments that the caller may write to: 404 if it is
 * not this student's, 403 if it is at a branch they aren't assigned to.
 */
export async function resolveEnrollment(
  ctx: TenantContext,
  studentId: string,
  enrollmentId: string,
): Promise<Enrollment> {
  const enrollment = await studentRepository.findEnrollmentById(
    ctx,
    studentId,
    enrollmentId,
  );

  if (!enrollment) {
    throw new NotFoundError('Enrollment not found');
  }

  assertBranchAccess(ctx, enrollment.branch_id);
  return enrollment;
}

export async function listPayments(
  ctx: TenantContext,
  studentId: string,
  page: PageParams,
): Promise<Paginated<Payment>> {
  await getStudent(ctx, studentId);
  return repository.listPayments(ctx, studentId, page);
}

export async function recordPayment(
  ctx: TenantContext,
  studentId: string,
  input: RecordPaymentInput,
): Promise<Payment> {
  const { currency, timezone } = await requireOrganization(ctx);

  const issues = [
    ...amountIssues('body.amount', input.amount, currency),
    ...notAfterTodayIssues('body.paid_on', input.paid_on, timezone),
  ];

  if (issues.length > 0) throw new ValidationError(undefined, issues);

  await getStudent(ctx, studentId);
  const enrollment = await resolveEnrollment(ctx, studentId, input.enrollment_id);

  return repository.insertPayment({
    organization_id: ctx.organizationId,
    enrollment_id: enrollment.id,
    amount: normalizeAmount(input.amount, currency),
    currency,
    paid_on: input.paid_on,
    method: input.method,
    reference: input.reference ?? null,
    note: input.note ?? null,
    recorded_by: ctx.userId,
    recorded_by_name: await profileDisplayName(ctx, ctx.userId),
    studentId,
    branchId: enrollment.branch_id,
  });
}

/** No role gate (roadmap D5): anyone who could record it may void it. */
export async function voidPayment(
  ctx: TenantContext,
  studentId: string,
  paymentId: string,
  input: VoidInput,
): Promise<Payment> {
  await getStudent(ctx, studentId);

  const found = await repository.findPayment(ctx, studentId, paymentId);

  if (!found) {
    throw new NotFoundError('Payment not found');
  }

  assertBranchAccess(ctx, found.branchId);

  const voided = await repository.markPaymentVoid(paymentId, {
    voided_by: ctx.userId,
    voided_by_name: await profileDisplayName(ctx, ctx.userId),
    void_reason: input.reason,
  });

  if (!voided) {
    throw new ConflictError('This payment is already void');
  }

  return voided;
}

/**
 * Gross collected: every non-void payment, added up by its `paid_on` month and
 * the branch it was recorded against. Sums are integer minor units, so 0.10 and
 * 0.20 make exactly 0.30.
 *
 * A `branch_id` the caller cannot see, or that doesn't exist, narrows to no
 * columns rather than failing, the way `applyScope` treats a list filter: a 403
 * or 404 would confirm the branch exists.
 */
export async function getSummary(
  ctx: TenantContext,
  query: SummaryQuery,
): Promise<PaymentSummary> {
  const { currency } = await requireOrganization(ctx);
  const digits = minorUnits(currency);

  // Real and scoped: 403 here for staff with no assignments.
  const { rows: visible } = await branchRepository.listBranches(ctx, {}, ALL_BRANCHES);
  const columns = visible.filter(
    (branch) => !query.branch_id || branch.id === query.branch_id,
  );
  const inColumns = new Set(columns.map((branch) => branch.id));

  const months = eachMonth(query.from, query.to);
  const cells = new Map<string, bigint>();
  const cell = (month: string, branchId: string) =>
    cells.get(`${month} ${branchId}`) ?? 0n;

  for (const { payment, branchId } of await repository.listStandingPayments(ctx)) {
    const month = payment.paid_on.slice(0, 7);

    if (!inColumns.has(branchId) || month < query.from || month > query.to) continue;

    cells.set(
      `${month} ${branchId}`,
      cell(month, branchId) + toMinor(payment.amount, digits),
    );
  }

  const add = (values: bigint[]) => values.reduce((sum, value) => sum + value, 0n);
  const written = (value: bigint) => fromMinor(value, digits);

  return {
    currency,
    from: query.from,
    to: query.to,
    branches: columns.map((branch) => ({
      branch_id: branch.id,
      branch_name: branch.branch_name,
      total: written(add(months.map((month) => cell(month, branch.id)))),
    })),
    months: months.map((month) => ({
      month,
      total: written(add(columns.map((branch) => cell(month, branch.id)))),
      by_branch: columns.map((branch) => ({
        branch_id: branch.id,
        amount: written(cell(month, branch.id)),
      })),
    })),
    total: written(add([...cells.values()])),
  };
}

/** Both ends included, oldest first. */
function eachMonth(from: string, to: string): string[] {
  const months: string[] = [];

  for (let index = monthIndex(from); index <= monthIndex(to); index += 1) {
    const year = String(Math.floor(index / 12)).padStart(4, '0');
    const month = String((index % 12) + 1).padStart(2, '0');
    months.push(`${year}-${month}`);
  }

  return months;
}
