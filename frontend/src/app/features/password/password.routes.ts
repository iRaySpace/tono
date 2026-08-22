import { Routes } from '@angular/router';
import { authGuard } from '../../core/guards/auth.guard';
import { guestGuard } from '../../core/guards/guest.guard';
import { ForgotPasswordPage } from './forgot-password/forgot-password.page';
import { SetPasswordPage } from './set-password/set-password.page';

/**
 * Two lazy entry points from one file, matching `onboarding.routes.ts`: these
 * are two top-level paths, not a parent and a child. Neither is inside
 * `AppLayoutComponent` — a sidebar full of links to an account that cannot be
 * signed into yet is worse than no sidebar.
 */

/**
 * `/set-password`. Behind `authGuard`, which admits `needs_password` — a guard
 * that turned that state away would forward to a screen it also blocked.
 *
 * It stays reachable when the state is `ready`, because that is exactly what a
 * successful save makes it: the success view has to survive its own effect.
 */
export const SET_PASSWORD_ROUTES: Routes = [
  {
    path: '',
    component: SetPasswordPage,
    canActivate: [authGuard],
    title: 'Set your password | Tono',
  },
];

/**
 * `/forgot-password`. Behind `guestGuard`, which forwards anyone already
 * mid-flow — including someone with a half-finished account, who is sent to
 * `/set-password` rather than offered a mail they do not need.
 */
export const FORGOT_PASSWORD_ROUTES: Routes = [
  {
    path: '',
    component: ForgotPasswordPage,
    canActivate: [guestGuard],
    title: 'Forgot password | Tono',
  },
];
