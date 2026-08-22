import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { Observable, firstValueFrom, of } from 'rxjs';
import { SessionState, SessionStore } from '../auth/session.store';
import { appGuard } from './app.guard';
import { authGuard } from './auth.guard';
import { guestGuard } from './guest.guard';
import { onboardingGuard } from './onboarding.guard';

/**
 * The four guards, against every session state.
 *
 * They are allowed to disagree about *what they require* — that is the whole
 * design — but never about where someone who fails should go, which is why they
 * all defer to `destinationFor`. These tests pin the requirement side: exactly
 * which states each guard lets through.
 */
describe('guards', () => {

  let router: Router;
  let state: SessionState;

  const ALL: SessionState[] = [
    'loading',
    'anonymous',
    'unverified',
    'needs_password',
    'unprovisioned',
    'ready',
    'revoked',
    'unreachable',
  ];

  beforeEach(() => {
    state = 'loading';
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SessionStore,
          // `settled()` is the only thing a guard touches, and by contract it
          // never emits `loading` — it waits it out.
          useValue: { settled: () => of(state) },
        },
      ],
    });
    router = TestBed.inject(Router);
  });

  /** `true`, or the serialized URL the guard redirected to. */
  async function run(
    guard: CanActivateFn,
    sessionState: SessionState,
    url = '/',
  ): Promise<true | string> {
    state = sessionState;

    const result = TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    ) as Observable<boolean | UrlTree>;

    const value = await firstValueFrom(result);
    return value === true ? true : router.serializeUrl(value as UrlTree);
  }

  /** Every state the guard is expected to reject, given the ones it admits. */
  const rejected = (admitted: SessionState[]) =>
    ALL.filter((s) => !admitted.includes(s));

  describe('authGuard — requires a session, nothing more', () => {

    it('admits everyone who is signed in and mid-flow', async () => {
      // `needs_password` included: `/set-password` sits behind this guard, so
      // a guard that turned it away would forward to a screen it also blocks.
      for (const s of [
        'unverified',
        'needs_password',
        'unprovisioned',
        'ready',
      ] as SessionState[]) {
        expect(await run(authGuard, s)).toBe(true);
      }
    });

    it('does not admit an unreachable session', async () => {
      // There is a session, but nothing behind this guard can be rendered
      // correctly without knowing who they are.
      expect(await run(authGuard, 'unreachable')).toBe('/unavailable');
    });

    it('sends anonymous and revoked to sign-in', async () => {
      expect(await run(authGuard, 'anonymous', '/profile')).toBe(
        '/signin?returnUrl=%2Fprofile',
      );
      expect(await run(authGuard, 'revoked')).toBe('/signin?reason=revoked');
    });
  });

  describe('appGuard — requires ready', () => {

    it('admits only ready', async () => {
      expect(await run(appGuard, 'ready')).toBe(true);
      for (const s of rejected(['ready'])) {
        expect(await run(appGuard, s)).not.toBe(true);
      }
    });

    it('sends an unreachable session to the unavailable screen', async () => {
      expect(await run(appGuard, 'unreachable', '/profile')).toBe('/unavailable');
    });

    it('forwards an invited person with no password to set one', async () => {
      // The whole feature in one assertion: an invite link lands on `/`, and
      // this is what stops the dashboard rendering for someone who has no way
      // back in once the session expires.
      expect(await run(appGuard, 'needs_password', '/staff')).toBe('/set-password');
    });
  });

  describe('onboardingGuard — requires unprovisioned', () => {

    it('admits only unprovisioned', async () => {
      expect(await run(onboardingGuard, 'unprovisioned')).toBe(true);
      for (const s of rejected(['unprovisioned'])) {
        expect(await run(onboardingGuard, s)).not.toBe(true);
      }
    });

    it('sends an unreachable session to the unavailable screen', async () => {
      // The regression this whole change exists for: a down backend used to
      // read as `unprovisioned` and land here.
      expect(await run(onboardingGuard, 'unreachable')).toBe('/unavailable');
    });
  });

  describe('guestGuard — sign-in and sign-up', () => {

    it('admits anonymous and revoked, and only those', async () => {
      expect(await run(guestGuard, 'anonymous')).toBe(true);
      // `revoked` passes on purpose: /signin is where the "deactivated"
      // message renders, so bouncing it away would hide the explanation.
      expect(await run(guestGuard, 'revoked')).toBe(true);
      for (const s of rejected(['anonymous', 'revoked'])) {
        expect(await run(guestGuard, s)).not.toBe(true);
      }
    });

    it('forwards someone with no password to set one', async () => {
      // Reaching /signin with a half-finished account is not a reason to offer
      // a second one.
      expect(await run(guestGuard, 'needs_password')).toBe('/set-password');
    });

    it('forwards an unreachable session to the unavailable screen', async () => {
      // Which is why that screen owns a sign-out button — it is the only way
      // back to /signin while the API is down.
      expect(await run(guestGuard, 'unreachable')).toBe('/unavailable');
    });
  });
});
