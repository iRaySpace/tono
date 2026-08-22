import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { SessionStore } from '../auth/session.store';
import { destinationFor } from './destinations';

/**
 * Requires a session — nothing more. `unverified`, `needs_password` and
 * `unprovisioned` pass, because all three are people who are signed in and
 * mid-flow; the screens behind this guard are the ones that finish the flow.
 *
 * Written as a list of what it *admits* rather than what it turns away. The
 * inverse reading — "anything that isn't anonymous or revoked" — quietly
 * admitted `unreachable` the moment that state was added, because a session
 * that cannot be resolved is still a session. Nothing behind this guard can be
 * rendered without knowing who the person is.
 *
 * Returns an Observable so the router waits for `SessionStore` to settle rather
 * than reading `loading` as "not signed in".
 */
export const authGuard: CanActivateFn = (_route, routerState) => {
  const store = inject(SessionStore);
  const router = inject(Router);
  return store.settled().pipe(
    map((state) =>
      state === 'unverified' ||
      state === 'needs_password' ||
      state === 'unprovisioned' ||
      state === 'ready'
        ? true
        : destinationFor(router, state, routerState.url),
    ),
  );
};
