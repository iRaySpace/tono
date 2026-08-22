import { Component, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { SessionStore } from '../../core/auth/session.store';
import { destinationFor } from '../../core/guards/destinations';
import { AuthPageLayoutComponent } from '../../shared/layout/auth-page-layout/auth-page-layout.component';

/**
 * Where a signed-in person lands when `GET /me` cannot be answered — the API is
 * down, unreachable, or replying with something the app cannot read.
 *
 * Before this screen existed that person went to `/onboarding`, because every
 * failed `/me` resolved to `unprovisioned`. They then met a form whose own
 * `POST` was failing for the same reason.
 *
 * **No guard, deliberately**, for the same reason `/verify-email` has none: a
 * guard here would call `destinationFor()`, which for an `unreachable` session
 * points back at this route. The page decides for itself instead, off
 * `state()` — and leaves the moment that state is anything with a home.
 *
 * **It polls nothing.** Retrying on a timer means firing requests at a host
 * that is already failing, on behalf of someone who may have walked away. The
 * button is the retry, and `refreshMe()` behind it re-runs the store's own two
 * retries. When it succeeds the effect below does the navigating, so there is
 * no second opinion about where they go.
 */
@Component({
  selector: 'app-unavailable',
  imports: [AuthPageLayoutComponent],
  templateUrl: './unavailable.page.html',
})
export class UnavailablePage {

  private readonly session = inject(SessionStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly retrying = signal(false);

  /**
   * A retry that came back `unreachable` again. Needed as its own flag because
   * the state signal did not change, so nothing else would say the click did
   * anything.
   */
  readonly stillDown = signal(false);

  readonly signingOut = signal(false);

  constructor() {
    effect(() => {
      const state = this.session.state();

      // `loading` is Supabase still reading storage; `unreachable` is why we
      // are here. Everything else has somewhere better to be.
      if (state === 'loading' || state === 'unreachable') return;

      void this.router.navigateByUrl(destinationFor(this.router, state));
    });
  }

  retry() {
    if (this.retrying()) return;

    this.retrying.set(true);
    this.stillDown.set(false);

    void this.session.refreshMe().then((state) => {
      this.retrying.set(false);
      // Anything else and the effect above is already navigating.
      this.stillDown.set(state === 'unreachable');
    });
  }

  /**
   * The way out, and the reason this screen does not need a guard exception
   * anywhere else: `guestGuard` would forward an `unreachable` session off
   * `/signin` and back here, so without this button they would be stuck.
   * Supabase's sign-out never touches our API, so it works while the API does
   * not.
   */
  signOut() {
    this.signingOut.set(true);
    this.auth.signOut().subscribe({
      next: () => void this.router.navigateByUrl('/signin'),
      error: () => void this.router.navigateByUrl('/signin'),
    });
  }
}
