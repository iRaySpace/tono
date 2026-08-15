import { Routes } from '@angular/router';
import { SignUpPage } from './sign-up.page';
import { SignUpService } from './services/sign-up.service';

/** Lazy-loaded by `app.routes.ts` at `/signup`. */
export const SIGN_UP_ROUTES: Routes = [
  {
    path: '',
    component: SignUpPage,
    providers: [SignUpService],
    title: 'Sign Up | Tono',
  },
];
