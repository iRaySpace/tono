import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandlerFn,
  HttpInterceptorFn,
  HttpParams,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, delay, filter, map, of, switchMap, throwError, timer } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiIssue, DataEnvelope } from '../../../core/http/api.types';
import { todayIn } from '../../../core/time/school-day';
import { StudentDetail } from '../../student/student.types';
import { AttendanceMark, AttendanceStatus } from '../attendance.types';

/**
 * **Development only.** A stand-in for the three attendance routes the backend
 * has not built yet, answering the contract in `.spec/attendance-checkin.md`
 * from memory.
 *
 * It sits *behind* `apiInterceptor` in `app.config.ts`, which is the point: the
 * request it sees already carries the real base URL and token, and the errors
 * it throws travel back through the real error mapping. Only the server is
 * fake. The roster is not faked at all, and a `PUT` looks the student up
 * through the real `GET /students/:id`, so names and enrollment ids are real and
 * a student who is not enrolled at the branch is a real 404.
 *
 * Marks live in memory and vanish on reload.
 *
 * **Retiring it:** delete this folder, `fakeAttendanceApi` from both
 * environment files, and its line in `app.config.ts`.
 */
export const fakeAttendanceApi: HttpInterceptorFn = (request, next) => {
  const day = DAY_ROUTE.exec(request.url);
  if (day && request.method === 'GET') return readDay(request, day[1]);

  const one = MARK_ROUTE.exec(request.url);
  if (one && request.method === 'PUT') return putMark(request, next, one[1], one[2], one[3]);
  if (one && request.method === 'DELETE') return deleteMark(one[1], one[2], one[3]);

  return next(request);
};

/** For specs: every test starts from an empty school. */
export function resetFakeAttendance(): void {
  marks.clear();
}

/**
 * For the payments fake, which counts a package's lessons from present marks
 * (roadmap D7). Read only. Goes when either fake does: once attendance has a
 * backend, the real server counts lessons from its own table.
 */
export function fakeAttendanceMarks(): readonly AttendanceMark[] {
  return [...marks.values()];
}

const DAY_ROUTE = /\/branches\/([^/]+)\/attendance$/;
const MARK_ROUTE = /\/branches\/([^/]+)\/attendance\/(\d{4}-\d{2}-\d{2})\/students\/([^/]+)$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES: readonly AttendanceStatus[] = ['present', 'absent', 'excused'];
const NOTE_MAX = 200;

/** Enough to see the loading states, short enough not to annoy. */
const LATENCY_MS = 250;

/** Keyed by branch, day and student: the one-mark-per-day rule, as a key. */
const marks = new Map<string, AttendanceMark>();

const keyOf = (branchId: string, date: string, studentId: string) =>
  `${branchId}|${date}|${studentId}`;

function readDay(request: HttpRequest<unknown>, branchId: string): Observable<HttpEvent<unknown>> {
  const date = request.params.get('date');
  if (!date || !ISO_DATE.test(date)) {
    return invalid([{ path: 'query.date', message: 'Expected YYYY-MM-DD', code: 'invalid_string' }]);
  }

  // A branch a staff member cannot see is a 404 on reads, as on GET /branches/:id.
  const denied = denyStaff(branchId, 404, 'Branch not found');
  if (denied) return denied;

  const day = [...marks.values()]
    .filter((mark) => mark.branch_id === branchId && mark.date === date)
    .sort((a, b) => b.marked_at.localeCompare(a.marked_at));

  return respond<DataEnvelope<AttendanceMark[]>>({ data: day });
}

function putMark(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  branchId: string,
  date: string,
  studentId: string,
): Observable<HttpEvent<unknown>> {
  const issues = validate(request.body);
  if (issues.length > 0) return invalid(issues);

  const session = inject(SessionStore);
  const today = todayIn(session.organization()?.timezone ?? 'UTC');
  if (date > today) {
    return invalid([{ path: 'params.date', message: 'Cannot be after today', code: 'custom' }]);
  }

  // On writes it is `assertBranchAccess`, which answers 403.
  const denied = denyStaff(branchId, 403, 'You do not have access to this branch');
  if (denied) return denied;

  const body = request.body as { status: AttendanceStatus; note?: string | null };
  const me = session.me();

  return lookUpStudent(request, next, studentId).pipe(
    switchMap((student) => {
      const enrollment = student.branches.find((e) => e.branch_id === branchId);
      if (!enrollment) {
        return fail(404, 'NOT_FOUND', 'This student is not enrolled at this branch');
      }
      if (enrollment.status !== 'active') {
        return fail(409, 'CONFLICT', "This student's enrollment at this branch is not active");
      }

      const key = keyOf(branchId, date, studentId);
      const existing = marks.get(key);
      const now = new Date().toISOString();
      // `marked_at` moves only with the status: editing a reason must not move
      // a check-in time, and neither does it change who checked them in.
      const sameStatus = existing?.status === body.status;
      const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;

      const mark: AttendanceMark = {
        id: existing?.id ?? crypto.randomUUID(),
        organization_id: student.organization_id,
        enrollment_id: enrollment.id,
        student_id: student.id,
        branch_id: branchId,
        date,
        status: body.status,
        note,
        marked_at: sameStatus ? existing!.marked_at : now,
        marked_by: sameStatus ? existing!.marked_by : (me?.profile.id ?? 'unknown'),
        marked_by_name: sameStatus ? existing!.marked_by_name : nameOf(me?.profile),
        student_first_name: student.first_name,
        student_last_name: student.last_name,
        created_at: existing?.created_at ?? now,
        updated_at: now,
      };

      marks.set(key, mark);
      return respond<DataEnvelope<AttendanceMark>>({ data: mark });
    }),
  );
}

function deleteMark(branchId: string, date: string, studentId: string): Observable<HttpEvent<unknown>> {
  const denied = denyStaff(branchId, 403, 'You do not have access to this branch');
  if (denied) return denied;

  // 204 whether or not a mark was there, so an Undo that races another clear
  // does not fail.
  marks.delete(keyOf(branchId, date, studentId));
  return respond(null, 204);
}

/**
 * The real `GET /students/:id`, issued from here so it goes straight to the
 * backend with the headers `apiInterceptor` already added. Its errors — a 404
 * for a student this person cannot see — come back as real ones.
 */
function lookUpStudent(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  studentId: string,
): Observable<StudentDetail> {
  const base = request.url.slice(0, request.url.indexOf('/branches/'));

  return next(
    request.clone({
      method: 'GET',
      url: `${base}/students/${studentId}`,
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
 * What `applyScope` and `assertBranchAccess` would say to a staff member. Admins
 * see every branch, so they are never refused here.
 */
function denyStaff(
  branchId: string,
  status: 403 | 404,
  message: string,
): Observable<never> | null {
  const profile = inject(SessionStore).me()?.profile;
  if (!profile || profile.role !== 'staff') return null;

  if (profile.branch_ids.length === 0) {
    return fail(403, 'FORBIDDEN', 'Account has no branch assignments');
  }
  if (!profile.branch_ids.includes(branchId)) {
    return fail(status, status === 403 ? 'FORBIDDEN' : 'NOT_FOUND', message);
  }
  return null;
}

/** `.strict()` on `{ status, note }`, issue paths and all. */
function validate(body: unknown): ApiIssue[] {
  if (typeof body !== 'object' || body === null) {
    return [{ path: 'body', message: 'Expected object', code: 'invalid_type' }];
  }

  const { status, note, ...rest } = body as Record<string, unknown>;
  const issues: ApiIssue[] = Object.keys(rest).map((key) => ({
    path: `body.${key}`,
    message: `Unrecognized key: "${key}"`,
    code: 'unrecognized_keys',
  }));

  if (!STATUSES.includes(status as AttendanceStatus)) {
    issues.push({
      path: 'body.status',
      message: "Expected 'present' | 'absent' | 'excused'",
      code: 'invalid_enum_value',
    });
  }

  if (note !== undefined && note !== null) {
    if (typeof note !== 'string') {
      issues.push({ path: 'body.note', message: 'Expected string', code: 'invalid_type' });
    } else if (note.trim().length > NOTE_MAX) {
      issues.push({
        path: 'body.note',
        message: `String must contain at most ${NOTE_MAX} character(s)`,
        code: 'too_big',
      });
    }
  }

  return issues;
}

function nameOf(profile: { first_name: string | null; last_name: string | null } | undefined) {
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');
  return name || null;
}

function respond<T>(body: T, status = 200): Observable<HttpEvent<T>> {
  return of(new HttpResponse<T>({ status, body })).pipe(delay(LATENCY_MS));
}

function invalid(details: ApiIssue[]): Observable<never> {
  return fail(400, 'VALIDATION_ERROR', 'Invalid request', details);
}

/** The API's failure envelope, so `apiInterceptor` maps it like any real one. */
function fail(status: number, code: string, message: string, details?: unknown): Observable<never> {
  return timer(LATENCY_MS).pipe(
    switchMap(() =>
      throwError(
        () => new HttpErrorResponse({ status, error: { error: { code, message, details } } }),
      ),
    ),
  );
}
