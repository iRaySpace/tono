import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { SUPABASE } from '../supabase/supabase.client';
import { AuthService } from './auth.service';
import { AuthFailure } from './auth.types';

/**
 * `AuthService` is the only place this app touches a credential, and since the
 * staff invite shipped it is also the only place that can *create* one — an
 * invited person arrives with a session and no password at all.
 *
 * The flag these tests circle, `user_metadata.password_set`, is a **UX signal
 * and never an authorization one**: `user_metadata` is writable by whoever owns
 * the session. It decides which screen someone sees, nothing else. What the
 * tests pin is that it is never written for a password change that failed, and
 * never costs a sign-in.
 */
describe('AuthService', () => {

  /** Minimal stand-in for the shape `AuthService` actually reads. */
  const sessionWith = (metadata: Record<string, unknown> = {}) =>
    ({ user: { id: 'u1', email: 'a@b.c', user_metadata: metadata } }) as never;

  type AuthApi = 'signUp' | 'signInWithPassword' | 'updateUser' | 'resend' | 'signOut' | 'resetPasswordForEmail';

  let auth: Record<AuthApi, jasmine.Spy>;
  let service: AuthService;

  beforeEach(() => {
    auth = jasmine.createSpyObj('auth', [
      'signUp',
      'signInWithPassword',
      'updateUser',
      'resend',
      'signOut',
      'resetPasswordForEmail',
    ]);

    // Every stamp goes through `updateUser`; default it to success so a test
    // that cares about the sign-in path doesn't have to arrange it.
    auth.updateUser.and.resolveTo({ data: { user: {} }, error: null });

    TestBed.configureTestingModule({
      providers: [AuthService, { provide: SUPABASE, useValue: { auth } }],
    });

    service = TestBed.inject(AuthService);
  });

  describe('updatePassword', () => {

    it('sends the password and the flag in one updateUser call', async () => {
      await firstValueFrom(service.updatePassword('correct horse battery'));

      expect(auth.updateUser).toHaveBeenCalledTimes(1);
      expect(auth.updateUser).toHaveBeenCalledWith({
        password: 'correct horse battery',
        data: { password_set: true },
      });
    });

    it('does not stamp the flag when the password change fails', async () => {
      // One call, not two: a flag written beside a rejected password would
      // send someone past the gate with no credential — the exact bug the
      // gate exists to catch.
      auth.updateUser.and.resolveTo({
        data: { user: null },
        error: { message: 'Password is too weak', code: 'weak_password', status: 422 },
      });

      await expectAsync(
        firstValueFrom(service.updatePassword('short')),
      ).toBeRejected();

      expect(auth.updateUser).toHaveBeenCalledTimes(1);
    });

    it('surfaces a weak password verbatim', async () => {
      // Supabase's policy is configured in the dashboard and can be stricter
      // than our `minLength(8)`. Composing our own copy would state a rule the
      // server does not enforce.
      auth.updateUser.and.resolveTo({
        data: { user: null },
        error: {
          message: 'Password should contain at least one symbol.',
          code: 'weak_password',
          status: 422,
        },
      });

      await expectAsync(
        firstValueFrom(service.updatePassword('lowercase')),
      ).toBeRejectedWithError('Password should contain at least one symbol.');
    });

    it('names the remedy when the link has expired', async () => {
      // The likeliest real failure in the whole feature: an invite that sat in
      // an inbox until its single-use link went stale.
      auth.updateUser.and.resolveTo({
        data: { user: null },
        error: { message: 'JWT expired', code: 'session_expired', status: 401 },
      });

      const failure = await firstValueFrom(
        service.updatePassword('correct horse battery').pipe(),
      ).catch((error: AuthFailure) => error);

      expect((failure as AuthFailure).message).toContain('expired');
    });

    it('rejects a password the account already had', async () => {
      auth.updateUser.and.resolveTo({
        data: { user: null },
        error: { message: 'New password should be different', code: 'same_password', status: 422 },
      });

      const failure = await firstValueFrom(
        service.updatePassword('correct horse battery'),
      ).catch((error: AuthFailure) => error);

      expect((failure as AuthFailure).message).toBe(
        "Choose a password you haven't used here before.",
      );
    });
  });

  describe('signUp', () => {

    it('writes no password flag at all', async () => {
      // It would be dead weight. `needsPasswordOf` gates on `invited_at`, which
      // only `admin.inviteUserByEmail` sets — a self-signup account is never
      // asked for a password regardless of its metadata.
      auth.signUp.and.resolveTo({ data: { user: {}, session: null }, error: null });

      await firstValueFrom(service.signUp({ email: 'a@b.c', password: 'hunter2hunter2' }));

      expect(auth.signUp.calls.mostRecent().args[0].options.data).toBeUndefined();
      expect(auth.updateUser).not.toHaveBeenCalled();
    });
  });

  describe('signIn', () => {

    it('repairs an invited account whose flag write never landed', async () => {
      // A successful password sign-in proves a password exists. It is not what
      // protects self-signup accounts — nothing asks those — so this is a
      // repair, not the backfill it was originally written as.
      auth.signInWithPassword.and.resolveTo({
        data: { session: sessionWith({}) },
        error: null,
      });

      await firstValueFrom(service.signIn({ email: 'a@b.c', password: 'hunter2hunter2' }));

      expect(auth.updateUser).toHaveBeenCalledOnceWith({ data: { password_set: true } });
    });

    it('does not re-stamp a flag that is already set', async () => {
      // Otherwise this is one extra network round-trip on every single sign-in,
      // for a value that never changes back.
      auth.signInWithPassword.and.resolveTo({
        data: { session: sessionWith({ password_set: true }) },
        error: null,
      });

      await firstValueFrom(service.signIn({ email: 'a@b.c', password: 'hunter2hunter2' }));

      expect(auth.updateUser).not.toHaveBeenCalled();
    });

    it('does not stamp when the credentials were wrong', async () => {
      auth.signInWithPassword.and.resolveTo({
        data: { session: null },
        error: { message: 'nope', code: 'invalid_credentials', status: 400 },
      });

      await expectAsync(
        firstValueFrom(service.signIn({ email: 'a@b.c', password: 'wrong' })),
      ).toBeRejected();

      expect(auth.updateUser).not.toHaveBeenCalled();
    });

    it('resolves the sign-in even when the stamp fails', async () => {
      // The flag is a convenience. Failing a sign-in because a metadata write
      // did not land would trade a cosmetic problem for a real one.
      auth.signInWithPassword.and.resolveTo({
        data: { session: sessionWith({}) },
        error: null,
      });
      auth.updateUser.and.rejectWith(new Error('network'));

      const session = await firstValueFrom(
        service.signIn({ email: 'a@b.c', password: 'hunter2hunter2' }),
      );

      expect(session).toBeTruthy();
    });

    it('does not wait for the stamp before handing back the session', async () => {
      // Fire-and-forget on purpose: the person is signed in the moment the
      // credentials check out, and a slow metadata write must not hold the
      // redirect.
      let settle: (value: unknown) => void = () => {};
      auth.updateUser.and.returnValue(new Promise((resolve) => (settle = resolve)));
      auth.signInWithPassword.and.resolveTo({
        data: { session: sessionWith({}) },
        error: null,
      });

      const session = await firstValueFrom(
        service.signIn({ email: 'a@b.c', password: 'hunter2hunter2' }),
      );

      expect(session).toBeTruthy();
      settle({ data: { user: {} }, error: null });
    });
  });

  describe('requestPasswordReset', () => {

    it('points the recovery link at the set-password screen', async () => {
      // Client-initiated, so unlike the invite this one carries its own
      // destination and does not depend on the project's single Site URL. The
      // `flow` parameter is the *only* way that screen can tell the two
      // arrivals apart — the URL fragment is gone by the time it renders.
      auth.resetPasswordForEmail.and.resolveTo({ data: {}, error: null });

      await firstValueFrom(service.requestPasswordReset('a@b.c'));

      const [email, options] = auth.resetPasswordForEmail.calls.mostRecent().args;
      expect(email).toBe('a@b.c');
      expect(options.redirectTo).toBe(
        `${window.location.origin}/set-password?flow=recovery`,
      );
    });

    it('surfaces a rate limit', async () => {
      auth.resetPasswordForEmail.and.resolveTo({
        data: {},
        error: { message: 'too many', code: 'over_email_send_rate_limit', status: 429 },
      });

      await expectAsync(
        firstValueFrom(service.requestPasswordReset('a@b.c')),
      ).toBeRejectedWithError('Too many attempts. Please try again in a few minutes.');
    });
  });
});
