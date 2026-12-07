import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionStore } from '../../../core/auth/session.store';
import { apiInterceptor } from '../../../core/http/api.interceptor';
import { DataEnvelope } from '../../../core/http/api.types';
import { Me, Profile } from '../../../core/me/me.types';
import { SUPABASE } from '../../../core/supabase/supabase.client';
import { NOW } from '../../../core/time/school-day';
import { StudentDetail } from '../../student/student.types';
import { Payment } from '../payment.types';
import { CollectedChartComponent } from '../payments/components/collected-chart/collected-chart.component';
import { PaymentsPage } from '../payments/payments.page';
import { PaymentService } from '../services/payment.service';
import { fakePaymentsApi, resetFakePayments } from './fake-payment-api.interceptor';

/** The chart draws what the table states; the numbers are checked in the table. */
@Component({ selector: 'app-collected-chart', template: '' })
class StubChart {
  readonly summary = input<unknown>();
  readonly current = input('');
  readonly locale = input('');
  readonly label = input('');
}

/**
 * `/payments` end to end against the fake: the real page, `PaymentService` and
 * `apiInterceptor`, adding up payments recorded through the same chain a
 * student's page uses. Goes with the rest of `dev/` when the backend ships.
 */
describe('payment-summary, end to end against the fake', () => {

  const LATENCY_MS = 250;
  /** Mid-April 2026 at the school: the last 12 months are May 2025 to April 2026. */
  const INSTANT = new Date('2026-04-15T03:00:00Z');

  const B1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const B2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const AT_MAIN = '11111111-1111-4111-8111-111111111111';
  const AT_MAKATI = '22222222-2222-4222-8222-222222222222';

  const BRANCHES = [
    { id: B2, branch_name: 'Makati' },
    { id: B1, branch_name: 'Main Campus' },
  ];

  const profile: Profile = {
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
  };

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

  let http: HttpTestingController;
  let client: HttpClient;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PaymentsPage],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiInterceptor, fakePaymentsApi])),
        provideHttpClientTesting(),
        PaymentService,
        {
          provide: SUPABASE,
          useValue: { auth: { getSession: () => Promise.resolve({ data: { session: null } }) } },
        },
        {
          provide: SessionStore,
          useValue: {
            me: signal<Me | null>({ profile, organization: null }),
            organization: signal({ timezone: 'Asia/Manila', currency: 'PHP', locale: 'en-PH' }),
            isAdmin: signal(true),
          },
        },
        { provide: NOW, useValue: () => INSTANT },
      ],
    });
    TestBed.overrideComponent(PaymentsPage, {
      remove: { imports: [CollectedChartComponent] },
      add: { imports: [StubChart] },
    });

    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
  });

  afterEach(() => {
    http.verify();
    resetFakePayments();
  });

  /** As the student page records: through the chain, the fake asking for the real student. */
  function record(enrollmentId: string, amount: string, paidOn: string): Payment {
    let payment: Payment | undefined;
    client
      .post<DataEnvelope<Payment>>('/students/s1/payments', {
        enrollment_id: enrollmentId,
        amount,
        paid_on: paidOn,
        method: 'cash',
      })
      .subscribe((response) => (payment = response.data));
    flushMicrotasks();
    http.expectOne('/api/v1/students/s1').flush({ data: ana });
    tick(LATENCY_MS);
    return payment!;
  }

  /** The fake asks the real API for the branches; answer it, then render. */
  function answerBranches(fixture: ComponentFixture<PaymentsPage>) {
    flushMicrotasks();
    http
      .expectOne((request) => request.url === '/api/v1/branches')
      .flush({ data: BRANCHES, meta: { page: 1, limit: 100, total: BRANCHES.length } });
    tick(LATENCY_MS);
    fixture.detectChanges();
  }

  function open(): ComponentFixture<PaymentsPage> {
    const fixture = TestBed.createComponent(PaymentsPage);
    fixture.detectChanges();
    answerBranches(fixture);
    return fixture;
  }

  /** A table row's cells by its month label, e.g. "February 2026". */
  function row(fixture: ComponentFixture<PaymentsPage>, label: string): string[] {
    const rows = Array.from(fixture.nativeElement.querySelectorAll('tbody tr')) as HTMLTableRowElement[];
    const found = rows.find((candidate) => candidate.querySelector('th')?.textContent?.trim() === label);
    return Array.from(found!.querySelectorAll('td')).map((cell) => cell.textContent!.trim());
  }

  const footer = (fixture: ComponentFixture<PaymentsPage>) =>
    Array.from(fixture.nativeElement.querySelectorAll('tfoot td') as NodeListOf<HTMLElement>).map(
      (cell) => cell.textContent!.trim(),
    );

  it('shows a recorded payment in its month and branch, and drops it once voided', fakeAsync(() => {
    const tuition = record(AT_MAIN, '1500', '2026-02-10');
    record(AT_MAKATI, '300.5', '2026-03-05');

    let fixture = open();

    // Columns: Main Campus, Makati, Total.
    expect(row(fixture, 'February 2026')).toEqual(['₱1,500.00', '₱0.00', '₱1,500.00']);
    expect(row(fixture, 'March 2026')).toEqual(['₱0.00', '₱300.50', '₱300.50']);
    expect(row(fixture, 'April 2026 (to date)')).toEqual(['₱0.00', '₱0.00', '₱0.00']);
    expect(footer(fixture)).toEqual(['₱1,500.00', '₱300.50', '₱1,800.50']);

    client
      .post(`/students/s1/payments/${tuition.id}/void`, { reason: 'Entered twice' })
      .subscribe();
    flushMicrotasks();
    tick(LATENCY_MS);

    fixture.destroy();
    fixture = open();

    expect(row(fixture, 'February 2026')).toEqual(['₱0.00', '₱0.00', '₱0.00']);
    expect(footer(fixture)).toEqual(['₱0.00', '₱300.50', '₱300.50']);
  }));

  it('narrows to the branch chosen, and keeps offering both', fakeAsync(() => {
    record(AT_MAIN, '1500', '2026-02-10');
    record(AT_MAKATI, '300.5', '2026-03-05');
    const fixture = open();

    const select = fixture.nativeElement.querySelector('#summary-branch') as HTMLSelectElement;
    select.value = B2;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    answerBranches(fixture);

    expect(Array.from(fixture.nativeElement.querySelectorAll('thead th')).map((th) => (th as HTMLElement).textContent!.trim()))
      .toEqual(['Month', 'Makati']);
    expect(footer(fixture)).toEqual(['₱300.50']);
    expect(Array.from(select.options).map((option) => option.textContent!.trim())).toEqual([
      'All branches',
      'Main Campus',
      'Makati',
    ]);
  }));
});
