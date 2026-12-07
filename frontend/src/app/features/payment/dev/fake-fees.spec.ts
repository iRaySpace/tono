import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { WritableSignal, signal } from '@angular/core';
import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { SessionStore } from '../../../core/auth/session.store';
import { apiInterceptor } from '../../../core/http/api.interceptor';
import { ApiError, DataEnvelope, ListEnvelope, toIssues } from '../../../core/http/api.types';
import { Me, Profile } from '../../../core/me/me.types';
import { SUPABASE } from '../../../core/supabase/supabase.client';
import { fakeAttendanceApi, resetFakeAttendance } from '../../attendance/dev/fake-attendance-api.interceptor';
import { StudentDetail } from '../../student/student.types';
import { BalanceRow, Charge, PriceItem, StudentBalance } from '../fee.types';
import { fakePaymentsApi, resetFakePayments } from './fake-payment-api.interceptor';
import { lessonsUsed } from './fake-fees';

/**
 * The fees half of the payments fake, wired as `app.config.ts` wires it,
 * behind `apiInterceptor` and beside the attendance fake whose marks it counts.
 */
describe('fakePaymentsApi: the price list, charges and balance', () => {

  const LATENCY_MS = 250;
  const B1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const B2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const AT_MAIN = '11111111-1111-4111-8111-111111111111';
  const AT_MAKATI = '22222222-2222-4222-8222-222222222222';

  let client: HttpClient;
  let http: HttpTestingController;
  let me: WritableSignal<Me | null>;

  const profile = (overrides: Partial<Profile> = {}): Profile => ({
    id: 'u1',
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

  const enrollment = (id: string, branchId: string, branchName: string) => ({
    id,
    organization_id: 'org1',
    student_id: 's1',
    branch_id: branchId,
    branch_name: branchName,
    status: 'active' as const,
    enrolled_at: '2026-01-05',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const ana: StudentDetail = {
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
    branches: [enrollment(AT_MAIN, B1, 'Main Campus'), enrollment(AT_MAKATI, B2, 'Makati')],
    guardians: [],
  };

  type Call<T> = { result?: T; error?: unknown };

  function send<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, body?: unknown, params?: Record<string, string>) {
    const call: Call<T> = {};
    client
      .request<DataEnvelope<T>>(method, url, { body, params })
      .subscribe({ next: (response) => (call.result = response.data), error: (e) => (call.error = e) });
    flushMicrotasks();
    return call;
  }

  /** A route that answers alone. */
  function quick<T>(method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown, params?: Record<string, string>) {
    const call = send<T>(method, url, body, params);
    tick(LATENCY_MS);
    return call;
  }

  /** A route the fake answers only after asking the real API for the student. */
  function withStudent<T>(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) {
    const call = send<T>(method, url, body);
    http.expectOne('/api/v1/students/s1').flush({ data: ana });
    tick(LATENCY_MS);
    return call;
  }

  function addItem(overrides: Record<string, unknown> = {}): PriceItem {
    return quick<PriceItem>('POST', '/price-items', {
      kind: 'package',
      name: '8-lesson piano package',
      price: '4500',
      lessons: 8,
      valid_for: 2,
      valid_unit: 'months',
      ...overrides,
    }).result!;
  }

  const chargeBody = (item: PriceItem, overrides: Record<string, unknown>) => ({
    enrollment_id: AT_MAIN,
    price_item_id: item.id,
    amount: item.price,
    charged_on: '2026-10-01',
    ...(item.kind === 'package' ? { lessons: item.lessons, expires_on: null } : {}),
    ...overrides,
  });

  function charge(item: PriceItem, overrides: Record<string, unknown> = {}): Call<Charge> {
    return withStudent<Charge>('POST', '/students/s1/charges', chargeBody(item, overrides));
  }

  /** A charge refused before the fake asks for the student. */
  function refusedCharge(item: PriceItem, overrides: Record<string, unknown>): unknown {
    return quick('POST', '/students/s1/charges', chargeBody(item, overrides)).error;
  }

  function present(date: string, status = 'present') {
    withStudent('PUT', `/branches/${B1}/attendance/${date}/students/s1`, { status });
  }

  function charges(): Charge[] {
    let page: ListEnvelope<Charge> | undefined;
    client
      .get<ListEnvelope<Charge>>('/students/s1/charges', { params: { page: 1, limit: 10 } })
      .subscribe((response) => (page = response));
    flushMicrotasks();
    tick(LATENCY_MS);
    return page!.data;
  }

  const balance = () => withStudent<StudentBalance>('GET', '/students/s1/balance').result!;

  function statusOf(error: unknown): number {
    expect(error).toEqual(jasmine.any(ApiError));
    return (error as ApiError).status;
  }

  const issuePaths = (error: unknown) => {
    expect(error).toEqual(jasmine.any(ApiError));
    return toIssues((error as ApiError).details).map((issue) => issue.path);
  };

  beforeEach(() => {
    me = signal<Me | null>({ profile: profile(), organization: null });

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiInterceptor, fakeAttendanceApi, fakePaymentsApi])),
        provideHttpClientTesting(),
        {
          provide: SUPABASE,
          useValue: { auth: { getSession: () => Promise.resolve({ data: { session: null } }) } },
        },
        {
          provide: SessionStore,
          useValue: { me, organization: signal({ timezone: 'Asia/Manila', currency: 'PHP', locale: 'en-PH' }) },
        },
      ],
    });

    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetFakePayments();
    resetFakeAttendance();
  });

  describe('the price list', () => {
    it('keeps packages before fees, each by name, with how often each was charged', fakeAsync(() => {
      addItem({ kind: 'fee', name: 'Registration fee', price: '1500', lessons: undefined, valid_for: undefined, valid_unit: undefined });
      const piano = addItem();
      charge(piano);

      const list = quick<PriceItem[]>('GET', '/price-items', undefined, { page: '1', limit: '100' }).result!;

      expect(list.map((item) => item.name)).toEqual(['8-lesson piano package', 'Registration fee']);
      expect(list[0].price).toBe('4500.00');
      expect(list[0].charge_count).toBe(1);
      expect(list[1].lessons).toBeNull();
    }));

    it('lets only admins write it, whatever they send', fakeAsync(() => {
      me.set({ profile: profile({ role: 'staff', branch_ids: [B1] }), organization: null });

      expect(statusOf(quick('POST', '/price-items', { nonsense: true }).error)).toBe(403);
      expect(quick<PriceItem[]>('GET', '/price-items').result).toEqual([]);
    }));

    it('refuses a fee with lessons, and a validity without its unit', fakeAsync(() => {
      const fee = quick('POST', '/price-items', { kind: 'fee', name: 'Recital fee', price: '1500', lessons: 2 });
      expect(issuePaths(fee.error)).toEqual(['body.lessons']);

      const pkg = quick('POST', '/price-items', { kind: 'package', name: 'Trial', price: '500', lessons: 1, valid_for: 2 });
      expect(issuePaths(pkg.error)).toEqual(['body.valid_unit']);
    }));

    it('refuses a name another unarchived item has, ignoring case', fakeAsync(() => {
      addItem();

      expect(statusOf(quick('POST', '/price-items', { kind: 'fee', name: '8-LESSON piano package', price: '1' }).error)).toBe(409);
    }));

    it('locks the kind once charged, and keeps what was charged when the price moves', fakeAsync(() => {
      const piano = addItem();
      charge(piano);

      const kindChange = quick('PATCH', `/price-items/${piano.id}`, { kind: 'fee', name: piano.name, price: '4500' });
      expect(statusOf(kindChange.error)).toBe(409);

      const repriced = quick<PriceItem>('PATCH', `/price-items/${piano.id}`, {
        kind: 'package', name: piano.name, price: '5000', lessons: 8,
      }).result!;
      expect(repriced.price).toBe('5000.00');
      expect(repriced.valid_for).toBeNull();
      expect(charges()[0].amount).toBe('4500.00');
    }));

    it('hides an archived item unless asked, refuses to charge it, and restores it', fakeAsync(() => {
      const piano = addItem();
      quick('POST', `/price-items/${piano.id}/archive`, {});

      expect(quick<PriceItem[]>('GET', '/price-items').result).toEqual([]);
      expect(quick<PriceItem[]>('GET', '/price-items', undefined, { include_archived: 'true' }).result!.length).toBe(1);
      expect(statusOf(charge(piano).error)).toBe(409);

      const restored = quick<PriceItem>('POST', `/price-items/${piano.id}/restore`, {}).result!;
      expect(restored.archived_at).toBeNull();
    }));
  });

  describe('charges', () => {
    it("copies the item's name and kind, and keeps the amount agreed at the desk", fakeAsync(() => {
      const piano = addItem();

      const made = charge(piano, { amount: '4000', expires_on: '2026-12-01', note: '  sibling discount ' }).result!;

      expect(made.name).toBe('8-lesson piano package');
      expect(made.kind).toBe('package');
      expect(made.amount).toBe('4000.00');
      expect(made.expires_on).toBe('2026-12-01');
      expect(made.note).toBe('sibling discount');
      expect(made.charged_by_name).toBe('Rosa Lim');
      expect(made.lessons_left).toBe(8);
    }));

    it('asks a package for its expiry, even when it is never, and a fee for none', fakeAsync(() => {
      const piano = addItem();
      const fee = addItem({ kind: 'fee', name: 'Recital fee', price: '1500', lessons: undefined, valid_for: undefined, valid_unit: undefined });

      expect(issuePaths(refusedCharge(piano, { expires_on: undefined }))).toEqual(['body.expires_on']);
      expect(issuePaths(refusedCharge(fee, { lessons: 2 }))).toEqual(['body.lessons']);
      expect(issuePaths(refusedCharge(piano, { currency: 'USD' }))).toEqual(['body']);
    }));

    it('voids once, and refuses a second time', fakeAsync(() => {
      const made = charge(addItem()).result!;
      const url = `/students/s1/charges/${made.id}/void`;

      expect(quick<Charge>('POST', url, { reason: 'Charged twice' }).result!.void_reason).toBe('Charged twice');
      expect(statusOf(quick('POST', url, { reason: 'Again' }).error)).toBe(409);
    }));
  });

  describe('lessons and the balance', () => {
    it('counts present marks only, against the oldest package first', fakeAsync(() => {
      const piano = addItem({ lessons: 2 });
      const first = charge(piano, { lessons: 2, charged_on: '2026-10-01' }).result!;
      const second = charge(piano, { lessons: 2, charged_on: '2026-10-02' }).result!;
      present('2026-10-05');
      present('2026-10-06', 'absent');
      present('2026-10-07');
      present('2026-10-08');

      const byId = new Map(charges().map((c) => [c.id, c]));
      expect(byId.get(first.id)!.lessons_left).toBe(0);
      expect(byId.get(second.id)!.lessons_left).toBe(1);
    }));

    it("moves a voided package's marks on to the next one", fakeAsync(() => {
      const piano = addItem({ lessons: 2 });
      const first = charge(piano, { lessons: 2, charged_on: '2026-10-01' }).result!;
      const second = charge(piano, { lessons: 2, charged_on: '2026-10-02' }).result!;
      present('2026-10-05');

      quick('POST', `/students/s1/charges/${first.id}/void`, { reason: 'Wrong package' });

      expect(charges().find((c) => c.id === second.id)!.lessons_used).toBe(1);
    }));

    it('works out charged minus paid per enrollment, credit included, with every enrollment listed', fakeAsync(() => {
      const fee = addItem({ kind: 'fee', name: 'Recital fee', price: '1500', lessons: undefined, valid_for: undefined, valid_unit: undefined });
      charge(fee);
      withStudent('POST', '/students/s1/payments', { enrollment_id: AT_MAIN, amount: '2000', paid_on: '2026-10-02', method: 'cash' });

      const result = balance();

      expect(result.owes).toBe('-500.00');
      expect(result.enrollments).toEqual([
        { enrollment_id: AT_MAIN, charged: '1500.00', paid: '2000.00', owes: '-500.00', lessons_left: 0, next_expiry: null },
        { enrollment_id: AT_MAKATI, charged: '0.00', paid: '0.00', owes: '0.00', lessons_left: 0, next_expiry: null },
      ]);
    }));

    it('leaves an expired package out of lessons left, and names the next expiry of the live ones', fakeAsync(() => {
      const piano = addItem();
      charge(piano, { charged_on: '2026-01-05', expires_on: '2026-02-05' });
      charge(piano, { charged_on: '2026-10-01', expires_on: '2099-01-31' });

      const main = balance().enrollments[0];
      expect(main.lessons_left).toBe(8);
      expect(main.next_expiry).toBe('2099-01-31');
      expect(charges().find((c) => c.charged_on === '2026-01-05')!.expired).toBe(true);
    }));

    it("shows staff only their own branches' share", fakeAsync(() => {
      me.set({ profile: profile({ role: 'staff', branch_ids: [B2] }), organization: null });

      expect(balance().enrollments.map((row) => row.enrollment_id)).toEqual([AT_MAKATI]);
    }));
  });

  describe('GET /balances', () => {
    /** Ben owes nothing, and his last name sorts before Ana's. */
    const ben: StudentDetail = {
      ...ana,
      id: 's2',
      first_name: 'Ben',
      last_name: 'Abad',
      branches: [{ ...ana.branches[1], student_id: 's2' }],
    };

    /** A list, answering the real `GET /students` and the page's `GET /students/:id`. */
    function balances(params: Record<string, string>, everyone = [ana, ben]): ListEnvelope<BalanceRow> {
      let page: ListEnvelope<BalanceRow> | undefined;
      client.get<ListEnvelope<BalanceRow>>('/balances', { params }).subscribe((response) => (page = response));
      flushMicrotasks();

      const list = http.expectOne((r) => r.url === '/api/v1/students');
      list.flush({ data: everyone, meta: { page: 1, limit: 100, total: everyone.length } });
      for (const request of http.match((r) => /^\/api\/v1\/students\/[^/]+$/.test(r.url))) {
        request.flush({ data: everyone.find((s) => request.request.url.endsWith(`/${s.id}`)) });
      }
      tick(LATENCY_MS);
      return page!;
    }

    beforeEach(fakeAsync(() => {
      const fee = addItem({ kind: 'fee', name: 'Recital fee', price: '1500', lessons: undefined, valid_for: undefined, valid_unit: undefined });
      charge(fee);
      withStudent('POST', '/students/s1/payments', { enrollment_id: AT_MAIN, amount: '500', paid_on: '2026-10-03', method: 'cash' });
    }));

    it('lists who owes, most first, with their branches and last payment', fakeAsync(() => {
      const page = balances({ page: '1', limit: '10', owing: 'true', sort: 'owed' });

      expect(page.meta.total).toBe(1);
      expect(page.data[0]).toEqual(jasmine.objectContaining({
        student_id: 's1',
        owes: '1000.00',
        packages: 0,
        last_payment: { paid_on: '2026-10-03', amount: '500.00' },
      }));
      expect(page.data[0].branches.map((b) => b.branch_name)).toEqual(['Main Campus', 'Makati']);
    }));

    it('lists everyone without `owing`, and by last name when asked', fakeAsync(() => {
      expect(balances({ page: '1', limit: '10' }).data.map((row) => row.owes)).toEqual(['1000.00', '0.00']);
      expect(balances({ page: '1', limit: '10', sort: 'name' }).data.map((row) => row.last_name)).toEqual(['Abad', 'Reyes']);
    }));

    it("leaves out what staff cannot see, money and branches alike", fakeAsync(() => {
      me.set({ profile: profile({ role: 'staff', branch_ids: [B2] }), organization: null });

      const page = balances({ page: '1', limit: '10' });

      expect(page.data.find((row) => row.student_id === 's1')!.owes).toBe('0.00');
      expect(page.data.find((row) => row.student_id === 's1')!.branches.map((b) => b.branch_name)).toEqual(['Makati']);
    }));

    it('refuses a sort it does not know, and an empty search', fakeAsync(() => {
      let error: unknown;
      client.get('/balances', { params: { sort: 'size', q: ' ' } }).subscribe({ error: (e) => (error = e) });
      flushMicrotasks();
      tick(LATENCY_MS);

      expect(issuePaths(error)).toEqual(['query.q', 'query.sort']);
    }));
  });

  describe('lessonsUsed', () => {
    const pkg = (id: string, chargedOn: string, lessons: number, overrides: Partial<Charge> = {}) =>
      ({ id, kind: 'package', charged_on: chargedOn, created_at: chargedOn, lessons, expires_on: null, voided_at: null, ...overrides }) as Charge;

    it('ignores a mark from before a package was bought, and one after it expired', () => {
      const used = lessonsUsed(
        [pkg('a', '2026-10-05', 8, { expires_on: '2026-10-20' })],
        ['2026-10-01', '2026-10-10', '2026-10-25'],
      );

      expect(used.get('a')).toBe(1);
    });

    it('fills the oldest package before the next, and skips a voided one', () => {
      const used = lessonsUsed(
        [pkg('b', '2026-10-02', 1), pkg('a', '2026-10-01', 1), pkg('v', '2026-09-01', 5, { voided_at: '2026-09-02' })],
        ['2026-10-05', '2026-10-06', '2026-10-07'],
      );

      expect(used.get('a')).toBe(1);
      expect(used.get('b')).toBe(1);
      expect(used.get('v')).toBeUndefined();
    });
  });
});
