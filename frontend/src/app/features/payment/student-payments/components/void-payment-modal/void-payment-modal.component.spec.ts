import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError } from '../../../../../core/http/api.types';
import { Payment } from '../../../payment.types';
import { PaymentService } from '../../../services/payment.service';
import { VoidPaymentModalComponent } from './void-payment-modal.component';

/** Voiding: a reason is required, one request goes out, and a 409 catches the history up. */
describe('VoidPaymentModalComponent', () => {

  let payments: jasmine.SpyObj<PaymentService>;
  let fixture: ComponentFixture<VoidPaymentModalComponent>;
  let modal: VoidPaymentModalComponent;
  let voided: Payment[];
  let staleCount: number;

  const payment = (overrides: Partial<Payment> = {}): Payment => ({
    id: 'p1',
    organization_id: 'org1',
    enrollment_id: 'e1',
    amount: '1500.00',
    currency: 'PHP',
    paid_on: '2026-10-28',
    method: 'cash',
    reference: 'OR 000318',
    note: null,
    recorded_by: 'u1',
    recorded_by_name: 'Liza Gomez',
    created_at: '2026-10-28T02:00:00Z',
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
    ...overrides,
  });

  function open() {
    fixture.componentRef.setInput('studentId', 's1');
    fixture.componentRef.setInput('studentName', 'Ana Reyes');
    fixture.componentRef.setInput('payment', payment());
    fixture.componentRef.setInput('branchName', 'Main Campus');
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
  }

  beforeEach(() => {
    payments = jasmine.createSpyObj<PaymentService>('PaymentService', ['void']);
    payments.void.and.callFake((_studentId: string, _paymentId: string, input: { reason: string }) =>
      of(payment({ voided_at: '2026-11-04T01:00:00Z', voided_by_name: 'Liza Gomez', void_reason: input.reason })),
    );

    TestBed.configureTestingModule({
      imports: [VoidPaymentModalComponent],
      providers: [
        { provide: PaymentService, useValue: payments },
        { provide: SessionStore, useValue: { organization: signal({ locale: 'en-PH' }) } },
      ],
    });

    fixture = TestBed.createComponent(VoidPaymentModalComponent);
    modal = fixture.componentInstance;
    voided = [];
    staleCount = 0;
    modal.voided.subscribe((value) => voided.push(value));
    modal.stale.subscribe(() => (staleCount += 1));
  });

  it('names the payment and says it stays in the history for good', () => {
    open();
    const text: string = fixture.nativeElement.textContent;

    expect(modal.amount).toContain('1,500.00');
    expect(modal.detail).toContain('Cash');
    expect(modal.detail).toContain('Oct 28, 2026');
    expect(modal.detail).toContain('Main Campus');
    expect(modal.detail).toContain('OR 000318');
    expect(text).toContain('marked void');
    expect(text).toContain('cannot be undone');
  });

  it('refuses to void without a reason', () => {
    open();
    modal.reason.setValue('   ');

    modal.confirm();

    expect(payments.void).not.toHaveBeenCalled();
    expect(modal.reasonError).toBe('Say why this payment is being voided.');
  });

  it('sends the reason trimmed and hands back the voided payment', () => {
    open();
    modal.reason.setValue('  Entered twice ');

    modal.confirm();

    expect(payments.void).toHaveBeenCalledWith('s1', 'p1', { reason: 'Entered twice' });
    expect(voided[0].void_reason).toBe('Entered twice');
  });

  it('sends one request however often it is pressed while in flight', () => {
    payments.void.and.returnValue(new Subject<Payment>());
    open();
    modal.reason.setValue('Entered twice');

    modal.confirm();
    modal.confirm();

    expect(payments.void).toHaveBeenCalledTimes(1);
  });

  it('on a 409 says someone got there first and asks for a reload', () => {
    payments.void.and.returnValue(
      throwError(() => new ApiError('This payment is already void', 'CONFLICT', 409)),
    );
    open();
    modal.reason.setValue('Entered twice');

    modal.confirm();

    expect(modal.settled).toBe(true);
    expect(modal.errorMessage).toContain('already voided');
    expect(staleCount).toBe(1);
    expect(voided.length).toBe(0);
  });

  it('on a 403 says what to do next and keeps the reason for another try', () => {
    payments.void.and.returnValue(
      throwError(() => new ApiError('You do not have access to this branch', 'FORBIDDEN', 403)),
    );
    open();
    modal.reason.setValue('Entered twice');

    modal.confirm();

    expect(modal.errorMessage).toContain('Ask an admin');
    expect(modal.settled).toBe(false);
    expect(modal.reason.value).toBe('Entered twice');
  });
});
