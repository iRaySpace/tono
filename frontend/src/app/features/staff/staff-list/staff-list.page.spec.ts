import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { Profile, StaffQuery, UpdateStaffInput } from '../staff.types';
import { BranchService } from '../../branch/services/branch.service';
import { Branch } from '../../branch/branch.types';
import { StaffService } from '../services/staff.service';
import { StaffListPage } from './staff-list.page';

/**
 * The states this screen can be in, and the one distinction it must not
 * collapse: **every** route behind it is `requireAdmin`, so a 403 is not a
 * failure to report but a page a staff member simply cannot use. Rendering it
 * as an error banner with a Retry button offers an action that cannot work.
 *
 * The service is stubbed rather than driven through `HttpTestingController`:
 * what the request looks like on the wire is `staff.service.spec.ts`'s job, and
 * a page spec that also owned the query string would fail twice for one change.
 */
describe('StaffListPage', () => {

  let listResult: () => Observable<Profile[]>;
  let updateResult: () => Observable<Profile>;
  let lastUpdate: { id: string; body: UpdateStaffInput } | null;
  let lastQuery: StaffQuery | null;
  let branchesResult: () => Observable<{ items: Branch[]; meta: { page: number; limit: number; total: number } }>;
  let lastBranchQuery: { page: number; limit: number } | null;

  const branch = (id: string, name: string): Branch => ({
    id,
    organization_id: 'org1',
    branch_name: name,
    phone_no: null,
    email: null,
    line_1: '12 Wilson Street',
    line_2: null,
    city_town: 'San Juan',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const profile = (overrides: Partial<Profile> = {}): Profile => ({
    id: 'p1',
    organization_id: 'org1',
    first_name: 'Maria',
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    email: 'maria@example.com',
    role: 'staff',
    status: 'active',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    branch_ids: ['b1'],
    ...overrides,
  });

  /** Who the page thinks is signed in. `null` mimics `GET /me` not having
   *  landed yet, which is a real state on first render. */
  let myProfileId: string | null;

  function build() {
    TestBed.configureTestingModule({
      imports: [StaffListPage],
      providers: [
        {
          provide: SessionStore,
          useValue: {
            me: signal(
              myProfileId ? { profile: { id: myProfileId }, organization: null } : null,
            ),
          },
        },
        {
          provide: StaffService,
          useValue: {
            list: (query: StaffQuery) => {
              lastQuery = query;
              return listResult();
            },
            update: (id: string, body: UpdateStaffInput) => {
              lastUpdate = { id, body };
              return updateResult();
            },
          },
        },
        {
          provide: BranchService,
          useValue: {
            list: (query: { page: number; limit: number }) => {
              lastBranchQuery = query;
              return branchesResult();
            },
          },
        },
      ],
    });

    return TestBed.createComponent(StaffListPage);
  }

  beforeEach(() => {
    myProfileId = 'me';
    lastQuery = null;
    lastUpdate = null;
    lastBranchQuery = null;
    listResult = () => of([profile()]);
    updateResult = () => of(profile({ status: 'active' }));
    branchesResult = () =>
      of({ items: [branch('b1', 'Main Campus')], meta: { page: 1, limit: 100, total: 1 } });
  });

  it('loads the roster on open', () => {
    const page = build().componentInstance;

    expect(page.rows().length).toBe(1);
    expect(page.loading()).toBe(false);
  });

  it('reads a 403 as "this page is for admins", not as an error', () => {
    listResult = () => throwError(() => new ApiError('Forbidden', 'FORBIDDEN', 403));
    const fixture = build();
    fixture.detectChanges();

    expect(fixture.componentInstance.forbidden()).toBe(true);
    expect(fixture.componentInstance.errorMessage()).toBeNull();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('admins');
    // No Retry: retrying cannot change a role.
    expect(element.querySelector('[data-retry]')).toBeNull();
  });

  it('reads any other failure as an error worth retrying', () => {
    listResult = () =>
      throwError(() => new ApiError('The server had a problem.', 'UNKNOWN', 500));
    const fixture = build();
    fixture.detectChanges();

    expect(fixture.componentInstance.forbidden()).toBe(false);
    expect(fixture.componentInstance.errorMessage()).toBe('The server had a problem.');
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-retry]')).not.toBeNull();
  });

  it('does not leave rows on screen after a failed reload', () => {
    // A stale table under an error banner reads as live data.
    const page = build().componentInstance;
    expect(page.rows().length).toBe(1);

    listResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
    page.load();

    expect(page.rows().length).toBe(0);
  });

  it('retries the filters it actually failed on rather than resetting them', () => {
    listResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
    const page = build().componentInstance;

    page.setFilter('status', 'inactive');
    listResult = () => of([]);
    page.load();

    expect(lastQuery).toEqual({ status: 'inactive' });
  });

  it('clears a filter when it is set back to empty', () => {
    const page = build().componentInstance;

    page.setFilter('role', 'admin');
    expect(lastQuery).toEqual({ role: 'admin' });

    page.setFilter('role', '');
    expect(lastQuery).toEqual({});
  });

  it('does not show the empty state until a load has settled', () => {
    // "No staff yet" flashing before the first rows land is a lie.
    const pending = new Subject<Profile[]>();
    listResult = () => pending.asObservable();
    const fixture = build();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('No staff yet');

    pending.next([]);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No staff yet');
  });

  it('drops a stale response that lands after a newer one', () => {
    // Without the switchMap, a slow first answer overwrites the right rows
    // with the wrong ones.
    const slow = new Subject<Profile[]>();
    listResult = () => slow.asObservable();
    const page = build().componentInstance;

    listResult = () => of([profile({ id: 'newer' })]);
    page.setFilter('role', 'admin');

    slow.next([profile({ id: 'stale' })]);

    expect(page.rows()[0].id).toBe('newer');
  });


  it('loads the branch options once, asking for as many as the server allows', () => {
    // MAX_LIMIT is 100 server-side; asking for more is a 400.
    build();

    expect(lastBranchQuery).toEqual({ page: 1, limit: 100 });
  });

  it('maps branch ids to names for the table', () => {
    const page = build().componentInstance;

    expect(page.branchNames()['b1']).toBe('Main Campus');
  });

  it('keeps the roster usable when the branch options fail', () => {
    // The roster is the point of the screen; the picker is a convenience.
    branchesResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
    const page = build().componentInstance;

    expect(page.rows().length).toBe(1);
    expect(page.errorMessage()).toBeNull();
    expect(page.branchOptionsFailed()).toBe(true);
  });

  it('filters the loaded rows in memory without making a request', () => {
    // There is no `q` parameter on this endpoint. Searching is the client's
    // job, and a request per keystroke would be inventing one.
    listResult = () =>
      of([
        profile({ id: 'p1', first_name: 'Maria', last_name: 'Reyes' }),
        profile({ id: 'p2', first_name: 'Jose', last_name: 'Santos', email: 'jose@example.com' }),
      ]);
    const page = build().componentInstance;
    const before = lastQuery;

    page.setSearch('santos');

    expect(page.visibleRows().map((row) => row.id)).toEqual(['p2']);
    expect(lastQuery).toBe(before);
  });

  it('searches the email as well as the name', () => {
    listResult = () =>
      of([
        profile({ id: 'p1', email: 'maria@example.com' }),
        profile({ id: 'p2', first_name: 'Jose', last_name: 'Santos', email: 'jose@school.ph' }),
      ]);
    const page = build().componentInstance;

    page.setSearch('school.ph');

    expect(page.visibleRows().map((row) => row.id)).toEqual(['p2']);
  });

  it('keeps the server order through a search', () => {
    listResult = () =>
      of([
        profile({ id: 'z', last_name: 'Zamora' }),
        profile({ id: 'a', last_name: 'Abad' }),
      ]);
    const page = build().componentInstance;

    page.setSearch('a');

    expect(page.visibleRows().map((row) => row.id)).toEqual(['z', 'a']);
  });

  it('changing a filter does make a request', () => {
    const page = build().componentInstance;

    page.setFilter('role', 'admin');

    expect(lastQuery).toEqual({ role: 'admin' });
  });

  it('treats a search with no matches as filtered, not as an empty roster', () => {
    const fixture = build();
    fixture.componentInstance.setSearch('nobody');
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No staff match');
  });

  it('refetches with the current filters after an invite', () => {
    // Not a splice: the server owns the normalized phone, the lowercased email
    // and both timestamps, and the current filters decide whether the new
    // person even belongs on screen.
    const page = build().componentInstance;
    page.setFilter('status', 'active');

    let refetches = 0;
    listResult = () => {
      refetches += 1;
      return of([profile()]);
    };

    page.onInvited(profile({ id: 'p9', email: 'maria@school.example' }));

    expect(refetches).toBe(1);
    expect(lastQuery).toEqual({ status: 'active' });
    expect(page.inviteOpen()).toBe(false);
  });

  it('says only that the invite was sent', () => {
    // Nothing here knows whether it was accepted: the row is `active` from the
    // moment it is written and no endpoint reports otherwise.
    const page = build().componentInstance;

    page.onInvited(profile({ email: 'maria@school.example' }));

    expect(page.notice()).toBe('Invite sent to maria@school.example.');
  });

  it('clears a stale notice when the modal is reopened', () => {
    const page = build().componentInstance;
    page.onInvited(profile());

    page.openInvite();

    expect(page.notice()).toBeNull();
    expect(page.inviteOpen()).toBe(true);
  });

  it('reloads the branch options when an invite reports one is gone', () => {
    const page = build().componentInstance;

    let reloads = 0;
    branchesResult = () => {
      reloads += 1;
      return of({ items: [branch('b1', 'Main Campus')], meta: { page: 1, limit: 100, total: 1 } });
    };

    page.reloadBranchOptions();

    expect(reloads).toBe(1);
    expect(lastBranchQuery).toEqual({ page: 1, limit: 100 });
    expect(page.branchOptionsFailed()).toBe(false);
  });

  it('opens the edit modal on a row and clears any stale notice', () => {
    const page = build().componentInstance;
    page.onInvited(profile());

    page.openEdit(profile({ id: 'p2' }));

    expect(page.editing()?.id).toBe('p2');
    expect(page.notice()).toBeNull();
  });

  it('knows when the row being edited is the viewer\'s own', () => {
    myProfileId = 'me';
    const page = build().componentInstance;

    page.openEdit(profile({ id: 'me' }));
    expect(page.editingSelf()).toBe(true);

    page.openEdit(profile({ id: 'other' }));
    expect(page.editingSelf()).toBe(false);
  });

  it('claims no row as its own before GET /me lands', () => {
    // `me()` is null on first render, and every reader of it withholds a
    // control — so an unknown id must not match the row being edited.
    myProfileId = null;
    const page = build().componentInstance;

    page.openEdit(profile({ id: 'p1' }));

    expect(page.editingSelf()).toBe(false);
  });

  it('refetches with the current filters after a save', () => {
    // A role or status change can move the row out of the current filters, so
    // splicing the returned row in would leave it showing where it no longer
    // belongs.
    const page = build().componentInstance;
    page.setFilter('role', 'staff');
    page.openEdit(profile());

    let refetches = 0;
    listResult = () => {
      refetches += 1;
      return of([profile()]);
    };

    page.onSaved(profile({ first_name: 'Marie' }));

    expect(refetches).toBe(1);
    expect(lastQuery).toEqual({ role: 'staff' });
    expect(page.editing()).toBeNull();
    expect(page.notice()).toBe('Saved changes to Marie Reyes.');
  });

  it('closes and refetches when a write reports the row is gone', () => {
    const page = build().componentInstance;
    page.openEdit(profile());

    let refetches = 0;
    listResult = () => {
      refetches += 1;
      return of([]);
    };

    page.onGone();

    expect(refetches).toBe(1);
    expect(page.editing()).toBeNull();
    expect(page.notice()).toBe('That account is no longer available.');
  });

  it('refetches after a branch reassignment', () => {
    // A reassignment can move the row out of an active branch filter, and only
    // a refetch knows that.
    const page = build().componentInstance;
    page.openBranches(profile());

    let refetches = 0;
    listResult = () => {
      refetches += 1;
      return of([profile()]);
    };

    page.onBranchesSaved(profile({ branch_ids: ['b2'] }));

    expect(refetches).toBe(1);
    expect(page.assigning()).toBeNull();
    expect(page.notice()).toContain('Updated branches');
  });

  it('refetches after a deactivation and says nothing was deleted', () => {
    const page = build().componentInstance;
    page.openDeactivate(profile());

    let refetches = 0;
    listResult = () => {
      refetches += 1;
      return of([profile({ status: 'inactive' })]);
    };

    page.onDeactivated(profile());

    expect(refetches).toBe(1);
    expect(page.deactivating()).toBeNull();
    expect(page.notice()).toContain('Nothing was deleted');
  });

  it('reactivates through PATCH with no confirmation step', () => {
    // `{ status: "active" }` is the documented way back, which is why this
    // reuses `update` rather than a second endpoint.
    const page = build().componentInstance;

    page.reactivate(profile({ id: 'p7', status: 'inactive' }));

    expect(lastUpdate).toEqual({ id: 'p7', body: { status: 'active' } });
    expect(page.notice()).toContain('can sign in again');
    expect(page.actionError()).toBeNull();
  });

  it('reports a failed reactivation in its own banner and refetches', () => {
    // Reactivate is the one action with no dialog of its own, so its failure
    // has nowhere else to go.
    updateResult = () => throwError(() => new ApiError('Not found', 'NOT_FOUND', 404));
    const page = build().componentInstance;

    let refetches = 0;
    listResult = () => {
      refetches += 1;
      return of([]);
    };

    page.reactivate(profile({ status: 'inactive' }));

    expect(page.actionError()).toBe('That account is no longer available.');
    expect(page.notice()).toBeNull();
    expect(refetches).toBe(1);
  });

  it('clears a stale action error when another action starts', () => {
    updateResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
    const page = build().componentInstance;
    page.reactivate(profile({ status: 'inactive' }));
    expect(page.actionError()).not.toBeNull();

    page.openDeactivate(profile());

    expect(page.actionError()).toBeNull();
  });
  /**
   * The filter panel. The three filters moved behind one button; what must not
   * move with them is the fact that a filter is on — a shut panel hides it, so
   * the badge and the chips are the whole point of the change, not decoration.
   */
  describe('filter panel', () => {

    it('does not render the panel until the trigger is clicked', () => {
      const fixture = build();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;

      expect(element.querySelector('#staff-filter-panel')).toBeNull();

      element.querySelector<HTMLButtonElement>('[data-filter-toggle]')!.click();
      fixture.detectChanges();

      expect(element.querySelector('#staff-filter-panel')).not.toBeNull();
    });

    it('applies a filter from inside the panel and keeps the panel open', () => {
      // Filtering two ways in a row is the normal case; closing on the first
      // pick would cost a second click every time.
      const fixture = build();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;

      element.querySelector<HTMLButtonElement>('[data-filter-toggle]')!.click();
      fixture.detectChanges();

      element.querySelector<HTMLInputElement>('[data-filter-role="admin"]')!.click();
      fixture.detectChanges();

      expect(lastQuery).toEqual({ role: 'admin' });
      expect(element.querySelector('#staff-filter-panel')).not.toBeNull();
    });

    it('counts the filters on the badge and ignores the search term', () => {
      // Search is client state with its own visible box. Counting it here
      // would say a request went out that never did.
      const fixture = build();
      const page = fixture.componentInstance;

      page.setSearch('maria');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[data-filter-count]')).toBeNull();

      page.setFilter('role', 'admin');
      page.setFilter('status', 'inactive');
      fixture.detectChanges();

      expect(page.activeFilterCount()).toBe(2);
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('[data-filter-count]')!.textContent,
      ).toContain('2');
    });

    it('names each active filter in a chip, and the branch by name', () => {
      const fixture = build();
      const page = fixture.componentInstance;

      page.setFilter('branch_id', 'b1');
      fixture.detectChanges();

      const chips = (fixture.nativeElement as HTMLElement).querySelectorAll('[data-filter-chip]');
      expect(chips.length).toBe(1);
      expect(chips[0].textContent).toContain('Main Campus');
    });

    it('falls back to "Unknown branch" for an id it has no name for', () => {
      // The options failed, or the branch was deleted since. An unreadable
      // chip is worse than a named one.
      branchesResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
      const page = build().componentInstance;

      page.setFilter('branch_id', 'gone');

      expect(page.activeFilters()[0].label).toBe('Branch: Unknown branch');
    });

    it('clears only the one filter its chip names', () => {
      const fixture = build();
      const page = fixture.componentInstance;
      page.setFilter('role', 'admin');
      page.setFilter('status', 'inactive');
      fixture.detectChanges();

      const remove = (fixture.nativeElement as HTMLElement)
        .querySelectorAll<HTMLButtonElement>('[data-filter-chip] button')[0];
      remove.click();

      expect(lastQuery).toEqual({ status: 'inactive' });
    });

    it('clears the filters and the search box together from inside the panel', () => {
      // `clearFilters` empties both, which is why the button says so.
      const fixture = build();
      const page = fixture.componentInstance;
      page.setFilter('role', 'admin');
      page.setSearch('maria');
      page.toggleFilters();
      fixture.detectChanges();

      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('[data-clear-filters]')!
        .click();

      expect(page.query()).toEqual({});
      expect(page.searchTerm()).toBe('');
      expect(lastQuery).toEqual({});
    });

    it('closes on Escape and puts focus back on the trigger', () => {
      // The panel can be opened without focus ever entering it, which is why
      // the key handler is on the page and not on the panel.
      const fixture = build();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const trigger = element.querySelector<HTMLButtonElement>('[data-filter-toggle]')!;

      trigger.click();
      fixture.detectChanges();
      expect(fixture.componentInstance.filtersOpen()).toBe(true);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();

      expect(fixture.componentInstance.filtersOpen()).toBe(false);
      expect(element.querySelector('#staff-filter-panel')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it('leaves focus alone when the panel closes from a click outside', () => {
      // Pulling focus back to the trigger would yank it off whatever was just
      // clicked.
      const fixture = build();
      fixture.detectChanges();
      const page = fixture.componentInstance;

      page.toggleFilters();
      fixture.detectChanges();

      const before = document.activeElement;
      page.closeFilters();

      expect(page.filtersOpen()).toBe(false);
      expect(document.activeElement).toBe(before);
    });

    it('disables the branch picker when there are no options to pick', () => {
      branchesResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
      const fixture = build();
      fixture.componentInstance.toggleFilters();
      fixture.detectChanges();

      const select = (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLSelectElement>('#staff-filter-branch')!;

      expect(select.disabled).toBe(true);
      expect(select.closest('#staff-filter-panel')!.textContent)
        .toContain('Branches could not be loaded.');
    });
  });
});
