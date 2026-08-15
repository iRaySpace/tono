import { Injectable, inject } from '@angular/core';
import { Session } from '@supabase/supabase-js';
import { Observable } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { Credentials } from '../../../core/auth/auth.types';

/**
 * The sign-in screen's seam onto the outside world. Provided by
 * `SIGN_IN_ROUTES`, not root — it is only alive while the feature is.
 *
 * Thin today. It earns its keep once the post-sign-in destination stops being
 * "the dashboard" and starts being a question for `GET /me`: a valid session
 * proves nothing about whether the person has an organization yet.
 */
@Injectable()
export class SignInService {

  private readonly auth = inject(AuthService);

  signIn(credentials: Credentials): Observable<Session> {
    return this.auth.signIn(credentials);
  }
}
