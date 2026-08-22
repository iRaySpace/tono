import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Profile } from '../staff.types';
import { StaffService } from './staff.service';

/**
 * `GET /profiles` is **not paginated**. It answers `{ data: [...] }` with no
 * `meta` (`unpagedList` in the backend's `docs/responses.ts`), which is the one
 * way this service differs from `BranchService` — `unwrapList()` here would
 * hand callers `meta: undefined` and the failure would surface later, as a
 * pager rendering `NaN` pages rather than as a type error.
 *
 * `profileQuerySchema` is `.strict()`, so an unset filter must produce **no
 * parameter at all**; `role=` is a 400, not "any role".
 *
 * These tests run without `apiInterceptor`, so URLs are the root-relative ones
 * the service actually asks for.
 */
describe('StaffService.list', () => {

  let service: StaffService;
  let http: HttpTestingController;

  const row = (overrides: Partial<Profile> = {}): Profile => ({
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

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [StaffService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(StaffService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends no filter parameters when none are set', () => {
    service.list({}).subscribe();

    const request = http.expectOne((candidate) => candidate.url === '/profiles');
    expect(request.request.params.has('role')).toBe(false);
    expect(request.request.params.has('status')).toBe(false);
    expect(request.request.params.has('branch_id')).toBe(false);
    request.flush({ data: [] });
  });

  it('sends each filter it is given', () => {
    service.list({ role: 'staff', status: 'inactive', branch_id: 'b1' }).subscribe();

    const request = http.expectOne((candidate) => candidate.url === '/profiles');
    expect(request.request.params.get('role')).toBe('staff');
    expect(request.request.params.get('status')).toBe('inactive');
    expect(request.request.params.get('branch_id')).toBe('b1');
    request.flush({ data: [] });
  });

  it('omits a filter explicitly set to undefined rather than sending an empty value', () => {
    service.list({ role: undefined, status: 'active' }).subscribe();

    const request = http.expectOne((candidate) => candidate.url === '/profiles');
    expect(request.request.params.has('role')).toBe(false);
    expect(request.request.params.get('status')).toBe('active');
    request.flush({ data: [] });
  });

  it('unwraps the envelope to an array', () => {
    let result: Profile[] | undefined;
    service.list({}).subscribe((value) => (result = value));

    http
      .expectOne((candidate) => candidate.url === '/profiles')
      .flush({ data: [row(), row({ id: 'p2', last_name: 'Santos' })] });

    expect(result?.length).toBe(2);
    expect(result?.[1].last_name).toBe('Santos');
  });

  it('does not choke on a response carrying no meta', () => {
    // The whole reason this service uses `unwrapData`, not `unwrapList`.
    let result: Profile[] | undefined;
    let failure: unknown;
    service.list({}).subscribe({
      next: (value) => (result = value),
      error: (error) => (failure = error),
    });

    http.expectOne((candidate) => candidate.url === '/profiles').flush({ data: [row()] });

    expect(failure).toBeUndefined();
    expect(result?.length).toBe(1);
  });

  it('preserves the order the server returned', () => {
    // `listProfiles` orders by last_name, then created_at. Re-sorting here would
    // make the order change under a filter round-trip for no visible reason.
    let result: Profile[] | undefined;
    service.list({}).subscribe((value) => (result = value));

    http.expectOne((candidate) => candidate.url === '/profiles').flush({
      data: [row({ id: 'p1', last_name: 'Zamora' }), row({ id: 'p2', last_name: 'Abad' })],
    });

    expect(result?.map((profile) => profile.id)).toEqual(['p1', 'p2']);
  });
});

/**
 * `POST /profiles/invite` creates the row *and* sends a Supabase email, in one
 * transaction. What matters at this layer is that the body goes up untouched —
 * the modal decides what belongs in it — and that the single `{ data }`
 * envelope is unwrapped to the created profile.
 */
describe('StaffService.invite', () => {

  let service: StaffService;
  let http: HttpTestingController;

  const created: Profile = {
    id: 'p9',
    organization_id: 'org1',
    first_name: 'Maria',
    middle_name: null,
    last_name: 'Cruz',
    phone_no: null,
    email: 'maria@school.example',
    role: 'staff',
    status: 'active',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    branch_ids: ['b1'],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [StaffService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(StaffService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('POSTs the body exactly as given', () => {
    const input = {
      first_name: 'Maria',
      last_name: 'Cruz',
      email: 'maria@school.example',
      role: 'staff' as const,
      branch_ids: ['b1'],
    };

    service.invite(input).subscribe();

    const request = http.expectOne('/profiles/invite');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(input);
    request.flush({ data: created });
  });

  it('unwraps the created profile out of the data envelope', () => {
    let result: Profile | undefined;
    service
      .invite({
        first_name: 'Maria',
        last_name: 'Cruz',
        email: 'maria@school.example',
        role: 'staff',
        branch_ids: ['b1'],
      })
      .subscribe((profile) => (result = profile));

    http.expectOne('/profiles/invite').flush({ data: created });

    expect(result?.id).toBe('p9');
  });
});

/**
 * `PATCH /profiles/:id` carries a diff. This layer does not build it — the edit
 * modal does — so what matters here is that the body arrives unchanged, `null`
 * included, since `null` and an absent key mean different things to the server.
 */
describe('StaffService.update', () => {

  let service: StaffService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [StaffService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(StaffService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('PATCHes the diff to the row it names', () => {
    service.update('p1', { first_name: 'Marie' }).subscribe();

    const request = http.expectOne('/profiles/p1');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ first_name: 'Marie' });
    request.flush({ data: {} });
  });

  it('passes an explicit null through untouched', () => {
    // `null` clears a column; an absent key leaves it alone. A helper that
    // stripped nullish values here would silently turn one into the other.
    service.update('p1', { phone_no: null }).subscribe();

    const request = http.expectOne('/profiles/p1');
    expect(request.request.body).toEqual({ phone_no: null });
    request.flush({ data: {} });
  });
});

/**
 * `PUT /profiles/:id/branches` replaces the whole set. `PUT` is the contract,
 * not an implementation detail: a `PATCH` here would be a different endpoint.
 */
describe('StaffService.replaceBranches', () => {

  let service: StaffService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [StaffService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(StaffService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('PUTs the whole set under branch_ids', () => {
    service.replaceBranches('p1', ['b1', 'b2']).subscribe();

    const request = http.expectOne('/profiles/p1/branches');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ branch_ids: ['b1', 'b2'] });
    request.flush({ data: {} });
  });
});

/**
 * `DELETE /profiles/:id` deactivates. There is no delete endpoint anywhere in
 * this module, and the way back is `update(id, { status: 'active' })` — which
 * is why this service has no `reactivate` of its own.
 */
describe('StaffService.deactivate', () => {

  let service: StaffService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [StaffService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(StaffService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('DELETEs the row and expects no body back', () => {
    let completed = false;
    service.deactivate('p1').subscribe({ complete: () => (completed = true) });

    const request = http.expectOne('/profiles/p1');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(completed).toBe(true);
  });
});
