import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { NOW, formatSchoolDay, todayIn } from '../../../../../core/time/school-day';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { EnrollmentStatus, EnrollmentWithBranch } from '../../../../student/student.types';
import { amountError, currencySymbol, formatMoney } from '../../../payment-format';
import {
  METHOD_LABELS,
  PAYMENT_METHODS,
  Payment,
  PaymentMethod,
  RecordPaymentInput,
} from '../../../payment.types';
import { PaymentService } from '../../../services/payment.service';

/** The proposed `.strict()` limits on the optional text fields. */
const REFERENCE_MAX = 60;
const NOTE_MAX = 500;

/** Every key the body can carry, so a 400's `body.<key>` can find its control. */
const FIELDS = ['enrollment_id', 'amount', 'paid_on', 'method', 'reference', 'note'] as const;
type Field = (typeof FIELDS)[number];

const STATUS_LABELS: Record<EnrollmentStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  transferred: 'Transferred',
};

/**
 * Recording one payment against one of the student's enrollments.
 *
 * The rules that carry the risk:
 *
 * - **The amount is text, never a number.** `type="number"` and
 *   `InputFieldComponent` would both turn it into a float; this keeps the
 *   string the person typed, checks it with `amountError`, and sends it as is.
 * - **Today is the school's**, from `organization.timezone`, worked out when the
 *   form opens and again on Save, so a front desk left open past midnight is
 *   not refused for the date it defaulted to.
 * - **Method has no default.** A default makes a mistyped e-wallet payment look
 *   like cash, and the cash drawer stops adding up.
 * - **One request**, however often Save is pressed while it is in flight.
 *
 * It does its own write and emits the result, the shape `student-form-modal`
 * set, so the section only has to show it.
 */
@Component({
  selector: 'app-record-payment-modal',
  imports: [ModalComponent, ReactiveFormsModule],
  templateUrl: './record-payment-modal.component.html',
})
export class RecordPaymentModalComponent implements OnChanges {

  private readonly payments = inject(PaymentService);
  private readonly session = inject(SessionStore);
  private readonly now = inject(NOW);

  @Input() isOpen = false;
  @Input() studentId = '';
  @Input() studentName = '';
  @Input() enrollments: EnrollmentWithBranch[] = [];

  @Output() recorded = new EventEmitter<Payment>();
  @Output() cancelled = new EventEmitter<void>();

  readonly methods = PAYMENT_METHODS.map((value) => ({ value, label: METHOD_LABELS[value] }));

  readonly form = new FormGroup({
    enrollment_id: new FormControl('', { nonNullable: true }),
    amount: new FormControl('', { nonNullable: true }),
    paid_on: new FormControl('', { nonNullable: true }),
    reference: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(REFERENCE_MAX)],
    }),
    note: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(NOTE_MAX)] }),
  });

  /** Not a form control: six buttons, and nothing pressed until someone presses one. */
  method: PaymentMethod | null = null;

  /** Today at the school, `YYYY-MM-DD`: the default and the latest allowed. */
  today = '';

  submitting = false;
  attempted = false;
  errorMessage: string | null = null;
  private serverErrors: Partial<Record<Field, string>> = {};

  private get organization() {
    return this.session.organization();
  }

  get currency(): string {
    return this.organization?.currency ?? 'PHP';
  }

  get locale(): string {
    return this.organization?.locale ?? 'en-PH';
  }

  get symbol(): string {
    return currencySymbol(this.currency, this.locale);
  }

  /** Branch is a choice only when there is one to make. */
  get choosesBranch(): boolean {
    return this.enrollments.length > 1;
  }

  get onlyEnrollment(): EnrollmentWithBranch | null {
    return this.enrollments.length === 1 ? this.enrollments[0] : null;
  }

  get chosenEnrollment(): EnrollmentWithBranch | null {
    if (!this.choosesBranch) return this.onlyEnrollment;
    const id = this.form.controls.enrollment_id.value;
    return this.enrollments.find((enrollment) => enrollment.id === id) ?? null;
  }

  /**
   * A student who left can still settle what they owed, so an inactive or
   * transferred enrollment is allowed. The note says so rather than letting it
   * look like a mistake.
   */
  get chosenNotActive(): EnrollmentStatus | null {
    const enrollment = this.chosenEnrollment;
    return this.choosesBranch && enrollment && enrollment.status !== 'active'
      ? enrollment.status
      : null;
  }

  get branchError(): string | null {
    if (!this.choosesBranch) return null;
    if (this.serverErrors.enrollment_id) return this.serverErrors.enrollment_id;
    return this.attempted && !this.form.controls.enrollment_id.value
      ? 'Choose the branch this payment is for.'
      : null;
  }

  private get amountProblem(): string | null {
    return amountError(this.form.controls.amount.value, this.currency);
  }

  /** A blank stays quiet until Save; anything typed is checked as it is typed. */
  get amountMessage(): string | null {
    if (this.serverErrors.amount) return this.serverErrors.amount;
    const problem = this.amountProblem;
    if (!problem) return null;
    return this.attempted || this.form.controls.amount.value.trim() !== '' ? problem : null;
  }

  /** `₱4,500.00`, so `4500` and `450.0` cannot be confused before Save. */
  get amountPreview(): string | null {
    return this.amountProblem
      ? null
      : formatMoney(this.form.controls.amount.value.trim(), this.currency, this.locale);
  }

  get dateError(): string | null {
    if (this.serverErrors.paid_on) return this.serverErrors.paid_on;
    if (!this.attempted) return null;
    const value = this.form.controls.paid_on.value;
    if (!value) return 'Pick the date the money was received.';
    if (value > this.today) {
      return `Date paid cannot be after today, ${formatSchoolDay(this.today, this.locale)}.`;
    }
    return null;
  }

  get methodError(): string | null {
    if (this.serverErrors.method) return this.serverErrors.method;
    return this.attempted && !this.method ? 'Choose how it was paid.' : null;
  }

  fieldError(field: 'reference' | 'note'): string | null {
    return this.serverErrors[field] ?? null;
  }

  statusLabel(status: EnrollmentStatus): string {
    return STATUS_LABELS[status] ?? status;
  }

  /**
   * Reset on opening, and only then. Re-running this whenever any input
   * changed would wipe a half-typed amount if the page re-rendered underneath.
   */
  ngOnChanges(changes: SimpleChanges) {
    if (!this.isOpen || !changes['isOpen']) return;

    this.today = todayIn(this.organization?.timezone ?? 'UTC', this.now());
    this.form.reset({ enrollment_id: '', amount: '', paid_on: this.today, reference: '', note: '' });
    this.form.enable({ emitEvent: false });
    this.method = null;
    this.submitting = false;
    this.attempted = false;
    this.errorMessage = null;
    this.serverErrors = {};
  }

  pick(method: PaymentMethod) {
    this.method = method;
    this.edited('method');
  }

  /** A server complaint about a field stops applying once the field changes. */
  edited(field: Field) {
    if (this.serverErrors[field]) {
      this.serverErrors = { ...this.serverErrors, [field]: undefined };
    }
  }

  save() {
    // The double-press guard: the server would honour a second POST and record
    // the payment twice.
    if (this.submitting) return;

    this.attempted = true;
    this.errorMessage = null;
    this.serverErrors = {};
    this.today = todayIn(this.organization?.timezone ?? 'UTC', this.now());

    const enrollment = this.chosenEnrollment;
    const method = this.method;
    if (
      !enrollment ||
      !method ||
      this.amountProblem ||
      this.dateError ||
      this.form.invalid
    ) {
      return;
    }

    const raw = this.form.getRawValue();
    const body: RecordPaymentInput = {
      enrollment_id: enrollment.id,
      amount: raw.amount.trim(),
      paid_on: raw.paid_on,
      method,
    };
    // Blank optional fields are left out, never sent as "".
    const reference = raw.reference.trim();
    if (reference) body.reference = reference;
    const note = raw.note.trim();
    if (note) body.note = note;

    this.submitting = true;
    this.form.disable({ emitEvent: false });

    this.payments.record(this.studentId, body).subscribe({
      next: (payment) => {
        this.submitting = false;
        this.form.enable({ emitEvent: false });
        this.recorded.emit(payment);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  methodClasses(value: PaymentMethod): string {
    return this.method === value ? SELECTED : UNSELECTED;
  }

  private onFailure(error: unknown) {
    this.submitting = false;
    this.form.enable({ emitEvent: false });

    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not record this payment. Please try again.';
      return;
    }

    switch (error.status) {
      case 400:
        // The checks above are the real guard, so when this happens put the
        // server's own words on the offending control.
        this.applyIssues(error);
        return;
      case 403:
        // The branches offered are already this person's own, so a 403 means
        // their assignments changed after the page loaded.
        this.errorMessage =
          'You are not assigned to this branch, so you cannot record a payment here. ' +
          'Ask an admin at your school about your branch assignments.';
        return;
      case 404:
        this.errorMessage =
          'This student or enrollment is no longer available. Close this and reload the page.';
        return;
      default:
        this.errorMessage = error.message;
    }
  }

  private applyIssues(error: ApiError) {
    const issues = toIssues(error.details);
    const found: Partial<Record<Field, string>> = {};
    let unplaced = issues.length === 0;

    for (const issue of issues) {
      // Paths arrive prefixed with the request part: `body.amount`.
      const field = issue.path.split('.').pop() as Field;
      // With one enrollment there is no branch control to put it on.
      const placeable =
        FIELDS.includes(field) && (field !== 'enrollment_id' || this.choosesBranch);
      if (placeable) found[field] = issue.message;
      else unplaced = true;
    }

    this.serverErrors = found;
    // An issue with no control of its own still has to be seen, even when
    // others landed on theirs. `.strict()` refusals arrive at `body` itself.
    if (unplaced) this.errorMessage = error.message;
  }
}

const SELECTED =
  'border-brand-500 bg-brand-50 text-brand-600 dark:border-brand-400 dark:bg-brand-500/15 dark:text-brand-400';

const UNSELECTED =
  'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-white/[0.03]';
