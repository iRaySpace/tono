import { Component } from '@angular/core';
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

  /**
   * TODO: navigate to the verify-email screen, then to organization setup —
   * the school is created after the address is confirmed.
   */
  onSignedUp(result: SignUpResult) {
    console.info('[sign-up] registered', result.email);
  }
}
