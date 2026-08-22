import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DataEnvelope, ListEnvelope, PageMeta } from '../../../core/http/api.types';
import { unwrapData, unwrapList } from '../../../core/http/unwrap';
import {
  Branch,
  BranchQuery,
  CreateBranchInput,
  UpdateBranchInput,
} from '../branch.types';

/**
 * The branch screens' seam onto the API. Provided by `BRANCH_ROUTES`, not root
 * — same reasoning as `OnboardingService`: it holds nothing worth outliving the
 * screen, and a root provider would keep it alive for every user who never
 * opens Branches.
 *
 * Paths are root-relative. `apiInterceptor` prepends the base URL and the
 * bearer token; a service that knew the host would be duplicating that.
 */
@Injectable()
export class BranchService {

  private readonly http = inject(HttpClient);

  /**
   * `GET /branches`, scoped server-side. An admin gets every branch in the
   * school and a staff member only their assignments — the client sends the
   * same request either way and never filters by role. That is what keeps the
   * scoping honest: there is no client-side rule to get wrong.
   *
   * A staff account with *zero* assignments gets a 403 here rather than an
   * empty list. Callers must render that as a real state, not as an error.
   */
  list(query: BranchQuery): Observable<{ items: Branch[]; meta: PageMeta }> {
    return this.http
      .get<ListEnvelope<Branch>>('/branches', { params: toParams(query) })
      .pipe(unwrapList());
  }

  /**
   * `POST /branches` — admin only, 403 for staff. A 409 here means the branch
   * name is already taken in this organization, and nothing else; the 409 on
   * `remove()` means something completely different.
   */
  create(input: CreateBranchInput): Observable<Branch> {
    return this.http.post<DataEnvelope<Branch>>('/branches', input).pipe(unwrapData());
  }

  /**
   * `PATCH /branches/:id` — admin only. The body must carry at least one key
   * and only the changed ones: the server reads an absent key as "leave it
   * alone" and an explicit `null` as "clear this column".
   */
  update(id: string, input: UpdateBranchInput): Observable<Branch> {
    return this.http
      .patch<DataEnvelope<Branch>>(`/branches/${id}`, input)
      .pipe(unwrapData());
  }

  /**
   * `DELETE /branches/:id` — admin only, and a hard delete with no undo.
   * Refused with a 409 while anyone is still enrolled at the branch, which is
   * the one failure here worth showing verbatim: the message names the count.
   */
  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/branches/${id}`);
  }
}

/**
 * Builds the query string, and drops an empty `q` rather than sending `q=`.
 *
 * The server types `q` as `z.string().trim().min(1)` inside a `.strict()`
 * schema, so `q=` is a 400 — a bug that only appears once someone types in the
 * search box and then clears it again.
 */
function toParams(query: BranchQuery): HttpParams {
  const params = new HttpParams()
    .set('page', query.page)
    .set('limit', query.limit);

  const q = query.q?.trim();
  return q ? params.set('q', q) : params;
}
