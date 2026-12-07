import { HttpClient, HttpInterceptorFn, HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { WritableSignal, signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { SessionStore } from '../../../core/auth/session.store';
import { apiInterceptor } from '../../../core/http/api.interceptor';
import { Me, Profile } from '../../../core/me/me.types';
import { SUPABASE } from '../../../core/supabase/supabase.client';
import { todayIn } from '../../../core/time/school-day';
import { EnrollmentWithBranch, StudentDetail } from '../../student/student.types';
import { StudentPaymentsComponent } from '../student-payments/student-payments.component';
import { fakePaymentsApi, resetFakePayments } from './fake-payment-api.interceptor';

/**
 * Success criteria 3–5 of `.spec/payment-entry.md`, as far as a test can take
 * them: the real section, both modals and the real `PaymentService`, through
 * the real `apiInterceptor` to the fake, in a real browser, driven through the
 * DOM the way a person would drive it.
 *
 * `wire` sits where the network would, after `apiInterceptor` and before the
 * fake, so it records exactly what will leave the browser once the fake is
 * gone. While the fake answers in-page, a network panel never sees these
 * requests at all; this is the check that can be made now.
 *
 * It goes with the rest of `dev/` when the backend ships. Re-run criteria 3–5
 * by hand against the real API then.
 */
describe('payment-entry, end to end against the fake', () => {

  const LATENCY_MS = 250;
  const TIMEZONE = 'Asia/Manila';

  const ANA_MAIN = '11111111-1111-4111-8111-111111111111';
  const BEN_MAIN = '22222222-2222-4222-8222-222222222222';
  const BEN_MAKATI = '33333333-3333-4333-8333-333333333333';

  let http: HttpTestingController;
  let me: WritableSignal<Me | null>;
  let wire: HttpRequest<unknown>[];

  const tapWire: HttpInterceptorFn = (request, next) => {
    wire.push(request);
    return next(request);
  };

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

  const enrollment = (
    id: string,
    studentId: string,
    branchId: string,
    branchName: string,
  ): EnrollmentWithBranch => ({
    id,
    organization_id: 'org1',
    student_id: studentId,
    branch_id: branchId,
    branch_name: branchName,
    status: 'active',
    enrolled_at: '2026-01-05',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const student = (id: string, firstName: string, branches: EnrollmentWithBranch[]): StudentDetail => ({
    id,
    organization_id: 'org1',
    first_name: firstName,
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    branches,
    guardians: [],
  });

  const ana = student('s1', 'Ana', [enrollment(ANA_MAIN, 's1', 'b1', 'Main Campus')]);
  const ben = student('s2', 'Ben', [
    enrollment(BEN_MAIN, 's2', 'b1', 'Main Campus'),
    enrollment(BEN_MAKATI, 's2', 'b2', 'Makati'),
  ]);

  beforeEach(() => {
    wire = [];
    me = signal<Me | null>({ profile: profile(), organization: null });

    TestBed.configureTestingModule({
      imports: [StudentPaymentsComponent],
      providers: [
        // The order `app.config.ts` uses, with the tap where the network is.
        provideHttpClient(withInterceptors([apiInterceptor, tapWire, fakePaymentsApi])),
        provideHttpClientTesting(),
        {
          provide: SUPABASE,
          useValue: { auth: { getSession: () => Promise.resolve({ data: { session: null } }) } },
        },
        {
          provide: SessionStore,
          useValue: {
            me,
            organization: signal({ timezone: TIMEZONE, currency: 'PHP', locale: 'en-PH' }),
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

  // ── Driving the page ────────────────────────────────────────────────────

  /** The student page, once `GET /students/:id` has answered. */
  function mount(detail: StudentDetail): ComponentFixture<StudentPaymentsComponent> {
    const fixture = TestBed.createComponent(StudentPaymentsComponent);
    fixture.componentRef.setInput('studentId', detail.id);
    fixture.componentRef.setInput('studentName', `${detail.first_name} ${detail.last_name}`);
    fixture.componentRef.setInput('enrollments', detail.branches);
    fixture.detectChanges();
    settle(fixture);
    return fixture;
  }

  /** `apiInterceptor` awaits the session, the fake answers after its latency; then render. */
  function settle(fixture: ComponentFixture<unknown>) {
    flushMicrotasks();
    tick(LATENCY_MS);
    fixture.detectChanges();
  }

  /** The fake records only after asking the real API for the student. */
  function answerStudentLookup(fixture: ComponentFixture<unknown>, detail: StudentDetail) {
    flushMicrotasks();
    http.expectOne(`/api/v1/students/${detail.id}`).flush({ data: detail });
    tick(LATENCY_MS);
    fixture.detectChanges();
    // A record reloads the history; let that land too.
    settle(fixture);
  }

  const root = (fixture: ComponentFixture<unknown>) => fixture.nativeElement as HTMLElement;

  const text = (fixture: ComponentFixture<unknown>) =>
    (root(fixture).textContent ?? '').replace(/\s+/g, ' ');

  function button(fixture: ComponentFixture<unknown>, label: string, within = 'body'): HTMLButtonElement {
    const scope = within === 'body' ? root(fixture) : root(fixture).querySelector(within)!;
    const found = Array.from(scope.querySelectorAll('button')).find(
      (candidate) => candidate.textContent?.trim() === label,
    );
    if (!found) throw new Error(`No "${label}" button`);
    return found;
  }

  function click(fixture: ComponentFixture<unknown>, element: HTMLElement) {
    element.click();
    fixture.detectChanges();
  }

  function type(fixture: ComponentFixture<unknown>, selector: string, value: string) {
    const field = root(fixture).querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function choose(fixture: ComponentFixture<unknown>, selector: string, value: string) {
    const select = root(fixture).querySelector(selector) as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  const saveButton = (fixture: ComponentFixture<unknown>) =>
    root(fixture).querySelector('form button[type="submit"]') as HTMLButtonElement;

  const firstRow = (fixture: ComponentFixture<unknown>) =>
    (root(fixture).querySelector('tbody tr')?.textContent ?? '').replace(/\s+/g, ' ');

  // ── What crossed the wire ───────────────────────────────────────────────

  const posts = () => wire.filter((request) => request.method === 'POST');

  /** The body as it is serialized onto the wire, not the object before it. */
  const sent = (request: HttpRequest<unknown>) =>
    JSON.parse(request.serializeBody() as string) as Record<string, unknown>;

  /** Payments recorded straight through the same chain, to have something to page. */
  function seed(detail: StudentDetail, enrollmentId: string, count: number) {
    const client = TestBed.inject(HttpClient);
    for (let day = 10; day < 10 + count; day += 1) {
      client
        .post(`/students/${detail.id}/payments`, {
          enrollment_id: enrollmentId,
          amount: `${1000 + day}`,
          paid_on: `2026-10-${day}`,
          method: 'cash',
        })
        .subscribe();
      flushMicrotasks();
      http.expectOne(`/api/v1/students/${detail.id}`).flush({ data: detail });
      tick(LATENCY_MS);
    }
    wire = [];
  }

  // ── Criteria ────────────────────────────────────────────────────────────

  it('records for a student with one enrollment, sending exactly the documented keys once', fakeAsync(() => {
    const fixture = mount(ana);
    expect(text(fixture)).toContain('No payments recorded for Ana Reyes yet.');

    click(fixture, button(fixture, 'Record payment', 'section'));
    expect(root(fixture).querySelector('#payment-branch')).toBeNull();
    type(fixture, '#payment-amount', '4500');
    click(fixture, button(fixture, 'Cash'));

    // Pressed twice before anything comes back.
    saveButton(fixture).click();
    saveButton(fixture).click();
    answerStudentLookup(fixture, ana);

    expect(posts().length).toBe(1);
    const [post] = posts();
    expect(post.urlWithParams).toBe('/api/v1/students/s1/payments');
    expect(Object.keys(sent(post)).sort()).toEqual(['amount', 'enrollment_id', 'method', 'paid_on']);
    expect(sent(post)).toEqual({
      enrollment_id: ANA_MAIN,
      amount: '4500',
      paid_on: todayIn(TIMEZONE),
      method: 'cash',
    });

    // Closed, reloaded at page one, and said so.
    expect(root(fixture).querySelector('#payment-amount')).toBeNull();
    expect(wire.at(-1)?.urlWithParams).toBe('/api/v1/students/s1/payments?page=1&limit=10');
    expect(text(fixture)).toContain('Payment recorded: ₱4,500.00, cash, at Main Campus.');
    expect(firstRow(fixture)).toContain('₱4,500.00');
    expect(firstRow(fixture)).toContain('Main Campus');
    expect(firstRow(fixture)).toContain('Rosa Lim');
  }));

  it('records for a student with two enrollments only once a branch is chosen', fakeAsync(() => {
    const fixture = mount(ben);

    click(fixture, button(fixture, 'Record payment', 'section'));
    type(fixture, '#payment-amount', '1500.5');
    click(fixture, button(fixture, 'E-wallet'));
    type(fixture, '#payment-reference', '  GC-778812 ');
    type(fixture, '#payment-note', 'Recital fee');

    click(fixture, saveButton(fixture));
    expect(posts().length).toBe(0);
    expect(text(fixture)).toContain('Choose the branch this payment is for.');

    choose(fixture, '#payment-branch', BEN_MAKATI);
    click(fixture, saveButton(fixture));
    answerStudentLookup(fixture, ben);

    expect(posts().length).toBe(1);
    expect(sent(posts()[0])).toEqual({
      enrollment_id: BEN_MAKATI,
      amount: '1500.5',
      paid_on: todayIn(TIMEZONE),
      method: 'e_wallet',
      reference: 'GC-778812',
      note: 'Recital fee',
    });
    expect(text(fixture)).toContain('Payment recorded: ₱1,500.50, e-wallet, at Makati.');
    expect(firstRow(fixture)).toContain('Makati');
    expect(firstRow(fixture)).toContain('GC-778812');
  }));

  it('keeps a voided payment listed as void after paging away and back, and after leaving', fakeAsync(() => {
    seed(ana, ANA_MAIN, 11);
    let fixture = mount(ana);
    expect(text(fixture)).toContain('Showing 1–10 of 11');
    expect(firstRow(fixture)).toContain('₱1,020.00');

    click(fixture, root(fixture).querySelector('tbody button') as HTMLButtonElement);
    type(fixture, '#void-reason', 'Entered twice');
    click(fixture, button(fixture, 'Void payment'));
    settle(fixture);

    expect(posts().length).toBe(1);
    expect(posts()[0].urlWithParams).toMatch(/^\/api\/v1\/students\/s1\/payments\/[^/]+\/void$/);
    expect(sent(posts()[0])).toEqual({ reason: 'Entered twice' });

    const voidedHere = () => {
      expect(firstRow(fixture)).toContain('Void');
      expect(root(fixture).querySelector('tbody td.line-through')?.textContent).toContain('₱1,020.00');
      expect(text(fixture)).toContain('by Rosa Lim: Entered twice');
    };
    voidedHere();

    click(fixture, button(fixture, 'Next'));
    settle(fixture);
    expect(text(fixture)).toContain('Showing 11–11 of 11');
    click(fixture, button(fixture, 'Previous'));
    settle(fixture);
    voidedHere();

    // Away from the student and back: a fresh section, a fresh read.
    fixture.destroy();
    fixture = mount(ana);
    voidedHere();
    expect(Array.from(root(fixture).querySelectorAll('tbody button')).length).toBe(9);
  }));

  it('lets staff record and void at their own branch', fakeAsync(() => {
    me.set({
      profile: profile({ id: 'u2', role: 'staff', branch_ids: ['b1'], first_name: 'Liza', last_name: 'Gomez' }),
      organization: null,
    });
    // What `GET /students/:id` gives staff: only the enrollments at their branches.
    const scoped = { ...ben, branches: ben.branches.filter((e) => e.branch_id === 'b1') };
    const fixture = mount(scoped);

    click(fixture, button(fixture, 'Record payment', 'section'));
    type(fixture, '#payment-amount', '800');
    click(fixture, button(fixture, 'Bank transfer'));
    click(fixture, saveButton(fixture));
    answerStudentLookup(fixture, scoped);

    expect(sent(posts()[0])['enrollment_id']).toBe(BEN_MAIN);
    expect(firstRow(fixture)).toContain('Liza Gomez');

    click(fixture, root(fixture).querySelector('tbody button') as HTMLButtonElement);
    type(fixture, '#void-reason', 'Wrong method');
    click(fixture, button(fixture, 'Void payment'));
    settle(fixture);

    expect(text(fixture)).toContain('by Liza Gomez: Wrong method');
    expect(root(fixture).querySelector('tbody button')).toBeNull();
  }));
});
