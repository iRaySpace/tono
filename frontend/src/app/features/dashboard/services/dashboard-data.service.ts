import { Injectable, inject } from '@angular/core';
import { Observable, defer, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { fixtureBalances, fixtureOverview, FixtureScope } from '../dev/dashboard.fixture';
import { DashboardBalances, DashboardOverview } from '../dashboard.types';

/**
 * The seam. **No HTTP**: every answer is the fixed sample in
 * `dev/dashboard.fixture.ts`, so the backend slice changes this class and
 * deletes that folder.
 *
 * It plays the server's part in two ways: it narrows staff to their branches,
 * and it answers 403 to staff with none, as `applyScope` would.
 */
@Injectable()
export class DashboardDataService {
  private readonly session = inject(SessionStore);

  overview(branchId: string | null): Observable<DashboardOverview> {
    return this.answer(() => fixtureOverview(this.scope(branchId)));
  }

  balances(branchId: string | null): Observable<DashboardBalances> {
    return this.answer(() => fixtureBalances(this.scope(branchId)));
  }

  private scope(branchId: string | null): FixtureScope {
    return { isAdmin: this.session.isAdmin(), branchId };
  }

  private answer<T>(fixture: () => T): Observable<T> {
    return defer(() => {
      const assigned = this.session.me()?.profile.branch_ids;
      if (!this.session.isAdmin() && assigned?.length === 0) {
        return throwError(() => new ApiError('No branches assigned.', 'FORBIDDEN', 403));
      }
      return of(fixture());
    });
  }
}
