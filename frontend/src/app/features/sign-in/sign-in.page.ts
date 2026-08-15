import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { SessionStore } from '../../core/auth/session.store';
import { destinationFor } from '../../core/guards/destinations';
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
  private readonly session = inject(SessionStore);

  /** Why they were sent back here, if they were. Set by `destinationFor`. */
  readonly wasRevoked =
    this.route.snapshot.queryParamMap.get('reason') === 'revoked';

  /**
   * A session proves the person exists, not that they have a school. Ask the
   * store — `refreshMe()` re-resolves from the session that was just created
   * and reports the state it landed in — and let one table decide where that
   * state belongs.
   *
   * `returnUrl` is honoured only for a fully provisioned account; for anyone
   * else the deep link they wanted is behind the very step they still owe.
   */
  onSignedIn() {
    void this.session.refreshMe().then((state) => {
      void this.router.navigateByUrl(
        state === 'ready' ? this.returnUrl() : destinationFor(this.router, state),
      );
    });
  }

  /**
   * An unconfirmed address never gets a session, so there is nothing for the
   * store to resolve — the email is carried over in navigation state, exactly
   * as sign-up does it.
   */
  onNeedsVerification(email: string) {
    void this.router.navigate(['/verify-email'], { state: { email } });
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
