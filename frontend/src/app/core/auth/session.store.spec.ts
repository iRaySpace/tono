import { TestBed } from '@angular/core/testing';
import { Session } from '@supabase/supabase-js';
import { of } from 'rxjs';
import { ApiError } from '../http/api.types';
import { Me, Profile } from '../me/me.types';
import { MeService } from '../me/me.service';
import { SUPABASE } from '../supabase/supabase.client';
import {
  SessionStore,
  isAdminRole,
  needsPasswordOf,
  stateFromMeFailure,
  withPasswordState,
} from './session.store';

/**
 * The read that routes a failed `GET /me`.
 *
 * This used to answer `unprovisioned` for *every* failure, on the theory that
 * `/onboarding` self-corrects via a 409. It does not when the API is down —
 * `POST /organizations` fails too — so a dead backend put people on the
 * create-your-school form. Only a 401 means "no profile"; everything else means
 * we learned nothing.
 */
describe('stateFromMeFailure', () => {

  const apiError = (status: number, code = 'UNAUTHORIZED') =>
    new ApiError('nope', code, status);

  it('reads a 401 as an unprovisioned account', () => {
    // A live session plus a 401 from /me: the token is fine, the profile isn't
    // there yet. This is the normal post-confirmation state.
    expect(stateFromMeFailure(apiError(401))).toBe('unprovisioned');
  });

  it('honours an explicit NOT_PROVISIONED code', () => {
    expect(stateFromMeFailure(apiError(401, 'NOT_PROVISIONED'))).toBe('unprovisioned');
  });

  it('honours an explicit ACCOUNT_INACTIVE code', () => {
    expect(stateFromMeFailure(apiError(401, 'ACCOUNT_INACTIVE'))).toBe('revoked');
  });

  it('reads a network failure as unreachable', () => {
    // status 0: the request never landed — backend down, DNS, or CORS.
    expect(stateFromMeFailure(apiError(0, 'NETWORK_ERROR'))).toBe('unreachable');
  });

  it('reads a 500 as unreachable', () => {
    expect(stateFromMeFailure(apiError(500, 'INTERNAL_ERROR'))).toBe('unreachable');
  });

  it('reads a 503 as unreachable', () => {
    expect(stateFromMeFailure(apiError(503, 'UNKNOWN'))).toBe('unreachable');
  });

  it('reads a 403 as unreachable, not as a missing profile', () => {
    // A rejected token is not "no school". Sending them to /onboarding would
    // be a guess, and the wrong one.
    expect(stateFromMeFailure(apiError(403))).toBe('unreachable');
  });

  it('reads a 404 as unreachable', () => {
    expect(stateFromMeFailure(apiError(404))).toBe('unreachable');
  });

  it('reads a non-ApiError throw as unreachable', () => {
    expect(stateFromMeFailure(new TypeError('boom'))).toBe('unreachable');
  });
});

/**
 * Who counts as an admin.
 *
 * Extracted as a pure function rather than tested through `SessionStore`,
 * because constructing that store injects `SUPABASE` and starts listening to
 * auth events — standing up a Supabase double for two computed signals would
 * cost more than it proves. `isAdmin` is a one-line `computed` over this.
 *
 * The `platform_admin` case is the one worth pinning: they belong to no
 * organization, so a check written as `role === 'admin'` silently locks out the
 * one account that is meant to see everything.
 */
describe('isAdminRole', () => {

  it('counts an organization admin', () => {
    expect(isAdminRole('admin')).toBe(true);
  });

  it('counts a platform admin', () => {
    expect(isAdminRole('platform_admin')).toBe(true);
  });

  it('does not count staff', () => {
    // Front desk and teachers are both `staff`; there is no teacher role.
    expect(isAdminRole('staff')).toBe(false);
  });

  it('does not count an unresolved role', () => {
    // `me()` has not answered yet. Write controls must stay hidden until it has.
    expect(isAdminRole(null)).toBe(false);
  });
});

/**
 * Who still has to choose a password.
 *
 * The regression this suite exists for: reading "no flag" as "needs one" sent
 * an admin who had just signed in with the correct password to `/set-password`.
 * `AuthService.signIn` stamps the flag fire-and-forget, so the `SIGNED_IN`
 * session arrives carrying metadata written *after* it was issued — the store
 * saw an empty `user_metadata` on an account that demonstrably had a password.
 *
 * `invited_at` is the positive signal that replaces the inference. Supabase
 * stamps it in `admin.inviteUserByEmail` and nowhere else, so it names exactly
 * the population this feature is for.
 */
describe('needsPasswordOf', () => {

  const session = (user: Record<string, unknown>) => ({ user }) as never;

  it('asks an invited account that has not set one', () => {
    expect(
      needsPasswordOf(session({ invited_at: '2026-08-22T00:00:00Z', user_metadata: {} })),
    ).toBe(true);
  });

  it('stops asking once that account has set one', () => {
    expect(
      needsPasswordOf(
        session({
          invited_at: '2026-08-22T00:00:00Z',
          user_metadata: { password_set: true },
        }),
      ),
    ).toBe(false);
  });

  it('never asks an account that signed itself up', () => {
    // No `invited_at`, so no amount of missing metadata makes this our
    // business. This is the case that was broken: an admin with a real
    // password, bounced to set one.
    expect(needsPasswordOf(session({ user_metadata: {} }))).toBe(false);
  });

  it('never asks a self-signup account whose stamp has not landed yet', () => {
    // The same case one beat earlier — mid sign-in, before the fire-and-forget
    // `updateUser` returns. The session is stale by construction.
    expect(needsPasswordOf(session({ email: 'admin@example.com' }))).toBe(false);
  });

  it('reads no session as nothing to ask', () => {
    expect(needsPasswordOf(null)).toBe(false);
  });
});

/**
 * The password overlay on a resolved state.
 *
 * Extracted as a pure function for the same reason `isAdminRole` is:
 * constructing `SessionStore` injects `SUPABASE` and starts listening to auth
 * events, and this is the piece worth pinning — it decides who gets sent to
 * `/set-password`, and being wrong about `revoked` or `unreachable` is how this
 * feature would hurt somebody.
 */
describe('withPasswordState', () => {

  it('sends a ready session that needs a password to set one', () => {
    // The invited staff member: profile written by the admin, session from the
    // invite link, no credential anywhere.
    expect(withPasswordState('ready', true)).toBe('needs_password');
  });

  it('sends an unprovisioned session that needs a password to set one', () => {
    expect(withPasswordState('unprovisioned', true)).toBe('needs_password');
  });

  it('leaves a ready session alone when nothing is needed', () => {
    expect(withPasswordState('ready', false)).toBe('ready');
  });

  it('does not override an unverified session', () => {
    // Confirm the address first. Choosing a password for an address nobody has
    // proven they own is the wrong order.
    expect(withPasswordState('unverified', true)).toBe('unverified');
  });

  it('does not override a revoked session', () => {
    // A deactivated person must never be offered a password screen: it is a
    // promise about what happens next that the backend will not keep.
    expect(withPasswordState('revoked', true)).toBe('revoked');
  });

  it('does not override an unreachable session', () => {
    // `unreachable` means we learned nothing. Guessing from it is the exact
    // mistake `stateFromMeFailure` carries a comment about.
    expect(withPasswordState('unreachable', true)).toBe('unreachable');
  });

  it('does not override an anonymous session', () => {
    expect(withPasswordState('anonymous', true)).toBe('anonymous');
  });

  it('does not override a loading session', () => {
    expect(withPasswordState('loading', true)).toBe('loading');
  });
});

/**
 * `applyMe` — the one way a *write* reaches the cached identity.
 *
 * `PATCH /me` returns the same `Me` payload `GET /me` does, built server-side by
 * one `toMe` helper, so there is nothing left to ask for once it answers. This
 * method exists so that answer can be cached without a second round trip.
 *
 * It must leave `state()` alone, and that is not laziness. `updateMeSchema`
 * carries no `role` and no `status`, so nothing this endpoint can write moves
 * the state that was already resolved — re-deriving it here would mean guessing
 * at a value we already know has not changed.
 *
 * This is the first spec in the repo that builds a real `SessionStore`. The
 * constructor subscribes to Supabase auth events, so the stub captures the
 * handler and never fires it; the store is driven to a settled state through
 * `refreshMe()` instead, which is a public method rather than a private hook.
 */
describe('SessionStore.applyMe', () => {

  function profileOf(overrides: Partial<Profile> = {}): Profile {
    return {
      id: 'p1',
      organization_id: 'org1',
      first_name: 'Maria',
      middle_name: null,
      last_name: 'Cruz',
      phone_no: null,
      email: 'maria@school.example',
      role: 'staff',
      status: 'active',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      branch_ids: ['b1'],
      ...overrides,
    };
  }

  function meOf(profile: Profile): Me {
    return {
      profile,
      organization: {
        id: 'org1',
        name: 'Tono Music School',
        slug: 'tono',
        status: 'active',
        timezone: 'Asia/Manila',
        currency: 'PHP',
        locale: 'en-PH',
      },
    };
  }

  /** Confirmed and self-signed-up: nothing that would divert the resolved state. */
  const session = {
    user: {
      id: 'auth-1',
      email: 'maria@school.example',
      email_confirmed_at: '2026-01-01T00:00:00Z',
      user_metadata: {},
    },
  } as unknown as Session;

  function build(me: Me) {
    const supabase = {
      auth: {
        // Captured and never fired: the store is driven through `refreshMe()`,
        // so no test depends on the shape of an auth event.
        onAuthStateChange: () => ({
          data: { subscription: { unsubscribe: () => undefined } },
        }),
        getSession: () => Promise.resolve({ data: { session } }),
      },
    };

    TestBed.configureTestingModule({
      providers: [
        SessionStore,
        { provide: SUPABASE, useValue: supabase },
        { provide: MeService, useValue: { get: () => of(me) } },
      ],
    });

    return TestBed.inject(SessionStore);
  }

  it('replaces the cached identity', async () => {
    const store = build(meOf(profileOf()));
    await store.refreshMe();

    const renamed = meOf(profileOf({ first_name: 'Ada', last_name: 'Lovelace' }));
    store.applyMe(renamed);

    expect(store.me()).toEqual(renamed);
  });

  it('leaves the resolved state alone', async () => {
    // Nothing `PATCH /me` can write moves the state. Re-deriving it would be
    // guessing at a value we already know.
    const store = build(meOf(profileOf()));
    expect(await store.refreshMe()).toBe('ready');

    store.applyMe(meOf(profileOf({ first_name: 'Ada' })));

    expect(store.state()).toBe('ready');
  });

  it('updates what is derived off the identity', async () => {
    // `role`, `organization` and `isAdmin` are computeds over the same signal,
    // so a write that did not reach them would leave the app disagreeing with
    // itself about who is signed in.
    const store = build(meOf(profileOf()));
    await store.refreshMe();
    expect(store.organization()?.name).toBe('Tono Music School');

    const moved = meOf(profileOf());
    moved.organization = { ...moved.organization!, name: 'Tono Manila' };
    store.applyMe(moved);

    expect(store.organization()?.name).toBe('Tono Manila');
  });
});
