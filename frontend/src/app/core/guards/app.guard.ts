import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { SessionStore } from '../auth/session.store';
import { destinationFor } from './destinations';

/**
 * The app proper: requires `ready`, i.e. a confirmed account with a profile.
 * Everyone else goes to whichever screen finishes their part of the flow.
 */
export const appGuard: CanActivateFn = (_route, routerState) => {
  const store = inject(SessionStore);
  const router = inject(Router);

  return store.settled().pipe(
    map((state) =>
      state === 'ready' ? true : destinationFor(router, state, routerState.url),
    ),
  );
};
