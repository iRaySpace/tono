import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, from, map, switchMap } from 'rxjs';
import { SessionState, SessionStore } from '../../../core/auth/session.store';
import { DataEnvelope } from '../../../core/http/api.types';
import { unwrapData } from '../../../core/http/unwrap';
import { CreateOrganizationInput, Organization } from '../onboarding.types';

/**
 * The onboarding screens' seam onto the API. Provided by `ONBOARDING_ROUTES`,
 * not root — it is only alive while the feature is.
 */
@Injectable()
export class OnboardingService {

  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);

  /**
   * Creates the school and the caller's admin profile — one transaction on the
   * backend, so there is no half-provisioned outcome to handle here.
   *
   * `refreshMe()` is part of the call rather than the caller's problem: the
   * person went from `unprovisioned` to `ready` in one request, and navigating
   * to the dashboard before this store knows that races `appGuard`, which would
   * read `me() === null` and bounce them straight back to `/onboarding`.
   */
  createOrganization(input: CreateOrganizationInput): Observable<Organization> {
    return this.http
      .post<DataEnvelope<Organization>>('/organizations', input)
      .pipe(
        unwrapData(),
        switchMap((organization) =>
          from(this.session.refreshMe()).pipe(map(() => organization)),
        ),
      );
  }

  /**
   * Re-asks `GET /me` and reports the resulting state. The 409 path uses this
   * to tell "you already have a school" apart from "that name is taken" without
   * matching on an error message: both are `CONFLICT`, but only the first one
   * leaves the caller `ready`.
   *
   * It can also answer `unreachable`, which is neither — the caller has to
   * treat that as "we still don't know" rather than folding it into the
   * name-is-taken branch.
   */
  recheckSession(): Observable<SessionState> {
    return from(this.session.refreshMe());
  }
}
