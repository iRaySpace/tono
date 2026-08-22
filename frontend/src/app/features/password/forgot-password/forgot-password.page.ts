import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthFailure } from '../../../core/auth/auth.types';
import { AuthPageLayoutComponent } from '../../../shared/layout/auth-page-layout/auth-page-layout.component';
import { LabelComponent } from '../../../shared/components/form/label/label.component';
import { InputFieldComponent } from '../../../shared/components/form/input/input-field.component';

/** Seconds between requests, for the same reason `/verify-email` has one. */
const COOLDOWN_SECONDS = 60;

/**
 * "Forgot password?" — the destination of a link that has existed in
 * `signin-form.component.html` since sign-in shipped and pointed at the 404
 * page until now.
 *
 * **The confirmation is identical whether or not the address has an account.**
 * Supabase already answers success either way, and rendering anything
 * different would turn this form into an account-existence oracle — the same
 * rule that keeps `signUp`'s banner and `invalid_credentials`' copy vague.
 *
 * Unlike the staff invite, the recovery link carries its own `redirectTo`, so
 * this flow does not depend on the project's single Site URL. It does need the
 * origin in Supabase's Additional Redirect URLs, or the link silently falls
 * back to Site URL and appears to do nothing.
 */
@Component({
  selector: 'app-forgot-password',
  imports: [
    AuthPageLayoutComponent,
    LabelComponent,
    InputFieldComponent,
    ReactiveFormsModule,
    RouterModule,
  ],
  templateUrl: './forgot-password.page.html',
})
export class ForgotPasswordPage implements OnDestroy {

  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });

  readonly submitting = signal(false);
  readonly sent = signal(false);
  readonly cooldown = signal(0);
  readonly errorMessage = signal<string | null>(null);

  private attempted = signal(false);
  private timer?: ReturnType<typeof setInterval>;

  showError(): boolean {
    const control = this.form.controls.email;
    return control.invalid && (control.touched || this.attempted());
  }

  errorFor(): string | undefined {
    if (!this.showError()) return undefined;
    const errors = this.form.controls.email.errors ?? {};
    if (errors['required']) return 'Email is required.';
    return 'Enter a valid email address.';
  }

  onSubmit() {
    this.attempted.set(true);
    this.errorMessage.set(null);

    if (this.form.invalid || this.submitting() || this.cooldown() > 0) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);

    this.auth.requestPasswordReset(this.form.getRawValue().email).subscribe({
      next: () => {
        this.submitting.set(false);
        this.sent.set(true);
        this.startCooldown();
      },
      error: (error: unknown) => {
        this.submitting.set(false);
        this.errorMessage.set(
          error instanceof AuthFailure
            ? error.message
            : 'We could not send that email. Please try again.',
        );
        // Still cool down: the most likely failure here *is* the rate limit,
        // and letting them hammer the button only makes it worse.
        this.startCooldown();
      },
    });
  }

  private startCooldown() {
    clearInterval(this.timer);
    this.cooldown.set(COOLDOWN_SECONDS);

    this.timer = setInterval(() => {
      const remaining = this.cooldown() - 1;
      this.cooldown.set(remaining);
      if (remaining <= 0) clearInterval(this.timer);
    }, 1000);
  }

  ngOnDestroy() {
    clearInterval(this.timer);
  }
}
