import { Router, UrlTree } from '@angular/router';
import { SessionState } from '../auth/session.store';

/**
 * Where each session state belongs. One table, so a guard can only ever
 * disagree with another guard about *what it requires*, never about where a
 * given person should have been sent instead.
 */
export function destinationFor(
  router: Router,
  state: SessionState,
  returnUrl?: string,
): UrlTree {
  switch (state) {
    case 'ready':
      return router.parseUrl('/');
    case 'unprovisioned':
      return router.createUrlTree(['/onboarding']);
    case 'unverified':
      return router.createUrlTree(['/verify-email']);
    case 'needs_password':
      // No `returnUrl`: there is one thing to do there, and where they go
      // afterwards is this same table read again once the flag flips.
      return router.createUrlTree(['/set-password']);
    case 'unreachable':
      // No `returnUrl`: the screen re-asks `/me` and forwards on whatever comes
      // back, so a second opinion about the destination would only fight it.
      return router.createUrlTree(['/unavailable']);
    case 'revoked':
      // The sign-in screen reads `reason` and explains why they were sent back;
      // without it a deactivated person just sees a login form that "worked"
      // and then bounced them.
      return router.createUrlTree(['/signin'], { queryParams: { reason: 'revoked' } });
    case 'anonymous':
    case 'loading':
      return router.createUrlTree(['/signin'], {
        queryParams: returnUrl && returnUrl !== '/' ? { returnUrl } : {},
      });
  }
}
