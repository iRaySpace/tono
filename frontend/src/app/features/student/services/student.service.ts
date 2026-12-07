import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DataEnvelope, ListEnvelope, PageMeta } from '../../../core/http/api.types';
import { unwrapData, unwrapList } from '../../../core/http/unwrap';
import {
  CreateStudentInput,
  Student,
  StudentDetail,
  StudentQuery,
  UpdateStudentInput,
} from '../student.types';

/**
 * The student screens' seam onto the API. Provided by `STUDENT_ROUTES`, not
 * root — same reasoning as `BranchService` and `StaffService`: it holds nothing
 * worth outliving the screen.
 *
 * **There is no role gate anywhere behind this service.** Both admin and staff
 * work with students; the difference is *which* students, which the
 * repository's `applyScope` enforces server-side. A staff account with **zero**
 * branch assignments is the exception — `applyScope` fails closed with a 403
 * rather than reading org-wide, so every read here can answer 403 for a person
 * an admin has not finished setting up. Callers render that as a state, not an
 * error.
 *
 * Paths are root-relative. `apiInterceptor` prepends the base URL and the
 * bearer token.
 */
@Injectable()
export class StudentService {

  private readonly http = inject(HttpClient);

  /**
   * `GET /students` — paginated, scoped server-side.
   *
   * Order comes from the server (`last_name`, then `first_name`) and is
   * preserved: re-sorting here would make the order change under a filter
   * round-trip for no reason the viewer can see.
   *
   * `meta.total` is PostgREST's pre-dedupe count, so for a staff member whose
   * branches both hold the same student it can **overstate** the row count.
   * Pagers must tolerate a short or empty last page.
   */
  list(query: StudentQuery): Observable<{ items: Student[]; meta: PageMeta }> {
    return this.http
      .get<ListEnvelope<Student>>('/students', { params: toParams(query) })
      .pipe(unwrapList());
  }

  /**
   * `GET /students/:id` — the student with both relationships resolved, so the
   * detail screen is one request rather than three.
   *
   * A student in another organization answers **404**, and so does one enrolled
   * only at branches a staff member is not assigned to: the same code path, on
   * purpose. The id space must not confirm records the caller may not see, so
   * "not found" is the only honest wording for either.
   */
  get(id: string): Observable<StudentDetail> {
    return this.http
      .get<DataEnvelope<StudentDetail>>(`/students/${id}`)
      .pipe(unwrapData());
  }

  /**
   * `POST /students` — 201 with a **`StudentDetail`**, not a plain student:
   * the server enrols `branch_ids` and hands back the resulting `branches`.
   *
   * Branches are validated before anything is created, so a bad branch id is a
   * rejected request rather than a student who exists but failed to enrol.
   */
  create(input: CreateStudentInput): Observable<StudentDetail> {
    return this.http
      .post<DataEnvelope<StudentDetail>>('/students', input)
      .pipe(unwrapData());
  }

  /**
   * `PATCH /students/:id` — answers with a **plain `Student`**: no `branches`,
   * no `guardians`. A caller holding a `StudentDetail` must merge this in
   * rather than assign it over the top.
   *
   * The body must carry at least one key and only the changed ones — an empty
   * body is a 400 rather than a no-op, and the server reads an absent key as
   * "leave this column alone" against an explicit `null` as "clear it".
   *
   * `branch_ids` may never appear here; `.strict()` makes it a 400, and
   * enrollment has its own endpoint.
   */
  update(id: string, input: UpdateStudentInput): Observable<Student> {
    return this.http
      .patch<DataEnvelope<Student>>(`/students/${id}`, input)
      .pipe(unwrapData());
  }

  /**
   * `DELETE /students/:id` — **a soft delete.** `deleted_at` is set and every
   * list filters it out; nothing cascades and there is no undo in this UI.
   *
   * The row survives so that every enrollment, session and attendance record
   * that references this student keeps resolving.
   */
  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/students/${id}`);
  }
}

/**
 * Builds the query string, dropping every filter that is empty or whitespace.
 *
 * `studentQuerySchema` is `.strict()` and types both `q` and `school` as
 * `z.string().trim().min(1)`, so `q=` is a **400** rather than "no search" —
 * a bug that only appears once someone types in the box and clears it again.
 * The same trap `BranchService.toParams` avoids.
 */
function toParams(query: StudentQuery): HttpParams {
  let params = new HttpParams()
    .set('page', query.page)
    .set('limit', query.limit);

  const q = query.q?.trim();
  if (q) params = params.set('q', q);

  if (query.branch_id) params = params.set('branch_id', query.branch_id);

  const school = query.school?.trim();
  if (school) params = params.set('school', school);

  return params;
}
