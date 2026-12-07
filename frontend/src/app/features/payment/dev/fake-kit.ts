import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandlerFn,
  HttpParams,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, delay, filter, map, of, switchMap, throwError, timer } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiIssue, DataEnvelope, ListEnvelope } from '../../../core/http/api.types';
import { Branch } from '../../branch/branch.types';
import { Student, StudentDetail } from '../../student/student.types';
import { minorUnits } from '../payment-format';

/**
 * **Development only.** What every route of the payments fake shares: the
 * API's envelope, staff scope, the real lookups, and the validation helpers
 * that answer the way `backend/src/middleware/validate.ts` does.
 */

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `MAX_LIMIT` in `backend/src/common/pagination.ts`. */
export const MAX_LIMIT = 100;
export const NOTE_MAX = 500;
export const REASON_MAX = 200;

/** Enough to see the loading states, short enough not to annoy. */
export const LATENCY_MS = 250;

/** Where the API's routes start in a request URL `apiInterceptor` has prefixed. */
const ROUTE_STARTS = ['/students/', '/payments/', '/price-items', '/balances'];

export type Scope = 'all' | 'none' | string[];

/**
 * What `applyScope` would allow: every branch for an admin, the assigned ones
 * for staff, and nothing at all for staff with no assignments.
 */
export function staffScope(): Scope {
  const profile = inject(SessionStore).me()?.profile;
  if (!profile || profile.role !== 'staff') return 'all';
  return profile.branch_ids.length === 0 ? 'none' : profile.branch_ids;
}

export const inScope = (scope: Scope, branchId: string) =>
  scope === 'all' || (scope !== 'none' && scope.includes(branchId));

/** `requireAdmin`: anyone but an admin is a 403. */
export function isAdmin(): boolean {
  return inject(SessionStore).me()?.profile.role === 'admin';
}

/**
 * The real `GET /students/:id`, issued from here so it goes straight to the
 * backend with the headers `apiInterceptor` already added. Its errors, such as
 * a 404 for a student this person cannot see, come back as real ones.
 */
export function lookUpStudent(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  studentId: string,
): Observable<StudentDetail> {
  return next(
    request.clone({
      method: 'GET',
      url: `${apiBase(request.url)}/students/${studentId}`,
      body: null,
      params: new HttpParams(),
    }),
  ).pipe(
    filter(
      (event): event is HttpResponse<DataEnvelope<StudentDetail>> => event instanceof HttpResponse,
    ),
    map((response) => response.body!.data),
  );
}

/**
 * The real `GET /branches`, for the names and for staff scope, which the real
 * API applies to it already. One page of 100 is more branches than any school
 * this fake will meet.
 */
export function lookUpBranches(request: HttpRequest<unknown>, next: HttpHandlerFn): Observable<Branch[]> {
  return next(
    request.clone({
      method: 'GET',
      url: `${apiBase(request.url)}/branches`,
      body: null,
      params: new HttpParams().set('page', 1).set('limit', MAX_LIMIT),
    }),
  ).pipe(
    filter((event): event is HttpResponse<ListEnvelope<Branch>> => event instanceof HttpResponse),
    map((response) => response.body!.data),
  );
}

/**
 * The real `GET /students`: who the caller can see, already narrowed by the
 * real API for staff, by `q` and by `branch_id`. One page of 100 covers any
 * school this fake will meet.
 */
export function lookUpStudents(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  filters: { q?: string | null; branch_id?: string | null },
): Observable<Student[]> {
  let params = new HttpParams().set('page', 1).set('limit', MAX_LIMIT);
  if (filters.q) params = params.set('q', filters.q);
  if (filters.branch_id) params = params.set('branch_id', filters.branch_id);

  return next(
    request.clone({ method: 'GET', url: `${apiBase(request.url)}/students`, body: null, params }),
  ).pipe(
    filter((event): event is HttpResponse<ListEnvelope<Student>> => event instanceof HttpResponse),
    map((response) => response.body!.data),
  );
}

function apiBase(url: string): string {
  const starts = ROUTE_STARTS.map((start) => url.indexOf(start)).filter((index) => index >= 0);
  return url.slice(0, Math.min(...starts));
}

/** The existing `paginationQuery`, its issues at `query.page` and `query.limit`. */
export function readPage(params: HttpParams): { page: number; limit: number; issues: ApiIssue[] } {
  const page = Number(params.get('page') ?? '1');
  const limit = Number(params.get('limit') ?? '20');
  const issues: ApiIssue[] = [];

  if (!Number.isInteger(page) || page < 1) {
    issues.push({ path: 'query.page', message: 'Number must be greater than 0', code: 'too_small' });
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    issues.push({
      path: 'query.limit',
      message: `Number must be less than or equal to ${MAX_LIMIT}`,
      code: 'too_big',
    });
  }
  return { page, limit, issues };
}

/** `.strict()` on `{ reason }`: trimmed, 1–200. */
export function validateVoid(body: unknown): ApiIssue[] {
  if (typeof body !== 'object' || body === null) {
    return [{ path: 'body', message: 'Expected object', code: 'invalid_type' }];
  }

  const { reason, ...rest } = body as Record<string, unknown>;
  const issues: ApiIssue[] = [];

  if (typeof reason !== 'string' || reason.trim().length === 0) {
    issues.push({ path: 'body.reason', message: 'String must contain at least 1 character(s)', code: 'too_small' });
  } else if (reason.trim().length > REASON_MAX) {
    issues.push({
      path: 'body.reason',
      message: `String must contain at most ${REASON_MAX} character(s)`,
      code: 'too_big',
    });
  }

  return [...issues, ...unrecognized('body', Object.keys(rest))];
}

/**
 * Keys a `.strict()` schema did not expect, as the backend reports them: Zod 3
 * raises one issue on the object, after the field issues, and `validate`
 * prefixes its empty path with the request part. So the path is `body` or
 * `query`, not `body.<key>`.
 */
export function unrecognized(part: 'body' | 'query', keys: string[]): ApiIssue[] {
  if (keys.length === 0) return [];

  return [
    {
      path: part,
      message: `Unrecognized key(s) in object: ${keys.map((key) => `'${key}'`).join(', ')}`,
      code: 'unrecognized_keys',
    },
  ];
}

export function optionalText(issues: ApiIssue[], key: string, value: unknown, max: number) {
  if (value === undefined || value === null) return;
  if (typeof value !== 'string') {
    issues.push({ path: `body.${key}`, message: 'Expected string', code: 'invalid_type' });
  } else if (value.trim().length > max) {
    issues.push({
      path: `body.${key}`,
      message: `String must contain at most ${max} character(s)`,
      code: 'too_big',
    });
  }
}

/** A real calendar day: `2026-02-30` is refused, as `isoDate` refuses it. */
export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** How a `numeric` column hands the amount back: `"0150.5"` → `"150.50"` in pesos. */
export function asNumeric(amount: string, currency: string): string {
  const [whole, fraction = ''] = amount.trim().split('.');
  const digits = minorUnits(currency);
  const integer = whole.replace(/^0+(?=\d)/, '');
  return digits === 0 ? integer : `${integer}.${fraction.padEnd(digits, '0')}`;
}

/** `"1500.50"` → `150050n` at two decimals. Stored amounts always carry the currency's decimals. */
export function toMinor(amount: string, digits: number): bigint {
  const negative = amount.startsWith('-');
  const [whole, fraction = ''] = amount.replace('-', '').split('.');
  const value = BigInt(whole + fraction.padEnd(digits, '0').slice(0, digits));
  return negative ? -value : value;
}

/** `150050n` → `"1500.50"`, `0n` → `"0.00"`, `-50000n` → `"-500.00"`, and no point at all in yen. */
export function fromMinor(value: bigint, digits: number): string {
  const sign = value < 0n ? '-' : '';
  const magnitude = value < 0n ? -value : value;
  if (digits === 0) return sign + magnitude.toString();
  const text = magnitude.toString().padStart(digits + 1, '0');
  return `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

export function textOrNull(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function nameOf(profile: { first_name: string | null; last_name: string | null } | undefined) {
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');
  return name || null;
}

export function respond<T>(body: T, status = 200): Observable<HttpEvent<T>> {
  return of(new HttpResponse<T>({ status, body })).pipe(delay(LATENCY_MS));
}

/** `ValidationError` as `backend/src/middleware/validate.ts` raises it. */
export function invalid(details: ApiIssue[]): Observable<never> {
  return fail(400, 'VALIDATION_ERROR', 'Request validation failed', details);
}

/** The API's failure envelope, so `apiInterceptor` maps it like any real one. */
export function fail(status: number, code: string, message: string, details?: unknown): Observable<never> {
  return timer(LATENCY_MS).pipe(
    switchMap(() =>
      throwError(
        () => new HttpErrorResponse({ status, error: { error: { code, message, details } } }),
      ),
    ),
  );
}
