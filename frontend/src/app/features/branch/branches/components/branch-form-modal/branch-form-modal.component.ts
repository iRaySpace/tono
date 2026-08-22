import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { InputFieldComponent } from '../../../../../shared/components/form/input/input-field.component';
import { LabelComponent } from '../../../../../shared/components/form/label/label.component';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { Branch, CreateBranchInput, UpdateBranchInput } from '../../../branch.types';
import { BranchService } from '../../../services/branch.service';

/**
 * Create *and* edit, keyed by `branch`. The field list is identical and the only
 * differences are the title, the button label, and POST versus PATCH — two
 * components would mean two places to update when the schema moves.
 *
 * Validators mirror `branch.schema.ts` exactly, which is what makes a 400 from
 * this form meaningful: it means the client and the server have drifted, not
 * that a person typed something odd. Same rule as `organization-form`.
 *
 * There is no country field. The server fills `country` from the organization's
 * `default_country`, and this app cannot read that value — `GET /me` returns a
 * narrowed organization without it. A free-text box would let someone type "PH"
 * where the org holds "Philippines", which misses `dialingCode()`'s lookup and
 * makes the server reject an otherwise valid local phone number.
 */
@Component({
  selector: 'app-branch-form-modal',
  imports: [ModalComponent, LabelComponent, InputFieldComponent, ReactiveFormsModule],
  templateUrl: './branch-form-modal.component.html',
})
export class BranchFormModalComponent {

  private readonly fb = inject(FormBuilder);
  private readonly branches = inject(BranchService);

  @Input() isOpen = false;

  /** `null` creates; a row edits it. */
  @Input() branch: Branch | null = null;

  @Output() saved = new EventEmitter<Branch>();
  @Output() cancelled = new EventEmitter<void>();

  /** Limits are the server's, to the character. */
  readonly form = this.fb.nonNullable.group({
    branch_name: ['', [Validators.required, Validators.maxLength(120)]],
    line_1: ['', [Validators.required, Validators.maxLength(200)]],
    line_2: ['', [Validators.maxLength(200)]],
    city_town: ['', [Validators.required, Validators.maxLength(120)]],
    province: ['', [Validators.required, Validators.maxLength(120)]],
    zip_code: ['', [Validators.maxLength(20)]],
    phone_no: ['', [Validators.pattern(PHONE_INPUT)]],
    email: ['', [Validators.email, Validators.maxLength(320)]],
  });

  submitting = false;

  /** A form-level banner. Field-level problems go on the control instead. */
  errorMessage: string | null = null;

  /** Set when the failure is worth a second try with the same values. */
  retryable = false;

  private attempted = false;
  private serverErrors: Partial<Record<ControlName, string>> = {};

  get isEdit(): boolean {
    return this.branch !== null;
  }

  /**
   * Whether Save has anything to do. Creating always does; editing does only
   * once a field actually moved, so the button is the affordance that says
   * "nothing to save here" rather than letting someone press it and watch the
   * modal close as though something happened.
   */
  get canSave(): boolean {
    if (this.submitting) return false;
    return this.branch === null || this.patchFor(this.branch) !== null;
  }

  /** Reset when the modal opens, so a cancelled edit does not leak into the next. */
  ngOnChanges() {
    if (!this.isOpen) return;

    this.attempted = false;
    this.submitting = false;
    this.errorMessage = null;
    this.retryable = false;
    this.serverErrors = {};

    this.form.reset(this.branch ? toFormValue(this.branch) : EMPTY_FORM);
  }

  showError(field: ControlName): boolean {
    if (this.serverErrors[field]) return true;
    const control = this.form.controls[field];
    return control.invalid && (control.touched || this.attempted);
  }

  errorFor(field: ControlName): string | undefined {
    const fromServer = this.serverErrors[field];
    if (fromServer) return fromServer;

    if (!this.showError(field)) return undefined;

    const errors = this.form.controls[field].errors ?? {};
    if (errors['required']) return `${LABELS[field]} is required.`;
    if (errors['maxlength'])
      return `${LABELS[field]} must be ${errors['maxlength'].requiredLength} characters or fewer.`;
    if (errors['email']) return 'Enter a valid email address.';
    if (errors['pattern'])
      return 'Enter a phone number using digits, spaces, dashes or parentheses.';
    return 'This value is invalid.';
  }

  /** Server-side errors are stale the moment the person edits anything. */
  clearServerError(field: ControlName) {
    if (this.serverErrors[field]) {
      this.serverErrors = { ...this.serverErrors, [field]: undefined };
    }
  }

  onSubmit() {
    this.attempted = true;
    this.errorMessage = null;
    this.retryable = false;

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const branch = this.branch;
    const request = branch
      ? this.patchFor(branch)
      : { kind: 'create' as const, body: this.createBody() };

    // Belt and braces: the Save button is already disabled when there is
    // nothing to send, and an empty PATCH body is a 400 rather than a no-op.
    if (!request) return;

    this.submitting = true;

    const call =
      request.kind === 'create'
        ? this.branches.create(request.body)
        : this.branches.update(branch!.id, request.body);

    call.subscribe({
      next: (saved) => {
        this.submitting = false;
        this.saved.emit(saved);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  /** Only the non-empty fields; `.strict()` prefers an absent key to `""`. */
  private createBody(): CreateBranchInput {
    const value = this.trimmed();

    return {
      branch_name: value.branch_name,
      line_1: value.line_1,
      city_town: value.city_town,
      province: value.province,
      ...(value.line_2 ? { line_2: value.line_2 } : {}),
      ...(value.zip_code ? { zip_code: value.zip_code } : {}),
      // Exactly as typed: the server normalizes to E.164, and a second
      // normalizer here would be a second answer to the same question.
      ...(value.phone_no ? { phone_no: value.phone_no } : {}),
      ...(value.email ? { email: value.email } : {}),
    };
  }

  /**
   * A diff against the loaded row, or `null` when nothing moved.
   *
   * Clearing an optional field sends an explicit `null` rather than omitting
   * the key: the server reads absence as "leave it alone" and `null` as "clear
   * this column", and those are different intentions.
   */
  private patchFor(branch: Branch): { kind: 'update'; body: UpdateBranchInput } | null {
    const value = this.trimmed();
    const body: UpdateBranchInput = {};

    for (const field of REQUIRED_FIELDS) {
      if (value[field] !== branch[field]) body[field] = value[field];
    }

    for (const field of OPTIONAL_FIELDS) {
      const next = value[field] === '' ? null : value[field];
      if (next !== branch[field]) body[field] = next;
    }

    return Object.keys(body).length === 0 ? null : { kind: 'update', body };
  }

  private trimmed(): Record<ControlName, string> {
    const raw = this.form.getRawValue();
    const trimmed = {} as Record<ControlName, string>;

    for (const key of Object.keys(raw) as ControlName[]) {
      trimmed[key] = raw[key].trim();
    }

    return trimmed;
  }

  private onFailure(error: unknown) {
    this.submitting = false;

    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not save this branch. Please try again.';
      this.retryable = true;
      return;
    }

    switch (error.status) {
      case 409:
        // On this route a CONFLICT can only be the unique branch name. The
        // *delete* route's 409 means something else entirely, which is why the
        // two are told apart by which call failed rather than by the message.
        this.serverErrors = {
          branch_name: 'A branch with that name already exists.',
        };
        return;

      case 400:
        // Shouldn't happen — the validators above are the real guard — so when
        // it does, put the server's own words on the offending control.
        this.applyIssues(error);
        return;

      case 404:
        this.errorMessage = 'That branch is no longer available.';
        return;

      case 429:
        this.errorMessage = 'Too many attempts. Please wait a few minutes and try again.';
        this.retryable = true;
        return;

      default:
        this.errorMessage = error.message;
        this.retryable = error.isTransient;
        return;
    }
  }

  private applyIssues(error: ApiError) {
    const issues = toIssues(error.details);
    const found: Partial<Record<ControlName, string>> = {};
    let matched = false;

    for (const issue of issues) {
      // Paths arrive prefixed with the request part: `body.branch_name`.
      const field = issue.path.split('.').pop() as ControlName | undefined;
      if (field && field in this.form.controls) {
        found[field] = issue.message;
        matched = true;
      }
    }

    this.serverErrors = found;
    if (!matched) this.errorMessage = error.message;
  }
}

/** Matches `PHONE_INPUT_REGEX` in the server's `common/schema.ts`. */
const PHONE_INPUT = /^\+?[0-9][0-9\s\-().]{4,24}$/;

type ControlName =
  | 'branch_name'
  | 'line_1'
  | 'line_2'
  | 'city_town'
  | 'province'
  | 'zip_code'
  | 'phone_no'
  | 'email';

const REQUIRED_FIELDS = ['branch_name', 'line_1', 'city_town', 'province'] as const;
const OPTIONAL_FIELDS = ['line_2', 'zip_code', 'phone_no', 'email'] as const;

const EMPTY_FORM: Record<ControlName, string> = {
  branch_name: '',
  line_1: '',
  line_2: '',
  city_town: '',
  province: '',
  zip_code: '',
  phone_no: '',
  email: '',
};

/** Nullable columns become `''` in the form; `patchFor` turns them back. */
function toFormValue(branch: Branch): Record<ControlName, string> {
  return {
    branch_name: branch.branch_name,
    line_1: branch.line_1,
    line_2: branch.line_2 ?? '',
    city_town: branch.city_town,
    province: branch.province,
    zip_code: branch.zip_code ?? '',
    phone_no: branch.phone_no ?? '',
    email: branch.email ?? '',
  };
}

const LABELS: Record<ControlName, string> = {
  branch_name: 'Branch name',
  line_1: 'Address line 1',
  line_2: 'Address line 2',
  city_town: 'City or town',
  province: 'Province',
  zip_code: 'ZIP code',
  phone_no: 'Phone number',
  email: 'Email',
};
