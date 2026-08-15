import type { AuthContext, VerifiedUser } from '../auth/auth.types.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by `requireAuth`. Present on every route under /api/v1 except signup. */
      auth?: AuthContext;
      /** Set by `requireVerifiedUser`. Only `POST /organizations` uses this. */
      verifiedUser?: VerifiedUser;
      /** Set by the request logger; echoed in error responses and logs. */
      id?: string;
    }
  }
}

export {};
