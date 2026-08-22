import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Branch } from '../branch.types';
import { BranchService } from './branch.service';

/**
 * The query string is the contract.
 *
 * `branchQuerySchema` is `.strict()`, and `q` is `z.string().min(1)` — so an
 * empty search box must produce **no `q` parameter at all**. Sending `q=` is a
 * 400, and it is the kind of 400 that only shows up once someone types in the
 * search box and then clears it.
 *
 * These tests run without `apiInterceptor`, so URLs here are the root-relative
 * ones the service actually asks for; the base URL is the interceptor's job.
 */
describe('BranchService.list', () => {

  let service: BranchService;
  let http: HttpTestingController;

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

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [BranchService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(BranchService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('asks for the requested page and limit', () => {
    service.list({ page: 2, limit: 10 }).subscribe();

    const request = http.expectOne(
      (candidate) => candidate.url === '/branches',
    );
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('limit')).toBe('10');
    request.flush({ data: [], meta: { page: 2, limit: 10, total: 0 } });
  });

  it('omits q entirely when the search box is empty', () => {
    // `q=` would be a 400 against `z.string().min(1)`, not an empty search.
    service.list({ page: 1, limit: 10, q: '' }).subscribe();

    const request = http.expectOne((candidate) => candidate.url === '/branches');
    expect(request.request.params.has('q')).toBe(false);
    request.flush({ data: [], meta: { page: 1, limit: 10, total: 0 } });
  });

  it('omits q when it is only whitespace', () => {
    service.list({ page: 1, limit: 10, q: '   ' }).subscribe();

    const request = http.expectOne((candidate) => candidate.url === '/branches');
    expect(request.request.params.has('q')).toBe(false);
    request.flush({ data: [], meta: { page: 1, limit: 10, total: 0 } });
  });

  it('sends a trimmed q when there is one', () => {
    service.list({ page: 1, limit: 10, q: '  main  ' }).subscribe();

    const request = http.expectOne((candidate) => candidate.url === '/branches');
    expect(request.request.params.get('q')).toBe('main');
    request.flush({ data: [], meta: { page: 1, limit: 10, total: 0 } });
  });

  it('unwraps the list envelope into rows and meta', () => {
    let result: { items: Branch[]; meta: { total: number } } | undefined;
    service.list({ page: 1, limit: 10 }).subscribe((value) => (result = value));

    http.expectOne((candidate) => candidate.url === '/branches').flush({
      data: [row(), row({ id: 'b2', branch_name: 'North Annex' })],
      meta: { page: 1, limit: 10, total: 2 },
    });

    expect(result?.items.length).toBe(2);
    expect(result?.items[1].branch_name).toBe('North Annex');
    expect(result?.meta.total).toBe(2);
  });
});
