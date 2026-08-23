import { Routes } from '@angular/router';
import { AccountSettingsPage } from './account-settings-page/account-settings.page';

/**
 * `/account-settings`, lazy. No `canActivate` of its own: it is mounted as a child of
 * `AppLayoutComponent`, which already carries `authGuard` and `appGuard`, and a
 * second opinion about who may be here is how two guards start disagreeing.
 *
 * There is no role guard either, and there deliberately never will be — every
 * role has a profile, and `PATCH /me` is the one write open to all of them.
 *
 * No `providers` either: the Branches card was removed, and it was the only
 * reason this route ever provided `BranchService`.
 */
export const ACCOUNT_SETTINGS_ROUTES: Routes = [
  {
    path: '',
    component: AccountSettingsPage,
    title: 'Account Settings | Tono',
  },
];
