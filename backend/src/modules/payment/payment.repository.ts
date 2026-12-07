import { randomUUID } from 'node:crypto';
import { branchScope } from '../../common/scope.js';
import type { TenantContext } from '../../common/tenant.js';
import { toRange, type PageParams, type Paginated } from '../../common/pagination.js';
import type { Payment } from './payment.types.js';

/*
 * **In memory, until this has a table.** Payments live in this process, so a
 * restart loses them, and `routes.ts` keeps these routes out of production for
 * that reason. Nothing above this file knows: each function has the shape of a
 * repository over a real table.
 */

/** A payment as kept. The branch stands in for the join through `student_branches`. */
export type StoredPayment = {
  payment: Payment;
  studentId: string;
  branchId: string;
};

/** Insertion order is creation order, which is what breaks ties between days. */
const stored = new Map<string, StoredPayment>();

function inOrganization(organizationId: string): StoredPayment[] {
  return [...stored.values()].filter(
    (row) => row.payment.organization_id === organizationId,
  );
}

/** Newest `paid_on` first, then the later-recorded first. Voided payments stay. */
export async function listPayments(
  ctx: TenantContext,
  studentId: string,
  page: PageParams,
): Promise<Paginated<Payment>> {
  const visible = branchScope(ctx);

  const matching = inOrganization(ctx.organizationId)
    .filter((row) => row.studentId === studentId && visible(row.branchId))
    .reverse()
    .sort((a, b) => b.payment.paid_on.localeCompare(a.payment.paid_on));

  const { from, to } = toRange(page);

  return {
    rows: matching.slice(from, to + 1).map((row) => row.payment),
    total: matching.length,
  };
}

/** Organization-scoped only, so a branch the caller lacks is a 403 and not a 404. */
export async function findPayment(
  ctx: TenantContext,
  studentId: string,
  paymentId: string,
): Promise<StoredPayment | null> {
  const row = stored.get(paymentId);

  return row &&
    row.payment.organization_id === ctx.organizationId &&
    row.studentId === studentId
    ? row
    : null;
}

export type PaymentInsert = Pick<
  Payment,
  | 'organization_id'
  | 'enrollment_id'
  | 'amount'
  | 'currency'
  | 'paid_on'
  | 'method'
  | 'reference'
  | 'note'
  | 'recorded_by'
  | 'recorded_by_name'
> & { studentId: string; branchId: string };

export async function insertPayment(input: PaymentInsert): Promise<Payment> {
  const { studentId, branchId, ...values } = input;

  const payment: Payment = {
    ...values,
    id: randomUUID(),
    created_at: new Date().toISOString(),
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
  };

  stored.set(payment.id, { payment, studentId, branchId });
  return payment;
}

/**
 * Voids the payment, or returns `null` if it was already void. The check and the
 * write are one step, like an `update … where voided_at is null`, so two people
 * voiding at once cannot both succeed.
 */
export async function markPaymentVoid(
  paymentId: string,
  voided: Pick<Payment, 'voided_by' | 'voided_by_name' | 'void_reason'>,
): Promise<Payment | null> {
  const row = stored.get(paymentId);

  if (!row || row.payment.voided_at) return null;

  row.payment = { ...row.payment, ...voided, voided_at: new Date().toISOString() };
  return row.payment;
}

/** Every non-void payment at the school, oldest recorded first. */
export async function listStandingPayments(ctx: TenantContext): Promise<StoredPayment[]> {
  return inOrganization(ctx.organizationId).filter((row) => !row.payment.voided_at);
}

export function hasPayments(organizationId: string): boolean {
  return inOrganization(organizationId).length > 0;
}
