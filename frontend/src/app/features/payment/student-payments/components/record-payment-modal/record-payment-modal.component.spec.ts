import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError } from '../../../../../core/http/api.types';
import { NOW } from '../../../../../core/time/school-day';
import { EnrollmentStatus, EnrollmentWithBranch } from '../../../../student/student.types';
import { Payment, PaymentMethod, RecordPaymentInput } from '../../../payment.types';
import { PaymentService } from '../../../services/payment.service';
import { RecordPaymentModalComponent } from './record-payment-modal.component';

/**
 * Recording a payment. The rules worth pinning: what never reaches the wire
 * (a float, a currency, a blank optional field, a second request) and what
 * the form refuses before it gets there.
 */
describe('RecordPaymentModalComponent', () => {

  let payments: jasmine.SpyObj<PaymentService>;
  let fixture: ComponentFixture<RecordPaymentModalComponent>;
  let modal: RecordPaymentModalComponent;
  let recorded: Payment[];

  /** 7:30 a.m. on Nov 4 in Manila, and still Nov 3 in UTC. */
  const INSTANT = new Date('2026-11-03T23:30:00Z');

  const enrollment = (
    id: string,
    branchName: string,
    status: EnrollmentStatus = 'active',
  ): EnrollmentWithBranch => ({
    id,
    organization_id: 'org1',
    student_id: 's1',
    branch_id: `b-${id}`,
    branch_name: branchName,
    status,
    enrolled_at: '2026-01-05',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const main = enrollment('e1', 'Main Campus');
  const makati = enrollment('e2', 'Makati', 'inactive');

  const payment = (overrides: Partial<Payment> = {}): Payment => ({
    id: 'p1',
    organization_id: 'org1',
    enrollment_id: 'e1',
    amount: '4500.00',
    currency: 'PHP',
    paid_on: '2026-11-04',
    method: 'cash',
    reference: null,
    note: null,
    recorded_by: 'u1',
    recorded_by_name: 'Liza Gomez',
    created_at: '2026-11-04T00:00:00Z',
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
    ...overrides,
  });

  function open(enrollments: EnrollmentWithBranch[]) {
    fixture.componentRef.setInput('studentId', 's1');
    fixture.componentRef.setInput('studentName', 'Ana Reyes');
    fixture.componentRef.setInput('enrollments', enrollments);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
  }

  function fill(amount = '4500', method: PaymentMethod | null = 'cash') {
    modal.form.controls.amount.setValue(amount);
    if (method) modal.pick(method);
  }

  function sentBody(): RecordPaymentInput {
    return payments.record.calls.mostRecent().args[1];
  }

  beforeEach(() => {
    payments = jasmine.createSpyObj<PaymentService>('PaymentService', ['record']);
    payments.record.and.callFake((_studentId: string, input: RecordPaymentInput) =>
      of(payment({ amount: input.amount })),
    );

    TestBed.configureTestingModule({
      imports: [RecordPaymentModalComponent],
      providers: [
        { provide: PaymentService, useValue: payments },
        {
          provide: SessionStore,
          useValue: {
            organization: signal({ timezone: 'Asia/Manila', currency: 'PHP', locale: 'en-PH' }),
          },
        },
        { provide: NOW, useValue: () => INSTANT },
      ],
    });

    fixture = TestBed.createComponent(RecordPaymentModalComponent);
    modal = fixture.componentInstance;
    recorded = [];
    modal.recorded.subscribe((value) => recorded.push(value));
  });

  it('shows the only branch as text and sends its enrollment', () => {
    open([main]);

    expect(fixture.nativeElement.querySelector('#payment-branch')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Main Campus');

    fill();
    modal.save();

    expect(sentBody().enrollment_id).toBe('e1');
    expect(recorded.length).toBe(1);
  });

  it('asks which branch when there are two, and refuses to send without one', () => {
    open([main, makati]);
    expect(fixture.nativeElement.querySelector('#payment-branch')).not.toBeNull();

    fill();
    modal.save();

    expect(payments.record).not.toHaveBeenCalled();
    expect(modal.branchError).toBe('Choose the branch this payment is for.');

    modal.form.controls.enrollment_id.setValue('e2');
    modal.save();

    expect(sentBody().enrollment_id).toBe('e2');
  });

  it('allows an inactive enrollment, and says so instead of refusing it', () => {
    open([main, makati]);
    modal.form.controls.enrollment_id.setValue('e2');

    expect(modal.chosenNotActive).toBe('inactive');

    fill();
    modal.save();
    expect(payments.record).toHaveBeenCalledTimes(1);
  });

  it("defaults the date to today at the school, not the browser's", () => {
    open([main]);

    expect(modal.form.controls.paid_on.value).toBe('2026-11-04');
  });

  it('refuses a date after today at the school', () => {
    open([main]);
    fill();
    modal.form.controls.paid_on.setValue('2026-11-05');

    modal.save();

    expect(payments.record).not.toHaveBeenCalled();
    expect(modal.dateError).toContain('cannot be after today');
  });

  it('has no default method and refuses to send without one', () => {
    open([main]);
    expect(modal.method).toBeNull();

    fill('4500', null);
    modal.save();

    expect(payments.record).not.toHaveBeenCalled();
    expect(modal.methodError).toBe('Choose how it was paid.');
  });

  it('refuses an amount the server would refuse, before the wire', () => {
    open([main]);
    fill('1,500');

    modal.save();

    expect(payments.record).not.toHaveBeenCalled();
    expect(modal.amountMessage).toBe('Use digits and a decimal point only, with no commas.');
  });

  it('previews the amount as money', () => {
    open([main]);
    fill('4500');

    expect(modal.amountPreview).toContain('4,500.00');
  });

  it('sends exactly the documented keys, with blank optional fields left out', () => {
    open([main]);
    fill('4500.5', 'e_wallet');
    modal.form.controls.reference.setValue('   ');
    modal.form.controls.note.setValue('');

    modal.save();

    // Never currency, organization_id or recorded_by: the first is the school's,
    // the other two come off the token, and `.strict()` refuses all three.
    expect(Object.keys(sentBody()).sort()).toEqual(['amount', 'enrollment_id', 'method', 'paid_on']);
    expect(sentBody().amount).toBe('4500.5');
    expect(sentBody().method).toBe('e_wallet');
  });

  it('sends a reference and note trimmed when they are given', () => {
    open([main]);
    fill();
    modal.form.controls.reference.setValue('  OR 000318 ');
    modal.form.controls.note.setValue(' 8-lesson package ');

    modal.save();

    expect(sentBody().reference).toBe('OR 000318');
    expect(sentBody().note).toBe('8-lesson package');
  });

  it('sends one request however often Save is pressed while it is in flight', () => {
    payments.record.and.returnValue(new Subject<Payment>());
    open([main]);
    fill();

    modal.save();
    modal.save();

    expect(payments.record).toHaveBeenCalledTimes(1);
  });

  it('puts a 400 on the control its body path names', () => {
    payments.record.and.returnValue(
      throwError(
        () =>
          new ApiError('Invalid request', 'VALIDATION_ERROR', 400, [
            { path: 'body.amount', message: 'Too many decimals', code: 'custom' },
          ]),
      ),
    );
    open([main]);
    fill();

    modal.save();

    expect(modal.amountMessage).toBe('Too many decimals');
    expect(modal.errorMessage).toBeNull();
  });

  /** What `.strict()` answers through `validate`: one issue at `body` itself, under no field. */
  const unrecognizedKey = {
    path: 'body',
    message: "Unrecognized key(s) in object: 'currency'",
    code: 'unrecognized_keys',
  };

  it('shows a 400 it cannot place as a banner', () => {
    payments.record.and.returnValue(
      throwError(
        () => new ApiError('Request validation failed', 'VALIDATION_ERROR', 400, [unrecognizedKey]),
      ),
    );
    open([main]);
    fill();

    modal.save();

    expect(modal.errorMessage).toBe('Request validation failed');
  });

  it('places what it can and still shows a banner for what it cannot', () => {
    payments.record.and.returnValue(
      throwError(
        () =>
          new ApiError('Request validation failed', 'VALIDATION_ERROR', 400, [
            { path: 'body.amount', message: 'Too many decimals', code: 'custom' },
            unrecognizedKey,
          ]),
      ),
    );
    open([main]);
    fill();

    modal.save();

    expect(modal.amountMessage).toBe('Too many decimals');
    expect(modal.errorMessage).toBe('Request validation failed');
  });

  it('shows a 400 on the enrollment as a banner when there is no branch control', () => {
    payments.record.and.returnValue(
      throwError(
        () =>
          new ApiError('Request validation failed', 'VALIDATION_ERROR', 400, [
            { path: 'body.enrollment_id', message: 'Invalid uuid', code: 'invalid_string' },
          ]),
      ),
    );
    open([main]);
    fill();

    modal.save();

    expect(modal.branchError).toBeNull();
    expect(modal.errorMessage).toBe('Request validation failed');
  });

  it('says what to do next on a 403', () => {
    payments.record.and.returnValue(
      throwError(() => new ApiError('Forbidden', 'FORBIDDEN', 403)),
    );
    open([main]);
    fill();

    modal.save();

    expect(modal.errorMessage).toContain('not assigned to this branch');
    expect(modal.errorMessage).toContain('Ask an admin');
    expect(modal.submitting).toBe(false);
  });

  it('says what to do next on a 404', () => {
    payments.record.and.returnValue(
      throwError(() => new ApiError('Enrollment not found', 'NOT_FOUND', 404)),
    );
    open([main]);
    fill();

    modal.save();

    expect(modal.errorMessage).toContain('reload the page');
  });
});
