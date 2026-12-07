import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Student, StudentDetail } from '../student.types';
import { StudentService } from './student.service';

/**
 * The query string is the contract, and it is where this module's avoidable
 * 400s live.
 *
 * `studentQuerySchema` is `.strict()` and types `q` and `school` as
 * `z.string().trim().min(1)`, so an emptied search box must produce **no
 * parameter at all**. `q=` is a 400, and it is the kind that only appears once
 * someone types and then clears — never on a first load.
 *
 * These tests run without `apiInterceptor`, so the URLs are the root-relative
 * ones the service actually asks for; the base URL is the interceptor's job.
 */
describe('StudentService', () => {

  let service: StudentService;
  let http: HttpTestingController;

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

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [StudentService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(StudentService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  describe('list', () => {

    it('always asks for the requested page and limit', () => {
      service.list({ page: 3, limit: 20 }).subscribe();

      const request = http.expectOne((candidate) => candidate.url === '/students');
      expect(request.request.params.get('page')).toBe('3');
      expect(request.request.params.get('limit')).toBe('20');
      request.flush({ data: [], meta: { page: 3, limit: 20, total: 0 } });
    });

    it('omits q entirely when the search box is empty', () => {
      // `q=` would be a 400 against `z.string().trim().min(1)`, not an empty
      // search. This is the regression the whole file exists for.
      service.list({ page: 1, limit: 20, q: '' }).subscribe();

      const request = http.expectOne((candidate) => candidate.url === '/students');
      expect(request.request.params.has('q')).toBe(false);
      request.flush({ data: [], meta: { page: 1, limit: 20, total: 0 } });
    });

    it('omits q when it is only whitespace', () => {
      service.list({ page: 1, limit: 20, q: '   ' }).subscribe();

      const request = http.expectOne((candidate) => candidate.url === '/students');
      expect(request.request.params.has('q')).toBe(false);
      request.flush({ data: [], meta: { page: 1, limit: 20, total: 0 } });
    });

    it('omits school when it is empty or whitespace', () => {
      // Same rule as `q`, and the same 400 — `school` is `.trim().min(1)` too.
      service.list({ page: 1, limit: 20, school: '  ' }).subscribe();

      const request = http.expectOne((candidate) => candidate.url === '/students');
      expect(request.request.params.has('school')).toBe(false);
      request.flush({ data: [], meta: { page: 1, limit: 20, total: 0 } });
    });

    it('omits branch_id when it is not set', () => {
      service.list({ page: 1, limit: 20 }).subscribe();

      const request = http.expectOne((candidate) => candidate.url === '/students');
      expect(request.request.params.has('branch_id')).toBe(false);
      request.flush({ data: [], meta: { page: 1, limit: 20, total: 0 } });
    });

    it('sends q, branch_id and school trimmed when they are set', () => {
      service
        .list({ page: 1, limit: 20, q: '  ana ', branch_id: 'b1', school: ' St Mary ' })
        .subscribe();

      const request = http.expectOne((candidate) => candidate.url === '/students');
      expect(request.request.params.get('q')).toBe('ana');
      expect(request.request.params.get('branch_id')).toBe('b1');
      expect(request.request.params.get('school')).toBe('St Mary');
      request.flush({ data: [], meta: { page: 1, limit: 20, total: 0 } });
    });

    it('keeps meta alongside the rows', () => {
      // `unwrapList`, not `unwrapData`: the pager divides by `meta.limit`, and
      // an undefined `meta` would surface much later as a division by zero.
      let result: { items: Student[]; meta: { total: number } } | undefined;
      service.list({ page: 1, limit: 20 }).subscribe((value) => (result = value));

      http
        .expectOne((candidate) => candidate.url === '/students')
        .flush({ data: [row()], meta: { page: 1, limit: 20, total: 41 } });

      expect(result?.items.length).toBe(1);
      expect(result?.meta.total).toBe(41);
    });
  });

  describe('get', () => {

    it('unwraps the detail envelope', () => {
      let detail: StudentDetail | undefined;
      service.get('s1').subscribe((value) => (detail = value));

      const request = http.expectOne('/students/s1');
      expect(request.request.method).toBe('GET');
      request.flush({
        data: { ...row(), branches: [], guardians: [] },
      });

      expect(detail?.id).toBe('s1');
      expect(detail?.branches).toEqual([]);
    });
  });

  describe('create', () => {

    it('posts the body as given and unwraps the detail response', () => {
      // `POST` answers with `StudentDetail` — student plus fresh `branches` —
      // not with a plain `Student` the way `PATCH` does.
      let created: StudentDetail | undefined;
      service
        .create({ first_name: 'Ana', last_name: 'Reyes', branch_ids: ['b1'] })
        .subscribe((value) => (created = value));

      const request = http.expectOne('/students');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({
        first_name: 'Ana',
        last_name: 'Reyes',
        branch_ids: ['b1'],
      });
      request.flush({
        data: { ...row(), branches: [{ branch_id: 'b1' }], guardians: [] },
      });

      expect(created?.branches.length).toBe(1);
    });
  });

  describe('update', () => {

    it('patches only what it is given and unwraps a plain student', () => {
      let updated: Student | undefined;
      service.update('s1', { school: null }).subscribe((value) => (updated = value));

      const request = http.expectOne('/students/s1');
      expect(request.request.method).toBe('PATCH');
      expect(request.request.body).toEqual({ school: null });
      request.flush({ data: row({ school: null }) });

      expect(updated?.id).toBe('s1');
    });
  });

  describe('remove', () => {

    it('deletes by id and expects no body back', () => {
      let completed = false;
      service.remove('s1').subscribe({ complete: () => (completed = true) });

      const request = http.expectOne('/students/s1');
      expect(request.request.method).toBe('DELETE');
      request.flush(null, { status: 204, statusText: 'No Content' });

      expect(completed).toBe(true);
    });
  });
});
