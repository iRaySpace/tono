import { HttpEvent, HttpHandlerFn, HttpParams, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiIssue, DataEnvelope, ListEnvelope } from '../../../core/http/api.types';
import { todayIn } from '../../../core/time/school-day';
import { fakeAttendanceMarks } from '../../attendance/dev/fake-attendance-api.interceptor';
import { Student } from '../../student/student.types';
import { BalanceRow, Charge, EnrollmentBalance, FeeKind, PriceItem, StudentBalance, ValidUnit } from '../fee.types';
import { amountError, minorUnits } from '../payment-format';
import {
  NOTE_MAX,
  UUID,
  asNumeric,
  fail,
  fromMinor,
  inScope,
  invalid,
  isAdmin,
  isCalendarDate,
  lookUpStudent,
  lookUpStudents,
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
import { Ledger, StoredCharge, ledger, saveLedger } from './fake-ledger';
import { SAMPLE_STUDENTS, fillSample, isEmptyLedger } from './fake-sample';

/**
 * **Development only.** The fees half of the payments fake: the price list, a
 * student's charges, and their balance, answering `.spec/student-fees.md`.
 *
 * It shares the ledger with payments, so the balance is the arithmetic the
 * server will do: non-void charges minus non-void payments, per enrollment, in
 * integer minor units. Lessons used come from the attendance fake's present
 * marks, oldest package first (roadmap D7), worked out on every read.
 */
export function fakeFeesRoute(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
): Observable<HttpEvent<unknown>> | null {
  const { url, method } = request;

  if (ITEMS_ROUTE.test(url)) {
    if (method === 'GET') return listItems(request);
    if (method === 'POST') return createItem(request);
  }

  const item = ITEM_ROUTE.exec(url);
  if (item && method === 'PATCH') return updateItem(request, item[1]);

  const action = ITEM_ACTION_ROUTE.exec(url);
  if (action && method === 'POST') return setArchived(action[1], action[2] === 'archive');

  const charges = CHARGES_ROUTE.exec(url);
  if (charges && method === 'GET') return listCharges(request, charges[1]);
  if (charges && method === 'POST') return createCharge(request, next, charges[1]);

  const voiding = CHARGE_VOID_ROUTE.exec(url);
  if (voiding && method === 'POST') return voidCharge(request, voiding[1], voiding[2]);

  const balance = BALANCE_ROUTE.exec(url);
  if (balance && method === 'GET') return studentBalance(request, next, balance[1]);

  if (BALANCES_ROUTE.test(url) && method === 'GET') return listBalances(request, next);

  return null;
}

const ITEMS_ROUTE = /\/price-items$/;
const ITEM_ROUTE = /\/price-items\/([^/]+)$/;
const ITEM_ACTION_ROUTE = /\/price-items\/([^/]+)\/(archive|restore)$/;
const CHARGES_ROUTE = /\/students\/([^/]+)\/charges$/;
const CHARGE_VOID_ROUTE = /\/students\/([^/]+)\/charges\/([^/]+)\/void$/;
const BALANCE_ROUTE = /\/students\/([^/]+)\/balance$/;
const BALANCES_ROUTE = /\/balances$/;
const Q_MAX = 120;

const NAME_MAX = 80;
const ADMIN_ONLY = 'This action requires one of: admin';

// ── The price list ────────────────────────────────────────────────────────

function listItems(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
  const book = ledger();

  const { page, limit, issues } = readPage(request.params);
  const archived = request.params.get('include_archived');
  if (archived !== null && archived !== 'true' && archived !== 'false') {
    issues.push({ path: 'query.include_archived', message: 'Expected boolean', code: 'invalid_type' });
  }
  const rest = request.params.keys().filter((key) => !['page', 'limit', 'include_archived'].includes(key));
  const all = [...issues, ...unrecognized('query', rest)];
  if (all.length > 0) return invalid(all);

  if (staffScope() === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');

  // Packages first, then fees, each by name.
  const rows = book.priceItems
    .filter((item) => archived === 'true' || !item.archived_at)
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'package' ? -1 : 1))
    .map((item) => withCount(book, item));

  const start = (page - 1) * limit;
  return respond<ListEnvelope<PriceItem>>({
    data: rows.slice(start, start + limit),
    meta: { page, limit, total: rows.length },
  });
}

function createItem(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
  const session = inject(SessionStore);
  const currency = session.organization()?.currency ?? 'PHP';
  const organizationId = session.me()?.profile.organization_id ?? 'none';
  const book = ledger();

  // `requireAdmin` runs before `validate`: staff hear 403 whatever they send.
  if (!isAdmin()) return fail(403, 'FORBIDDEN', ADMIN_ONLY);
  const issues = validateItem(request.body, currency);
  if (issues.length > 0) return invalid(issues);

  const values = itemValues(request.body as Record<string, unknown>, currency);
  if (nameTaken(book, values.name, null)) {
    return fail(409, 'CONFLICT', 'Another item on the price list already has this name');
  }

  const now = new Date().toISOString();
  const item: PriceItem = {
    id: crypto.randomUUID(),
    organization_id: organizationId,
    ...values,
    currency,
    charge_count: 0,
    archived_at: null,
    created_at: now,
    updated_at: now,
  };
  book.priceItems.push(item);
  saveLedger(book);

  return respond<DataEnvelope<PriceItem>>({ data: item }, 201);
}

function updateItem(request: HttpRequest<unknown>, id: string): Observable<HttpEvent<unknown>> {
  const currency = inject(SessionStore).organization()?.currency ?? 'PHP';
  const book = ledger();

  if (!isAdmin()) return fail(403, 'FORBIDDEN', ADMIN_ONLY);
  const issues = validateItem(request.body, currency);
  if (issues.length > 0) return invalid(issues);

  const index = book.priceItems.findIndex((item) => item.id === id);
  if (index < 0) return fail(404, 'NOT_FOUND', 'Price item not found');

  const current = book.priceItems[index];
  const values = itemValues(request.body as Record<string, unknown>, currency);
  if (values.kind !== current.kind && chargeCount(book, id) > 0) {
    return fail(409, 'CONFLICT', 'This item has been charged, so its kind cannot change');
  }
  if (!current.archived_at && nameTaken(book, values.name, id)) {
    return fail(409, 'CONFLICT', 'Another item on the price list already has this name');
  }

  // Charges already made keep their own copy; only the list changes (D6).
  book.priceItems[index] = { ...current, ...values, updated_at: new Date().toISOString() };
  saveLedger(book);

  return respond<DataEnvelope<PriceItem>>({ data: withCount(book, book.priceItems[index]) });
}

function setArchived(id: string, archive: boolean): Observable<HttpEvent<unknown>> {
  const book = ledger();
  if (!isAdmin()) return fail(403, 'FORBIDDEN', ADMIN_ONLY);

  const index = book.priceItems.findIndex((item) => item.id === id);
  if (index < 0) return fail(404, 'NOT_FOUND', 'Price item not found');

  const current = book.priceItems[index];
  if (!archive && current.archived_at && nameTaken(book, current.name, id)) {
    return fail(409, 'CONFLICT', 'Another item on the price list already has this name');
  }

  // Idempotent both ways: archiving an archived item changes nothing.
  const archivedAt = archive ? (current.archived_at ?? new Date().toISOString()) : null;
  book.priceItems[index] = { ...current, archived_at: archivedAt };
  saveLedger(book);

  return respond<DataEnvelope<PriceItem>>({ data: withCount(book, book.priceItems[index]) });
}

/** `.strict()` on an item body. A fee has no lessons and no validity. */
function validateItem(body: unknown, currency: string): ApiIssue[] {
  if (typeof body !== 'object' || body === null) {
    return [{ path: 'body', message: 'Expected object', code: 'invalid_type' }];
  }

  const { kind, name, price, lessons, valid_for, valid_unit, ...rest } = body as Record<string, unknown>;
  const issues: ApiIssue[] = [];

  if (kind !== 'fee' && kind !== 'package') {
    issues.push({ path: 'body.kind', message: "Expected 'fee' | 'package'", code: 'invalid_enum_value' });
  }
  if (typeof name !== 'string' || name.trim().length === 0) {
    issues.push({ path: 'body.name', message: 'String must contain at least 1 character(s)', code: 'too_small' });
  } else if (name.trim().length > NAME_MAX) {
    issues.push({ path: 'body.name', message: `String must contain at most ${NAME_MAX} character(s)`, code: 'too_big' });
  }
  if (typeof price !== 'string') {
    issues.push({ path: 'body.price', message: 'Expected string', code: 'invalid_type' });
  } else {
    const problem = amountError(price, currency);
    if (problem) issues.push({ path: 'body.price', message: problem, code: 'custom' });
  }

  if (kind === 'package') {
    if (!isWhole(lessons, 1, 100)) {
      issues.push({ path: 'body.lessons', message: 'A whole number from 1 to 100', code: 'custom' });
    }
    if (valid_for !== undefined && !isWhole(valid_for, 1, 99)) {
      issues.push({ path: 'body.valid_for', message: 'A whole number from 1 to 99', code: 'custom' });
    }
    if ((valid_for === undefined) !== (valid_unit === undefined)) {
      issues.push({ path: 'body.valid_unit', message: 'Comes with valid_for, and only with it', code: 'custom' });
    } else if (valid_unit !== undefined && valid_unit !== 'weeks' && valid_unit !== 'months') {
      issues.push({ path: 'body.valid_unit', message: "Expected 'weeks' | 'months'", code: 'invalid_enum_value' });
    }
  } else if (kind === 'fee') {
    for (const [key, value] of [['lessons', lessons], ['valid_for', valid_for], ['valid_unit', valid_unit]] as const) {
      if (value !== undefined) {
        issues.push({ path: `body.${key}`, message: 'Only a lesson package has this', code: 'custom' });
      }
    }
  }

  return [...issues, ...unrecognized('body', Object.keys(rest))];
}

function itemValues(body: Record<string, unknown>, currency: string) {
  const kind = body['kind'] as FeeKind;
  const isPackage = kind === 'package';
  return {
    kind,
    name: (body['name'] as string).trim(),
    price: asNumeric(body['price'] as string, currency),
    lessons: isPackage ? (body['lessons'] as number) : null,
    valid_for: isPackage && body['valid_for'] !== undefined ? (body['valid_for'] as number) : null,
    valid_unit: isPackage && body['valid_unit'] !== undefined ? (body['valid_unit'] as ValidUnit) : null,
  };
}

function nameTaken(book: Ledger, name: string, exceptId: string | null): boolean {
  const wanted = name.trim().toLowerCase();
  return book.priceItems.some(
    (item) => !item.archived_at && item.id !== exceptId && item.name.toLowerCase() === wanted,
  );
}

function chargeCount(book: Ledger, itemId: string): number {
  return Object.values(book.charges).flat().filter((stored) => stored.charge.price_item_id === itemId).length;
}

const withCount = (book: Ledger, item: PriceItem): PriceItem => ({ ...item, charge_count: chargeCount(book, item.id) });

// ── Charges ───────────────────────────────────────────────────────────────

function listCharges(request: HttpRequest<unknown>, studentId: string): Observable<HttpEvent<unknown>> {
  const book = ledger();
  const today = schoolToday();

  const { page, limit, issues } = readPage(request.params);
  if (issues.length > 0) return invalid(issues);

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');

  // Newest `charged_on` first, then the later-made first. Voided ones stay.
  const rows = (book.charges[studentId] ?? [])
    .filter((stored) => inScope(scope, stored.branchId))
    .sort((a, b) =>
      a.charge.charged_on === b.charge.charged_on
        ? b.seq - a.seq
        : b.charge.charged_on.localeCompare(a.charge.charged_on),
    )
    .map((stored) => withLessons(book, studentId, stored.charge, today));

  const start = (page - 1) * limit;
  return respond<ListEnvelope<Charge>>({
    data: rows.slice(start, start + limit),
    meta: { page, limit, total: rows.length },
  });
}

function createCharge(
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

  const issues = validateCharge(request.body, currency, today, book);
  if (issues.length > 0) return invalid(issues);

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');

  const body = request.body as {
    enrollment_id: string;
    price_item_id: string;
    amount: string;
    charged_on: string;
    lessons?: number;
    expires_on?: string | null;
    note?: string | null;
  };

  return lookUpStudent(request, next, studentId).pipe(
    switchMap((student) => {
      const enrollment = student.branches.find((e) => e.id === body.enrollment_id);
      if (!enrollment) return fail(404, 'NOT_FOUND', 'Enrollment not found');
      if (!inScope(scope, enrollment.branch_id)) {
        return fail(403, 'FORBIDDEN', 'You do not have access to this branch');
      }

      const item = book.priceItems.find((candidate) => candidate.id === body.price_item_id);
      if (!item) return fail(404, 'NOT_FOUND', 'Price item not found');
      if (item.archived_at) return fail(409, 'CONFLICT', 'This item is no longer on the price list');

      const isPackage = item.kind === 'package';
      const charge: Charge = {
        id: crypto.randomUUID(),
        organization_id: student.organization_id,
        enrollment_id: enrollment.id,
        price_item_id: item.id,
        // Copied from the item at the sale; the amount, lessons and expiry
        // are what was agreed at the desk (D6).
        kind: item.kind,
        name: item.name,
        amount: asNumeric(body.amount, currency),
        currency,
        charged_on: body.charged_on,
        lessons: isPackage ? body.lessons! : null,
        expires_on: isPackage ? (body.expires_on ?? null) : null,
        note: textOrNull(body.note),
        charged_by: me?.profile.id ?? 'unknown',
        charged_by_name: nameOf(me?.profile),
        created_at: new Date().toISOString(),
        voided_at: null,
        voided_by: null,
        voided_by_name: null,
        void_reason: null,
        lessons_used: null,
        lessons_left: null,
        expired: false,
      };

      book.sequence += 1;
      (book.charges[studentId] ??= []).push({ charge, branchId: enrollment.branch_id, seq: book.sequence });
      saveLedger(book);

      return respond<DataEnvelope<Charge>>({ data: withLessons(book, studentId, charge, today) }, 201);
    }),
  );
}

function voidCharge(
  request: HttpRequest<unknown>,
  studentId: string,
  chargeId: string,
): Observable<HttpEvent<unknown>> {
  const me = inject(SessionStore).me();
  const book = ledger();
  const today = schoolToday();

  const issues = validateVoid(request.body);
  if (issues.length > 0) return invalid(issues);

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');

  const stored = (book.charges[studentId] ?? []).find((s) => s.charge.id === chargeId);
  if (!stored) return fail(404, 'NOT_FOUND', 'Charge not found');
  if (!inScope(scope, stored.branchId)) {
    return fail(403, 'FORBIDDEN', 'You do not have access to this branch');
  }
  if (stored.charge.voided_at) return fail(409, 'CONFLICT', 'This charge is already void');

  stored.charge = {
    ...stored.charge,
    voided_at: new Date().toISOString(),
    voided_by: me?.profile.id ?? 'unknown',
    voided_by_name: nameOf(me?.profile),
    void_reason: (request.body as { reason: string }).reason.trim(),
  };
  saveLedger(book);

  return respond<DataEnvelope<Charge>>({ data: withLessons(book, studentId, stored.charge, today) });
}

/** `.strict()` on the charge body. A fee carries no lessons and no expiry; a package carries both. */
function validateCharge(body: unknown, currency: string, today: string, book: Ledger): ApiIssue[] {
  if (typeof body !== 'object' || body === null) {
    return [{ path: 'body', message: 'Expected object', code: 'invalid_type' }];
  }

  const { enrollment_id, price_item_id, amount, charged_on, lessons, expires_on, note, ...rest } = body as Record<
    string,
    unknown
  >;
  const issues: ApiIssue[] = [];

  for (const [key, value] of [['enrollment_id', enrollment_id], ['price_item_id', price_item_id]] as const) {
    if (typeof value !== 'string' || !UUID.test(value)) {
      issues.push({ path: `body.${key}`, message: 'Invalid uuid', code: 'invalid_string' });
    }
  }

  if (typeof amount !== 'string') {
    issues.push({ path: 'body.amount', message: 'Expected string', code: 'invalid_type' });
  } else {
    const problem = amountError(amount, currency);
    if (problem) issues.push({ path: 'body.amount', message: problem, code: 'custom' });
  }

  const dateOk = typeof charged_on === 'string' && isCalendarDate(charged_on);
  if (!dateOk) {
    issues.push({ path: 'body.charged_on', message: 'Expected a real date, YYYY-MM-DD', code: 'invalid_string' });
  } else if ((charged_on as string) > today) {
    issues.push({ path: 'body.charged_on', message: 'Cannot be after today', code: 'custom' });
  }

  // The item's kind decides which keys may come; an unknown item is the 404 later.
  const item = book.priceItems.find((candidate) => candidate.id === price_item_id);
  if (item?.kind === 'package') {
    if (!isWhole(lessons, 1, 100)) {
      issues.push({ path: 'body.lessons', message: 'A whole number from 1 to 100', code: 'custom' });
    }
    if (expires_on === undefined) {
      issues.push({ path: 'body.expires_on', message: 'Required: a date, or null for never', code: 'invalid_type' });
    } else if (expires_on !== null) {
      if (typeof expires_on !== 'string' || !isCalendarDate(expires_on)) {
        issues.push({ path: 'body.expires_on', message: 'Expected a real date, YYYY-MM-DD', code: 'invalid_string' });
      } else if (dateOk && expires_on <= (charged_on as string)) {
        issues.push({ path: 'body.expires_on', message: 'Must be after the date charged', code: 'custom' });
      }
    }
  } else if (item?.kind === 'fee') {
    for (const [key, value] of [['lessons', lessons], ['expires_on', expires_on]] as const) {
      if (value !== undefined) {
        issues.push({ path: `body.${key}`, message: 'Only a lesson package has this', code: 'custom' });
      }
    }
  }

  optionalText(issues, 'note', note, NOTE_MAX);
  return [...issues, ...unrecognized('body', Object.keys(rest))];
}

// ── Lessons and the balance ───────────────────────────────────────────────

/**
 * Which lessons each package has used (D7). Every present mark at the
 * enrollment, in date order, takes one lesson from the oldest live package
 * that was charged by that day, had not expired by it, and has one left. A mark
 * with no such package takes nothing. Voided packages take nothing, so voiding
 * one moves its marks on to the next.
 */
export function lessonsUsed(packages: Charge[], presentDates: string[]): Map<string, number> {
  const used = new Map<string, number>();
  const live = packages
    .filter((charge) => charge.kind === 'package' && !charge.voided_at)
    .sort((a, b) =>
      a.charged_on === b.charged_on ? a.created_at.localeCompare(b.created_at) : a.charged_on.localeCompare(b.charged_on),
    );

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

function withLessons(book: Ledger, studentId: string, charge: Charge, today: string): Charge {
  if (charge.kind !== 'package' || charge.voided_at) {
    return { ...charge, lessons_used: null, lessons_left: null, expired: false };
  }
  const used = usageAt(book, studentId, charge.enrollment_id).get(charge.id) ?? 0;
  const left = (charge.lessons ?? 0) - used;
  return {
    ...charge,
    lessons_used: used,
    lessons_left: left,
    expired: charge.expires_on !== null && charge.expires_on < today && left > 0,
  };
}

function usageAt(book: Ledger, studentId: string, enrollmentId: string): Map<string, number> {
  const packages = (book.charges[studentId] ?? [])
    .map((stored: StoredCharge) => stored.charge)
    .filter((charge) => charge.enrollment_id === enrollmentId);
  const present = fakeAttendanceMarks()
    .filter((mark) => mark.enrollment_id === enrollmentId && mark.status === 'present')
    .map((mark) => mark.date);
  return lessonsUsed(packages, present);
}

function studentBalance(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  studentId: string,
): Observable<HttpEvent<unknown>> {
  const currency = inject(SessionStore).organization()?.currency ?? 'PHP';
  const today = schoolToday();
  const book = ledger();

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');
  const rest = request.params.keys();
  if (rest.length > 0) return invalid(unrecognized('query', rest));

  return lookUpStudent(request.clone({ params: new HttpParams() }), next, studentId).pipe(
    switchMap((student) => {
      const digits = minorUnits(currency);
      const sum = (amounts: string[]) => amounts.reduce((total, amount) => total + toMinor(amount, digits), 0n);
      const charges = (book.charges[studentId] ?? []).map((stored) => stored.charge);
      const payments = (book.payments[studentId] ?? []).map((stored) => stored.payment);

      const rows = student.branches
        .filter((enrollment) => inScope(scope, enrollment.branch_id))
        .map((enrollment) => {
          const charged = sum(
            charges.filter((c) => c.enrollment_id === enrollment.id && !c.voided_at).map((c) => c.amount),
          );
          const paid = sum(
            payments.filter((p) => p.enrollment_id === enrollment.id && !p.voided_at).map((p) => p.amount),
          );
          const live = charges
            .filter((c) => c.enrollment_id === enrollment.id && c.kind === 'package')
            .map((c) => withLessons(book, studentId, c, today))
            .filter((c) => !c.voided_at && !c.expired && (c.lessons_left ?? 0) > 0);
          const expiries = live.map((c) => c.expires_on).filter((d): d is string => d !== null).sort();
          const row: EnrollmentBalance = {
            enrollment_id: enrollment.id,
            charged: fromMinor(charged, digits),
            paid: fromMinor(paid, digits),
            owes: fromMinor(charged - paid, digits),
            lessons_left: live.reduce((total, c) => total + (c.lessons_left ?? 0), 0),
            next_expiry: expiries[0] ?? null,
          };
          return { row, owes: charged - paid };
        });

      return respond<DataEnvelope<StudentBalance>>({
        data: {
          currency,
          owes: fromMinor(rows.reduce((total, r) => total + r.owes, 0n), digits),
          enrollments: rows.map((r) => r.row),
        },
      });
    }),
  );
}

/**
 * `GET /balances`: every student in scope with their balance, as of today.
 *
 * Who is in scope, and the search, come from the real `GET /students`; the
 * money comes from the ledger, over the enrollments in scope; and the Branch
 * column comes from the real `GET /students/:id` of the page's students only.
 */
function listBalances(request: HttpRequest<unknown>, next: HttpHandlerFn): Observable<HttpEvent<unknown>> {
  const currency = inject(SessionStore).organization()?.currency ?? 'PHP';
  const today = schoolToday();
  const book = ledger();

  const { page, limit, issues } = readPage(request.params);
  const params = request.params;
  const q = params.get('q');
  const branchId = params.get('branch_id');
  const owing = params.get('owing');
  const sort = params.get('sort') ?? 'owed';

  if (q !== null && (q.trim().length === 0 || q.trim().length > Q_MAX)) {
    issues.push({ path: 'query.q', message: `String must contain 1 to ${Q_MAX} character(s)`, code: 'custom' });
  }
  if (branchId !== null && !UUID.test(branchId)) {
    issues.push({ path: 'query.branch_id', message: 'Invalid uuid', code: 'invalid_string' });
  }
  if (owing !== null && owing !== 'true' && owing !== 'false') {
    issues.push({ path: 'query.owing', message: 'Expected boolean', code: 'invalid_type' });
  }
  if (sort !== 'owed' && sort !== 'name') {
    issues.push({ path: 'query.sort', message: "Expected 'owed' | 'name'", code: 'invalid_enum_value' });
  }
  const rest = params.keys().filter((key) => !['page', 'limit', 'q', 'branch_id', 'owing', 'sort'].includes(key));
  const all = [...issues, ...unrecognized('query', rest)];
  if (all.length > 0) return invalid(all);

  const scope = staffScope();
  if (scope === 'none') return fail(403, 'FORBIDDEN', 'Account has no branch assignments');
  const counts = (branch: string) => inScope(scope, branch) && (!branchId || branch === branchId);

  // Sample data, once, for an untouched ledger seen without filters (see `fake-sample.ts`).
  const sample = environment.fakePaymentsSample && !book.sampled && isEmptyLedger(book) && !q && !branchId;

  return lookUpStudents(request, next, { q: q?.trim(), branch_id: branchId }).pipe(
    switchMap((students) => (sample ? withSample(request, next, book, students, currency, today) : of(students))),
    switchMap((students) => {
      const digits = minorUnits(currency);
      const sum = (amounts: string[]) => amounts.reduce((total, amount) => total + toMinor(amount, digits), 0n);

      const rows = students.map((student) => {
        const charges = (book.charges[student.id] ?? []).filter((s) => counts(s.branchId)).map((s) => s.charge);
        const payments = (book.payments[student.id] ?? [])
          .filter((s) => counts(s.branchId) && !s.payment.voided_at)
          .sort((a, b) => (a.payment.paid_on === b.payment.paid_on ? b.seq - a.seq : b.payment.paid_on.localeCompare(a.payment.paid_on)))
          .map((s) => s.payment);
        const owes =
          sum(charges.filter((c) => !c.voided_at).map((c) => c.amount)) - sum(payments.map((p) => p.amount));

        const packages = charges
          .filter((c) => c.kind === 'package' && !c.voided_at)
          .map((c) => withLessons(book, student.id, c, today));
        const live = packages.filter((c) => !c.expired && (c.lessons_left ?? 0) > 0);
        const expiries = live.map((c) => c.expires_on).filter((d): d is string => d !== null).sort();

        return {
          student,
          owes,
          row: {
            currency,
            owes: fromMinor(owes, digits),
            lessons_left: live.reduce((total, c) => total + (c.lessons_left ?? 0), 0),
            next_expiry: expiries[0] ?? null,
            lessons_expired: packages.filter((c) => c.expired).reduce((total, c) => total + (c.lessons_left ?? 0), 0),
            packages: packages.length,
            last_payment: payments[0] ? { paid_on: payments[0].paid_on, amount: payments[0].amount } : null,
          },
        };
      });

      const byName = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
        a.student.last_name.localeCompare(b.student.last_name) || a.student.first_name.localeCompare(b.student.first_name);
      const ordered = rows
        .filter((r) => owing !== 'true' || r.owes > 0n)
        .sort(sort === 'name' ? byName : (a, b) => (a.owes === b.owes ? byName(a, b) : a.owes > b.owes ? -1 : 1));

      const start = (page - 1) * limit;
      const slice = ordered.slice(start, start + limit);
      const meta = { page, limit, total: ordered.length };
      if (slice.length === 0) return respond<ListEnvelope<BalanceRow>>({ data: [], meta });

      return forkJoin(slice.map((r) => lookUpStudent(request, next, r.student.id))).pipe(
        switchMap((details) =>
          respond<ListEnvelope<BalanceRow>>({
            data: slice.map((r, index) => ({
              student_id: r.student.id,
              first_name: r.student.first_name,
              middle_name: r.student.middle_name,
              last_name: r.student.last_name,
              branches: details[index].branches
                .filter((e) => counts(e.branch_id))
                .map((e) => ({ branch_id: e.branch_id, branch_name: e.branch_name })),
              ...r.row,
            })),
            meta,
          }),
        ),
      );
    }),
  );
}

/** Fills the ledger for the first students on the list, then carries on with the same list. */
function withSample(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  book: Ledger,
  students: Student[],
  currency: string,
  today: string,
): Observable<Student[]> {
  const picked = students.slice(0, SAMPLE_STUDENTS);
  if (picked.length === 0) return of(students);

  return forkJoin(picked.map((student) => lookUpStudent(request, next, student.id))).pipe(
    map((details) => {
      fillSample(book, details, today, currency);
      saveLedger(book);
      return students;
    }),
  );
}

function schoolToday(): string {
  return todayIn(inject(SessionStore).organization()?.timezone ?? 'UTC');
}

function isWhole(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}
