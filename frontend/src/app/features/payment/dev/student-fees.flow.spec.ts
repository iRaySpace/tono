import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { SessionStore } from '../../../core/auth/session.store';
import { apiInterceptor } from '../../../core/http/api.interceptor';
import { Me, Profile } from '../../../core/me/me.types';
import { SUPABASE } from '../../../core/supabase/supabase.client';
import { BranchService } from '../../branch/services/branch.service';
import { StudentService } from '../../student/services/student.service';
import { StudentDetailPage } from '../../student/student-detail/student-detail.page';
import { StudentDetail } from '../../student/student.types';
import { fakePaymentsApi, resetFakePayments } from './fake-payment-api.interceptor';

/**
 * `/students/:id` end to end against the fake: the real page with its real
 * Balance, Fees and Payments sections, through the real `apiInterceptor`.
 * A charge made in the Fees form shows up in the Balance; a payment made in the
 * Payments form takes it down. Goes with the rest of `dev/` when the backend
 * ships.
 */
describe('student-fees, end to end against the fake', () => {

  const LATENCY_MS = 250;
  const B1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const AT_MAIN = '11111111-1111-4111-8111-111111111111';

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
    branches: [
      {
        id: AT_MAIN,
        organization_id: 'org1',
        student_id: 's1',
        branch_id: B1,
        branch_name: 'Main Campus',
        status: 'active',
        enrolled_at: '2026-01-05',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ],
    guardians: [],
  };

  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [StudentDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiInterceptor, fakePaymentsApi])),
        provideHttpClientTesting(),
        StudentService,
        BranchService,
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 's1' } } } },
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
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetFakePayments();
  });

  /**
   * Answers what reaches the real API, the page's own reads and the fake's
   * lookups alike, and lets the fake's latency pass, over a few rounds: each
   * answer can set off the next request.
   */
  function settle(fixture: ComponentFixture<unknown>) {
    for (let round = 0; round < 4; round += 1) {
      flushMicrotasks();
      for (const request of http.match((r) => r.url === '/api/v1/students/s1')) request.flush({ data: ana });
      for (const request of http.match((r) => r.url === '/api/v1/branches')) {
        request.flush({ data: [], meta: { page: 1, limit: 100, total: 0 } });
      }
      tick(LATENCY_MS);
      fixture.detectChanges();
    }
  }

  const root = (fixture: ComponentFixture<unknown>) => fixture.nativeElement as HTMLElement;
  const textOf = (fixture: ComponentFixture<unknown>, selector: string) =>
    (root(fixture).querySelector(selector)?.textContent ?? '').replace(/\s+/g, ' ');

  function button(fixture: ComponentFixture<unknown>, within: string, label: string): HTMLButtonElement {
    const found = Array.from(root(fixture).querySelectorAll(`${within} button`) as NodeListOf<HTMLButtonElement>).find(
      (candidate) => candidate.textContent?.trim() === label,
    );
    if (!found) throw new Error(`No "${label}" button in ${within}`);
    return found;
  }

  function type(fixture: ComponentFixture<unknown>, selector: string, value: string) {
    const field = root(fixture).querySelector(selector) as HTMLInputElement | HTMLSelectElement;
    field.value = value;
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input'));
    fixture.detectChanges();
  }

  it('charges a package from the price list, then a payment takes the balance down', fakeAsync(() => {
    // An admin priced the package on the price list first.
    let itemId = '';
    TestBed.inject(HttpClient)
      .post<{ data: { id: string } }>('/price-items', {
        kind: 'package', name: '8-lesson piano package', price: '4500', lessons: 8,
      })
      .subscribe((response) => (itemId = response.data.id));
    flushMicrotasks();
    tick(LATENCY_MS);

    const fixture = TestBed.createComponent(StudentDetailPage);
    fixture.detectChanges();
    settle(fixture);
    expect(textOf(fixture, 'app-student-balance')).toContain('Paid up');
    expect(textOf(fixture, 'app-student-fees')).toContain('Nothing charged to Ana Reyes yet.');

    // Fees: Add charge, pick the package, keep its price.
    button(fixture, 'app-student-fees section', 'Add charge').click();
    fixture.detectChanges();
    settle(fixture);
    type(fixture, '#charge-item', itemId);
    expect((root(fixture).querySelector('#charge-amount') as HTMLInputElement).value).toBe('4500.00');
    (root(fixture).querySelector('app-add-charge-modal form button[type="submit"]') as HTMLButtonElement).click();
    settle(fixture);

    expect(textOf(fixture, 'app-student-fees')).toContain('Charged ₱4,500.00 for 8-lesson piano package at Main Campus.');
    expect(textOf(fixture, 'app-student-fees')).toContain('8 of 8 left');
    expect(textOf(fixture, 'app-student-balance')).toContain('Owes ₱4,500.00');

    // Payments: record ₱4,000 in cash; the Balance follows without a reload.
    button(fixture, 'app-student-payments section', 'Record payment').click();
    fixture.detectChanges();
    type(fixture, '#payment-amount', '4000');
    button(fixture, 'app-record-payment-modal', 'Cash').click();
    fixture.detectChanges();
    (root(fixture).querySelector('app-record-payment-modal form button[type="submit"]') as HTMLButtonElement).click();
    settle(fixture);

    expect(textOf(fixture, 'app-student-balance')).toContain('Owes ₱500.00');
    expect(textOf(fixture, 'app-student-balance')).toContain('₱4,000.00');
  }));
});
