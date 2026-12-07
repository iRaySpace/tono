import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { NOW } from '../../../core/time/school-day';
import { EnrollmentWithBranch } from '../../student/student.types';
import { Payment } from '../payment.types';
import { PaymentService } from '../services/payment.service';
import { StudentPaymentsComponent } from './student-payments.component';

/**
 * The Payments section: what it asks for, what it shows in each state, and how
 * the list catches up after a record or a void without a page reload.
 */
describe('StudentPaymentsComponent', () => {

  let payments: jasmine.SpyObj<PaymentService>;
  let listResult: () => Observable<{ items: Payment[]; meta: PageMeta }>;
  let fixture: ComponentFixture<StudentPaymentsComponent>;
  let section: StudentPaymentsComponent;

  const enrollment = (id: string, branchName: string): EnrollmentWithBranch => ({
    id,
    organization_id: 'org1',
    student_id: 's1',
    branch_id: `b-${id}`,
    branch_name: branchName,
    status: 'active',
    enrolled_at: '2026-01-05',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const payment = (overrides: Partial<Payment> = {}): Payment => ({
    id: 'p1',
    organization_id: 'org1',
    enrollment_id: 'e1',
    amount: '4500.00',
    currency: 'PHP',
    paid_on: '2026-11-03',
    method: 'cash',
    reference: 'OR 000318',
    note: '8-lesson package',
    recorded_by: 'u1',
    recorded_by_name: 'Liza Gomez',
    created_at: '2026-11-03T02:00:00Z',
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
    ...overrides,
  });

  const meta = (total: number, page = 1): PageMeta => ({ page, limit: 10, total });

  function build(enrollments: EnrollmentWithBranch[] = [enrollment('e1', 'Main Campus')]) {
    TestBed.configureTestingModule({
      imports: [StudentPaymentsComponent],
      providers: [
        // No `isAdmin` here on purpose: the section reads no role at all.
        {
          provide: SessionStore,
          useValue: {
            organization: signal({ timezone: 'Asia/Manila', currency: 'PHP', locale: 'en-PH' }),
          },
        },
        { provide: NOW, useValue: () => new Date('2026-11-04T02:00:00Z') },
      ],
    });
    // The section provides its own service; the stub replaces it there.
    TestBed.overrideComponent(StudentPaymentsComponent, {
      set: { providers: [{ provide: PaymentService, useValue: payments }] },
    });

    fixture = TestBed.createComponent(StudentPaymentsComponent);
    fixture.componentRef.setInput('studentId', 's1');
    fixture.componentRef.setInput('studentName', 'Ana Reyes');
    fixture.componentRef.setInput('enrollments', enrollments);
    fixture.detectChanges();
    section = fixture.componentInstance;
  }

  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');

  const buttons = () =>
    Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).map(
      (button) => button.textContent?.trim() ?? '',
    );

  beforeEach(() => {
    payments = jasmine.createSpyObj<PaymentService>('PaymentService', ['list', 'record', 'void']);
    listResult = () => of({ items: [payment()], meta: meta(1) });
    payments.list.and.callFake(() => listResult());
  });

  it('asks for the first ten payments once, on load', () => {
    build();

    expect(payments.list).toHaveBeenCalledOnceWith('s1', { page: 1, limit: 10 });
  });

  it('shows each payment in its own currency, with its method, reference and note', () => {
    build();

    expect(text()).toContain('Nov 3, 2026');
    expect(text()).toContain('₱4,500.00');
    expect(text()).toContain('Cash');
    expect(text()).toContain('OR 000318');
    expect(text()).toContain('8-lesson package');
    expect(text()).toContain('Liza Gomez');
  });

  it('says so in a sentence when there are no payments', () => {
    listResult = () => of({ items: [], meta: meta(0) });
    build();

    expect(text()).toContain('No payments recorded for Ana Reyes yet.');
  });

  it('shows a failed load with a Try again, inside the section only', () => {
    listResult = () => throwError(() => new ApiError('Broke', 'INTERNAL_ERROR', 500));
    build();

    expect(text()).toContain('We could not load payments.');
    expect(buttons()).toContain('Try again');

    listResult = () => of({ items: [payment()], meta: meta(1) });
    section.retry();

    expect(payments.list).toHaveBeenCalledTimes(2);
    expect(section.rows().length).toBe(1);
  });

  it("shows a 403 in the server's words with no Try again", () => {
    listResult = () =>
      throwError(() => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403));
    build();

    expect(text()).toContain('Account has no branch assignments');
    expect(buttons()).not.toContain('Try again');
  });

  it('looks the branch up by enrollment, with an em dash when it is not there', () => {
    listResult = () =>
      of({ items: [payment(), payment({ id: 'p2', enrollment_id: 'gone' })], meta: meta(2) });
    build();

    expect(section.view().map((row) => row.branch)).toEqual(['Main Campus', '—']);
  });

  it('offers Void on every standing payment and on no voided one, whatever the role', () => {
    listResult = () =>
      of({
        items: [
          payment(),
          payment({ id: 'p2', voided_at: '2026-11-03T17:00:00Z', void_reason: 'Entered twice' }),
        ],
        meta: meta(2),
      });
    build();

    expect(buttons().filter((label) => label === 'Void').length).toBe(1);
  });

  it('keeps a voided payment listed, struck through, with who voided it and why', () => {
    listResult = () =>
      of({
        items: [
          payment({
            voided_at: '2026-11-03T17:00:00Z',
            voided_by_name: 'Rosa Lim',
            void_reason: 'Entered twice',
          }),
        ],
        meta: meta(1),
      });
    build();

    // 17:00 UTC on Nov 3 is 1 a.m. on Nov 4 at the school.
    expect(text()).toContain('Voided Nov 4, 2026 by Rosa Lim: Entered twice');
    expect(fixture.nativeElement.querySelector('td.line-through')).not.toBeNull();
    expect(text()).toContain('Void');
  });

  it('after recording, reloads page one and says what was recorded', () => {
    build();

    section.onRecorded(payment({ id: 'p9', method: 'e_wallet' }));

    expect(payments.list.calls.mostRecent().args).toEqual(['s1', { page: 1, limit: 10 }]);
    expect(section.notice()).toContain('Payment recorded');
    expect(section.notice()).toContain('4,500.00');
    expect(section.notice()).toContain('e-wallet');
    expect(section.notice()).toContain('Main Campus');
    expect(section.recordOpen()).toBe(false);
  });

  it('after voiding, replaces the row where it stands without reloading', () => {
    listResult = () => of({ items: [payment(), payment({ id: 'p2' })], meta: meta(2) });
    build();

    section.onVoided(payment({ id: 'p2', voided_at: '2026-11-04T01:00:00Z', void_reason: 'Wrong amount' }));

    expect(section.rows().map((row) => row.voided_at !== null)).toEqual([false, true]);
    expect(payments.list).toHaveBeenCalledTimes(1);
    expect(section.notice()).toContain('marked void');
  });

  it('tells the page after a record and after a void, so the balance can follow', () => {
    build();
    let changes = 0;
    section.changed.subscribe(() => (changes += 1));

    section.onRecorded(payment({ id: 'p9' }));
    section.onVoided(payment({ voided_at: '2026-11-04T01:00:00Z', void_reason: 'Wrong amount' }));

    expect(changes).toBe(2);
  });

  it('reloads the page it is on when a void finds the payment already void', () => {
    build();

    section.onStale();

    expect(payments.list).toHaveBeenCalledTimes(2);
  });

  it('offers no Record payment without an enrollment, and says why', () => {
    listResult = () => of({ items: [], meta: meta(0) });
    build([]);

    expect(buttons()).not.toContain('Record payment');
    expect(text()).toContain('Enroll Ana Reyes at a branch first.');
  });

  it('hides the pager when everything fits on one page', () => {
    build();

    expect(buttons()).not.toContain('Next');
  });

  it('pages through more than ten payments', () => {
    listResult = () => of({ items: [payment()], meta: meta(13) });
    build();

    expect(buttons()).toContain('Next');
    expect(section.totalPages()).toBe(2);

    section.load(2);

    expect(payments.list.calls.mostRecent().args).toEqual(['s1', { page: 2, limit: 10 }]);
  });
});
