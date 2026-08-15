import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthPageLayoutComponent } from '../../shared/layout/auth-page-layout/auth-page-layout.component';
import { SigninFormComponent } from './components/signin-form/signin-form.component';

/**
 * Route shell for `/signin`. Holds no form state — the page's job is the layout
 * and deciding where a successful sign-in goes next.
 */
@Component({
  selector: 'app-sign-in',
  imports: [
    AuthPageLayoutComponent,
    SigninFormComponent,
  ],
  templateUrl: './sign-in.page.html',
  styles: ``
})
export class SignInPage {

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /**
   * TODO: ask the session state before navigating. A session proves the person
   * exists, not that they have an organization — once `GET /me` is wired, this
   * routes to `/onboarding` when there is no profile yet and to `/verify-email`
   * when the address is unconfirmed. Until then the dashboard is the only place
   * to land.
   */
  onSignedIn() {
    void this.router.navigateByUrl(this.returnUrl());
  }

  /**
   * Where to go after signing in. `authGuard` will append `?returnUrl=` when it
   * bounces someone here, so this value arrives from the query string — i.e.
   * from anything that can craft a link to `/signin`. Anything that isn't a
   * plain in-app path is discarded: an unchecked `returnUrl` is an open
   * redirect, and this is the one screen where a crafted link is plausible.
   */
  private returnUrl(): string {
    const requested = this.route.snapshot.queryParamMap.get('returnUrl');

    if (!requested) return '/';

    // Must be root-relative. `//host` and `/\host` are protocol-relative URLs
    // that browsers happily send off-site, so a leading slash alone is not
    // enough of a test.
    const isInAppPath =
      requested.startsWith('/') &&
      !requested.startsWith('//') &&
      !requested.startsWith('/\\');

    return isInAppPath ? requested : '/';
  }
}
