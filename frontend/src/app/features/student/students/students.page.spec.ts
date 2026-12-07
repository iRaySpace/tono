import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { SessionStore } from '../../../core/auth/session.store';
import { Branch } from '../../branch/branch.types';
import { BranchService } from '../../branch/services/branch.service';
import { Student, StudentQuery } from '../student.types';
import { StudentService } from '../services/student.service';
import { StudentsPage } from './students.page';

/**
 * The states this screen can be in, and the one distinction it must not
 * collapse.
 *
 * `GET /students` answers **403** for a staff account with zero branch
 * assignments: `applyScope` fails closed rather than falling through to an
 * org-wide read (`scope.ts:59`). That is right server-side, but it means "an
 * admin has not given you a branch yet" arrives looking exactly like a
 * permission failure. Rendering it as an error tells someone their app is
 * broken when the truth is that their setup is unfinished — and offering Retry
 * invites them to press a button that cannot change the answer.
 */
describe('StudentsPage', () => {

  let listResult: () => Observable<{ items: Student[]; meta: PageMeta }>;
  let lastQuery: StudentQuery | null;
  let calls: number;

  const meta = (total: number, page = 1): PageMeta => ({ page, limit: 20, total });

  const row = (overrides: Partial<Student> = {}): Student => ({
    id: 's1',
    organization_id: 'org1',
    first_name: 'Ana',
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  });

  let branchResult: () => Observable<{ items: Branch[]; meta: PageMeta }>;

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

  function build() {
    TestBed.configureTestingModule({
      imports: [StudentsPage],
      providers: [
        {
          provide: StudentService,
          useValue: {
            list: (query: StudentQuery) => {
              calls += 1;
              lastQuery = query;
              return listResult();
            },
          },
        },
        { provide: BranchService, useValue: { list: () => branchResult() } },
        // The page renders the form modal, which reads `isAdmin` to decide
        // whether a branch is required. The real store injects Supabase.
        { provide: SessionStore, useValue: { isAdmin: signal(true) } },
      ],
    });

    return TestBed.createComponent(StudentsPage).componentInstance;
  }

  beforeEach(() => {
    lastQuery = null;
    calls = 0;
    listResult = () => of({ items: [row()], meta: meta(1) });
    branchResult = () => of({ items: [branch('b1', 'Main')], meta: meta(1) });
  });

  it("opens a student on their own page", () => {
    const page = build();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);

    page.openStudent(row({ id: 's9' }));

    expect(navigate).toHaveBeenCalledWith(['/students', 's9']);
  });

  it('loads the first page at 20 rows on construction', () => {
    const page = build();

    expect(calls).toBe(1);
    expect(lastQuery?.page).toBe(1);
    expect(lastQuery?.limit).toBe(20);
    expect(page.rows().length).toBe(1);
  });

  it('keeps the server order rather than re-sorting', () => {
    listResult = () =>
      of({
        items: [
          row({ id: 's2', last_name: 'Zamora' }),
          row({ id: 's1', last_name: 'Abad' }),
        ],
        meta: meta(2),
      });

    const page = build();

    expect(page.rows().map((student) => student.last_name)).toEqual(['Zamora', 'Abad']);
  });

  it('renders a 403 as "no branches assigned yet", not as an error', () => {
    listResult = () =>
      throwError(
        () => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403),
      );

    const page = build();

    expect(page.notAssigned()).toBe(true);
    expect(page.errorMessage()).toBeNull();
  });

  it('reports any other failure as an error with the server message', () => {
    listResult = () =>
      throwError(() => new ApiError('Something broke', 'INTERNAL_ERROR', 500));

    const page = build();

    expect(page.errorMessage()).toBe('Something broke');
    expect(page.notAssigned()).toBe(false);
  });

  it('drops rows on failure rather than leaving stale ones under a banner', () => {
    const page = build();
    expect(page.rows().length).toBe(1);

    listResult = () => throwError(() => new ApiError('Broke', 'INTERNAL_ERROR', 500));
    page.fetch();

    expect(page.rows()).toEqual([]);
    expect(page.meta()).toBeNull();
  });

  it('retries the same query', () => {
    listResult = () => throwError(() => new ApiError('Broke', 'INTERNAL_ERROR', 500));
    const page = build();
    expect(calls).toBe(1);

    listResult = () => of({ items: [row()], meta: meta(1) });
    page.fetch();

    expect(calls).toBe(2);
    expect(page.errorMessage()).toBeNull();
    expect(page.rows().length).toBe(1);
  });

  it('is empty only when a settled response held no rows', () => {
    listResult = () => of({ items: [], meta: meta(0) });
    const page = build();

    expect(page.isEmpty()).toBe(true);
    expect(page.isInitialLoad()).toBe(false);
  });

  it('is not empty while the first load is still open', fakeAsync(() => {
    const pending = new Subject<{ items: Student[]; meta: PageMeta }>();
    listResult = () => pending.asObservable();

    const page = build();

    // "No students yet" flashing before the first rows land is a lie.
    expect(page.isEmpty()).toBe(false);
    expect(page.isInitialLoad()).toBe(true);

    pending.next({ items: [row()], meta: meta(1) });
    pending.complete();
    tick();
  }));

  it('keeps rows and dims them on a later load', fakeAsync(() => {
    const page = build();

    const pending = new Subject<{ items: Student[]; meta: PageMeta }>();
    listResult = () => pending.asObservable();
    page.fetch();

    expect(page.isRefreshing()).toBe(true);
    expect(page.isInitialLoad()).toBe(false);
    expect(page.rows().length).toBe(1);

    pending.next({ items: [row()], meta: meta(1) });
    pending.complete();
    tick();
  }));

  it('drops a stale response that lands after a newer one', fakeAsync(() => {
    // Without `switchMap` the slow first answer lands last and overwrites the
    // right rows with the wrong ones.
    const slow = new Subject<{ items: Student[]; meta: PageMeta }>();
    listResult = () => slow.asObservable();
    const page = build();

    listResult = () => of({ items: [row({ id: 's9', last_name: 'Newest' })], meta: meta(1) });
    page.fetch();

    slow.next({ items: [row({ id: 's1', last_name: 'Stale' })], meta: meta(1) });
    slow.complete();
    tick();

    expect(page.rows()[0].last_name).toBe('Newest');
  }));
});

/**
 * Narrowing the list — and the 400s that hide in an emptied box.
 *
 * Every filter here is `.strict()` on the server, and `q` and `school` are both
 * `z.string().trim().min(1)`. So the interesting cases are not "does it filter"
 * but "what does it send once someone clears the box again".
 */
describe('StudentsPage — search and filters', () => {

  let listResult: () => Observable<{ items: Student[]; meta: PageMeta }>;
  let branchResult: () => Observable<{ items: Branch[]; meta: PageMeta }>;
  let lastQuery: StudentQuery | null;
  let calls: number;
  let fixture: ComponentFixture<StudentsPage>;

  const meta = (total: number, page = 1): PageMeta => ({ page, limit: 20, total });

  const row = (overrides: Partial<Student> = {}): Student => ({
    id: 's1',
    organization_id: 'org1',
    first_name: 'Ana',
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  });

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

  function build() {
    TestBed.configureTestingModule({
      imports: [StudentsPage],
      providers: [
        {
          provide: StudentService,
          useValue: {
            list: (query: StudentQuery) => {
              calls += 1;
              lastQuery = query;
              return listResult();
            },
          },
        },
        { provide: BranchService, useValue: { list: () => branchResult() } },
        // The page renders the form modal, which reads `isAdmin` to decide
        // whether a branch is required. The real store injects Supabase.
        { provide: SessionStore, useValue: { isAdmin: signal(true) } },
      ],
    });

    fixture = TestBed.createComponent(StudentsPage);
    return fixture.componentInstance;
  }

  /** Open the panel, fill in what the test names, press Apply. */
  function apply(page: StudentsPage, filters: { school?: string; branch?: string }) {
    page.toggleFilters();
    if (filters.school !== undefined) page.draftSchool.set(filters.school);
    if (filters.branch !== undefined) page.draftBranch.set(filters.branch);
    page.applyFilters();
  }

  beforeEach(() => {
    lastQuery = null;
    calls = 0;
    listResult = () => of({ items: [row()], meta: meta(1) });
    branchResult = () => of({ items: [branch('b1', 'Main')], meta: meta(1) });
  });

  it('waits for a pause before searching, then asks once', fakeAsync(() => {
    const page = build();
    expect(calls).toBe(1);

    page.setSearch('a');
    tick(100);
    page.setSearch('an');
    tick(100);
    page.setSearch('ana');
    expect(calls).toBe(1);

    tick(300);
    expect(calls).toBe(2);
    expect(lastQuery?.q).toBe('ana');
  }));

  it('sends a search back to page 1', fakeAsync(() => {
    const page = build();
    page.query.update((query) => ({ ...query, page: 3 }));

    page.setSearch('ana');
    tick(300);

    expect(lastQuery?.page).toBe(1);
  }));

  it('clears the search back to no q at all', fakeAsync(() => {
    // `q=` is a 400 against `.trim().min(1)`. The query must carry no `q` key,
    // not an empty one — `StudentService.toParams` drops it either way, but a
    // lingering `''` here would still make `isFiltered` claim a filter is on.
    const page = build();

    page.setSearch('ana');
    tick(300);
    expect(lastQuery?.q).toBe('ana');

    page.clearSearch();
    tick(300);

    expect(lastQuery?.q).toBeUndefined();
    expect(page.isFiltered()).toBe(false);
  }));

  it('sends nothing while the panel is being filled in', () => {
    // School is an exact `.eq`: asking on a half-typed name can only return
    // nothing, which is why the panel has an Apply at all.
    const page = build();

    page.toggleFilters();
    page.draftSchool.set('St M');
    page.draftBranch.set('b1');

    expect(calls).toBe(1);
  });

  it('applies school and branch together, in one request', () => {
    const page = build();

    apply(page, { school: 'St Mary', branch: 'b1' });

    expect(calls).toBe(2);
    expect(lastQuery?.school).toBe('St Mary');
    expect(lastQuery?.branch_id).toBe('b1');
    expect(page.filtersOpen()).toBe(false);
  });

  it('sends an applied filter back to page 1', () => {
    const page = build();
    page.query.update((query) => ({ ...query, page: 4 }));

    apply(page, { branch: 'b1' });

    expect(lastQuery?.page).toBe(1);
  });

  it('drops school and branch_id entirely when applied blank', () => {
    // `school=` is a 400 against `.trim().min(1)`, spaces included.
    const page = build();
    apply(page, { school: 'St Mary', branch: 'b1' });

    apply(page, { school: '   ', branch: '' });

    expect(lastQuery?.school).toBeUndefined();
    expect(lastQuery?.branch_id).toBeUndefined();
  });

  it('resets the panel filters and leaves the search alone', fakeAsync(() => {
    // The search box sits outside the panel and stays in view, so a Reset
    // inside the panel emptying it would be a surprise.
    const page = build();
    page.setSearch('ana');
    tick(300);
    apply(page, { school: 'St Mary', branch: 'b1' });

    page.toggleFilters();
    page.resetFilters();

    expect(lastQuery?.school).toBeUndefined();
    expect(lastQuery?.branch_id).toBeUndefined();
    expect(lastQuery?.q).toBe('ana');
    expect(page.searchTerm()).toBe('ana');
    expect(page.filtersOpen()).toBe(false);
  }));

  it('opens on what is applied, not on an abandoned edit', () => {
    const page = build();
    apply(page, { school: 'St Mary' });

    page.toggleFilters();
    page.draftSchool.set('Half typ');
    page.closeFilters();
    page.toggleFilters();

    expect(page.draftSchool()).toBe('St Mary');
  });

  it('marks the Filter button for panel filters but not for a search', fakeAsync(() => {
    // The search box is always in view; the panel's fields are not.
    const page = build();

    page.setSearch('ana');
    tick(300);
    expect(page.hasPanelFilters()).toBe(false);

    apply(page, { school: 'St Mary' });
    expect(page.hasPanelFilters()).toBe(true);
  }));

  it('names each applied filter for its chip, with the branch by name', () => {
    const page = build();

    apply(page, { school: 'St Mary', branch: 'b1' });

    expect(page.activeFilters()).toEqual([
      { key: 'school', label: 'School: St Mary' },
      { key: 'branch_id', label: 'Branch: Main' },
    ]);
  });

  it('says so rather than showing a blank when a branch has no name', () => {
    const page = build();

    apply(page, { branch: 'gone' });

    expect(page.activeFilters()[0].label).toBe('Branch: Unknown branch');
  });

  it('removes one filter from its chip, keeps the other and returns to page 1', () => {
    const page = build();
    apply(page, { school: 'St Mary', branch: 'b1' });
    page.query.update((query) => ({ ...query, page: 3 }));
    const before = calls;

    page.removeFilter('school');

    expect(calls).toBe(before + 1);
    expect(lastQuery?.school).toBeUndefined();
    expect(lastQuery?.branch_id).toBe('b1');
    expect(lastQuery?.page).toBe(1);
  });

  it('combines all three filters', fakeAsync(() => {
    const page = build();

    apply(page, { branch: 'b1' });
    page.setSearch('ana');
    tick(300);
    apply(page, { school: 'St Mary' });

    expect(lastQuery?.branch_id).toBe('b1');
    expect(lastQuery?.q).toBe('ana');
    expect(lastQuery?.school).toBe('St Mary');
  }));

  it('loads the branch options once, at the server maximum', () => {
    const page = build();

    expect(page.branchOptions().length).toBe(1);
    expect(page.branchOptionsFailed()).toBe(false);
  });

  it('hides the branch filter when the branch load fails rather than showing an empty select', () => {
    // A staff account with zero assignments gets 403 from `GET /branches` too.
    // An empty select would read as "this school has no branches".
    branchResult = () =>
      throwError(() => new ApiError('No branches', 'FORBIDDEN', 403));

    const page = build();

    expect(page.branchOptionsFailed()).toBe(true);
    expect(page.branchOptions()).toEqual([]);
  });

  it('does not fail the roster when the branch options fail', () => {
    branchResult = () =>
      throwError(() => new ApiError('No branches', 'FORBIDDEN', 403));

    const page = build();

    // The roster is the point; the picker is a convenience on top of it.
    expect(page.rows().length).toBe(1);
    expect(page.errorMessage()).toBeNull();
  });

  it('knows it is filtered by any of the three', () => {
    const page = build();
    expect(page.isFiltered()).toBe(false);

    apply(page, { school: 'St Mary' });

    expect(page.isFiltered()).toBe(true);
  });

  describe('the panel, rendered', () => {
    const element = () => fixture.nativeElement as HTMLElement;
    const toggle = () => element().querySelector<HTMLButtonElement>('[data-filter-toggle]')!;

    function openPanel() {
      toggle().click();
      fixture.detectChanges();
    }

    it('is shut until the Filter button is pressed', () => {
      build();
      fixture.detectChanges();
      expect(element().querySelector('#student-filter-panel')).toBeNull();

      openPanel();

      expect(element().querySelector('#student-filter-panel')).not.toBeNull();
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
    });

    it('applies from the form, so Enter in School works as well as the button', () => {
      build();
      fixture.detectChanges();
      openPanel();

      const school = element().querySelector<HTMLInputElement>('#student-filter-school')!;
      school.value = 'St Mary';
      school.dispatchEvent(new Event('input'));

      const event = new Event('submit', { cancelable: true });
      element().querySelector('#student-filter-panel form')!.dispatchEvent(event);
      fixture.detectChanges();

      // Without this the browser submits the form and reloads the page.
      expect(event.defaultPrevented).toBe(true);
      expect(lastQuery?.school).toBe('St Mary');
      expect(element().querySelector('#student-filter-panel')).toBeNull();
      expect(document.activeElement === toggle() || !document.hasFocus()).toBe(true);
    });

    it('shows the applied branch when it opens again', () => {
      const page = build();
      fixture.detectChanges();
      apply(page, { branch: 'b1' });
      fixture.detectChanges();

      openPanel();

      expect(element().querySelector<HTMLSelectElement>('#student-filter-branch')!.value).toBe('b1');
    });

    it('offers no branch field when the branches could not be read', () => {
      branchResult = () => throwError(() => new ApiError('No branches', 'FORBIDDEN', 403));
      build();
      fixture.detectChanges();

      openPanel();

      expect(element().querySelector('#student-filter-school')).not.toBeNull();
      expect(element().querySelector('#student-filter-branch')).toBeNull();
    });

    it('closes on Escape without applying anything', () => {
      const page = build();
      fixture.detectChanges();
      openPanel();
      page.draftSchool.set('Half typ');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();

      expect(page.filtersOpen()).toBe(false);
      expect(calls).toBe(1);
    });

    it('shows the dot only while a panel filter is on', () => {
      const page = build();
      fixture.detectChanges();
      expect(element().querySelector('[data-filter-active]')).toBeNull();

      apply(page, { school: 'St Mary' });
      fixture.detectChanges();

      expect(element().querySelector('[data-filter-active]')).not.toBeNull();
    });

    it('renders a removable chip per applied filter', () => {
      const page = build();
      fixture.detectChanges();
      const chips = () =>
        Array.from(element().querySelectorAll('[data-filter-chip]')).map((chip) =>
          chip.textContent!.trim(),
        );
      expect(chips()).toEqual([]);

      apply(page, { school: 'St Mary', branch: 'b1' });
      fixture.detectChanges();
      expect(chips()).toEqual(['School: St Mary', 'Branch: Main']);

      element()
        .querySelector<HTMLButtonElement>('[aria-label="Remove filter School: St Mary"]')!
        .click();
      fixture.detectChanges();

      expect(chips()).toEqual(['Branch: Main']);
    });

    it('keeps the footer on a single page, with both arrows off', () => {
      build();
      fixture.detectChanges();

      expect(element().querySelector('[data-showing]')!.textContent!.replace(/\s+/g, ' ').trim())
        .toBe('Showing 1 to 1 of 1');
      expect(element().querySelector<HTMLButtonElement>('[aria-label="Previous page"]')!.disabled)
        .toBe(true);
      expect(element().querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.disabled)
        .toBe(true);
    });
  });
});

/**
 * Paging, and the one number here that is not trustworthy.
 *
 * `meta.total` is PostgREST's `count`, taken **before** `dedupeById`. A student
 * enrolled at two of a staff member's branches is counted twice and returned
 * once, so `total` can genuinely exceed the number of rows that exist. The
 * pager must therefore drive off `total` — it is the only page count available
 * — while tolerating a last page that comes back short or empty.
 */
describe('StudentsPage — paging', () => {

  let listResult: () => Observable<{ items: Student[]; meta: PageMeta }>;
  let lastQuery: StudentQuery | null;
  let calls: number;

  const meta = (total: number, page = 1): PageMeta => ({ page, limit: 20, total });

  const row = (id: string): Student => ({
    id,
    organization_id: 'org1',
    first_name: 'Ana',
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  function build() {
    TestBed.configureTestingModule({
      imports: [StudentsPage],
      providers: [
        {
          provide: StudentService,
          useValue: {
            list: (query: StudentQuery) => {
              calls += 1;
              lastQuery = query;
              return listResult();
            },
          },
        },
        {
          provide: BranchService,
          useValue: { list: () => of({ items: [], meta: meta(0) }) },
        },
        { provide: SessionStore, useValue: { isAdmin: signal(true) } },
      ],
    });

    return TestBed.createComponent(StudentsPage).componentInstance;
  }

  beforeEach(() => {
    lastQuery = null;
    calls = 0;
    listResult = () => of({ items: [row('s1')], meta: meta(41) });
  });

  it('computes the page count from meta.total, not the rows in hand', () => {
    // 41 rows at 20 a page is three pages, even though one page is loaded.
    const page = build();

    expect(page.totalPages()).toBe(3);
  });

  it('has no pages at all when the result is empty', () => {
    listResult = () => of({ items: [], meta: meta(0) });
    const page = build();

    expect(page.totalPages()).toBe(0);
    expect(page.hasNext()).toBe(false);
    expect(page.hasPrevious()).toBe(false);
  });

  it('moves to a page and keeps every filter', () => {
    const page = build();
    page.toggleFilters();
    page.draftBranch.set('b1');
    page.applyFilters();

    page.goToPage(2);

    expect(lastQuery?.page).toBe(2);
    expect(lastQuery?.branch_id).toBe('b1');
  });

  it('numbers the rows on screen for the footer', () => {
    listResult = () =>
      of({ items: Array.from({ length: 20 }, (_, index) => row(`s${index}`)), meta: meta(57, 2) });

    const page = build();

    expect(page.firstRowNumber()).toBe(21);
    expect(page.lastRowNumber()).toBe(40);
  });

  it('ends the range at the rows in hand when a page comes back short', () => {
    // `total` is counted before `dedupeById`, so a page can hold fewer than
    // `limit` rows and the footer must not claim the missing ones.
    listResult = () => of({ items: [row('s1'), row('s2')], meta: meta(45, 3) });

    const page = build();

    expect(page.firstRowNumber()).toBe(41);
    expect(page.lastRowNumber()).toBe(42);
  });

  it('refuses a page outside the range, and the page it is already on', () => {
    const page = build();
    const before = calls;

    page.goToPage(0);
    page.goToPage(4);
    page.goToPage(1);

    expect(calls).toBe(before);
  });

  it('renders the empty state, not an error, when an overstated total leads past the end', () => {
    // The staff multi-branch case: `total` says three pages, page 3 comes back
    // with nothing. That is not a failure — there was never a row there.
    const page = build();

    listResult = () => of({ items: [], meta: meta(41, 3) });
    page.goToPage(3);

    expect(page.isEmpty()).toBe(true);
    expect(page.errorMessage()).toBeNull();
    expect(page.notAssigned()).toBe(false);
  });

  it('knows the ends of the range', () => {
    const page = build();
    expect(page.hasPrevious()).toBe(false);
    expect(page.hasNext()).toBe(true);

    page.goToPage(3);

    expect(page.hasPrevious()).toBe(true);
    expect(page.hasNext()).toBe(false);
  });
});
