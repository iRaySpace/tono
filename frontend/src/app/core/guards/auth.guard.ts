import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { SessionStore } from '../auth/session.store';
import { destinationFor } from './destinations';

/**
 * Requires a session — nothing more. `unverified` and `unprovisioned` pass,
 * because both are people who are signed in and mid-flow; the screens behind
 * this guard are the ones that finish the flow.
 *
 * Returns an Observable so the router waits for `SessionStore` to settle rather
 * than reading `loading` as "not signed in".
 */
export const authGuard: CanActivateFn = (_route, routerState) => {
  const store = inject(SessionStore);
  const router = inject(Router);

  return store.settled().pipe(
    map((state) =>
      state === 'anonymous' || state === 'revoked'
        ? destinationFor(router, state, routerState.url)
        : true,
    ),
  );
};
