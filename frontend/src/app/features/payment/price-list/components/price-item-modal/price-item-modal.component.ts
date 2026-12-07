import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { FeeKind, PriceItem, PriceItemInput, ValidUnit } from '../../../fee.types';
import { amountError, currencySymbol, formatMoney } from '../../../payment-format';
import { FeeService } from '../../../services/fee.service';

/** Every key the body can carry, so a 400's `body.<key>` can find its control. */
const FIELDS = ['kind', 'name', 'price', 'lessons', 'valid_for', 'valid_unit'] as const;
type Field = (typeof FIELDS)[number];

const NAME_MAX = 80;

/**
 * Adding or changing one price-list item. Admins only: the page shows the
 * buttons that open it to nobody else, and the server answers 403 regardless.
 *
 * - **A change reaches only charges made after it.** Each charge keeps its own
 *   copy of the price and lessons (D6), and the form says so when the item has
 *   been charged.
 * - **The kind is locked once charged.** A fee that was sold cannot become a
 *   package after the fact.
 * - **A fee sends no lessons and no validity,** and a package sends a validity
 *   only when it has one: `.strict()` refuses the rest.
 */
@Component({
  selector: 'app-price-item-modal',
  imports: [ModalComponent, ReactiveFormsModule],
  templateUrl: './price-item-modal.component.html',
})
export class PriceItemModalComponent implements OnChanges {

  private readonly fees = inject(FeeService);
  private readonly session = inject(SessionStore);

  @Input() isOpen = false;
  /** The item to change, or `null` to add one. */
  @Input() item: PriceItem | null = null;

  @Output() saved = new EventEmitter<PriceItem>();
  @Output() cancelled = new EventEmitter<void>();

  readonly kinds: { value: FeeKind; label: string }[] = [
    { value: 'package', label: 'Lesson package' },
    { value: 'fee', label: 'One-off fee' },
  ];

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true }),
    price: new FormControl('', { nonNullable: true }),
    lessons: new FormControl('8', { nonNullable: true }),
    validFor: new FormControl('', { nonNullable: true }),
    validUnit: new FormControl<ValidUnit>('months', { nonNullable: true }),
  });

  kind: FeeKind = 'package';
  submitting = false;
  attempted = false;
  errorMessage: string | null = null;
  private serverErrors: Partial<Record<Field, string>> = {};

  get isEdit(): boolean {
    return this.item !== null;
  }

  /** Charged items keep their kind: the charges made from them already have it. */
  get kindLocked(): boolean {
    return (this.item?.charge_count ?? 0) > 0;
  }

  get currency(): string {
    return this.item?.currency ?? this.session.organization()?.currency ?? 'PHP';
  }

  get locale(): string {
    return this.session.organization()?.locale ?? 'en-PH';
  }

  get symbol(): string {
    return currencySymbol(this.currency, this.locale);
  }

  get isPackage(): boolean {
    return this.kind === 'package';
  }

  get nameError(): string | null {
    if (this.serverErrors.name) return this.serverErrors.name;
    return this.attempted && !this.form.controls.name.value.trim() ? 'Give the item a name.' : null;
  }

  private get priceProblem(): string | null {
    return amountError(this.form.controls.price.value, this.currency);
  }

  get priceMessage(): string | null {
    if (this.serverErrors.price) return this.serverErrors.price;
    const problem = this.priceProblem;
    if (!problem) return null;
    return this.attempted || this.form.controls.price.value.trim() !== '' ? problem : null;
  }

  get pricePreview(): string | null {
    return this.priceProblem
      ? null
      : formatMoney(this.form.controls.price.value.trim(), this.currency, this.locale);
  }

  private get lessonsBad(): boolean {
    return this.isPackage && !/^(100|[1-9]\d?)$/.test(this.form.controls.lessons.value.trim());
  }

  get lessonsError(): string | null {
    if (this.serverErrors.lessons) return this.serverErrors.lessons;
    return this.attempted && this.lessonsBad ? 'A whole number from 1 to 100.' : null;
  }

  private get validBad(): boolean {
    const value = this.form.controls.validFor.value.trim();
    return this.isPackage && value !== '' && !/^([1-9]\d?)$/.test(value);
  }

  get validError(): string | null {
    if (this.serverErrors.valid_for) return this.serverErrors.valid_for;
    if (this.serverErrors.valid_unit) return this.serverErrors.valid_unit;
    return this.attempted && this.validBad ? 'A whole number from 1 to 99, or leave it empty.' : null;
  }

  /** The note an edit carries when charges were already made from the item. */
  get editNote(): string | null {
    const count = this.item?.charge_count ?? 0;
    if (count === 0) return null;
    return count === 1
      ? 'Changes apply to charges made from now on. The charge already made keeps the price and lessons it had.'
      : `Changes apply to charges made from now on. The ${count} charges already made keep the price and lessons they had.`;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (!this.isOpen || !changes['isOpen']) return;

    const item = this.item;
    this.kind = item?.kind ?? 'package';
    this.form.reset({
      name: item?.name ?? '',
      price: item?.price ?? '',
      lessons: item?.lessons ? String(item.lessons) : '8',
      validFor: item?.valid_for ? String(item.valid_for) : '',
      validUnit: item?.valid_unit ?? 'months',
    });
    this.form.enable({ emitEvent: false });
    this.submitting = false;
    this.attempted = false;
    this.errorMessage = null;
    this.serverErrors = {};
  }

  pick(kind: FeeKind) {
    if (this.kindLocked || this.submitting) return;
    this.kind = kind;
    this.edited('kind');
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
    const name = this.form.controls.name.value.trim();
    if (!name || this.priceProblem || this.lessonsBad || this.validBad) return;

    const raw = this.form.getRawValue();
    const body: PriceItemInput = { kind: this.kind, name: name.slice(0, NAME_MAX), price: raw.price.trim() };
    if (this.isPackage) {
      body.lessons = Number(raw.lessons.trim());
      if (raw.validFor.trim()) {
        body.valid_for = Number(raw.validFor.trim());
        body.valid_unit = raw.validUnit;
      }
    }

    this.submitting = true;
    this.form.disable({ emitEvent: false });
    const write = this.item ? this.fees.updateItem(this.item.id, body) : this.fees.createItem(body);

    write.subscribe({
      next: (item) => {
        this.submitting = false;
        this.form.enable({ emitEvent: false });
        this.saved.emit(item);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  kindClasses(value: FeeKind): string {
    const on = this.kind === value;
    return (on ? SELECTED : UNSELECTED) + (this.kindLocked && !on ? ' opacity-45' : '');
  }

  private onFailure(error: unknown) {
    this.submitting = false;
    this.form.enable({ emitEvent: false });

    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not save this item. Please try again.';
      return;
    }

    switch (error.status) {
      case 400:
        this.applyIssues(error);
        return;
      case 403:
        this.errorMessage = 'Only admins change the price list.';
        return;
      case 404:
        this.errorMessage = 'This item is no longer on the price list. Close this and reload the page.';
        return;
      case 409:
        // With the kind locked in the form, a 409 here is a name another
        // item already has.
        this.serverErrors = { name: 'Another item on the price list already has this name.' };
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
      if (FIELDS.includes(field) && field !== 'kind') found[field] = issue.message;
      else unplaced = true;
    }

    this.serverErrors = found;
    if (unplaced) this.errorMessage = error.message;
  }
}

const SELECTED =
  'border-brand-500 bg-brand-50 text-brand-600 dark:border-brand-400 dark:bg-brand-500/15 dark:text-brand-400';

const UNSELECTED =
  'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-white/[0.03]';
