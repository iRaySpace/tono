import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthPageLayoutComponent } from '../../../shared/layout/auth-page-layout/auth-page-layout.component';
import { OrganizationFormComponent } from './components/organization-form/organization-form.component';

/**
 * Route shell for `/onboarding`. Holds no form state — the page's job is the
 * layout, the way out, and where a created school goes next.
 *
 * `auth-page-layout` rather than the app shell: a sidebar full of links to a
 * school that doesn't exist yet is worse than no sidebar, and reusing the
 * sign-up furniture makes the flow look continuous.
 *
 * The absent fields are the design. `timezone`, `currency`, `locale` and
 * `default_country` default server-side to `Asia/Manila` / `PHP` / `en-PH` /
 * `Philippines`, and every school is in PH today. When the first one isn't,
 * they go behind a "Regional settings" disclosure — and `default_country` ships
 * as a select, never free text: it is a country *name* matched against a
 * dialing-code map, so a typo there silently breaks phone normalization.
 */
@Component({
  selector: 'app-create-organization',
  imports: [AuthPageLayoutComponent, OrganizationFormComponent],
  templateUrl: './create-organization.page.html',
})
export class CreateOrganizationPage {

  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  signingOut = false;

  /**
   * The form has already re-read `GET /me` by the time this fires, so the
   * dashboard's `appGuard` sees a provisioned session rather than bouncing
   * straight back here.
   */
  onCreated() {
    void this.router.navigateByUrl('/');
  }

  /** Same destination, different cause: the school already existed. */
  onAlreadyProvisioned() {
    void this.router.navigateByUrl('/');
  }

  /**
   * The only escape from this screen. Someone invited as staff who signs up by
   * mistake would otherwise be stuck here permanently.
   */
  signOut() {
    this.signingOut = true;
    this.auth.signOut().subscribe({
      next: () => void this.router.navigateByUrl('/signin'),
      error: () => void this.router.navigateByUrl('/signin'),
    });
  }
}
