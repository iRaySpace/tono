import { Routes } from '@angular/router';
import { SignInPage } from './sign-in.page';
import { SignInService } from './services/sign-in.service';

/** Lazy-loaded by `app.routes.ts` at `/signin`. */
export const SIGN_IN_ROUTES: Routes = [
  {
    path: '',
    component: SignInPage,
    providers: [SignInService],
    title: 'Sign In | Tono',
  },
];
