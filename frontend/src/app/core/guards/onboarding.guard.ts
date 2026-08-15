import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { SessionStore } from '../auth/session.store';
import { destinationFor } from './destinations';

/**
 * `/onboarding` is for people who have no school yet, and only them. Someone
 * who already has one lands on the dashboard instead — which is what makes a
 * stale tab, a bookmarked link and a double-confirmed email all harmless.
 */
export const onboardingGuard: CanActivateFn = () => {
  const store = inject(SessionStore);
  const router = inject(Router);

  return store.settled().pipe(
    map((state) => (state === 'unprovisioned' ? true : destinationFor(router, state))),
  );
};
