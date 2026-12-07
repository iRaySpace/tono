import { HttpEvent, HttpHandlerFn, HttpInterceptorFn, HttpParams, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, switchMap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiIssue, DataEnvelope, ListEnvelope } from '../../../core/http/api.types';
import { todayIn } from '../../../core/time/school-day';
import { Branch } from '../../branch/branch.types';
import { MAX_MONTHS, MonthRange, eachMonth, monthCount } from '../month-range';
import { amountError, minorUnits } from '../payment-format';
import { PAYMENT_METHODS, Payment, PaymentMethod, PaymentSummary } from '../payment.types';
import {
  NOTE_MAX,
  UUID,
  asNumeric,
  fail,
  fromMinor,
  inScope,
  invalid,
  isCalendarDate,
  lookUpBranches,
  lookUpStudent,
  nameOf,
  optionalText,
  readPage,
  respond,
  staffScope,
  textOrNull,
  toMinor,
  unrecognized,
  validateVoid,
} from './fake-kit';
import { fakeFeesRoute } from './fake-fees';
import { Ledger, ledger, resetLedgers, saveLedger } from './fake-ledger';

/**
 * **Development only.** A stand-in for the money routes the backend has not
 * built yet, answering the contracts in `.spec/payment-entry.md`,
 * `.spec/payment-summary.md` and `.spec/student-fees.md`.
 *
 * It sits *behind* `apiInterceptor` in `app.config.ts`, which is the point: the
 * request it sees already carries the real base URL and token, and the errors
 * it throws travel back through the real error mapping. Only the server is
 * fake. Recording looks the student up through the real `GET /students/:id`,
 * so enrollment ids and branches are real, and an enrollment that is not this
 * student's is a real 404.
 *
 * What it keeps is in `fake-ledger.ts`, per school, in `localStorage`; what
 * every route shares is in `fake-kit.ts`.
 *
 * **Retiring it:** delete this folder, `fakePaymentsApi` from both environment
 * files, and its line in `app.config.ts`. The `localStorage` keys go stale
 * harmlessly.
 */
export const fakePaymentsApi: HttpInterceptorFn = (request, next) => {
  const list = LIST_ROUTE.exec(request.url);
  if (list && request.method === 'GET') return listPayments(request, list[1]);
  if (list && request.method === 'POST') return recordPayment(request, next, list[1]);

  const voiding = VOID_ROUTE.exec(request.url);
  if (voiding && request.method === 'POST') return voidPayment(request, voiding[1], voiding[2]);

  if (SUMMARY_ROUTE.test(request.url) && request.method === 'GET') return summarize(request, next);

  return fakeFeesRoute(request, next) ?? next(request);
};

/** For specs: every test starts from a school with no money moved, in memory or stored. */
export function resetFakePayments(): void {
  resetLedgers();
}

const LIST_ROUTE = /\/students\/([^/]+)\/payments$/;
const VOID_ROUTE = /\/students\/([^/]+)\/payments\/([^/]+)\/void$/;
const SUMMARY_ROUTE = /\/payments\/summary$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const REFERENCE_MAX = 60;

function listPayments(request: HttpRequest<unknown>, studentId: string): Observable<HttpEvent<unknown>> {
  const book = ledger();

  const { page, limit, issues } = readPage(request.params);
  if (issues.length > 0) return invalid(issues);

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');

  // Newest `paid_on` first, then the later-recorded first. Voided ones stay.
  const rows = (book.payments[studentId] ?? [])
    .filter((stored) => inScope(scope, stored.branchId))
    .sort((a, b) =>
      a.payment.paid_on === b.payment.paid_on
        ? b.seq - a.seq
        : b.payment.paid_on.localeCompare(a.payment.paid_on),
    )
    .map((stored) => stored.payment);

  const start = (page - 1) * limit;
  return respond<ListEnvelope<Payment>>({
    data: rows.slice(start, start + limit),
    meta: { page, limit, total: rows.length },
  });
}

function recordPayment(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  studentId: string,
): Observable<HttpEvent<unknown>> {
  // Everything that needs `inject()` happens here, before the first await.
  const session = inject(SessionStore);
  const organization = session.organization();
  const currency = organization?.currency ?? 'PHP';
  const today = todayIn(organization?.timezone ?? 'UTC');
  const me = session.me();
  const book = ledger();

  const issues = validateRecord(request.body, currency, today);
  if (issues.length > 0) return invalid(issues);

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');

  const body = request.body as {
    enrollment_id: string;
    amount: string;
    paid_on: string;
    method: PaymentMethod;
    reference?: string | null;
    note?: string | null;
  };

  return lookUpStudent(request, next, studentId).pipe(
    switchMap((student) => {
      const enrollment = student.branches.find((e) => e.id === body.enrollment_id);
      if (!enrollment) return fail(404, 'NOT_FOUND', 'Enrollment not found');

      // `assertBranchAccess` on the enrollment's branch. Against the real API
      // staff rarely get this far: their `GET /students/:id` already leaves out
      // other branches' enrollments, so the fake answers those 404 above where
      // the proposed route would answer 403.
      if (!inScope(scope, enrollment.branch_id)) {
        return fail(403, 'FORBIDDEN', 'You do not have access to this branch');
      }

      const payment: Payment = {
        id: crypto.randomUUID(),
        organization_id: student.organization_id,
        enrollment_id: enrollment.id,
        amount: asNumeric(body.amount, currency),
        currency,
        paid_on: body.paid_on,
        method: body.method,
        reference: textOrNull(body.reference),
        note: textOrNull(body.note),
        recorded_by: me?.profile.id ?? 'unknown',
        recorded_by_name: nameOf(me?.profile),
        created_at: new Date().toISOString(),
        voided_at: null,
        voided_by: null,
        voided_by_name: null,
        void_reason: null,
      };

      book.sequence += 1;
      (book.payments[studentId] ??= []).push({
        payment,
        branchId: enrollment.branch_id,
        seq: book.sequence,
      });
      saveLedger(book);

      return respond<DataEnvelope<Payment>>({ data: payment }, 201);
    }),
  );
}

function voidPayment(
  request: HttpRequest<unknown>,
  studentId: string,
  paymentId: string,
): Observable<HttpEvent<unknown>> {
  const me = inject(SessionStore).me();
  const book = ledger();

  const issues = validateVoid(request.body);
  if (issues.length > 0) return invalid(issues);

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');

  const stored = (book.payments[studentId] ?? []).find((s) => s.payment.id === paymentId);
  if (!stored) return fail(404, 'NOT_FOUND', 'Payment not found');

  // No role gate (roadmap D5): anyone who could record it may void it.
  if (!inScope(scope, stored.branchId)) {
    return fail(403, 'FORBIDDEN', 'You do not have access to this branch');
  }
  if (stored.payment.voided_at) return fail(409, 'CONFLICT', 'This payment is already void');

  stored.payment = {
    ...stored.payment,
    voided_at: new Date().toISOString(),
    voided_by: me?.profile.id ?? 'unknown',
    voided_by_name: nameOf(me?.profile),
    void_reason: (request.body as { reason: string }).reason.trim(),
  };
  saveLedger(book);

  return respond<DataEnvelope<Payment>>({ data: stored.payment });
}

/**
 * `GET /payments/summary`: the non-void payments of every student, added up by
 * `paid_on` month and branch, every month and branch present.
 *
 * The real server sums in `numeric`. This stands in for it with integer minor
 * units, so `"0.10"` and `"0.20"` make `"0.30"` here too.
 */
function summarize(request: HttpRequest<unknown>, next: HttpHandlerFn): Observable<HttpEvent<unknown>> {
  const currency = inject(SessionStore).organization()?.currency ?? 'PHP';
  const book = ledger();

  const issues = validateSummary(request.params);
  if (issues.length > 0) return invalid(issues);

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');

  const range = { from: request.params.get('from')!, to: request.params.get('to')! };
  const branchId = request.params.get('branch_id');

  return lookUpBranches(request, next).pipe(
    switchMap((branches) => {
      // `applyScope` with a branch filter: staff never widen, and a branch
      // nobody can see narrows to none rather than failing.
      const columns = branches
        .filter((branch) => inScope(scope, branch.id))
        .filter((branch) => !branchId || branch.id === branchId)
        .sort((a, b) => a.branch_name.localeCompare(b.branch_name));

      return respond<DataEnvelope<PaymentSummary>>({
        data: addUp(book, range, columns, currency),
      });
    }),
  );
}

function addUp(book: Ledger, range: MonthRange, columns: Branch[], currency: string): PaymentSummary {
  const digits = minorUnits(currency);
  const months = eachMonth(range);
  const inColumns = new Set(columns.map((branch) => branch.id));

  // Minor units per month and branch, for the payments that count.
  const cells = new Map<string, bigint>();
  const cell = (month: string, branchId: string) => cells.get(`${month} ${branchId}`) ?? 0n;

  for (const { payment, branchId } of Object.values(book.payments).flat()) {
    const month = payment.paid_on.slice(0, 7);
    if (payment.voided_at || !inColumns.has(branchId) || month < range.from || month > range.to) {
      continue;
    }
    cells.set(`${month} ${branchId}`, cell(month, branchId) + toMinor(payment.amount, digits));
  }

  const add = (values: bigint[]) => values.reduce((sum, value) => sum + value, 0n);
  const written = (value: bigint) => fromMinor(value, digits);

  return {
    currency,
    from: range.from,
    to: range.to,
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

/** The proposed `.strict()` query: two months in order, at most 36 of them, and an optional branch. */
function validateSummary(params: HttpParams): ApiIssue[] {
  const issues: ApiIssue[] = [];
  const from = params.get('from');
  const to = params.get('to');
  const branchId = params.get('branch_id');

  for (const [key, value] of [['from', from], ['to', to]] as const) {
    if (value === null) {
      issues.push({ path: `query.${key}`, message: 'Required', code: 'invalid_type' });
    } else if (!MONTH.test(value)) {
      issues.push({ path: `query.${key}`, message: 'Must be a month (YYYY-MM)', code: 'invalid_string' });
    }
  }

  if (from && to && MONTH.test(from) && MONTH.test(to)) {
    const count = monthCount({ from, to });
    if (count < 1) {
      issues.push({ path: 'query.to', message: 'Must not be before from', code: 'custom' });
    } else if (count > MAX_MONTHS) {
      issues.push({ path: 'query.to', message: `At most ${MAX_MONTHS} months, counting both`, code: 'custom' });
    }
  }

  if (branchId !== null && !UUID.test(branchId)) {
    issues.push({ path: 'query.branch_id', message: 'Invalid uuid', code: 'invalid_string' });
  }

  const rest = params.keys().filter((key) => !['from', 'to', 'branch_id'].includes(key));
  return [...issues, ...unrecognized('query', rest)];
}

/** `.strict()` on the record body, issue paths and all. */
function validateRecord(body: unknown, currency: string, today: string): ApiIssue[] {
  if (typeof body !== 'object' || body === null) {
    return [{ path: 'body', message: 'Expected object', code: 'invalid_type' }];
  }

  const { enrollment_id, amount, paid_on, method, reference, note, ...rest } = body as Record<
    string,
    unknown
  >;
  const issues: ApiIssue[] = [];

  if (typeof enrollment_id !== 'string' || !UUID.test(enrollment_id)) {
    issues.push({ path: 'body.enrollment_id', message: 'Invalid uuid', code: 'invalid_string' });
  }

  if (typeof amount !== 'string') {
    issues.push({ path: 'body.amount', message: 'Expected string', code: 'invalid_type' });
  } else {
    const problem = amountError(amount, currency);
    if (problem) issues.push({ path: 'body.amount', message: problem, code: 'custom' });
  }

  if (typeof paid_on !== 'string' || !isCalendarDate(paid_on)) {
    issues.push({ path: 'body.paid_on', message: 'Expected a real date, YYYY-MM-DD', code: 'invalid_string' });
  } else if (paid_on > today) {
    issues.push({ path: 'body.paid_on', message: 'Cannot be after today', code: 'custom' });
  }

  if (!PAYMENT_METHODS.includes(method as PaymentMethod)) {
    issues.push({
      path: 'body.method',
      message: `Expected ${PAYMENT_METHODS.map((m) => `'${m}'`).join(' | ')}`,
      code: 'invalid_enum_value',
    });
  }

  optionalText(issues, 'reference', reference, REFERENCE_MAX);
  optionalText(issues, 'note', note, NOTE_MAX);
  return [...issues, ...unrecognized('body', Object.keys(rest))];
}
