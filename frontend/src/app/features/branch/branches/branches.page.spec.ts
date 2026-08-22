import { signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { PageMeta } from '../../../core/http/api.types';
import { ApiError } from '../../../core/http/api.types';
import { Branch, BranchQuery } from '../branch.types';
import { SessionStore } from '../../../core/auth/session.store';
import { BranchService } from '../services/branch.service';
import { BranchesPage } from './branches.page';

/**
 * The states this screen can be in, and one distinction it must not collapse.
 *
 * `GET /branches` answers **403** for a staff account with zero branch
 * assignments — `applyScope` throws rather than falling through to an org-wide
 * read, which is the right call server-side but means "you have not been given
 * a branch yet" arrives looking exactly like a permission failure. Rendering it
 * as an error banner tells someone their app is broken when the truth is that
 * an admin has not finished setting them up.
 */
describe('BranchesPage', () => {

  let listResult: () => Observable<{ items: Branch[]; meta: PageMeta }>;
  let lastQuery: BranchQuery | null;
  let isAdmin: boolean;

  const meta = (total: number): PageMeta => ({ page: 1, limit: 10, total });

  const row = (overrides: Partial<Branch> = {}): Branch => ({
    id: 'b1',
    organization_id: 'org1',
    branch_name: 'Main Campus',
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
    ...overrides,
  });

  function build() {
    TestBed.configureTestingModule({
      imports: [BranchesPage],
      providers: [
        {
          provide: BranchService,
          useValue: {
            list: (query: BranchQuery) => {
              lastQuery = query;
              return listResult();
            },
          },
        },
        // The real store injects Supabase and starts listening on construction.
        { provide: SessionStore, useValue: { isAdmin: signal(isAdmin) } },
      ],
    });

    return TestBed.createComponent(BranchesPage).componentInstance;
  }

  beforeEach(() => {
    lastQuery = null;
    isAdmin = true;
    listResult = () => of({ items: [row()], meta: meta(1) });
  });

  it('loads rows on open', () => {
    const page = build();

    expect(page.rows().length).toBe(1);
    expect(page.meta()?.total).toBe(1);
    expect(page.loading()).toBe(false);
  });

  it('reads a 403 as "no branches assigned", not as an error', () => {
    // The distinction this whole suite exists for. A staff member with no
    // assignments is not looking at a broken app.
    listResult = () => throwError(() => new ApiError('Forbidden', 'FORBIDDEN', 403));
    const page = build();

    expect(page.notAssigned()).toBe(true);
    expect(page.errorMessage()).toBeNull();
  });

  it('reads any other failure as an error worth retrying', () => {
    listResult = () =>
      throwError(() => new ApiError('The server had a problem.', 'UNKNOWN', 500));
    const page = build();

    expect(page.notAssigned()).toBe(false);
    expect(page.errorMessage()).toBe('The server had a problem.');
  });

  it('does not leave rows on screen after a failed reload', () => {
    // A stale table under an error banner reads as live data.
    const page = build();
    expect(page.rows().length).toBe(1);

    listResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
    page.fetch();

    expect(page.rows().length).toBe(0);
  });

  it('retries the query it actually failed on', () => {
    // Retry must not silently reset to page 1 — the person is looking at page 3.
    listResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
    const page = build();

    page.query.set({ page: 3, limit: 10, q: 'main' });
    listResult = () => of({ items: [], meta: meta(0) });
    page.fetch();

    expect(lastQuery).toEqual({ page: 3, limit: 10, q: 'main' });
  });

  it('clears a previous error before the next attempt', () => {
    listResult = () => throwError(() => new ApiError('nope', 'UNKNOWN', 500));
    const page = build();
    expect(page.errorMessage()).not.toBeNull();

    listResult = () => of({ items: [row()], meta: meta(1) });
    page.fetch();

    expect(page.errorMessage()).toBeNull();
    expect(page.notAssigned()).toBe(false);
  });
});

/**
 * Search and paging.
 *
 * Two failure modes are worth pinning here. A search that does not reset the
 * page strands someone on page 3 of a one-page result — an empty table that
 * looks like "no matches" but is really "no page 3". And a list driven by
 * concurrent requests can render a stale page: type fast, and the slow first
 * response lands *after* the quick second one and overwrites it.
 */
describe('BranchesPage — search and paging', () => {

  let calls: Subject<{ items: Branch[]; meta: PageMeta }>[];
  let queries: BranchQuery[];

  const meta = (over: Partial<PageMeta> = {}): PageMeta => ({
    page: 1,
    limit: 10,
    total: 0,
    ...over,
  });

  const row = (id: string): Branch => ({
    id,
    organization_id: 'org1',
    branch_name: `Branch ${id}`,
    phone_no: null,
    email: null,
    line_1: '1 Street',
    line_2: null,
    city_town: 'San Juan',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  function build() {
    calls = [];
    queries = [];

    TestBed.configureTestingModule({
      imports: [BranchesPage],
      providers: [
        {
          provide: BranchService,
          useValue: {
            list: (query: BranchQuery) => {
              queries.push(query);
              const subject = new Subject<{ items: Branch[]; meta: PageMeta }>();
              calls.push(subject);
              return subject;
            },
          },
        },
        { provide: SessionStore, useValue: { isAdmin: signal(true) } },
      ],
    });

    return TestBed.createComponent(BranchesPage).componentInstance;
  }

  it('waits for a pause before searching, then asks once', fakeAsync(() => {
    const page = build();
    expect(queries.length).toBe(1); // the initial load

    page.setSearch('m');
    tick(100);
    page.setSearch('ma');
    tick(100);
    page.setSearch('main');
    expect(queries.length).toBe(1); // still nothing — the pause has not happened

    tick(300);
    expect(queries.length).toBe(2);
    expect(queries[1].q).toBe('main');

    calls.at(-1)!.complete();
  }));

  it('sends a search back to page 1', fakeAsync(() => {
    const page = build();
    calls[0].next({ items: [row('a')], meta: meta({ total: 40 }) });

    page.goToPage(3);
    expect(queries.at(-1)!.page).toBe(3);
    calls.at(-1)!.next({ items: [row('b')], meta: meta({ page: 3, total: 40 }) });

    page.setSearch('main');
    tick(300);

    // Page 3 of a one-page search is an empty table that reads as "no matches".
    expect(queries.at(-1)!.page).toBe(1);
    calls.at(-1)!.complete();
  }));

  it('drops a stale response that lands after a newer one', fakeAsync(() => {
    const page = build();
    calls[0].next({ items: [row('a')], meta: meta({ total: 40 }) });

    page.goToPage(2);
    const second = calls.at(-1)!;
    second.next({ items: [row('page-2')], meta: meta({ page: 2, total: 40 }) });
    expect(page.rows()[0].id).toBe('page-2');

    // The page-1 request finally answers. It must not win.
    calls[0].next({ items: [row('stale')], meta: meta({ total: 40 }) });

    expect(page.rows()[0].id).toBe('page-2');
    tick(300);
  }));

  it('computes page count from the server meta, not the row count', fakeAsync(() => {
    const page = build();
    // 40 rows at 10 a page is 4 pages, even though only 10 are in hand.
    calls[0].next({ items: [row('a')], meta: meta({ total: 40, limit: 10 }) });

    expect(page.totalPages()).toBe(4);
    expect(page.hasPrevious()).toBe(false);
    expect(page.hasNext()).toBe(true);
    tick(300);
  }));

  it('refuses a page outside the range', fakeAsync(() => {
    const page = build();
    calls[0].next({ items: [row('a')], meta: meta({ total: 12, limit: 10 }) });
    const before = queries.length;

    page.goToPage(0);
    page.goToPage(3);

    expect(queries.length).toBe(before);
    tick(300);
  }));

  it('clears the search back to no q at all', fakeAsync(() => {
    const page = build();
    calls[0].next({ items: [], meta: meta() });

    page.setSearch('main');
    tick(300);
    calls.at(-1)!.next({ items: [], meta: meta() });

    page.clearSearch();
    tick(300);

    // Empty string, which `BranchService` drops rather than sending as `q=`.
    expect(queries.at(-1)!.q).toBe('');
    expect(page.searchTerm()).toBe('');
    tick(300);
  }));
});

/**
 * Deleting the last row of the last page.
 *
 * Without the step back, someone who deletes the only branch on page 3 is left
 * looking at an empty page that no longer exists — an empty state that reads as
 * "everything is gone" rather than "you are past the end".
 */
describe('BranchesPage — after a delete', () => {

  let queries: BranchQuery[];
  let calls: Subject<{ items: Branch[]; meta: PageMeta }>[];

  const row = (id: string): Branch => ({
    id,
    organization_id: 'org1',
    branch_name: `Branch ${id}`,
    phone_no: null,
    email: null,
    line_1: '1 Street',
    line_2: null,
    city_town: 'San Juan',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  function build() {
    queries = [];
    calls = [];

    TestBed.configureTestingModule({
      imports: [BranchesPage],
      providers: [
        {
          provide: BranchService,
          useValue: {
            list: (query: BranchQuery) => {
              queries.push(query);
              const subject = new Subject<{ items: Branch[]; meta: PageMeta }>();
              calls.push(subject);
              return subject;
            },
          },
        },
        { provide: SessionStore, useValue: { isAdmin: signal(true) } },
      ],
    });

    return TestBed.createComponent(BranchesPage).componentInstance;
  }

  it('steps back a page when the last row on it goes', fakeAsync(() => {
    const page = build();
    calls[0].next({ items: [row('a')], meta: { page: 1, limit: 10, total: 11 } });

    page.goToPage(2);
    calls.at(-1)!.next({ items: [row('only')], meta: { page: 2, limit: 10, total: 11 } });

    page.onDeleted(row('only'));

    expect(queries.at(-1)!.page).toBe(1);
    tick(300);
  }));

  it('stays put when other rows remain on the page', fakeAsync(() => {
    const page = build();
    calls[0].next({
      items: [row('a'), row('b')],
      meta: { page: 1, limit: 10, total: 2 },
    });

    page.onDeleted(row('a'));

    expect(queries.at(-1)!.page).toBe(1);
    tick(300);
  }));
});

/**
 * What a staff member sees.
 *
 * `isAdmin()` is not the security boundary — every write is gated by
 * `requireAdmin` on the server, which answers 403 regardless. Its job is to
 * keep controls off the screen that would only ever fail, so these assertions
 * are about the rendered DOM rather than about permissions.
 */
describe('BranchesPage — write controls', () => {

  const row: Branch = {
    id: 'b1',
    organization_id: 'org1',
    branch_name: 'Main Campus',
    phone_no: null,
    email: null,
    line_1: '1 Street',
    line_2: null,
    city_town: 'San Juan',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  function render(isAdmin: boolean) {
    TestBed.configureTestingModule({
      imports: [BranchesPage],
      providers: [
        {
          provide: BranchService,
          useValue: {
            list: () => of({ items: [row], meta: { page: 1, limit: 10, total: 1 } }),
          },
        },
        { provide: SessionStore, useValue: { isAdmin: signal(isAdmin) } },
      ],
    });

    const fixture = TestBed.createComponent(BranchesPage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('offers an admin the Add button and a row menu', () => {
    const element = render(true);

    expect(element.textContent).toContain('Add branch');
    expect(element.querySelector('app-table-dropdown')).not.toBeNull();
  });

  it('offers staff neither', () => {
    const element = render(false);

    expect(element.textContent).not.toContain('Add branch');
    expect(element.querySelector('app-table-dropdown')).toBeNull();
  });

  it('still shows staff the rows', () => {
    // Read access is real: the server scopes the list to their assignments.
    const element = render(false);

    expect(element.textContent).toContain('Main Campus');
  });
});

/**
 * Two kinds of loading, which is the point.
 *
 * The first load has nothing to show and gets skeleton rows. Every load after
 * it — a search, a page change, a refetch after saving — already has rows on
 * screen, and replacing them with a loading message makes the table flash away
 * and back on every debounce pause. Those keep their rows and dim instead.
 */
describe('BranchesPage — loading states', () => {

  let calls: Subject<{ items: Branch[]; meta: PageMeta }>[];

  const row = (id: string): Branch => ({
    id,
    organization_id: 'org1',
    branch_name: `Branch ${id}`,
    phone_no: null,
    email: null,
    line_1: '1 Street',
    line_2: null,
    city_town: 'San Juan',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  function build() {
    calls = [];

    TestBed.configureTestingModule({
      imports: [BranchesPage],
      providers: [
        {
          provide: BranchService,
          useValue: {
            list: () => {
              const subject = new Subject<{ items: Branch[]; meta: PageMeta }>();
              calls.push(subject);
              return subject;
            },
          },
        },
        { provide: SessionStore, useValue: { isAdmin: signal(true) } },
      ],
    });

    return TestBed.createComponent(BranchesPage).componentInstance;
  }

  it('shows the skeleton on the very first load', fakeAsync(() => {
    const page = build();

    expect(page.isInitialLoad()).toBe(true);
    expect(page.isRefreshing()).toBe(false);

    calls[0].next({ items: [row('a')], meta: { page: 1, limit: 10, total: 1 } });

    expect(page.isInitialLoad()).toBe(false);
    tick(300);
  }));

  it('keeps the rows and dims them on a later load', fakeAsync(() => {
    const page = build();
    calls[0].next({ items: [row('a')], meta: { page: 1, limit: 10, total: 20 } });

    page.goToPage(2);

    expect(page.isRefreshing()).toBe(true);
    expect(page.isInitialLoad()).toBe(false);
    // The whole point: the table is still on screen while page 2 is fetched.
    expect(page.rows().length).toBe(1);
    tick(300);
  }));

  it('goes back to the skeleton if a failure emptied the table', fakeAsync(() => {
    // Rows are cleared on failure, so a retry genuinely has nothing to show.
    const page = build();
    calls[0].error(new ApiError('nope', 'UNKNOWN', 500));
    expect(page.rows().length).toBe(0);

    page.fetch();

    expect(page.isInitialLoad()).toBe(true);
    tick(300);
  }));

  it('shows neither indicator once a load settles', fakeAsync(() => {
    const page = build();
    calls[0].next({ items: [row('a')], meta: { page: 1, limit: 10, total: 1 } });

    expect(page.isInitialLoad()).toBe(false);
    expect(page.isRefreshing()).toBe(false);
    tick(300);
  }));
});
