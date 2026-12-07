import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError } from '../../../../../core/http/api.types';
import { formatSchoolDay } from '../../../../../core/time/school-day';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { formatMoney } from '../../../payment-format';
import { METHOD_LABELS, Payment } from '../../../payment.types';
import { PaymentService } from '../../../services/payment.service';

/** The proposed `.strict()` limit on `{ reason }`. */
const REASON_MAX = 200;

/**
 * Voiding a payment: the only change a payment ever undergoes.
 *
 * Anyone who can record a payment can void one (roadmap D5). What keeps that
 * honest is that nothing disappears: the payment stays in the history, struck
 * through, with who voided it and why. The copy says exactly that, and that it
 * cannot be undone.
 *
 * A 409 means someone else voided it first. The dialog says so and asks the
 * section to reload, so the history on screen catches up.
 */
@Component({
  selector: 'app-void-payment-modal',
  imports: [ModalComponent, ReactiveFormsModule],
  templateUrl: './void-payment-modal.component.html',
})
export class VoidPaymentModalComponent implements OnChanges {

  private readonly payments = inject(PaymentService);
  private readonly session = inject(SessionStore);

  @Input() isOpen = false;
  @Input() studentId = '';
  @Input() studentName = '';
  @Input() payment: Payment | null = null;
  @Input() branchName = '—';

  @Output() voided = new EventEmitter<Payment>();
  /** The history on screen is out of date: someone voided this first. */
  @Output() stale = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();

  readonly reason = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(REASON_MAX)],
  });

  submitting = false;
  attempted = false;
  /** After a 409 there is nothing left to void here. */
  settled = false;
  errorMessage: string | null = null;

  private get locale(): string {
    return this.session.organization()?.locale ?? 'en-PH';
  }

  get amount(): string {
    return this.payment ? formatMoney(this.payment.amount, this.payment.currency, this.locale) : '';
  }

  /** `Cash · Tue, Oct 28, 2026 · Main Campus · OR 000318`. */
  get detail(): string {
    const payment = this.payment;
    if (!payment) return '';
    return [
      METHOD_LABELS[payment.method] ?? payment.method,
      formatSchoolDay(payment.paid_on, this.locale),
      this.branchName,
      payment.reference,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  get reasonError(): string | null {
    return this.attempted && !this.reason.value.trim()
      ? 'Say why this payment is being voided.'
      : null;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (!this.isOpen || !(changes['isOpen'] || changes['payment'])) return;

    this.reason.reset('');
    this.reason.enable({ emitEvent: false });
    this.submitting = false;
    this.attempted = false;
    this.settled = false;
    this.errorMessage = null;
  }

  confirm() {
    const payment = this.payment;
    // The double-press guard: a second request would come back a 409 and read
    // like someone else got there first.
    if (!payment || this.submitting || this.settled) return;

    this.attempted = true;
    this.errorMessage = null;
    const reason = this.reason.value.trim();
    if (!reason || this.reason.invalid) return;

    this.submitting = true;
    this.reason.disable({ emitEvent: false });

    this.payments.void(this.studentId, payment.id, { reason }).subscribe({
      next: (voided) => {
        this.submitting = false;
        this.reason.enable({ emitEvent: false });
        this.voided.emit(voided);
      },
      error: (error: unknown) => {
        this.submitting = false;
        this.reason.enable({ emitEvent: false });
        this.onFailure(error);
      },
    });
  }

  private onFailure(error: unknown) {
    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not void this payment. Please try again.';
      return;
    }

    switch (error.status) {
      case 409:
        this.settled = true;
        this.errorMessage = 'Someone already voided this payment. The history has been reloaded.';
        this.stale.emit();
        return;
      case 404:
        this.settled = true;
        this.errorMessage = 'This payment is no longer available. The history has been reloaded.';
        this.stale.emit();
        return;
      case 403:
        this.errorMessage =
          'You are not assigned to this branch, so you cannot void this payment. ' +
          'Ask an admin at your school about your branch assignments.';
        return;
      default:
        this.errorMessage = error.message;
    }
  }
}
