import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthFailure } from '../../../core/auth/auth.types';
import { SessionStore } from '../../../core/auth/session.store';
import { destinationFor } from '../../../core/guards/destinations';
import { AuthPageLayoutComponent } from '../../../shared/layout/auth-page-layout/auth-page-layout.component';

/** Seconds between resends. Supabase's own limit is stricter than most people
 * expect, and a 429 reads as a broken button rather than as a rate limit. */
const RESEND_COOLDOWN_SECONDS = 60;

/**
 * The holding screen between "account created" and "inside the app".
 *
 * **No `authGuard`, deliberately.** With email confirmation on, `signUp`
 * returns a user and no session, so the person who most needs this screen is
 * `anonymous` when they arrive — a session guard here would bounce them
 * straight to `/signin` and strand the whole flow. The screen is safe open: it
 * shows an address the visitor already typed and re-sends a mail to it.
 *
 * It polls nothing. Opening the confirmation link gives Supabase a session —
 * in this tab via `detectSessionInUrl`, in any tab via `onAuthStateChange` —
 * and `SessionStore` flips to `unprovisioned`, which the effect below acts on.
 *
 * That is also why the second-device case needs no code: a link opened in a
 * different browser has a session and no memory of this flow, and the state
 * machine never asked for one.
 */
@Component({
  selector: 'app-verify-email',
  imports: [AuthPageLayoutComponent, RouterModule],
  templateUrl: './verify-email.page.html',
})
export class VerifyEmailPage implements OnDestroy {

  private readonly auth = inject(AuthService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  /**
   * Whose inbox to point at. Sign-up hands it over in navigation state; a
   * session's own address wins once there is one, and survives a reload where
   * navigation state does not.
   */
  readonly email = signal<string | null>(emailFromNavigation(this.router));

  readonly sending = signal(false);
  readonly cooldown = signal(0);
  readonly sent = signal(false);
  readonly errorMessage = signal<string | null>(null);

  /** Only shown when there is a session to end. */
  readonly canSignOut = signal(false);

  private timer?: ReturnType<typeof setInterval>;

  constructor() {
    effect(() => {
      const state = this.session.state();
      const sessionEmail = this.session.session()?.user.email ?? null;

      if (sessionEmail) this.email.set(sessionEmail);
      this.canSignOut.set(state !== 'loading' && state !== 'anonymous');

      if (state === 'loading' || state === 'unverified') return;

      // Someone who arrived with no session and no address has nothing to wait
      // for here; everyone else has moved on to a state with a home.
      if (state === 'anonymous') {
        if (!this.email()) void this.router.navigateByUrl('/signin');
        return;
      }

      void this.router.navigateByUrl(destinationFor(this.router, state));
    });
  }

  resend() {
    const email = this.email();
    if (!email || this.sending() || this.cooldown() > 0) return;

    this.sending.set(true);
    this.errorMessage.set(null);
    this.sent.set(false);

    this.auth.resendConfirmation(email).subscribe({
      next: () => {
        this.sending.set(false);
        this.sent.set(true);
        this.startCooldown();
      },
      error: (error: unknown) => {
        this.sending.set(false);
        this.errorMessage.set(
          error instanceof AuthFailure
            ? error.message
            : 'We could not send that email. Please try again.',
        );
        // Still cool down: the most likely failure here *is* the rate limit,
        // and letting them hammer the button only makes it worse.
        this.startCooldown();
      },
    });
  }

  /** The way out for someone who signed up with the wrong address. */
  signOut() {
    this.auth.signOut().subscribe({
      next: () => void this.router.navigateByUrl('/signin'),
      error: () => void this.router.navigateByUrl('/signin'),
    });
  }

  private startCooldown() {
    clearInterval(this.timer);
    this.cooldown.set(RESEND_COOLDOWN_SECONDS);

    this.timer = setInterval(() => {
      const remaining = this.cooldown() - 1;
      this.cooldown.set(remaining);
      if (remaining <= 0) clearInterval(this.timer);
    }, 1000);
  }

  ngOnDestroy() {
    clearInterval(this.timer);
  }
}

/**
 * `getCurrentNavigation()` is only populated while the navigation is in flight,
 * which is true when the router constructs this component — but not after a
 * reload. `history.state` is the same value read from the place the browser
 * kept it, and covers the reload.
 */
function emailFromNavigation(router: Router): string | null {
  const fromNavigation = router.getCurrentNavigation()?.extras.state?.['email'];
  if (typeof fromNavigation === 'string') return fromNavigation;

  const fromHistory = (history.state as Record<string, unknown> | null)?.['email'];
  return typeof fromHistory === 'string' ? fromHistory : null;
}
