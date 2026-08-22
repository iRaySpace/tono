import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { InputFieldComponent } from '../../../../../shared/components/form/input/input-field.component';
import { LabelComponent } from '../../../../../shared/components/form/label/label.component';
import { SelectComponent } from '../../../../../shared/components/form/select/select.component';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import {
  Profile,
  ProfileStatus,
  TenantRole,
  UpdateStaffInput,
} from '../../../staff.types';
import { StaffService } from '../../../services/staff.service';

/**
 * `PATCH /profiles/:id`, sending a diff.
 *
 * Separate from the invite modal rather than one component behind an `isEdit`
 * flag: invite carries `email` and `branch_ids` and no `status`; this carries
 * `status`, may never send `branch_ids`, and sends only what moved.
 *
 * The diff is the whole point. An empty body is a 400 rather than a no-op, and
 * a Save that silently closes the modal looks exactly like a save that
 * happened — so Save is disabled until something actually changes.
 *
 * **Role and Status are absent on your own row.** The server only stops the
 * *last* admin, so with a second admin present, demoting yourself succeeds and
 * locks you out with no way back in from inside the app. That is the one place
 * this UI is deliberately stricter than the API.
 */
@Component({
  selector: 'app-staff-form-modal',
  imports: [
    ModalComponent,
    LabelComponent,
    InputFieldComponent,
    SelectComponent,
    ReactiveFormsModule,
  ],
  templateUrl: './staff-form-modal.component.html',
})
export class StaffFormModalComponent {

  private readonly fb = inject(FormBuilder);
  private readonly staff = inject(StaffService);

  @Input() isOpen = false;

  /** The row being edited. `null` renders nothing — there is no create here. */
  @Input() profile: Profile | null = null;

  /** Whether this row is the signed-in person's own. See the class comment. */
  @Input() isSelf = false;

  @Output() saved = new EventEmitter<Profile>();
  @Output() cancelled = new EventEmitter<void>();

  /** A 404: the row is gone, and the page's list is out of date. */
  @Output() gone = new EventEmitter<void>();

  /**
   * Limits are the server's, to the character.
   *
   * The three "required" fields are guarded conditionally rather than with
   * `Validators.required`: every name column on `profiles` is nullable, so a
   * row can legitimately arrive with no last name, and a hard `required` would
   * block editing that person's phone number until someone invented a surname
   * for them. `clearGuard` only refuses *clearing* a value that is there.
   */
  readonly form = this.fb.nonNullable.group({
    first_name: ['', [this.clearGuard('first_name'), Validators.maxLength(80)]],
    middle_name: ['', [Validators.maxLength(80)]],
    last_name: ['', [this.clearGuard('last_name'), Validators.maxLength(80)]],
    email: [
      '',
      [this.clearGuard('email'), Validators.email, Validators.maxLength(320)],
    ],
    phone_no: ['', [Validators.pattern(PHONE_INPUT)]],
    role: ['staff' as TenantRole, [Validators.required]],
    status: ['active' as ProfileStatus, [Validators.required]],
  });

  submitting = false;

  /** A form-level banner. Field-level problems go on the control instead. */
  errorMessage: string | null = null;

  /** Set when the failure is worth a second try with the same values. */
  retryable = false;

  private attempted = false;
  private serverErrors: Partial<Record<ControlName, string>> = {};

  readonly roleOptions = [
    { value: 'staff', label: 'Staff' },
    { value: 'admin', label: 'Admin' },
  ];

  readonly statusOptions = [
    { value: 'active', label: 'Active' },
    { value: 'inactive', label: 'Inactive' },
  ];

  /**
   * Whether Save has anything to do. Only true once a field actually moved, so
   * the button is what says "nothing to save here" rather than letting someone
   * press it and watch the modal close as though something happened.
   */
  get canSave(): boolean {
    if (this.submitting || !this.profile) return false;
    return this.patchFor(this.profile) !== null;
  }

  /** Reset when the modal opens, so one person's values never leak into the next. */
  ngOnChanges() {
    if (!this.isOpen) return;

    this.attempted = false;
    this.submitting = false;
    this.errorMessage = null;
    this.retryable = false;
    this.serverErrors = {};

    this.form.reset(this.profile ? toFormValue(this.profile) : EMPTY_FORM);

    // `platform_admin` can appear in the roster but cannot be *assigned*, so
    // the select has no option for it; disabling the pair keeps this form from
    // silently proposing a demotion nobody asked for.
    const editable = !this.isSelf && this.profile?.role !== 'platform_admin';

    if (editable) {
      this.form.controls.role.enable();
      this.form.controls.status.enable();
    } else {
      this.form.controls.role.disable();
      this.form.controls.status.disable();
    }
  }

  /** Whether the Role and Status controls are offered at all. */
  get canChangeAuthority(): boolean {
    return !this.isSelf && this.profile?.role !== 'platform_admin';
  }

  onRoleChange(role: string) {
    this.form.controls.role.setValue(role as TenantRole);
    this.clearServerError('role');
  }

  onStatusChange(status: string) {
    this.form.controls.status.setValue(status as ProfileStatus);
    this.clearServerError('status');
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
    if (errors['notClearable']) return `${LABELS[field]} cannot be cleared.`;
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

    const profile = this.profile;
    if (!profile) return;

    const body = this.patchFor(profile);

    // Belt and braces: Save is already disabled when nothing moved, and an
    // empty PATCH body is a 400 rather than a no-op.
    if (!body || this.submitting) return;

    this.submitting = true;

    this.staff.update(profile.id, body).subscribe({
      next: (updated) => {
        this.submitting = false;
        this.saved.emit(updated);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  /**
   * A diff against the loaded row, or `null` when nothing moved.
   *
   * Clearing Middle name or Phone sends an explicit `null` rather than omitting
   * the key: the server reads absence as "leave it alone" and `null` as "clear
   * this column", and those are different intentions.
   *
   * `branch_ids` is never here. `.strict()` makes it a 400, and assignments
   * have their own endpoint precisely so that one dialog cannot half-succeed.
   */
  private patchFor(profile: Profile): UpdateStaffInput | null {
    const value = this.trimmed();
    const body: UpdateStaffInput = {};

    for (const field of NON_CLEARABLE) {
      // A blank here is either "was already blank" or a clear the validators
      // have refused; either way there is nothing to send.
      if (!value[field]) continue;
      if (value[field] !== (profile[field] ?? '')) body[field] = value[field];
    }

    for (const field of CLEARABLE) {
      const next = value[field] === '' ? null : value[field];
      if (next !== profile[field]) body[field] = next;
    }

    if (this.canChangeAuthority) {
      const raw = this.form.getRawValue();
      if (raw.role !== profile.role) body.role = raw.role;
      if (raw.status !== profile.status) body.status = raw.status;
    }

    return Object.keys(body).length === 0 ? null : body;
  }

  private trimmed(): Record<TextControl, string> {
    const raw = this.form.getRawValue();
    const trimmed = {} as Record<TextControl, string>;

    for (const key of TEXT_CONTROLS) {
      trimmed[key] = raw[key].trim();
    }

    return trimmed;
  }

  /**
   * Refuses to blank out a field that currently holds something.
   *
   * `updateProfileSchema` is `.partial()`, so an omitted name is fine — but a
   * name that *is* sent must be 1–80 characters. Clearing one is therefore not
   * a thing the API can do, and saying so here beats a 400.
   */
  private clearGuard(field: 'first_name' | 'last_name' | 'email'): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      if ((control.value as string).trim()) return null;
      return this.profile?.[field]?.trim() ? { notClearable: true } : null;
    };
  }

  private onFailure(error: unknown) {
    this.submitting = false;

    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not save these changes. Please try again.';
      this.retryable = true;
      return;
    }

    switch (error.status) {
      case 409:
        // The last active admin. Verbatim, because the server's message names
        // the remedy — promote someone else first — and nothing composed here
        // would say it better.
        this.errorMessage = error.message;
        return;

      case 400:
        this.applyIssues(error);
        return;

      case 404:
        this.errorMessage = 'That account is no longer available.';
        this.gone.emit();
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
      // Paths arrive prefixed with the request part: `body.first_name`.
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
  | 'first_name'
  | 'middle_name'
  | 'last_name'
  | 'email'
  | 'phone_no'
  | 'role'
  | 'status';

const TEXT_CONTROLS = [
  'first_name',
  'middle_name',
  'last_name',
  'email',
  'phone_no',
] as const;

type TextControl = (typeof TEXT_CONTROLS)[number];

/** Sendable only with a value: the schema's `min(1)` rejects `""`. */
const NON_CLEARABLE = ['first_name', 'last_name', 'email'] as const;

/** Sendable as an explicit `null`, which is how the server clears a column. */
const CLEARABLE = ['middle_name', 'phone_no'] as const;

const EMPTY_FORM = {
  first_name: '',
  middle_name: '',
  last_name: '',
  email: '',
  phone_no: '',
  role: 'staff' as TenantRole,
  status: 'active' as ProfileStatus,
};

/** Nullable columns become `''` in the form; `patchFor` turns them back. */
function toFormValue(profile: Profile) {
  return {
    first_name: profile.first_name ?? '',
    middle_name: profile.middle_name ?? '',
    last_name: profile.last_name ?? '',
    email: profile.email ?? '',
    phone_no: profile.phone_no ?? '',
    // `platform_admin` has no option in the select; the control is disabled in
    // that case, so the value it holds is never read.
    role: (profile.role === 'admin' ? 'admin' : 'staff') as TenantRole,
    status: profile.status,
  };
}

const LABELS: Record<ControlName, string> = {
  first_name: 'First name',
  middle_name: 'Middle name',
  last_name: 'Last name',
  email: 'Email',
  phone_no: 'Phone number',
  role: 'Role',
  status: 'Status',
};
