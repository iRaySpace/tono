import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { WritableSignal, signal } from '@angular/core';
import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { SessionStore } from '../../../core/auth/session.store';
import { apiInterceptor } from '../../../core/http/api.interceptor';
import { ApiError, DataEnvelope, toIssues } from '../../../core/http/api.types';
import { Me, Profile } from '../../../core/me/me.types';
import { SUPABASE } from '../../../core/supabase/supabase.client';
import { EnrollmentStatus, StudentDetail } from '../../student/student.types';
import { AttendanceMark } from '../attendance.types';
import { fakeAttendanceApi, resetFakeAttendance } from './fake-attendance-api.interceptor';

/**
 * The fake is wired here exactly as `app.config.ts` wires it — *behind* the real
 * `apiInterceptor` — so every assertion about a failure is an assertion about
 * what a screen will actually receive: an `ApiError`, never a raw
 * `HttpErrorResponse`. That is what proves its envelope matches the real one.
 */
describe('fakeAttendanceApi', () => {

  /** Past, so the "not after today" rule never interferes. */
  const DAY = '2026-01-15';
  const LATENCY_MS = 250;

  let client: HttpClient;
  let http: HttpTestingController;
  let me: WritableSignal<Me | null>;

  const profile = (overrides: Partial<Profile> = {}): Profile => ({
    id: 'p1',
    organization_id: 'org1',
    first_name: 'Rosa',
    middle_name: null,
    last_name: 'Lim',
    phone_no: null,
    email: null,
    role: 'admin',
    status: 'active',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    branch_ids: [],
    ...overrides,
  });

  const detail = (branchId = 'b1', status: EnrollmentStatus = 'active'): StudentDetail => ({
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
    branches: [
      {
        id: 'e1',
        organization_id: 'org1',
        student_id: 's1',
        branch_id: branchId,
        branch_name: 'Main Campus',
        status,
        enrolled_at: '2026-01-05',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ],
    guardians: [],
  });

  /** Issues a PUT and lets `apiInterceptor` finish awaiting the session. */
  function put(body: unknown) {
    const call: { result?: AttendanceMark; error?: unknown } = {};
    client
      .put<DataEnvelope<AttendanceMark>>(`/branches/b1/attendance/${DAY}/students/s1`, body)
      .subscribe({ next: (response) => (call.result = response.data), error: (e) => (call.error = e) });
    flushMicrotasks();
    return call;
  }

  /** Answers the real `GET /students/:id` the fake makes, then waits out its latency. */
  function lookUp(student: StudentDetail = detail()) {
    http.expectOne('/api/v1/students/s1').flush({ data: student });
    tick(LATENCY_MS);
  }

  function readDay(): AttendanceMark[] {
    let day: AttendanceMark[] = [];
    client
      .get<DataEnvelope<AttendanceMark[]>>('/branches/b1/attendance', { params: { date: DAY } })
      .subscribe((response) => (day = response.data));
    flushMicrotasks();
    tick(LATENCY_MS);
    return day;
  }

  beforeEach(() => {
    me = signal<Me | null>({ profile: profile(), organization: null });

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiInterceptor, fakeAttendanceApi])),
        provideHttpClientTesting(),
        {
          provide: SUPABASE,
          useValue: { auth: { getSession: () => Promise.resolve({ data: { session: null } }) } },
        },
        {
          provide: SessionStore,
          useValue: { me, organization: signal({ timezone: 'Asia/Manila' }) },
        },
      ],
    });

    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetFakeAttendance();
  });

  it('passes every other request through untouched', fakeAsync(() => {
    client.get('/branches/b1/students').subscribe();
    flushMicrotasks();

    http
      .expectOne('/api/v1/branches/b1/students')
      .flush({ data: [], meta: { page: 1, limit: 20, total: 0 } });
  }));

  it('records a mark with the real student and enrollment, then lists it', fakeAsync(() => {
    const call = put({ status: 'present' });
    lookUp();

    expect(call.result?.enrollment_id).toBe('e1');
    expect(call.result?.student_first_name).toBe('Ana');
    expect(call.result?.marked_by_name).toBe('Rosa Lim');
    expect(call.result?.note).toBeNull();

    expect(readDay().map((mark) => mark.student_id)).toEqual(['s1']);
  }));

  it('keeps marked_at when only the reason changes, and moves it with the status', fakeAsync(() => {
    const first = put({ status: 'absent', note: 'Fever' });
    lookUp();

    tick(60_000);
    const second = put({ status: 'absent', note: 'Fever, mother called' });
    lookUp();

    expect(second.result?.note).toBe('Fever, mother called');
    expect(second.result?.marked_at).toBe(first.result!.marked_at);

    tick(60_000);
    const third = put({ status: 'present' });
    lookUp();

    expect(third.result?.marked_at).not.toBe(first.result!.marked_at);
  }));

  it('refuses a bad status as an ApiError carrying the issue path', fakeAsync(() => {
    const call = put({ status: 'late' });
    tick(LATENCY_MS);

    expect(call.error).toEqual(jasmine.any(ApiError));
    const error = call.error as ApiError;
    expect(error.status).toBe(400);
    expect(toIssues(error.details).map((issue) => issue.path)).toEqual(['body.status']);
  }));

  it('refuses keys the body may not carry, as .strict() would', fakeAsync(() => {
    const call = put({ status: 'present', currency: 'PHP' });
    tick(LATENCY_MS);

    expect(toIssues((call.error as ApiError).details).map((issue) => issue.path)).toEqual([
      'body.currency',
    ]);
  }));

  it('answers 404 for a student who is not enrolled at the branch', fakeAsync(() => {
    const call = put({ status: 'present' });
    lookUp(detail('b2'));
    tick(LATENCY_MS);

    expect((call.error as ApiError).status).toBe(404);
  }));

  it('answers 409 for an enrollment that is not active', fakeAsync(() => {
    const call = put({ status: 'present' });
    lookUp(detail('b1', 'transferred'));
    tick(LATENCY_MS);

    expect((call.error as ApiError).status).toBe(409);
  }));

  it('refuses a staff member at a branch they are not assigned to, before any lookup', fakeAsync(() => {
    me.set({ profile: profile({ role: 'staff', branch_ids: ['b2'] }), organization: null });

    const call = put({ status: 'present' });
    tick(LATENCY_MS);

    expect((call.error as ApiError).status).toBe(403);
    http.expectNone('/api/v1/students/s1');
  }));

  it('clears a mark with a 204, and the day no longer lists it', fakeAsync(() => {
    put({ status: 'present' });
    lookUp();

    let status: number | undefined;
    client
      .delete(`/branches/b1/attendance/${DAY}/students/s1`, { observe: 'response' })
      .subscribe((response) => (status = response.status));
    flushMicrotasks();
    tick(LATENCY_MS);

    expect(status).toBe(204);
    expect(readDay()).toEqual([]);
  }));
});
