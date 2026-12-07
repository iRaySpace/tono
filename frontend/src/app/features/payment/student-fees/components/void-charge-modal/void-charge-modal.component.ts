import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError } from '../../../../../core/http/api.types';
import { formatSchoolDay } from '../../../../../core/time/school-day';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { Charge } from '../../../fee.types';
import { formatMoney } from '../../../payment-format';
import { FeeService } from '../../../services/fee.service';

const REASON_MAX = 200;

/**
 * Voiding a charge: the only change a charge ever undergoes, and open to
 * anyone who can charge, as with payments (D5). Nothing disappears: the charge
 * stays listed, struck through, with who voided it and why, and stops counting
 * toward the balance.
 *
 * A package's lessons already taken stay in the attendance; the server simply
 * counts them against the next package.
 */
@Component({
  selector: 'app-void-charge-modal',
  imports: [ModalComponent, ReactiveFormsModule],
  templateUrl: './void-charge-modal.component.html',
})
export class VoidChargeModalComponent implements OnChanges {

  private readonly fees = inject(FeeService);
  private readonly session = inject(SessionStore);

  @Input() isOpen = false;
  @Input() studentId = '';
  @Input() studentName = '';
  @Input() charge: Charge | null = null;
  @Input() branchName = '—';

  @Output() voided = new EventEmitter<Charge>();
  /** The history on screen is out of date: someone voided this first. */
  @Output() stale = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();

  readonly reason = new FormControl('', { nonNullable: true, validators: [Validators.maxLength(REASON_MAX)] });

  submitting = false;
  attempted = false;
  /** After a 409 or 404 there is nothing left to void here. */
  settled = false;
  errorMessage: string | null = null;

  private get locale(): string {
    return this.session.organization()?.locale ?? 'en-PH';
  }

  get amount(): string {
    return this.charge ? formatMoney(this.charge.amount, this.charge.currency, this.locale) : '';
  }

  /** `8-lesson piano package · Main Campus · Tue, Nov 3, 2026`. */
  get detail(): string {
    const charge = this.charge;
    if (!charge) return '';
    return [charge.name, this.branchName, formatSchoolDay(charge.charged_on, this.locale)].join(' · ');
  }

  /** What becomes of lessons already taken from a package. */
  get usedNote(): string | null {
    const used = this.charge?.kind === 'package' ? (this.charge.lessons_used ?? 0) : 0;
    if (used === 0) return null;
    return used === 1
      ? 'One lesson was already taken from this package. That mark stays in the attendance.'
      : `${used} lessons were already taken from this package. Those marks stay in the attendance.`;
  }

  get reasonError(): string | null {
    return this.attempted && !this.reason.value.trim() ? 'Say why this charge is being voided.' : null;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (!this.isOpen || !(changes['isOpen'] || changes['charge'])) return;

    this.reason.reset('');
    this.reason.enable({ emitEvent: false });
    this.submitting = false;
    this.attempted = false;
    this.settled = false;
    this.errorMessage = null;
  }

  confirm() {
    const charge = this.charge;
    // A second request would come back a 409 and read like someone else got there first.
    if (!charge || this.submitting || this.settled) return;

    this.attempted = true;
    this.errorMessage = null;
    const reason = this.reason.value.trim();
    if (!reason || this.reason.invalid) return;

    this.submitting = true;
    this.reason.disable({ emitEvent: false });

    this.fees.voidCharge(this.studentId, charge.id, { reason }).subscribe({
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
      this.errorMessage = 'We could not void this charge. Please try again.';
      return;
    }

    switch (error.status) {
      case 409:
        this.settled = true;
        this.errorMessage = 'Someone already voided this charge. The fees have been reloaded.';
        this.stale.emit();
        return;
      case 404:
        this.settled = true;
        this.errorMessage = 'This charge is no longer available. The fees have been reloaded.';
        this.stale.emit();
        return;
      case 403:
        this.errorMessage =
          'You are not assigned to this branch, so you cannot void this charge. ' +
          'Ask an admin at your school about your branch assignments.';
        return;
      default:
        this.errorMessage = error.message;
    }
  }
}
