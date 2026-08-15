import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthPageLayoutComponent } from '../../shared/layout/auth-page-layout/auth-page-layout.component';
import { SignupFormComponent } from './components/signup-form/signup-form.component';
import { SignUpResult } from '../../core/auth/auth.types';

/**
 * Route shell for `/signup`. Holds no form state — the page's job is the layout
 * and deciding where a successful sign-up goes next.
 */
@Component({
  selector: 'app-sign-up',
  imports: [
    AuthPageLayoutComponent,
    SignupFormComponent,
  ],
  templateUrl: './sign-up.page.html',
  styles: ``
})
export class SignUpPage {

  private readonly router = inject(Router);

  /**
   * Straight to the holding screen. The address rides along in navigation
   * state because there is no session yet to read it from — Supabase issues one
   * only once the confirmation link is opened.
   *
   * If confirmation is ever turned off, `needsEmailVerification` is false and a
   * session already exists, so the school setup is the next screen instead.
   */
  onSignedUp(result: SignUpResult) {
    void this.router.navigate(
      [result.needsEmailVerification ? '/verify-email' : '/onboarding'],
      { state: { email: result.email } },
    );
  }
}
