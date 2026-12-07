import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { WritableSignal, signal } from '@angular/core';
import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { SessionStore } from '../../../core/auth/session.store';
import { apiInterceptor } from '../../../core/http/api.interceptor';
import { ApiError, DataEnvelope, ListEnvelope, toIssues } from '../../../core/http/api.types';
import { Me, Profile } from '../../../core/me/me.types';
import { SUPABASE } from '../../../core/supabase/supabase.client';
import { StudentDetail } from '../../student/student.types';
import { Payment, PaymentSummary } from '../payment.types';
import { fakePaymentsApi, resetFakePayments } from './fake-payment-api.interceptor';

/**
 * Wired exactly as `app.config.ts` wires it, *behind* the real
 * `apiInterceptor`, so every assertion about a failure is about what a screen
 * will actually receive: an `ApiError`, never a raw `HttpErrorResponse`. That
 * is what proves its envelope matches the real one.
 */
describe('fakePaymentsApi', () => {

  const LATENCY_MS = 250;
  const MAIN = '11111111-1111-4111-8111-111111111111';
  const MAKATI = '22222222-2222-4222-8222-222222222222';
  /** Branch ids are uuids on the wire, and `branch_id` is checked as one. */
  const B1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const B2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  let client: HttpClient;
  let http: HttpTestingController;
  let me: WritableSignal<Me | null>;
  let organization: WritableSignal<{ timezone: string; currency: string; locale: string }>;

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

  const enrollment = (id: string, branchId: string) => ({
    id,
    organization_id: 'org1',
    student_id: 's1',
    branch_id: branchId,
    branch_name: branchId === B1 ? 'Main Campus' : 'Makati',
    status: 'active' as const,
    enrolled_at: '2026-01-05',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const detail: StudentDetail = {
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
    branches: [enrollment(MAIN, B1), enrollment(MAKATI, B2)],
    guardians: [],
  };

  const body = (overrides: Record<string, unknown> = {}) => ({
    enrollment_id: MAIN,
    amount: '4500',
    paid_on: '2026-01-15',
    method: 'cash',
    ...overrides,
  });

  /** A POST and the session lookup `apiInterceptor` awaits first. */
  function post<T>(url: string, payload: unknown) {
    const call: { result?: T; error?: unknown } = {};
    client.post<DataEnvelope<T>>(url, payload).subscribe({
      next: (response) => (call.result = response.data),
      error: (e) => (call.error = e),
    });
    flushMicrotasks();
    return call;
  }

  /** Records, answering the real `GET /students/:id` the fake asks for. */
  function record(payload: unknown) {
    const call = post<Payment>('/students/s1/payments', payload);
    http.expectOne('/api/v1/students/s1').flush({ data: detail });
    tick(LATENCY_MS);
    return call;
  }

  function list(): ListEnvelope<Payment> {
    let page: ListEnvelope<Payment> | undefined;
    client
      .get<ListEnvelope<Payment>>('/students/s1/payments', { params: { page: 1, limit: 10 } })
      .subscribe((response) => (page = response));
    flushMicrotasks();
    tick(LATENCY_MS);
    return page!;
  }

  function issuePaths(error: unknown): string[] {
    expect(error).toEqual(jasmine.any(ApiError));
    return toIssues((error as ApiError).details).map((issue) => issue.path);
  }

  /**
   * Asserts the type before reading the status: a raw `HttpErrorResponse` has
   * a `status` too, so reading it alone would pass with the mapping broken.
   */
  function statusOf(error: unknown): number {
    expect(error).toEqual(jasmine.any(ApiError));
    return (error as ApiError).status;
  }

  beforeEach(() => {
    me = signal<Me | null>({ profile: profile(), organization: null });
    organization = signal({ timezone: 'Asia/Manila', currency: 'PHP', locale: 'en-PH' });

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiInterceptor, fakePaymentsApi])),
        provideHttpClientTesting(),
        {
          provide: SUPABASE,
          useValue: { auth: { getSession: () => Promise.resolve({ data: { session: null } }) } },
        },
        { provide: SessionStore, useValue: { me, organization } },
      ],
    });

    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetFakePayments();
  });

  it('passes every other request through untouched', fakeAsync(() => {
    let answer: unknown;
    client.get('/students/s1').subscribe((response) => (answer = response));
    flushMicrotasks();

    const request = http.expectOne('/api/v1/students/s1');
    expect(request.request.method).toBe('GET');
    request.flush({ data: detail });

    expect(answer).toEqual({ data: detail });
  }));

  it("records against the real enrollment, in the school's currency, then lists it", fakeAsync(() => {
    const call = record(body({ reference: '  OR 000318  ', note: '' }));

    expect(call.result?.enrollment_id).toBe(MAIN);
    expect(call.result?.currency).toBe('PHP');
    expect(call.result?.amount).toBe('4500.00');
    expect(call.result?.reference).toBe('OR 000318');
    expect(call.result?.note).toBeNull();
    expect(call.result?.recorded_by_name).toBe('Rosa Lim');
    expect(call.result?.voided_at).toBeNull();

    const page = list();
    expect(page.data.map((p) => p.id)).toEqual([call.result!.id]);
    expect(page.meta.total).toBe(1);
  }));

  it('lists the newest date paid first and keeps voided payments', fakeAsync(() => {
    const older = record(body({ paid_on: '2026-01-10' }));
    const newer = record(body({ paid_on: '2026-01-12' }));

    post<Payment>(`/students/s1/payments/${newer.result!.id}/void`, { reason: 'Entered twice' });
    tick(LATENCY_MS);

    const page = list();
    expect(page.data.map((p) => p.id)).toEqual([newer.result!.id, older.result!.id]);
    expect(page.data[0].void_reason).toBe('Entered twice');
    expect(page.data[0].voided_by_name).toBe('Rosa Lim');
  }));

  it('refuses to void the same payment twice with a 409', fakeAsync(() => {
    const recorded = record(body());
    const url = `/students/s1/payments/${recorded.result!.id}/void`;

    post<Payment>(url, { reason: 'Wrong amount' });
    tick(LATENCY_MS);
    const second = post<Payment>(url, { reason: 'Again' });
    tick(LATENCY_MS);

    expect(statusOf(second.error)).toBe(409);
  }));

  it('answers a bad amount with a 400 at body.amount, before asking for the student', fakeAsync(() => {
    const call = post<Payment>('/students/s1/payments', body({ amount: '1,500' }));
    tick(LATENCY_MS);

    expect(statusOf(call.error)).toBe(400);
    // `validate`'s own words, so a banner reads as it will against the real API.
    expect((call.error as ApiError).message).toBe('Request validation failed');
    expect(issuePaths(call.error)).toEqual(['body.amount']);
  }));

  it('refuses keys the body may not carry as .strict() does: one issue at body itself', fakeAsync(() => {
    const call = post<Payment>('/students/s1/payments', body({ currency: 'USD', recorded_by: 'p1' }));
    tick(LATENCY_MS);

    // Zod 3 reports unknown keys on the object, not on each key, and
    // `validate` prefixes that empty path with `body`.
    expect(issuePaths(call.error)).toEqual(['body']);
    const [issue] = toIssues((call.error as ApiError).details);
    expect(issue.code).toBe('unrecognized_keys');
    expect(issue.message).toBe("Unrecognized key(s) in object: 'currency', 'recorded_by'");
  }));

  it('refuses a date paid after today at the school', fakeAsync(() => {
    const call = post<Payment>('/students/s1/payments', body({ paid_on: '2999-01-01' }));
    tick(LATENCY_MS);

    expect(issuePaths(call.error)).toEqual(['body.paid_on']);
  }));

  it("answers 404 for an enrollment that is not this student's", fakeAsync(() => {
    const call = record(body({ enrollment_id: '33333333-3333-4333-8333-333333333333' }));

    expect(statusOf(call.error)).toBe(404);
  }));

  it('answers 403 when staff record at a branch they are not assigned to', fakeAsync(() => {
    me.set({ profile: profile({ role: 'staff', branch_ids: [B1] }), organization: null });

    const call = record(body({ enrollment_id: MAKATI }));

    expect(statusOf(call.error)).toBe(403);
  }));

  it('lets staff void a payment at their own branch, with no role gate', fakeAsync(() => {
    me.set({ profile: profile({ role: 'staff', branch_ids: [B1], first_name: 'Liza', last_name: 'Gomez' }), organization: null });

    const recorded = record(body());
    const voided = post<Payment>(`/students/s1/payments/${recorded.result!.id}/void`, {
      reason: 'Wrong method',
    });
    tick(LATENCY_MS);

    expect(voided.result?.voided_by_name).toBe('Liza Gomez');
  }));

  describe('across reloads', () => {
    const KEY = 'tono.fakePayments.org1';

    it('keeps each payment in localStorage, voids included', fakeAsync(() => {
      const recorded = record(body());
      post<Payment>(`/students/s1/payments/${recorded.result!.id}/void`, { reason: 'Entered twice' });
      tick(LATENCY_MS);

      const saved = JSON.parse(localStorage.getItem(KEY)!);
      expect(saved.v).toBe(2);
      expect(saved.payments.s1[0].payment.id).toBe(recorded.result!.id);
      expect(saved.payments.s1[0].payment.void_reason).toBe('Entered twice');
      expect(saved.payments.s1[0].branchId).toBe(B1);
    }));

    it("reads a school's payments back after a reload, from the first stored shape too", fakeAsync(() => {
      // Stored by an earlier page load, in version 1, before charges were kept.
      const kept = { ...body(), id: 'kept', currency: 'PHP', voided_at: null } as unknown as Payment;
      localStorage.setItem(
        'tono.fakePayments.org2',
        JSON.stringify({ v: 1, sequence: 1, students: { s1: [{ payment: kept, branchId: B1, seq: 1 }] } }),
      );
      me.set({ profile: profile({ organization_id: 'org2' }), organization: null });

      expect(list().data.map((p) => p.id)).toEqual(['kept']);
    }));

    it('keeps one school apart from another', fakeAsync(() => {
      record(body());
      me.set({ profile: profile({ organization_id: 'org2' }), organization: null });

      expect(list().meta.total).toBe(0);
    }));

    it('still records when storage refuses the write', fakeAsync(() => {
      spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');

      const recorded = record(body());

      expect(recorded.result).toBeDefined();
      expect(list().data.map((p) => p.id)).toEqual([recorded.result!.id]);
    }));

    it('ignores an entry stored in another shape', fakeAsync(() => {
      localStorage.setItem('tono.fakePayments.org3', JSON.stringify({ v: 0, payments: [] }));
      me.set({ profile: profile({ organization_id: 'org3' }), organization: null });

      expect(list().meta.total).toBe(0);
    }));
  });

  describe('GET /payments/summary', () => {
    /** What the real `GET /branches` would answer, deliberately not in name order. */
    const BRANCHES = [
      { id: B2, branch_name: 'Makati' },
      { id: B1, branch_name: 'Main Campus' },
    ];

    /** A summary, answering the real `GET /branches` the fake asks for. */
    function summary(params: Record<string, string>, branches = BRANCHES): PaymentSummary {
      let answer: PaymentSummary | undefined;
      client
        .get<DataEnvelope<PaymentSummary>>('/payments/summary', { params })
        .subscribe((response) => (answer = response.data));
      flushMicrotasks();

      const lookup = http.expectOne((r) => r.url === '/api/v1/branches');
      expect(lookup.request.params.get('limit')).toBe('100');
      lookup.flush({ data: branches, meta: { page: 1, limit: 100, total: branches.length } });
      tick(LATENCY_MS);
      return answer!;
    }

    /** A summary the fake refuses before it asks for anything. */
    function refused(params: Record<string, string>): unknown {
      let error: unknown;
      client.get('/payments/summary', { params }).subscribe({ error: (e) => (error = e) });
      flushMicrotasks();
      tick(LATENCY_MS);
      return error;
    }

    const amounts = (answer: PaymentSummary) =>
      answer.months.map((m) => [m.month, m.total, m.by_branch.map((c) => c.amount)]);

    it('adds up exactly by month and branch, every month and branch present', fakeAsync(() => {
      record(body({ amount: '0.10', paid_on: '2026-01-05' }));
      record(body({ amount: '0.20', paid_on: '2026-01-20' }));
      record(body({ amount: '1500.5', paid_on: '2026-02-01', enrollment_id: MAKATI }));
      record(body({ amount: '100', paid_on: '2026-03-31' }));

      const answer = summary({ from: '2025-12', to: '2026-03' });

      expect(answer.currency).toBe('PHP');
      expect(answer.branches).toEqual([
        { branch_id: B1, branch_name: 'Main Campus', total: '100.30' },
        { branch_id: B2, branch_name: 'Makati', total: '1500.50' },
      ]);
      expect(amounts(answer)).toEqual([
        ['2025-12', '0.00', ['0.00', '0.00']],
        ['2026-01', '0.30', ['0.30', '0.00']],
        ['2026-02', '1500.50', ['0.00', '1500.50']],
        ['2026-03', '100.00', ['100.00', '0.00']],
      ]);
      expect(answer.total).toBe('1600.80');
    }));

    it('leaves out a voided payment and anything outside the range', fakeAsync(() => {
      const voided = record(body({ amount: '999', paid_on: '2026-02-10' }));
      post<Payment>(`/students/s1/payments/${voided.result!.id}/void`, { reason: 'Entered twice' });
      tick(LATENCY_MS);
      record(body({ amount: '50', paid_on: '2026-02-11' }));
      record(body({ amount: '70', paid_on: '2025-11-30' }));

      const answer = summary({ from: '2026-01', to: '2026-02' });

      expect(answer.total).toBe('50.00');
    }));

    it('narrows to one branch, or to none for a branch nobody can see', fakeAsync(() => {
      record(body({ amount: '10', paid_on: '2026-01-05', enrollment_id: MAKATI }));

      const one = summary({ from: '2026-01', to: '2026-01', branch_id: B2 });
      expect(one.branches.map((b) => b.branch_name)).toEqual(['Makati']);
      expect(one.months[0].by_branch).toEqual([{ branch_id: B2, amount: '10.00' }]);

      const none = summary({
        from: '2026-01',
        to: '2026-01',
        branch_id: '99999999-9999-4999-8999-999999999999',
      });
      expect(none.branches).toEqual([]);
      expect(none.total).toBe('0.00');
      expect(none.months).toEqual([{ month: '2026-01', total: '0.00', by_branch: [] }]);
    }));

    it('shows staff their own branches only', fakeAsync(() => {
      me.set({ profile: profile({ role: 'staff', branch_ids: [B1] }), organization: null });
      record(body({ amount: '10', paid_on: '2026-01-05' }));

      const answer = summary({ from: '2026-01', to: '2026-01' });

      expect(answer.branches.map((b) => b.branch_id)).toEqual([B1]);
      expect(answer.total).toBe('10.00');
    }));

    it('writes amounts in the currency’s own decimals, none for yen', fakeAsync(() => {
      organization.set({ timezone: 'Asia/Tokyo', currency: 'JPY', locale: 'ja-JP' });
      record(body({ amount: '1500', paid_on: '2026-01-05' }));

      const answer = summary({ from: '2026-01', to: '2026-02' });

      expect(answer.total).toBe('1500');
      expect(answer.months[1].total).toBe('0');
    }));

    it('refuses a backwards or too long range at query.to', fakeAsync(() => {
      expect(issuePaths(refused({ from: '2026-03', to: '2026-01' }))).toEqual(['query.to']);
      expect(issuePaths(refused({ from: '2023-01', to: '2026-01' }))).toEqual(['query.to']);
    }));

    it('refuses a month that is not one, and parameters it does not know', fakeAsync(() => {
      expect(issuePaths(refused({ from: '2026-13', to: '2026-12' }))).toEqual(['query.from']);
      expect(issuePaths(refused({ from: '2026-01', to: '2026-02', page: '1' }))).toEqual(['query']);
      expect(issuePaths(refused({ to: '2026-02' }))).toEqual(['query.from']);
    }));

    it('answers 403 to staff with no branch assignments', fakeAsync(() => {
      me.set({ profile: profile({ role: 'staff', branch_ids: [] }), organization: null });

      expect(statusOf(refused({ from: '2026-01', to: '2026-02' }))).toBe(403);
    }));
  });
});
