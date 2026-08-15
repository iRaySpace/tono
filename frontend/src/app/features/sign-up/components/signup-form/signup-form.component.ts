import { Component, EventEmitter, Output, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { LabelComponent } from '../../../../shared/components/form/label/label.component';
import { InputFieldComponent } from '../../../../shared/components/form/input/input-field.component';
import { SignUpService } from '../../services/sign-up.service';
import { AuthFailure, SignUpResult } from '../../../../core/auth/auth.types';

/**
 * The whole left column of the sign-up screen. Reactive forms, so validation
 * lives on the model rather than in the template — and the shared input is a
 * `ControlValueAccessor`, which is what makes `formControlName` work on it.
 *
 * Only email and password: that is all Supabase registration takes.
 */
@Component({
  selector: 'app-signup-form',
  imports: [
    LabelComponent,
    InputFieldComponent,
    RouterModule,
    ReactiveFormsModule,
  ],
  templateUrl: './signup-form.component.html',
  styles: ``
})
export class SignupFormComponent {

  private readonly fb = inject(FormBuilder);
  private readonly signUpService = inject(SignUpService);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  /** Emitted on a successful submit, so the page owns where to go next. */
  @Output() signedUp = new EventEmitter<SignUpResult>();

  showPassword = false;
  submitting = false;
  errorMessage: string | null = null;

  /** Set once the account exists; also what the confirmation banner reads. */
  result: SignUpResult | null = null;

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
    if (errors['minlength']) return `Password must be at least ${errors['minlength'].requiredLength} characters.`;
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
    this.signUpService.signUp(this.form.getRawValue()).subscribe({
      next: (result) => {
        this.submitting = false;
        this.result = result;
        this.signedUp.emit(result);
      },
      error: (error: unknown) => {
        this.submitting = false;
        this.errorMessage =
          error instanceof AuthFailure
            ? error.message
            : 'We could not create your account. Please try again.';
        console.error('[sign-up] failed', error);
      },
    });
  }
}

const LABELS: Record<string, string> = {
  email: 'Email',
  password: 'Password',
};
