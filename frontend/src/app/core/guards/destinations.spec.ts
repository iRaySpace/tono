import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { SessionState } from '../auth/session.store';
import { destinationFor } from './destinations';

/**
 * `destinationFor` is the routing table. Every `SessionState` needs a home, and
 * a state with no `case` is a person with nowhere to go — the exact shape of
 * the bug this suite exists for, where an unreachable API was filed under
 * `unprovisioned` and sent people to `/onboarding`.
 */
describe('destinationFor', () => {

  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    router = TestBed.inject(Router);
  });

  const url = (state: SessionState, returnUrl?: string) =>
    router.serializeUrl(destinationFor(router, state, returnUrl));

  it('sends a ready session to the dashboard', () => {
    expect(url('ready')).toBe('/');
  });

  it('sends an unprovisioned session to onboarding', () => {
    expect(url('unprovisioned')).toBe('/onboarding');
  });

  it('sends an unverified session to the verify screen', () => {
    expect(url('unverified')).toBe('/verify-email');
  });

  it('sends a revoked session to sign-in with the reason', () => {
    expect(url('revoked')).toBe('/signin?reason=revoked');
  });

  it('sends an anonymous session to sign-in, carrying a deep link back', () => {
    expect(url('anonymous')).toBe('/signin');
    expect(url('anonymous', '/profile')).toBe('/signin?returnUrl=%2Fprofile');
    // '/' is where they'd land anyway; a returnUrl for it is noise.
    expect(url('anonymous', '/')).toBe('/signin');
  });

  it('sends a session with no password to the set-password screen', () => {
    expect(url('needs_password')).toBe('/set-password');
  });

  it('does not carry a returnUrl into the set-password screen', () => {
    // There is one thing to do there and one place to go afterwards, and that
    // place is `destinationFor` again once the flag flips.
    expect(url('needs_password', '/staff')).toBe('/set-password');
  });

  it('sends an unreachable session to the unavailable screen', () => {
    expect(url('unreachable')).toBe('/unavailable');
  });

  it('does not carry a returnUrl into the unavailable screen', () => {
    // The screen re-resolves and forwards on its own once `/me` answers, so a
    // returnUrl there would be a second, competing opinion about where to go.
    expect(url('unreachable', '/profile')).toBe('/unavailable');
  });
});
