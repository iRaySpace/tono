import { Routes } from '@angular/router';
import { authGuard } from '../../core/guards/auth.guard';
import { onboardingGuard } from '../../core/guards/onboarding.guard';
import { OnboardingService } from './services/onboarding.service';
import { CreateOrganizationPage } from './create-organization/create-organization.page';
import { VerifyEmailPage } from './verify-email/verify-email.page';

/**
 * Two lazy entry points rather than one, because the screens sit at two
 * top-level paths — and neither is a child of `AppLayoutComponent`: a sidebar
 * full of links to a school that does not exist yet is worse than no sidebar.
 */

/**
 * `/verify-email`. **Unguarded**: with email confirmation on, `signUp` returns
 * no session, so the person arriving here straight from sign-up is `anonymous`
 * — a session guard would bounce them to `/signin` and strand the flow. The
 * page redirects itself once the state resolves to anything with a home.
 */
export const VERIFY_EMAIL_ROUTES: Routes = [
  {
    path: '',
    component: VerifyEmailPage,
    title: 'Confirm your email | Tono',
  },
];

/** `/onboarding`. `onboardingGuard` forwards anyone who already has a school. */
export const ONBOARDING_ROUTES: Routes = [
  {
    path: '',
    component: CreateOrganizationPage,
    canActivate: [authGuard, onboardingGuard],
    providers: [OnboardingService],
    title: 'Set up your school | Tono',
  },
];
