import { Component, computed, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthFailure } from '../../../core/auth/auth.types';
import { SessionStore } from '../../../core/auth/session.store';
import { destinationFor } from '../../../core/guards/destinations';
import { AuthPageLayoutComponent } from '../../../shared/layout/auth-page-layout/auth-page-layout.component';
import { LabelComponent } from '../../../shared/components/form/label/label.component';
import { InputFieldComponent } from '../../../shared/components/form/input/input-field.component';

/** Which arrival this is. Only ever read from a query parameter we set. */
export type PasswordFlow = 'invite' | 'recovery';

/**
 * Where an account gets a credential — the only screen in this app that sets
 * one, and the reason the staff invite is no longer a one-way door.
 *
 * **There is no `/accept-invite` route, on purpose.** `inviteUserByEmail` is
 * called with no `redirectTo` (`backend/.../profile.repository.ts`), so the
 * invite link lands on the Supabase project's Site URL — `/` — carrying nothing
 * of ours. The forwarding is done by `needs_password` in `SessionStore` and the
 * ordinary guards instead, which is strictly better: a landing route only
 * catches the one visit that follows the link, while the state catches someone
 * who closed the tab and came back three days later.
 *
 * Which also means the flow is read from **`?flow=`, never from the URL
 * fragment**. `detectSessionInUrl: true` consumes and strips the fragment while
 * the Supabase client is being constructed, before any component exists — code
 * that sniffed `type=invite` out of `location.hash` would work when the dev
 * server was slow and fail when it was not. Recovery can carry the parameter
 * because we pass its `redirectTo` ourselves; the invite cannot, so the
 * parameterless arrival is the invite one.
 */
@Component({
  selector: 'app-set-password',
  imports: [
    AuthPageLayoutComponent,
    LabelComponent,
    InputFieldComponent,
    ReactiveFormsModule,
    RouterModule,
  ],
  templateUrl: './set-password.page.html',
})
export class SetPasswordPage {

  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly flow: PasswordFlow =
    this.route.snapshot.queryParamMap.get('flow') === 'recovery' ? 'recovery' : 'invite';

  /**
   * The same rules `signup-form` uses. The policy is not re-invented here — and
   * the server's own, which lives in the Supabase dashboard and may be
   * stricter, arrives as `weak_password` and is rendered verbatim.
   */
  readonly form = this.fb.nonNullable.group(
    {
      password: ['', [Validators.required, Validators.minLength(8)]],
      confirm: ['', [Validators.required]],
    },
    { validators: passwordsMatch },
  );

  readonly showPassword = signal(false);
  readonly submitting = signal(false);
  readonly done = signal(false);

  /** A server message that belongs to the password field itself. */
  readonly fieldError = signal<string | null>(null);

  /** Anything with no field of its own — an expired link, a rate limit. */
  readonly errorMessage = signal<string | null>(null);

  /** Whether to offer the way out of an expired link. */
  readonly expired = signal(false);

  /**
   * Whose account this is. Shown on both arrivals, not just recovery: an invite
   * link signs you in as whoever the admin typed, and someone who already has
   * an account here — a personal address, a shared machine — has no other way
   * to notice they are about to set a password on the wrong one.
   */
  readonly email = computed(() => this.session.session()?.user.email ?? null);

  readonly signingOut = signal(false);

  /**
   * Errors stay hidden until a field is touched or the form is submitted. A
   * signal rather than a plain field because the template reads it through
   * `mismatch()` and `showError()` — a plain field changes nothing the view is
   * subscribed to, so the message would only appear on the next unrelated
   * render.
   */
  private readonly attempted = signal(false);

  togglePasswordVisibility() {
    this.showPassword.set(!this.showPassword());
  }

  showError(field: 'password' | 'confirm'): boolean {
    const control = this.form.controls[field];
    if (field === 'password' && this.fieldError()) return true;
    return control.invalid && (control.touched || this.attempted());
  }

  errorFor(field: 'password' | 'confirm'): string | undefined {
    if (field === 'password' && this.fieldError()) return this.fieldError()!;
    if (!this.showError(field)) return undefined;

    const errors = this.form.controls[field].errors ?? {};
    if (errors['required']) return 'Password is required.';
    if (errors['minlength']) return 'Use at least 8 characters.';
    return 'This value is invalid.';
  }

  /** The mismatch message lives on the group, so it renders under `confirm`. */
  mismatch(): boolean {
    return (
      this.form.hasError('mismatch') &&
      (this.form.controls.confirm.touched || this.attempted())
    );
  }

  onSubmit() {
    this.attempted.set(true);
    this.fieldError.set(null);
    this.errorMessage.set(null);
    this.expired.set(false);

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);

    this.auth.updatePassword(this.form.getRawValue().password).subscribe({
      next: () => {
        this.submitting.set(false);
        this.done.set(true);
        // Mandatory, not housekeeping. `updateUser` fires `USER_UPDATED` with
        // an unchanged `identityOf()`, so `SessionStore.apply` short-circuits
        // and keeps answering `needs_password` — the person would finish this
        // form and be sent straight back to it.
        void this.session.refreshMe();
      },
      error: (error: unknown) => {
        this.submitting.set(false);

        if (!(error instanceof AuthFailure)) {
          this.errorMessage.set('We could not set your password. Please try again.');
          console.error('[set-password] failed', error);
          return;
        }

        if (error.code === 'weak_password' || error.code === 'same_password') {
          // Both are about the value they typed, so both belong on the field.
          this.fieldError.set(error.message);
          return;
        }

        // Anything else is about the link or the connection, not the password.
        this.expired.set(error.status === 401);
        this.errorMessage.set(error.message);
      },
    });
  }

  /**
   * The way out for whoever this is not.
   *
   * Navigates on both branches, like `/verify-email`'s does: the point of the
   * button is leaving, and a failed network call must not strand someone on a
   * form for an account they have already disowned.
   */
  signOut() {
    if (this.signingOut()) return;
    this.signingOut.set(true);

    this.auth.signOut().subscribe({
      next: () => void this.router.navigateByUrl('/signin'),
      error: () => void this.router.navigateByUrl('/signin'),
    });
  }

  /**
   * Where they go next is the routing table read again, not a hardcoded `/`.
   * An account with no organization is `unprovisioned` and belongs on
   * `/onboarding`; sending it to the dashboard would bounce it straight back.
   */
  onContinue() {
    void this.router.navigateByUrl(destinationFor(this.router, this.session.state()));
  }
}

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value;
  const confirm = group.get('confirm')?.value;
  return password && confirm && password !== confirm ? { mismatch: true } : null;
}
