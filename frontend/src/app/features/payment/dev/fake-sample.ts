import { StudentDetail } from '../../student/student.types';
import { defaultExpiry } from '../fee-format';
import { Charge, PriceItem, ValidUnit } from '../fee.types';
import { Payment, PaymentMethod } from '../payment.types';
import { asNumeric } from './fake-kit';
import { Ledger } from './fake-ledger';

/**
 * **Development only.** Sample money for a school's real students, so the
 * Balances list, the student pages and the Collected chart have something to
 * show before anyone has charged or paid anything by hand.
 *
 * Put in once, the first time Balances loads with an empty ledger and
 * `environment.fakePaymentsSample` on. Every row it makes says "Sample data",
 * as its note and as who recorded it. Delete the school's
 * `tono.fakePayments.<organization id>` key to start again; turn the flag off
 * to start empty.
 */

/** How many of the school's students get sample money. */
export const SAMPLE_STUDENTS = 12;

const SAMPLE = 'Sample data';

const SAMPLE_ITEMS: {
  kind: 'fee' | 'package';
  name: string;
  price: string;
  lessons?: number;
  valid_for?: number;
  valid_unit?: ValidUnit;
}[] = [
  { kind: 'package', name: '8-lesson piano package', price: '4500', lessons: 8, valid_for: 2, valid_unit: 'months' },
  { kind: 'package', name: '4-lesson piano package', price: '2400', lessons: 4, valid_for: 1, valid_unit: 'months' },
  { kind: 'package', name: '8-lesson voice package', price: '4800', lessons: 8 },
  { kind: 'fee', name: 'Registration fee', price: '1500' },
  { kind: 'fee', name: 'Recital fee', price: '1500' },
  { kind: 'fee', name: 'Recital costume', price: '1200' },
  { kind: 'fee', name: 'Method book', price: '650' },
];

/**
 * What each student gets, in turn: [item, days ago] charged, and
 * [amount, days ago, method] paid. Six shapes of balance, repeated.
 */
const SAMPLE_PLANS: { charges: [string, number][]; payments: [string, number, PaymentMethod][] }[] = [
  // Owes ₱1,500: the registration fee was never paid.
  { charges: [['Registration fee', 40], ['8-lesson piano package', 30]], payments: [['4500', 30, 'cash']] },
  // Paid up.
  { charges: [['8-lesson piano package', 20]], payments: [['4500', 20, 'e_wallet']] },
  // Owes ₱4,500 across three charges and a part payment.
  {
    charges: [['Registration fee', 50], ['8-lesson piano package', 35], ['Recital fee', 10]],
    payments: [['3000', 34, 'bank_transfer']],
  },
  // ₱500 in credit: paid more than charged.
  { charges: [['8-lesson voice package', 25]], payments: [['5300', 24, 'cash']] },
  // Owes ₱3,600 and has never paid.
  { charges: [['4-lesson piano package', 15], ['Recital costume', 12]], payments: [] },
  // Paid up, with a package that expired unused.
  { charges: [['8-lesson piano package', 80]], payments: [['4500', 80, 'card']] },
];

/**
 * Fills `book` with the sample price list and each student's plan, against
 * their first active enrollment. Students with no enrollment are passed over.
 * Marks `book.sampled`, so it is never done twice.
 */
export function fillSample(
  book: Ledger,
  students: StudentDetail[],
  today: string,
  currency: string,
): void {
  const now = new Date().toISOString();

  // The sample price list, without doubling an item the school already has.
  for (const sample of SAMPLE_ITEMS) {
    if (book.priceItems.some((item) => item.name.toLowerCase() === sample.name.toLowerCase())) continue;
    book.priceItems.push({
      id: crypto.randomUUID(),
      organization_id: book.organizationId,
      kind: sample.kind,
      name: sample.name,
      price: asNumeric(sample.price, currency),
      currency,
      lessons: sample.lessons ?? null,
      valid_for: sample.valid_for ?? null,
      valid_unit: sample.valid_unit ?? null,
      charge_count: 0,
      archived_at: null,
      created_at: now,
      updated_at: now,
    });
  }
  const itemNamed = (name: string): PriceItem | undefined =>
    book.priceItems.find((item) => !item.archived_at && item.name === name);

  let planIndex = 0;
  for (const student of students) {
    const enrollment = student.branches.find((e) => e.status === 'active') ?? student.branches[0];
    if (!enrollment) continue;
    const plan = SAMPLE_PLANS[planIndex % SAMPLE_PLANS.length];
    planIndex += 1;

    for (const [name, daysAgo] of plan.charges) {
      const item = itemNamed(name);
      if (!item) continue;
      const chargedOn = daysBefore(today, daysAgo);
      const charge: Charge = {
        id: crypto.randomUUID(),
        organization_id: student.organization_id,
        enrollment_id: enrollment.id,
        price_item_id: item.id,
        kind: item.kind,
        name: item.name,
        amount: item.price,
        currency,
        charged_on: chargedOn,
        lessons: item.lessons,
        expires_on: item.kind === 'package' ? defaultExpiry(chargedOn, item.valid_for, item.valid_unit) : null,
        note: SAMPLE,
        charged_by: 'sample',
        charged_by_name: SAMPLE,
        created_at: now,
        voided_at: null,
        voided_by: null,
        voided_by_name: null,
        void_reason: null,
        lessons_used: null,
        lessons_left: null,
        expired: false,
      };
      book.sequence += 1;
      (book.charges[student.id] ??= []).push({ charge, branchId: enrollment.branch_id, seq: book.sequence });
    }

    for (const [amount, daysAgo, method] of plan.payments) {
      book.sequence += 1;
      const payment: Payment = {
        id: crypto.randomUUID(),
        organization_id: student.organization_id,
        enrollment_id: enrollment.id,
        amount: asNumeric(amount, currency),
        currency,
        paid_on: daysBefore(today, daysAgo),
        method,
        reference: `SAMPLE-${String(book.sequence).padStart(4, '0')}`,
        note: SAMPLE,
        recorded_by: 'sample',
        recorded_by_name: SAMPLE,
        created_at: now,
        voided_at: null,
        voided_by: null,
        voided_by_name: null,
        void_reason: null,
      };
      (book.payments[student.id] ??= []).push({ payment, branchId: enrollment.branch_id, seq: book.sequence });
    }
  }

  book.sampled = true;
}

/** Whether a ledger has nothing charged and nothing paid. */
export function isEmptyLedger(book: Ledger): boolean {
  const none = (byStudent: Record<string, unknown[]>) => Object.values(byStudent).every((rows) => rows.length === 0);
  return none(book.charges) && none(book.payments);
}

/** `daysBefore('2026-11-06', 30)` is `2026-10-07`, worked in UTC on the string's own numbers. */
function daysBefore(today: string, days: number): string {
  const [year, month, day] = today.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day - days));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}
