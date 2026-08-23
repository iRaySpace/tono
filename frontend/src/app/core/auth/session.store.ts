import { Injectable, computed, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Session } from '@supabase/supabase-js';
import { Observable, defer, filter, firstValueFrom, of, take, throwError, timer } from 'rxjs';
import { retry } from 'rxjs/operators';
import { ApiError } from '../http/api.types';
import { PASSWORD_SET_KEY } from './auth.types';
import { Me, Role } from '../me/me.types';
import { MeService } from '../me/me.service';
import { SUPABASE } from '../supabase/supabase.client';

/**
 * Where a person is in the sign-up → inside-the-app sequence. Every route
 * decision in the app is a function of this one value, which is the point:
 * guards, the post-verification redirect and "resume an abandoned signup" all
 * fall out of it instead of each inventing their own checks.
 */
export type SessionState =
  /** Nothing decided yet — Supabase may still be restoring from storage. */
  | 'loading'
  | 'anonymous'
  | 'unverified'
  /**
   * Signed in, but the account has never told us it has a password. The state
   * an invited person is in from the moment they open the invite link: the
   * admin already wrote their profile, so `GET /me` answers perfectly, and
   * `inviteUserByEmail` created an `auth.users` row with no credential at all.
   * Without this they reach the dashboard and are locked out the moment the
   * session expires.
   */
  | 'needs_password'
  /** Confirmed address, no profile. A **normal** state, not an error. */
  | 'unprovisioned'
  | 'ready'
  | 'revoked'
  /**
   * The session is fine and `GET /me` taught us nothing — the API is down,
   * unreachable, or answering something we cannot read. Distinct from
   * `unprovisioned` on purpose: filing it there sent people to `/onboarding`,
   * a form whose own `POST` was failing for the same reason.
   */
  | 'unreachable';

/**
 * The single source of truth for who is signed in and what they may reach.
 *
 * Root-provided and signal-based. It listens to Supabase rather than being told
 * things, so a sign-out in another tab or a confirmation link opening in this
 * one both land here without any screen having to notice.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {

  private readonly supabase = inject(SUPABASE);
  private readonly meService = inject(MeService);

  private readonly _session = signal<Session | null>(null);
  private readonly _me = signal<Me | null>(null);
  private readonly _state = signal<SessionState>('loading');

  readonly session = this._session.asReadonly();
  readonly me = this._me.asReadonly();
  readonly state = this._state.asReadonly();

  readonly organization = computed(() => this._me()?.organization ?? null);
  readonly isSuspended = computed(() => this.organization()?.status === 'suspended');

  /** Null until `GET /me` answers — not a default of `staff`. */
  readonly role = computed<Role | null>(() => this._me()?.profile.role ?? null);

  /**
   * Whether to render write controls. It is *not* the security boundary — the
   * backend gates every write with `requireAdmin` and answers 403 regardless of
   * what this says. Its job is to keep buttons off the screen that would only
   * ever fail, which is a UX concern rather than an authorization one.
   */
  readonly isAdmin = computed(() => isAdminRole(this.role()));

  /**
   * Created here rather than inside a guard: `toObservable` needs an injection
   * context, and a root service's field initialiser is one.
   */
  private readonly state$ = toObservable(this._state);

  /**
   * What the identity last resolved *from*. Token refreshes fire an auth event
   * every hour with a new access token but the same person; re-running `/me` on
   * each of those would be a request an hour for no new information.
   */
  private resolvedFrom: string | null = null;

  /**
   * The resolve currently in flight. Supabase can fire several events in the
   * same tick on a cold start — `INITIAL_SESSION` followed immediately by
   * `TOKEN_REFRESHED` — and without this each one starts its own `/me`.
   */
  private pending: { identity: string | null; promise: Promise<SessionState> } | null =
    null;

  constructor() {
    // v2 emits `INITIAL_SESSION` on subscribe, so this covers the cold start as
    // well as every later change. `detectSessionInUrl` turns the confirmation
    // link's fragment into a session, which arrives here as one more event.
    this.supabase.auth.onAuthStateChange((_event, session) => {
      void this.apply(session);
    });
  }

  /**
   * Resolves once the state is something a guard can act on. Guards must not
   * treat `loading` as `anonymous`: on a hard refresh of a deep link, Supabase
   * has not read storage yet, and the impatient reading bounces a signed-in
   * person to `/signin`.
   *
   * The signal is read *synchronously* first, and that is the whole point.
   * `state$` is `toObservable`, which republishes on the next effect flush —
   * i.e. on the next change-detection pass. Provisioning finishes inside a
   * microtask chain (`refreshMe()` -> emit -> `navigateByUrl('/')` -> guard)
   * that runs before that flush, so a guard reading only the stream would see
   * the pre-`refreshMe()` value, bounce a `ready` person back to
   * `/onboarding`, and leave `state()` and the routing disagreeing with no
   * error anywhere. `defer` keeps the read per-subscription rather than at
   * call time.
   */
  settled(): Observable<SessionState> {
    return defer(() => {
      const current = this._state();
      if (current !== 'loading') return of(current);

      return this.state$.pipe(
        filter((state): state is Exclude<SessionState, 'loading'> => state !== 'loading'),
        take(1),
      );
    });
  }

  /**
   * Re-asks `GET /me`. Mandatory after creating an organization: the backend
   * drops its own cached 401 for that user, but this store's copy of `me()`
   * stays `null` until it asks again — and the dashboard's guard reads `me()`.
   */
  async refreshMe(): Promise<SessionState> {
    const { data } = await this.supabase.auth.getSession();
    return this.apply(data.session, { force: true });
  }

  /**
   * Swaps the cached identity for one we already hold.
   *
   * **For the `PATCH /me` response, and nothing else.** That endpoint returns
   * the same `Me` payload `GET /me` does — the server builds both with one
   * `toMe` helper — so following a successful write with `refreshMe()` would be
   * a second round trip for a body already in hand.
   *
   * It deliberately touches **only** `_me`. Leaving `_state` alone is correct
   * rather than lazy: `updateMeSchema` carries no `role` and no `status`, so
   * nothing this endpoint can write moves the state that was already resolved,
   * and re-deriving it would mean guessing at a value we know has not changed.
   * `resolvedFrom` and `pending` are untouched for the same reason — the
   * *session* did not change, only four columns on the row it points at.
   *
   * Anything that could change authority must still go through `refreshMe()`.
   */
  applyMe(me: Me): void {
    this._me.set(me);
  }

  private async apply(
    session: Session | null,
    { force = false }: { force?: boolean } = {},
  ): Promise<SessionState> {
    this._session.set(session);

    const identity = identityOf(session);

    if (!force) {
      // A `force` never joins an in-flight resolve: `refreshMe()` after
      // creating a school must not be handed the answer to a `/me` that was
      // already on the wire before the school existed.
      if (this.pending?.identity === identity) return this.pending.promise;

      if (identity === this.resolvedFrom && this._state() !== 'loading') {
        return this._state();
      }
    }

    this.resolvedFrom = identity;

    const promise: Promise<SessionState> = this.resolve(session).finally(() => {
      if (this.pending?.promise === promise) this.pending = null;
    });

    this.pending = { identity, promise };

    return promise;
  }

  private async resolve(session: Session | null): Promise<SessionState> {
    if (!session) return this.settle(null, 'anonymous');

    // Supabase stamps this when the confirmation link is opened. Reading it off
    // the session rather than asking the backend keeps `/verify-email` working
    // with no API call at all.
    if (!session.user.email_confirmed_at) return this.settle(null, 'unverified');

    try {
      const me = await firstValueFrom(
        this.meService.get().pipe(
          retry({
            count: 2,
            delay: (error: unknown, attempt) =>
              error instanceof ApiError && error.isTransient
                ? timer(300 * attempt)
                : throwError(() => error),
          }),
        ),
      );

      const state = me.profile.status === 'inactive' ? 'revoked' : 'ready';
      return this.settle(me, withPasswordState(state, needsPasswordOf(session)));
    } catch (error) {
      return this.settle(
        null,
        withPasswordState(stateFromMeFailure(error), needsPasswordOf(session)),
      );
    }
  }

  private settle(me: Me | null, state: SessionState): SessionState {
    this._me.set(me);
    this._state.set(state);
    return state;
  }
}

/**
 * The token changes on every refresh; the person does not. Confirmation is part
 * of the key because opening the link is exactly the transition that has to
 * force a re-resolve.
 */
function identityOf(session: Session | null): string | null {
  if (!session) return null;
  return `${session.user.id}:${session.user.email_confirmed_at ?? ''}`;
}

/**
 * Reading a state off a failed `/me`.
 *
 * **Only a 401 means `unprovisioned`.** A live Supabase session plus a 401 is
 * the one combination that says something specific: the token is good and the
 * profile is missing. Every other failure — no response at all, a 5xx, a 403,
 * anything unparseable — taught us nothing about the profile, and `unreachable`
 * says exactly that.
 *
 * This used to answer `unprovisioned` for all of them, on the theory that
 * `/onboarding` recovers from a wrong guess by itself: submit, get a 409,
 * re-ask `/me`, move on. That reasoning has a hole precisely where it was
 * needed. When the API is unreachable, `POST /organizations` fails too, so a
 * down backend put every signed-in person on the create-your-school form with
 * no way forward.
 *
 * The 401 read is still a heuristic — the backend answers `UNAUTHORIZED` for
 * both "no profile yet" and "account is inactive", and branching on the message
 * string would break the moment someone rewords it. It is wrong in one
 * direction: a deactivated staff member is read as unprovisioned and sent to
 * the org-creation screen, where they get a 409. Ugly, not dangerous.
 *
 * Ask the backend for distinct codes (`NOT_PROVISIONED`, `ACCOUNT_INACTIVE`)
 * and even that stops being a guess — the cases below are already here.
 *
 * Exported for its spec: this function is the whole routing decision for a
 * failed `/me`, and it is worth testing without a Supabase client in the way.
 */
/**
 * Whether this session belongs to someone who still has to choose a password.
 *
 * Two conditions, and the **first one is the load-bearing one**:
 *
 * - `invited_at` is stamped by `admin.inviteUserByEmail` and by nothing else.
 *   Self-serve signup never sets it, so an account created through `/signup`
 *   can never be asked, no matter what its metadata says.
 * - `user_metadata.password_set` then says whether that invited person has
 *   already been through `/set-password`.
 *
 * The first condition exists because the earlier reading — "no flag means ask"
 * — was wrong in two ways at once. It asked every account that predated the
 * flag, and worse, it asked accounts that had just proved they had a password:
 * `AuthService.signIn` stamps fire-and-forget, so the `SIGNED_IN` session
 * arrives here with metadata written *after* it was issued, and the store
 * resolved from the stale copy. Someone signing in with the correct password
 * was sent to set one.
 *
 * Inverting it fixes both. Absence of `invited_at` now means "not our
 * business", which is the honest reading: this app only knows of one way an
 * account can exist without a password, and that is the staff invite.
 */
export function needsPasswordOf(session: Session | null): boolean {
  const user = session?.user;
  if (!user?.invited_at) return false;
  return !user.user_metadata?.[PASSWORD_SET_KEY];
}

/**
 * Lays the password question over an already-resolved state.
 *
 * It overrides **only** `ready` and `unprovisioned` — the two states that mean
 * "signed in and legitimately here". The three it deliberately leaves alone:
 *
 * - `unverified`, because proving you own the address comes first;
 * - `revoked`, because offering a deactivated person a password screen is a
 *   promise about what happens next that the backend will not keep;
 * - `unreachable`, because it means we learned nothing, and guessing from it is
 *   the mistake `stateFromMeFailure` exists to document.
 *
 * Pure and exported so all six of those can be tested without a Supabase
 * client, exactly like `isAdminRole`.
 */
export function withPasswordState(state: SessionState, needsPassword: boolean): SessionState {
  if (!needsPassword) return state;
  return state === 'ready' || state === 'unprovisioned' ? 'needs_password' : state;
}

/**
 * Whether a role may write. Pure and exported so it can be tested without
 * constructing `SessionStore`, which injects `SUPABASE` and starts listening to
 * auth events the moment it exists.
 *
 * `platform_admin` is included deliberately: they belong to no organization, so
 * a check spelled `role === 'admin'` would lock out the one account meant to
 * see everything.
 */
export function isAdminRole(role: Role | null): boolean {
  return role === 'admin' || role === 'platform_admin';
}

export function stateFromMeFailure(error: unknown): SessionState {
  if (!(error instanceof ApiError)) return 'unreachable';

  switch (error.code) {
    case 'NOT_PROVISIONED':
      return 'unprovisioned';
    case 'ACCOUNT_INACTIVE':
      return 'revoked';
    default:
      break;
  }

  if (error.status === 401) return 'unprovisioned';

  return 'unreachable';
}
