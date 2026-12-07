import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Student } from '../../student/student.types';
import { AttendanceMark } from '../attendance.types';
import { AttendanceService } from './attendance.service';

/**
 * The seam. The roster is the part with logic in it: the check-in screen
 * searches in the browser, so it needs every page, and the paging has to stop.
 */
describe('AttendanceService', () => {

  let service: AttendanceService;
  let http: HttpTestingController;

  const students = (count: number, offset = 0): Student[] =>
    Array.from({ length: count }, (_, index) => ({
      id: `s${offset + index}`,
      organization_id: 'org1',
      first_name: 'Student',
      middle_name: null,
      last_name: String(offset + index),
      phone_no: null,
      birthdate: null,
      school: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }));

  const rosterPage = (page: number) =>
    http.expectOne(
      (request) =>
        request.url === '/branches/b1/students' && request.params.get('page') === String(page),
    );

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [AttendanceService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(AttendanceService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('asks for active students only, a hundred at a time', () => {
    service.roster('b1').subscribe();

    const first = rosterPage(1);
    expect(first.request.params.get('status')).toBe('active');
    expect(first.request.params.get('limit')).toBe('100');
    first.flush({ data: students(3), meta: { page: 1, limit: 100, total: 3 } });
  });

  it('follows the roster across pages and stops at the last one', () => {
    let roster: Student[] | undefined;
    service.roster('b1').subscribe((result) => (roster = result));

    rosterPage(1).flush({ data: students(100), meta: { page: 1, limit: 100, total: 130 } });
    rosterPage(2).flush({ data: students(30, 100), meta: { page: 2, limit: 100, total: 130 } });

    expect(roster?.length).toBe(130);
    expect(roster?.[129].id).toBe('s129');
  });

  it('stops on an empty page even when meta.total says there is more', () => {
    let roster: Student[] | undefined;
    service.roster('b1').subscribe((result) => (roster = result));

    rosterPage(1).flush({ data: students(100), meta: { page: 1, limit: 100, total: 500 } });
    rosterPage(2).flush({ data: [], meta: { page: 2, limit: 100, total: 500 } });

    expect(roster?.length).toBe(100);
  });

  it('reads one day at one branch', () => {
    service.day('b1', '2026-11-03').subscribe();

    const request = http.expectOne((r) => r.url === '/branches/b1/attendance');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('date')).toBe('2026-11-03');
    request.flush({ data: [] });
  });

  it('puts a mark at the branch, day and student, and unwraps it', () => {
    let saved: AttendanceMark | undefined;
    service
      .mark('b1', '2026-11-03', 's1', { status: 'absent', note: 'Fever' })
      .subscribe((mark) => (saved = mark));

    const request = http.expectOne('/branches/b1/attendance/2026-11-03/students/s1');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ status: 'absent', note: 'Fever' });
    request.flush({ data: { id: 'm1', status: 'absent' } });

    expect(saved?.id).toBe('m1');
  });

  it('clears a mark with a DELETE at the same path', () => {
    service.clear('b1', '2026-11-03', 's1').subscribe();

    const request = http.expectOne('/branches/b1/attendance/2026-11-03/students/s1');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
  });
});
