import { Injectable, inject } from '@angular/core';
import { AuthError, Session } from '@supabase/supabase-js';
import { Observable, from, map } from 'rxjs';
import { SUPABASE } from '../supabase/supabase.client';
import { AuthFailure, Credentials, PASSWORD_SET_KEY, SignUpResult } from './auth.types';

/**
 * Everything this app does with Supabase auth. Root-provided: the session
 * outlives any one feature.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {

  private readonly supabase = inject(SUPABASE);

  /**
   * Creates the auth user and sends the confirmation mail.
   *
   * With email confirmation on, Supabase returns a user but **no session**, and
   * an already-registered email comes back looking like success (with an empty
   * `identities` array) — that is deliberate, so the form can't be used to test
   * whether an address has an account. Hence the identical "check your inbox"
   * message either way.
   */
  signUp({ email, password }: Credentials): Observable<SignUpResult> {
    return from(
      this.supabase.auth.signUp({
        email,
        password,
        options: {
          // The confirmation link should land where the work is: creating the
          // school is the next thing that happens. Both ways of being wrong are
          // free — no session and `authGuard` sends them to `/signin`, an
          // existing school and `onboardingGuard` forwards to the dashboard.
          emailRedirectTo: `${window.location.origin}/onboarding`,
        },
      }),
    ).pipe(
      map(({ data, error }) => {
        if (error) throw toFailure(error);
        return { email, needsEmailVerification: !data.session };
      }),
    );
  }

  /**
   * Password sign-in. Resolves with the session; `persistSession` in
   * `provideSupabase()` is what makes it survive a reload, so there is nothing
   * to store here.
   *
   * An unconfirmed address fails with `email_not_confirmed` rather than
   * returning a session, which is why the caller can branch on the failure code
   * to send the person to the verify-email screen.
   */
  signIn({ email, password }: Credentials): Observable<Session> {
    return from(this.supabase.auth.signInWithPassword({ email, password })).pipe(
      // Not destructured on purpose: the response is a discriminated union, and
      // pulling `data` out of it loses the narrowing that makes `session`
      // non-null on the success branch.
      map((response) => {
        if (response.error) throw toFailure(response.error);
        // Repairs an invited account whose flag write did not land: signing in
        // with a password proves there is one. It is *not* what protects
        // self-signup accounts — `needsPasswordOf` never asks those, because
        // they carry no `invited_at`. Relying on this stamp for that was the
        // bug: it is fire-and-forget, so the session that triggers the resolve
        // is issued before the write lands.
        this.stampPasswordSet(response.data.session);
        return response.data.session;
      }),
    );
  }

  /**
   * Re-sends the sign-up confirmation mail.
   *
   * Supabase rate-limits this hard, so the caller owns a cooldown — a 429 here
   * reads to the person as a broken button rather than as "you already have
   * one in your inbox".
   */
  resendConfirmation(email: string): Observable<void> {
    return from(
      this.supabase.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: `${window.location.origin}/onboarding` },
      }),
    ).pipe(
      map(({ error }) => {
        if (error) throw toFailure(error);
      }),
    );
  }

  /**
   * Sets or replaces the password on the current session.
   *
   * The password and the flag go in **one** `updateUser` call, not two: a flag
   * written beside a password change that failed would wave someone past the
   * gate with no credential, which is the one thing the gate exists to catch.
   */
  updatePassword(password: string): Observable<void> {
    return from(
      this.supabase.auth.updateUser({
        password,
        data: { [PASSWORD_SET_KEY]: true },
      }),
    ).pipe(
      map(({ error }) => {
        if (error) throw toFailure(error);
      }),
    );
  }

  /**
   * Sends the "set a new password" mail.
   *
   * Carries its own `redirectTo`, so unlike the staff invite this flow does not
   * depend on the project's single Site URL — it does need the origin in
   * Supabase's Additional Redirect URLs, or the link quietly falls back to Site
   * URL and appears to do nothing.
   *
   * `?flow=recovery` is how `/set-password` tells this arrival from an invite.
   * The URL fragment cannot answer that: `detectSessionInUrl` has consumed it
   * before the page renders.
   *
   * Supabase answers success for an address with no account, and the caller
   * must not undo that by rendering anything different.
   */
  requestPasswordReset(email: string): Observable<void> {
    return from(
      this.supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/set-password?flow=recovery`,
      }),
    ).pipe(
      map(({ error }) => {
        if (error) throw toFailure(error);
      }),
    );
  }

  signOut(): Observable<void> {
    return from(this.supabase.auth.signOut()).pipe(
      map(({ error }) => {
        if (error) throw toFailure(error);
      }),
    );
  }

  /**
   * Records that this account has a password, if it does not say so already.
   *
   * Deliberately fire-and-forget. The person is signed in the moment their
   * credentials check out, and a slow — or failed — metadata write must not
   * hold the redirect or turn a good sign-in into a bad one.
   *
   * The already-set check is not an optimisation detail: without it this is an
   * extra round-trip on every single sign-in, for a value that never changes
   * back.
   */
  private stampPasswordSet(session: Session | null): void {
    if (!session || session.user.user_metadata?.[PASSWORD_SET_KEY]) return;

    Promise.resolve(
      this.supabase.auth.updateUser({ data: { [PASSWORD_SET_KEY]: true } }),
    ).catch(() => {
      // Nothing to do and nobody to tell: the gate asks again next time, and
      // setting a password they already have is a small annoyance, not a lockout.
    });
  }
}

function toFailure(error: AuthError): AuthFailure {
  const code = error.code;

  if (code === 'invalid_credentials') {
    // Deliberately vague: naming which half was wrong turns the form into an
    // account-existence oracle, the same reason sign-up shows one banner for a
    // new and an already-registered address.
    return new AuthFailure('Incorrect email or password.', code, error.status);
  }
  if (code === 'email_not_confirmed') {
    return new AuthFailure(
      'Confirm your email address before signing in.',
      code,
      error.status,
    );
  }
  if (code === 'user_banned') {
    return new AuthFailure('This account has been disabled.', code, error.status);
  }
  if (code === 'user_already_exists' || code === 'email_exists') {
    return new AuthFailure('An account with this email already exists.', code, error.status);
  }
  if (code === 'same_password') {
    return new AuthFailure(
      "Choose a password you haven't used here before.",
      code,
      error.status,
    );
  }
  if (code === 'session_expired' || code === 'refresh_token_not_found' || error.status === 401) {
    // Invite and recovery links are single-use and time-limited, and an invite
    // that sat in an inbox for a week is the normal way to reach this. The copy
    // names the remedy; `/set-password` renders the route to it.
    return new AuthFailure('This link has expired. Request a new one.', code, error.status);
  }
  if (code === 'weak_password') {
    return new AuthFailure(error.message, code, error.status);
  }
  if (code === 'validation_failed') {
    return new AuthFailure('Check your email and password and try again.', code, error.status);
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || error.status === 429) {
    return new AuthFailure('Too many attempts. Please try again in a few minutes.', code, error.status);
  }
  if (code === 'signup_disabled' || code === 'email_provider_disabled') {
    return new AuthFailure('Sign-ups are currently disabled.', code, error.status);
  }

  return new AuthFailure(
    error.message || 'We could not create your account. Please try again.',
    code,
    error.status,
  );
}
