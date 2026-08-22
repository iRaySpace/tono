/**
 * Where this app records that an account has chosen a password.
 *
 * Supabase exposes no such field: `identities[0].provider` is `email` for an
 * invited user too, and `last_sign_in_at` is stamped by the invite link itself.
 * So the app writes its own signal.
 *
 * **It is a UX signal, never an authorization one.** `user_metadata` is
 * writable by whoever owns the session, so anyone can set this on themselves
 * from a console. It decides which screen someone sees; every real
 * authorization decision is still the backend's, on `role` and `branch_ids`.
 * Forging it buys a dashboard you already had and a password you still do not.
 *
 * Absence means *unknown*, which is read as "ask" — see `SessionStore`.
 */
export const PASSWORD_SET_KEY = 'password_set';

export interface Credentials {
  email: string;
  password: string;
}

export interface SignUpResult {
  email: string;
  /** True when Supabase issued no session — i.e. the email must be confirmed. */
  needsEmailVerification: boolean;
}

/** A user-showable auth failure. `code` is Supabase's, kept for branching. */
export class AuthFailure extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AuthFailure';
  }
}
