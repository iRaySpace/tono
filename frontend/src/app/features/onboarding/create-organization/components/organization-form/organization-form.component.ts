import { Component, EventEmitter, Output, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { LabelComponent } from '../../../../../shared/components/form/label/label.component';
import { InputFieldComponent } from '../../../../../shared/components/form/input/input-field.component';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { OnboardingService } from '../../../services/onboarding.service';
import { CreateOrganizationInput, Organization } from '../../../onboarding.types';

/**
 * One required field, and it stays that way. Every extra field on this screen
 * is a person who doesn't finish, and everything else about a school is
 * editable later under `PATCH /organization`.
 *
 * Same pattern as `signup-form`: reactive forms over the shared
 * `ControlValueAccessor` inputs, error text derived from the model.
 */
@Component({
  selector: 'app-organization-form',
  imports: [LabelComponent, InputFieldComponent, ReactiveFormsModule, RouterModule],
  templateUrl: './organization-form.component.html',
})
export class OrganizationFormComponent {

  private readonly fb = inject(FormBuilder);
  private readonly onboarding = inject(OnboardingService);

  readonly form = this.fb.nonNullable.group({
    // Limits mirror the backend's Zod schema so the client is the real guard
    // and a 400 here means the two drifted.
    name: ['', [Validators.required, Validators.maxLength(120)]],
    first_name: ['', [Validators.maxLength(80)]],
    last_name: ['', [Validators.maxLength(80)]],
  });

  /** Emitted once the school exists *and* `GET /me` has been re-read. */
  @Output() created = new EventEmitter<Organization>();

  /** The 409 that isn't an error: this account already has a school. */
  @Output() alreadyProvisioned = new EventEmitter<void>();

  submitting = false;

  /** A page-level banner. Field-level problems go on the control instead. */
  errorMessage: string | null = null;

  /** Set when the failure is worth a second try with the same values. */
  retryable = false;

  /** True while the address is unconfirmed — a link out, not just a message. */
  needsVerification = false;

  private attempted = false;
  private serverErrors: Partial<Record<ControlName, string>> = {};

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
    return 'This value is invalid.';
  }

  onSubmit() {
    this.attempted = true;
    this.reset();

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting = true;
    this.onboarding.createOrganization(this.payload()).subscribe({
      next: (organization) => {
        this.submitting = false;
        this.created.emit(organization);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  /** Optional names are omitted rather than sent as `""`. */
  private payload(): CreateOrganizationInput {
    const { name, first_name, last_name } = this.form.getRawValue();

    return {
      name: name.trim(),
      ...(first_name.trim() ? { first_name: first_name.trim() } : {}),
      ...(last_name.trim() ? { last_name: last_name.trim() } : {}),
    };
  }

  private onFailure(error: unknown) {
    this.submitting = false;

    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not create your school. Please try again.';
      this.retryable = true;
      return;
    }

    switch (error.status) {
      case 403:
        // Two causes, one status: an unconfirmed address (fixable, and the only
        // one worth a link) or an account with no email at all (a dead end).
        this.needsVerification = /confirm/i.test(error.message);
        this.errorMessage = error.message;
        return;

      case 409:
        this.onConflict(error);
        return;

      case 429:
        this.errorMessage =
          'Too many attempts. Please wait a few minutes and try again.';
        this.retryable = true;
        return;

      case 400:
        // Shouldn't happen — the validators above are the real guard — so when
        // it does, put the server's own words on the offending control.
        this.applyIssues(error);
        return;

      default:
        this.errorMessage = error.message;
        this.retryable = error.isTransient;
        return;
    }
  }

  /**
   * `CONFLICT` covers two very different things — "you already have a school"
   * and "we couldn't derive a free handle from that name" — and the backend
   * gives them the same code.
   *
   * Rather than matching on the message, re-ask `GET /me`: only the first case
   * leaves this account provisioned. A double-submit and a stale tab both land
   * here, and treating either as an error strands someone whose school exists.
   */
  private onConflict(error: ApiError) {
    this.submitting = true;

    this.onboarding.recheckSession().subscribe({
      next: (state) => {
        this.submitting = false;

        if (state === 'ready') {
          this.alreadyProvisioned.emit();
          return;
        }

        if (state === 'unreachable') {
          // The recheck is the only thing that tells the two 409s apart, and it
          // came back knowing nothing. Blaming the name would be a guess
          // presented as a fact, on the one field they cannot fix by retrying.
          this.errorMessage =
            'We could not reach the server to check. Please try again.';
          this.retryable = true;
          return;
        }

        this.serverErrors = {
          name: 'That name is taken. Try a variation.',
        };
      },
      error: () => {
        this.submitting = false;
        this.errorMessage = error.message;
        this.retryable = true;
      },
    });
  }

  private applyIssues(error: ApiError) {
    const issues = toIssues(error.details);
    let matched = false;

    for (const issue of issues) {
      // Paths arrive prefixed with the request part: `body.name`.
      const field = issue.path.split('.').pop() as ControlName | undefined;
      if (field && field in this.form.controls) {
        this.serverErrors[field] = issue.message;
        matched = true;
      }
    }

    if (!matched) this.errorMessage = error.message;
  }

  /** Server-side errors are stale the moment the person edits anything. */
  clearServerError(field: ControlName) {
    if (this.serverErrors[field]) {
      this.serverErrors = { ...this.serverErrors, [field]: undefined };
    }
  }

  private reset() {
    this.errorMessage = null;
    this.retryable = false;
    this.needsVerification = false;
    this.serverErrors = {};
  }
}

type ControlName = 'name' | 'first_name' | 'last_name';

const LABELS: Record<ControlName, string> = {
  name: 'School name',
  first_name: 'First name',
  last_name: 'Last name',
};
