import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DataEnvelope } from '../../../core/http/api.types';
import { unwrapData } from '../../../core/http/unwrap';
import { InviteStaffInput, Profile, StaffQuery, UpdateStaffInput } from '../staff.types';

/**
 * The staff screen's seam onto the API. Provided by `STAFF_ROUTES`, not root —
 * same reasoning as `BranchService`: it holds nothing worth outliving the
 * screen.
 *
 * Every endpoint behind this service is `requireAdmin`. There is no
 * staff-scoped read: a staff member gets a 403 from the very first call, which
 * is a state the page renders rather than an error it reports.
 */
@Injectable()
export class StaffService {

  private readonly http = inject(HttpClient);

  /**
   * `GET /profiles` — the whole roster, admin only.
   *
   * **Not paginated.** The response is `{ data: [...] }` with no `meta`, so
   * this unwraps with `unwrapData`, not `unwrapList`. `unwrapList` would return
   * a `meta` of `undefined` and the mistake would surface much later, as a
   * pager dividing by it.
   *
   * Order comes from the server (`last_name`, then `created_at`) and is
   * preserved: re-sorting here would make the order change under a filter
   * round-trip for no reason the viewer can see.
   */
  list(query: StaffQuery): Observable<Profile[]> {
    return this.http
      .get<DataEnvelope<Profile[]>>('/profiles', { params: toParams(query) })
      .pipe(unwrapData());
  }

  /**
   * `POST /profiles/invite` — creates the profile *and* sends a Supabase invite
   * email, in one transaction the client cannot half-run.
   *
   * **Not idempotent, and not undoable.** A second call for the same address is
   * a 409, and a second call for a different one is a second real email. That
   * is why the caller disables its submit button in flight rather than relying
   * on the server to deduplicate.
   *
   * A staff invite carrying no `branch_ids` is refused twice over — 400 from
   * the schema's `.refine()`, 403 from the service — so callers must treat both
   * statuses as the same field-level problem.
   */
  invite(input: InviteStaffInput): Observable<Profile> {
    return this.http
      .post<DataEnvelope<Profile>>('/profiles/invite', input)
      .pipe(unwrapData());
  }

  /**
   * `PATCH /profiles/:id` — edit, promote, demote, and the way back from
   * deactivation (`{ status: 'active' }`).
   *
   * The body must carry **at least one key** and only the changed ones: an
   * empty body is a 400 rather than a no-op, and the server reads an absent key
   * as "leave this column alone" against an explicit `null` as "clear it".
   *
   * `branch_ids` may never appear here — `.strict()` makes it a 400, and
   * assignments have their own endpoint.
   */
  update(id: string, input: UpdateStaffInput): Observable<Profile> {
    return this.http
      .patch<DataEnvelope<Profile>>(`/profiles/${id}`, input)
      .pipe(unwrapData());
  }

  /**
   * `PUT /profiles/:id/branches` — replaces the whole assignment set.
   *
   * **`PUT`, not `PATCH`: replacing the set *is* the operation.** A picker
   * submits the complete selection, and server-side diffing is simpler and less
   * racy than emitting add/remove calls from here.
   *
   * An empty array for a staff member is a **403**, not a "clear the
   * assignments" — the invariant is that staff are always branch-scoped.
   */
  replaceBranches(id: string, branchIds: string[]): Observable<Profile> {
    return this.http
      .put<DataEnvelope<Profile>>(`/profiles/${id}/branches`, { branch_ids: branchIds })
      .pipe(unwrapData());
  }

  /**
   * `DELETE /profiles/:id` — **deactivation, never deletion.** The row survives
   * so that every class, session and attendance record that will reference this
   * person keeps resolving; only `status` moves to `inactive`.
   *
   * Idempotent: already inactive still answers 204, because the service returns
   * early rather than erroring.
   *
   * The way back is `update(id, { status: 'active' })`, which is why there is no
   * `reactivate` method here — it would be a second name for a call that
   * already exists.
   */
  deactivate(id: string): Observable<void> {
    return this.http.delete<void>(`/profiles/${id}`);
  }
}

/**
 * Builds the query string, dropping every unset filter.
 *
 * `profileQuerySchema` is `.strict()` and types each filter as a non-empty
 * enum or uuid, so `role=` is a 400 rather than "any role" — the same trap
 * `BranchService` avoids with its empty `q`.
 */
function toParams(query: StaffQuery): HttpParams {
  let params = new HttpParams();

  if (query.branch_id) params = params.set('branch_id', query.branch_id);
  if (query.role) params = params.set('role', query.role);
  if (query.status) params = params.set('status', query.status);

  return params;
}
