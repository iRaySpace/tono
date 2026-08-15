import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { LabelComponent } from '../../../../shared/components/form/label/label.component';
import { InputFieldComponent } from '../../../../shared/components/form/input/input-field.component';
import { SignInService } from '../../services/sign-in.service';
import { AuthFailure } from '../../../../core/auth/auth.types';

/**
 * The whole left column of the sign-in screen. Same pattern as `signup-form`:
 * reactive forms over the shared `ControlValueAccessor` inputs, a native
 * `type="submit"` button, and error text derived from the model rather than
 * written into the template.
 */
@Component({
  selector: 'app-signin-form',
  imports: [
    LabelComponent,
    InputFieldComponent,
    RouterModule,
    ReactiveFormsModule,
  ],
  templateUrl: './signin-form.component.html',
  styles: ``
})
export class SigninFormComponent {

  private readonly fb = inject(FormBuilder);
  private readonly signInService = inject(SignInService);

  /**
   * No `minLength` on the password. A length rule here would leak the password
   * policy and reject a valid legacy password locally instead of letting the
   * server answer. Sign-up owns the policy.
   */
  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  /**
   * A message from whatever sent the person here — today only the deactivated
   * account bounce. Shown above the form and cleared by a successful submit.
   */
  @Input() notice: string | null = null;

  /** Emitted on a successful submit, so the page owns where to go next. */
  @Output() signedIn = new EventEmitter<void>();

  /**
   * Sign-in failed because the address was never confirmed. Not really an
   * error — it is the `unverified` row of the state machine arriving through a
   * failed password grant instead of through a session, so the page sends them
   * to the same screen it would have.
   */
  @Output() needsVerification = new EventEmitter<string>();

  showPassword = false;
  submitting = false;
  errorMessage: string | null = null;

  /** Errors stay hidden until a field is touched or the form is submitted. */
  private attempted = false;

  togglePasswordVisibility() {
    this.showPassword = !this.showPassword;
  }

  showError(field: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || this.attempted);
  }

  errorFor(field: keyof typeof this.form.controls): string | undefined {
    if (!this.showError(field)) return undefined;

    const errors = this.form.controls[field].errors ?? {};
    if (errors['required']) return `${LABELS[field]} is required.`;
    if (errors['email']) return 'Enter a valid email address.';
    return 'This value is invalid.';
  }

  onSubmit() {
    this.attempted = true;
    this.errorMessage = null;

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting = true;
    this.signInService.signIn(this.form.getRawValue()).subscribe({
      next: () => {
        this.submitting = false;
        this.signedIn.emit();
      },
      error: (error: unknown) => {
        this.submitting = false;

        if (error instanceof AuthFailure && error.code === 'email_not_confirmed') {
          this.needsVerification.emit(this.form.getRawValue().email);
          return;
        }

        // The form keeps its values on failure — a rate limit or a typo in one
        // field shouldn't cost the other one.
        this.errorMessage =
          error instanceof AuthFailure
            ? error.message
            : 'We could not sign you in. Please try again.';
        console.error('[sign-in] failed', error);
      },
    });
  }
}

const LABELS: Record<string, string> = {
  email: 'Email',
  password: 'Password',
};
