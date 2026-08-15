import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { Credentials, SignUpResult } from '../../../core/auth/auth.types';

/**
 * The sign-up screen's seam onto the outside world. Provided by
 * `SIGN_UP_ROUTES`, not root — it is only alive while the feature is.
 *
 * Thin today because registration is one Supabase call. It earns its keep at
 * the next step: creating the organization is `POST /api/v1/organizations`,
 * which needs a school `name` and only works once the email is verified — the
 * only backend route on `requireVerifiedUser` rather than `requireAuth`,
 * because the caller has no profile until that call creates one.
 */
@Injectable()
export class SignUpService {

  private readonly auth = inject(AuthService);

  signUp(credentials: Credentials): Observable<SignUpResult> {
    return this.auth.signUp(credentials);
  }
}
