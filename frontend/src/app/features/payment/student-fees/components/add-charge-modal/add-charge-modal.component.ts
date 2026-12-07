import { Component, DestroyRef, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { NOW, formatSchoolDay, todayIn } from '../../../../../core/time/school-day';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { EnrollmentStatus, EnrollmentWithBranch } from '../../../../student/student.types';
import { defaultExpiry, sameAmount } from '../../../fee-format';
import { Charge, ChargeInput, PriceItem } from '../../../fee.types';
import { amountError, currencySymbol, formatMoney } from '../../../payment-format';
import { FeeService } from '../../../services/fee.service';

/** Every key the body can carry, so a 400's `body.<key>` can find its control. */
const FIELDS = ['enrollment_id', 'price_item_id', 'amount', 'charged_on', 'lessons', 'expires_on', 'note'] as const;
type Field = (typeof FIELDS)[number];

const STATUS_LABELS: Record<EnrollmentStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  transferred: 'Transferred',
};

/**
 * Charging one fee or lesson package to one of the student's enrollments.
 *
 * - **Every charge comes from the price list** (D6). Picking an item fills in
 *   its price, its lessons and an expiry; each can be changed for this one
 *   sale, and the form says when the amount differs from the list.
 * - **The amount is text, never a number,** checked with the payment amount
 *   rules and sent as typed.
 * - **Today is the school's,** for the default date and the latest allowed.
 * - **A package always says its expiry,** `null` for never; a fee sends none.
 * - **One request,** however often Add charge is pressed.
 */
@Component({
  selector: 'app-add-charge-modal',
  imports: [ModalComponent, ReactiveFormsModule, RouterLink],
  templateUrl: './add-charge-modal.component.html',
})
export class AddChargeModalComponent implements OnChanges {

  private readonly fees = inject(FeeService);
  private readonly session = inject(SessionStore);
  private readonly now = inject(NOW);

  @Input() isOpen = false;
  @Input() studentId = '';
  @Input() studentName = '';
  @Input() enrollments: EnrollmentWithBranch[] = [];

  @Output() charged = new EventEmitter<Charge>();
  @Output() cancelled = new EventEmitter<void>();

  readonly form = new FormGroup({
    enrollmentId: new FormControl('', { nonNullable: true }),
    itemId: new FormControl('', { nonNullable: true }),
    amount: new FormControl('', { nonNullable: true }),
    lessons: new FormControl('', { nonNullable: true }),
    expires: new FormControl('', { nonNullable: true }),
    chargedOn: new FormControl('', { nonNullable: true }),
    note: new FormControl('', { nonNullable: true }),
  });

  /** The unarchived price list, packages first, as the server orders it. */
  items: PriceItem[] = [];
  itemsLoading = false;
  itemsError: string | null = null;

  today = '';
  submitting = false;
  attempted = false;
  errorMessage: string | null = null;
  /** Once someone types an expiry, a new date charged leaves it alone. */
  private expiresTouched = false;
  private serverErrors: Partial<Record<Field, string>> = {};

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Picking an item copies its price, lessons and expiry into the form.
    this.form.controls.itemId.valueChanges
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.fillFromItem());
    // A different date charged moves an expiry nobody has typed.
    this.form.controls.chargedOn.valueChanges
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => {
        const item = this.chosenItem;
        if (item && !this.expiresTouched) {
          this.form.controls.expires.setValue(this.expiryFor(item), { emitEvent: false });
        }
      });
  }

  get isAdmin(): boolean {
    return this.session.isAdmin();
  }

  get currency(): string {
    return this.session.organization()?.currency ?? 'PHP';
  }

  get locale(): string {
    return this.session.organization()?.locale ?? 'en-PH';
  }

  get symbol(): string {
    return currencySymbol(this.currency, this.locale);
  }

  get packages(): PriceItem[] {
    return this.items.filter((item) => item.kind === 'package');
  }

  get feeItems(): PriceItem[] {
    return this.items.filter((item) => item.kind === 'fee');
  }

  get choosesBranch(): boolean {
    return this.enrollments.length > 1;
  }

  get onlyEnrollment(): EnrollmentWithBranch | null {
    return this.enrollments.length === 1 ? this.enrollments[0] : null;
  }

  get chosenEnrollment(): EnrollmentWithBranch | null {
    if (!this.choosesBranch) return this.onlyEnrollment;
    return this.enrollments.find((e) => e.id === this.form.controls.enrollmentId.value) ?? null;
  }

  get chosenItem(): PriceItem | null {
    return this.items.find((item) => item.id === this.form.controls.itemId.value) ?? null;
  }

  get isPackage(): boolean {
    return this.chosenItem?.kind === 'package';
  }

  get branchError(): string | null {
    if (!this.choosesBranch) return null;
    if (this.serverErrors.enrollment_id) return this.serverErrors.enrollment_id;
    return this.attempted && !this.chosenEnrollment ? 'Choose the branch this charge is for.' : null;
  }

  get itemError(): string | null {
    if (this.serverErrors.price_item_id) return this.serverErrors.price_item_id;
    return this.attempted && !this.chosenItem ? 'Choose what is being charged.' : null;
  }

  private get amountProblem(): string | null {
    return amountError(this.form.controls.amount.value, this.currency);
  }

  get amountMessage(): string | null {
    if (this.serverErrors.amount) return this.serverErrors.amount;
    const problem = this.amountProblem;
    if (!problem) return null;
    return this.attempted || this.form.controls.amount.value.trim() !== '' ? problem : null;
  }

  /** Says when the amount is not the list price, so a discount is never silent. */
  get amountHelp(): string {
    const item = this.chosenItem;
    const amount = this.form.controls.amount.value.trim();
    if (item && !this.amountProblem && !sameAmount(amount, item.price)) {
      return `Changed from the list price, ${formatMoney(item.price, item.currency, this.locale)}, for this charge only.`;
    }
    return 'From the price list. A change here applies to this charge only.';
  }

  private get lessonsBad(): boolean {
    return this.isPackage && !/^(100|[1-9]\d?)$/.test(this.form.controls.lessons.value.trim());
  }

  get lessonsError(): string | null {
    if (this.serverErrors.lessons) return this.serverErrors.lessons;
    return this.attempted && this.lessonsBad ? 'A whole number from 1 to 100.' : null;
  }

  private get expiresBad(): boolean {
    const expires = this.form.controls.expires.value;
    return this.isPackage && expires !== '' && expires <= this.form.controls.chargedOn.value;
  }

  get expiresError(): string | null {
    if (this.serverErrors.expires_on) return this.serverErrors.expires_on;
    return this.attempted && this.expiresBad ? 'The expiry has to be after the date charged.' : null;
  }

  get dateError(): string | null {
    if (this.serverErrors.charged_on) return this.serverErrors.charged_on;
    if (!this.attempted) return null;
    const value = this.form.controls.chargedOn.value;
    if (!value) return 'Pick the date of the charge.';
    if (value > this.today) return `The date cannot be after today, ${formatSchoolDay(this.today, this.locale)}.`;
    return null;
  }

  fieldError(field: 'note'): string | null {
    return this.serverErrors[field] ?? null;
  }

  statusLabel(status: EnrollmentStatus): string {
    return STATUS_LABELS[status] ?? status;
  }

  priceOf(item: PriceItem): string {
    return formatMoney(item.price, item.currency, this.locale);
  }

  ngOnChanges(changes: SimpleChanges) {
    if (!this.isOpen || !changes['isOpen']) return;

    this.today = todayIn(this.session.organization()?.timezone ?? 'UTC', this.now());
    this.form.reset(
      { enrollmentId: '', itemId: '', amount: '', lessons: '', expires: '', chargedOn: this.today, note: '' },
      { emitEvent: false },
    );
    this.form.enable({ emitEvent: false });
    this.submitting = false;
    this.attempted = false;
    this.errorMessage = null;
    this.serverErrors = {};
    this.expiresTouched = false;
    this.loadItems();
  }

  touchExpires() {
    this.expiresTouched = true;
    this.edited('expires_on');
  }

  /** A server complaint about a field stops applying once the field changes. */
  edited(field: Field) {
    if (this.serverErrors[field]) this.serverErrors = { ...this.serverErrors, [field]: undefined };
  }

  save() {
    if (this.submitting) return;

    this.attempted = true;
    this.errorMessage = null;
    this.serverErrors = {};
    this.today = todayIn(this.session.organization()?.timezone ?? 'UTC', this.now());

    const enrollment = this.chosenEnrollment;
    const item = this.chosenItem;
    if (!enrollment || !item || this.amountProblem || this.lessonsBad || this.expiresBad || this.dateError) return;

    const raw = this.form.getRawValue();
    const body: ChargeInput = {
      enrollment_id: enrollment.id,
      price_item_id: item.id,
      amount: raw.amount.trim(),
      charged_on: raw.chargedOn,
    };
    if (item.kind === 'package') {
      body.lessons = Number(raw.lessons.trim());
      // Said, not assumed: `null` is "never expires".
      body.expires_on = raw.expires || null;
    }
    const note = raw.note.trim();
    if (note) body.note = note;

    this.submitting = true;
    this.form.disable({ emitEvent: false });

    this.fees.charge(this.studentId, body).subscribe({
      next: (charge) => {
        this.submitting = false;
        this.form.enable({ emitEvent: false });
        this.charged.emit(charge);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  private loadItems() {
    this.itemsLoading = true;
    this.itemsError = null;
    this.fees.listItems({ page: 1, limit: 100 }).subscribe({
      next: (result) => {
        this.itemsLoading = false;
        this.items = result.items.filter((item) => !item.archived_at);
      },
      error: (error: unknown) => {
        this.itemsLoading = false;
        this.items = [];
        this.itemsError = error instanceof ApiError ? error.message : 'We could not load the price list.';
      },
    });
  }

  private fillFromItem() {
    const item = this.chosenItem;
    this.edited('price_item_id');
    if (!item) return;
    this.expiresTouched = false;
    this.form.patchValue(
      {
        amount: item.price,
        lessons: item.lessons ? String(item.lessons) : '',
        expires: item.kind === 'package' ? this.expiryFor(item) : '',
      },
      { emitEvent: false },
    );
  }

  private expiryFor(item: PriceItem): string {
    return defaultExpiry(this.form.controls.chargedOn.value, item.valid_for, item.valid_unit) ?? '';
  }

  private onFailure(error: unknown) {
    this.submitting = false;
    this.form.enable({ emitEvent: false });

    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not add this charge. Please try again.';
      return;
    }

    switch (error.status) {
      case 400:
        this.applyIssues(error);
        return;
      case 403:
        this.errorMessage =
          'You are not assigned to this branch, so you cannot charge here. ' +
          'Ask an admin at your school about your branch assignments.';
        return;
      case 404:
        this.errorMessage = 'This student, enrollment or item is no longer available. Close this and reload the page.';
        return;
      case 409:
        this.errorMessage = 'This item was taken off the price list. Close this and pick another.';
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
      const field = issue.path.split('.').pop() as Field;
      const placeable = FIELDS.includes(field) && (field !== 'enrollment_id' || this.choosesBranch);
      if (placeable) found[field] = issue.message;
      else unplaced = true;
    }

    this.serverErrors = found;
    if (unplaced) this.errorMessage = error.message;
  }
}
