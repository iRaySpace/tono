import { Component, computed, inject, signal } from '@angular/core';
import { SessionStore } from '../../../core/auth/session.store';
import { Me } from '../../../core/me/me.types';
import { PageBreadcrumbComponent } from '../../../shared/components/common/page-breadcrumb/page-breadcrumb.component';
import { AccountIdentityCardComponent } from './components/account-identity-card/account-identity-card.component';
import { AccountInfoCardComponent } from './components/account-info-card/account-info-card.component';
import { AccountOrgCardComponent } from './components/account-org-card/account-org-card.component';
import { AccountFormModalComponent } from './components/account-form-modal/account-form-modal.component';

/**
 * `/account-settings` — the signed-in person's own account, and the one screen
 * every role reaches, because it is about them.
 *
 * Identity is **read, never stored**: these are `computed`s over
 * `SessionStore`'s signals, so a write anywhere else in the app — the edit
 * modal here, a sign-out in another tab — lands on this page with no
 * subscription of its own.
 *
 * `me()` is legitimately `null` in the `unreachable` and `unprovisioned`
 * states, and `AppLayoutComponent` renders in both, so every card below has to
 * survive a null profile rather than assume one.
 *
 * The page issues **no HTTP of its own**. The Branches card was removed, and
 * with it the one `GET /branches` this screen used to make; `PATCH /me` is
 * owned by the edit modal. Branch assignments are the Branches screen's
 * subject, not this one's.
 */
@Component({
  selector: 'app-account-settings',
  imports: [
    PageBreadcrumbComponent,
    AccountIdentityCardComponent,
    AccountInfoCardComponent,
    AccountOrgCardComponent,
    AccountFormModalComponent,
  ],
  templateUrl: './account-settings.page.html',
})
export class AccountSettingsPage {

  private readonly store = inject(SessionStore);

  readonly profile = computed(() => this.store.me()?.profile ?? null);
  readonly organization = computed(() => this.store.me()?.organization ?? null);

  /**
   * The address they signed in with. `me()` can be `null` while a session is
   * not, so this is the one identifying string the page can always show.
   */
  readonly loginEmail = computed(() => this.store.session()?.user.email ?? '');

  readonly editing = signal(false);

  /**
   * The response *is* the new identity — profile and organization both, built
   * server-side by the same `toMe` helper `GET /me` uses. Handing it straight
   * to the store is what keeps this page and the header dropdown in step
   * without a second round trip.
   */
  onSaved(me: Me) {
    this.store.applyMe(me);
    this.editing.set(false);
  }
}
