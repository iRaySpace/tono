import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, expand, reduce } from 'rxjs';
import { DataEnvelope, ListEnvelope } from '../../../core/http/api.types';
import { unwrapData, unwrapList } from '../../../core/http/unwrap';
import { Student } from '../../student/student.types';
import { AttendanceMark, MarkInput } from '../attendance.types';

/** The API's own ceiling (`MAX_LIMIT`), so a roster takes as few pages as it can. */
const ROSTER_PAGE_SIZE = 100;

/**
 * A runaway guard rather than a limit anyone should meet: 50 pages is 5,000
 * students at one branch. Without it, a `meta.total` that kept overstating
 * would page forever.
 */
const MAX_ROSTER_PAGES = 50;

/**
 * The attendance screens' seam onto the API. Provided by `ATTENDANCE_ROUTES`,
 * not root, like every other feature service.
 *
 * Two kinds of route meet here. `roster` is **real**: `GET
 * /branches/:id/students` has shipped. `day`, `mark` and `clear` are the
 * **proposed** contract, answered in development by
 * `dev/fake-attendance-api.interceptor.ts` until the backend builds them.
 */
@Injectable()
export class AttendanceService {

  private readonly http = inject(HttpClient);

  /**
   * Everyone **actively** enrolled at a branch: every page of
   * `GET /branches/:id/students?status=active`.
   *
   * The check-in screen searches this list in the browser, so it needs all of
   * it, not a page. That endpoint queries `student_branches` directly, and a
   * student has at most one enrollment per branch, so `meta.total` is exact
   * here; paging stops on it, on an empty page, or at the runaway guard.
   */
  roster(branchId: string): Observable<Student[]> {
    const page = (number: number) =>
      this.http
        .get<ListEnvelope<Student>>(`/branches/${branchId}/students`, {
          params: new HttpParams()
            .set('status', 'active')
            .set('page', number)
            .set('limit', ROSTER_PAGE_SIZE),
        })
        .pipe(unwrapList());

    return page(1).pipe(
      expand(({ items, meta }) =>
        items.length > 0 &&
        meta.page * meta.limit < meta.total &&
        meta.page < MAX_ROSTER_PAGES
          ? page(meta.page + 1)
          : EMPTY,
      ),
      reduce((all, { items }) => all.concat(items), [] as Student[]),
    );
  }

  /**
   * `GET /branches/:branchId/attendance?date=` — one day's marks at a branch,
   * newest first. Unpaginated: a day is bounded by the branch's roster.
   */
  day(branchId: string, date: string): Observable<AttendanceMark[]> {
    return this.http
      .get<DataEnvelope<AttendanceMark[]>>(`/branches/${branchId}/attendance`, {
        params: new HttpParams().set('date', date),
      })
      .pipe(unwrapData());
  }

  /** `PUT …/students/:studentId` — set one student's mark for the day, replacing any. */
  mark(
    branchId: string,
    date: string,
    studentId: string,
    input: MarkInput,
  ): Observable<AttendanceMark> {
    return this.http
      .put<DataEnvelope<AttendanceMark>>(markPath(branchId, date, studentId), input)
      .pipe(unwrapData());
  }

  /** `DELETE …/students/:studentId` — 204 even when there was no mark. */
  clear(branchId: string, date: string, studentId: string): Observable<void> {
    return this.http.delete<void>(markPath(branchId, date, studentId));
  }
}

function markPath(branchId: string, date: string, studentId: string): string {
  return `/branches/${branchId}/attendance/${date}/students/${studentId}`;
}
