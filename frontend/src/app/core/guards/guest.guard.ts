import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { SessionStore } from '../auth/session.store';
import { destinationFor } from './destinations';

/**
 * Sign-in and sign-up. Anyone already mid-flow is forwarded to where they left
 * off rather than being offered a second account.
 *
 * `revoked` stays: `/signin` is where the "this account has been disabled"
 * message is rendered, so bouncing it away would hide the explanation.
 */
export const guestGuard: CanActivateFn = () => {
  const store = inject(SessionStore);
  const router = inject(Router);

  return store.settled().pipe(
    map((state) =>
      state === 'anonymous' || state === 'revoked' ? true : destinationFor(router, state),
    ),
  );
};
