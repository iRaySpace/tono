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
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { Me, Profile, UpdateMeInput } from '../../../../../core/me/me.types';
import { MeService } from '../../../../../core/me/me.service';

/**
 * `PATCH /me`, sending a diff.
 *
 * A narrowing of `staff-form-modal.component.ts` rather than a second copy of
 * it: same diff-then-send shape, same `clearGuard`, same `applyIssues` — but
 * four editable fields instead of seven, and **no authority controls at all**.
 * Role and status are absent because the endpoint has no such keys; that is the
 * point of `PATCH /me` existing outside the admin gate.
 *
 * The diff is the whole point. An empty body is a 400 rather than a no-op, and
 * a Save that silently closes the modal looks exactly like a save that
 * happened — so Save is disabled until something actually changes.
 *
 * **Email is shown and disabled.** `updateMeSchema` has no `email` field and is
 * `.strict()`, so sending it — even unchanged — is a 400. Disabling the control
 * is the visible half of that; `patchFor` having no branch that can emit the
 * key is the half that matters.
 */
@Component({
  selector: 'app-account-form-modal',
  imports: [ModalComponent, LabelComponent, InputFieldComponent, ReactiveFormsModule],
  templateUrl: './account-form-modal.component.html',
})
export class AccountFormModalComponent {

  private readonly fb = inject(FormBuilder);
  private readonly me = inject(MeService);

  @Input() isOpen = false;

  /** The signed-in person's own row. `null` renders nothing. */
  @Input() profile: Profile | null = null;

  /** The full `Me` payload the write answered with — already the new identity. */
  @Output() saved = new EventEmitter<Me>();
  @Output() cancelled = new EventEmitter<void>();

  /**
   * Limits are the server's, to the character.
   *
   * The two required names are guarded conditionally rather than with
   * `Validators.required`: every name column on `profiles` is nullable, so a
   * row can legitimately arrive with no last name, and a hard `required` would
   * block editing your own phone number until you invented a surname for
   * yourself. `clearGuard` only refuses *clearing* a value that is there.
   */
  readonly form = this.fb.nonNullable.group({
    first_name: ['', [this.clearGuard('first_name'), Validators.maxLength(80)]],
    middle_name: ['', [Validators.maxLength(80)]],
    last_name: ['', [this.clearGuard('last_name'), Validators.maxLength(80)]],
    email: [''],
    phone_no: ['', [Validators.pattern(PHONE_INPUT)]],
  });

  submitting = false;

  /** A form-level banner. Field-level problems go on the control instead. */
  errorMessage: string | null = null;

  /** Set when the failure is worth a second try with the same values. */
  retryable = false;

  private attempted = false;
  private serverErrors: Partial<Record<ControlName, string>> = {};

  /**
   * Whether Save has anything to do. Only true once a field actually moved, so
   * the button is what says "nothing to save here" rather than letting someone
   * press it and watch the modal close as though something happened.
   */
  get canSave(): boolean {
    if (this.submitting || !this.profile) return false;
    return this.patchFor(this.profile) !== null;
  }

  /** Reset when the modal opens, so one edit never leaks into the next. */
  ngOnChanges() {
    if (!this.isOpen) return;

    this.attempted = false;
    this.submitting = false;
    this.errorMessage = null;
    this.retryable = false;
    this.serverErrors = {};

    this.form.reset(this.profile ? toFormValue(this.profile) : EMPTY_FORM);

    // Not a styling choice. There is no request this form can make that changes
    // the contact address, so the control is here to be read, never edited.
    this.form.controls.email.disable();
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
    if (errors['maxlength'])
      return `${LABELS[field]} must be ${errors['maxlength'].requiredLength} characters or fewer.`;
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

    this.me.update(body).subscribe({
      next: (updated) => {
        this.submitting = false;
        // The response *is* the new identity — profile and organization both.
        // Nothing here re-asks `GET /me`.
        this.saved.emit(updated);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  /**
   * A diff against the loaded row, or `null` when nothing moved.
   *
   * Clearing Middle name or Phone sends an explicit `null` rather than omitting
   * the key: the server reads absence as "leave this column alone" and `null`
   * as "clear this column", and those are different intentions.
   *
   * `email` is in neither list, so there is no branch here that can emit it.
   */
  private patchFor(profile: Profile): UpdateMeInput | null {
    const value = this.trimmed();
    const body: UpdateMeInput = {};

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
   * `updateMeSchema` is `.partial()`, so an omitted name is fine — but a name
   * that *is* sent must be 1–80 characters. Clearing one is therefore not a
   * thing the API can do, and saying so here beats a 400.
   */
  private clearGuard(field: 'first_name' | 'last_name'): ValidatorFn {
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
      case 400:
        this.applyIssues(error);
        return;

      case 401:
        // The token expired mid-edit. `SessionStore` is already listening to
        // Supabase and will move the app on its own; saying so beats a bare
        // "Unauthorized".
        this.errorMessage = 'Your session has expired. Sign in again to save this.';
        return;

      case 404:
        this.errorMessage = 'That account is no longer available.';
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

type ControlName = 'first_name' | 'middle_name' | 'last_name' | 'email' | 'phone_no';

const TEXT_CONTROLS = [
  'first_name',
  'middle_name',
  'last_name',
  'email',
  'phone_no',
] as const;

type TextControl = (typeof TEXT_CONTROLS)[number];

/** Sendable only with a value: the schema's `min(1)` rejects `""`. */
const NON_CLEARABLE = ['first_name', 'last_name'] as const;

/** Sendable as an explicit `null`, which is how the server clears a column. */
const CLEARABLE = ['middle_name', 'phone_no'] as const;

const EMPTY_FORM = {
  first_name: '',
  middle_name: '',
  last_name: '',
  email: '',
  phone_no: '',
};

/** Nullable columns become `''` in the form; `patchFor` turns them back. */
function toFormValue(profile: Profile) {
  return {
    first_name: profile.first_name ?? '',
    middle_name: profile.middle_name ?? '',
    last_name: profile.last_name ?? '',
    email: profile.email ?? '',
    phone_no: profile.phone_no ?? '',
  };
}

const LABELS: Record<ControlName, string> = {
  first_name: 'First name',
  middle_name: 'Middle name',
  last_name: 'Last name',
  email: 'Email',
  phone_no: 'Phone number',
};
