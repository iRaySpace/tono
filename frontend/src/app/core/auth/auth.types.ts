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
