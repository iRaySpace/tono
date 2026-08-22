import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthFailure } from '../../../core/auth/auth.types';
import { ForgotPasswordPage } from './forgot-password.page';

/**
 * The screen behind the link that has pointed at a 404 since sign-in shipped.
 *
 * Its one hard rule: **the same confirmation for every address**, known or
 * not. The same reason `signUp` shows one banner either way and `toFailure`
 * keeps `invalid_credentials` vague — a form that answers differently is an
 * account-existence oracle for whoever cares to ask it.
 */
describe('ForgotPasswordPage', () => {

  let auth: { requestPasswordReset: jasmine.Spy };
  let fixture: ComponentFixture<ForgotPasswordPage>;
  let page: ForgotPasswordPage;

  const ok = () => new Observable<void>((s) => { s.next(); s.complete(); });

  beforeEach(() => {
    auth = { requestPasswordReset: jasmine.createSpy('requestPasswordReset') };
    auth.requestPasswordReset.and.returnValue(ok());

    TestBed.configureTestingModule({
      imports: [ForgotPasswordPage],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });

    fixture = TestBed.createComponent(ForgotPasswordPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => page.ngOnDestroy());

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  const submit = (email: string) => {
    page.form.setValue({ email });
    page.onSubmit();
    fixture.detectChanges();
  };

  it('does not send an invalid address', () => {
    submit('not-an-email');
    expect(auth.requestPasswordReset).not.toHaveBeenCalled();
  });

  it('confirms without saying whether the account exists', () => {
    submit('someone@example.com');

    expect(auth.requestPasswordReset).toHaveBeenCalledOnceWith('someone@example.com');
    expect(page.sent()).toBe(true);
    expect(text()).toContain('If that address has an account');
  });

  it('gives an unknown address the identical answer', () => {
    // Supabase itself answers success for an address with no account, and the
    // screen must not undo that by rendering anything different.
    submit('nobody@example.com');
    const known = text();

    page.ngOnDestroy();
    fixture = TestBed.createComponent(ForgotPasswordPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
    submit('someone@example.com');

    expect(text()).toBe(known);
  });

  it('renders the rate limit, which is the one visible failure', () => {
    auth.requestPasswordReset.and.returnValue(
      throwError(
        () =>
          new AuthFailure(
            'Too many attempts. Please try again in a few minutes.',
            'over_email_send_rate_limit',
            429,
          ),
      ),
    );

    submit('someone@example.com');

    expect(text()).toContain('Too many attempts.');
  });

  it('cools the button down after a send', () => {
    // Supabase's email bucket is stricter than people expect, and a hard 429
    // reads as a broken button rather than as a rate limit. Same reasoning as
    // /verify-email's resend.
    submit('someone@example.com');
    expect(page.cooldown()).toBeGreaterThan(0);
  });

  it('cools down after a failure too', () => {
    // The most likely failure here *is* the rate limit; letting them hammer
    // the button only makes it worse.
    auth.requestPasswordReset.and.returnValue(
      throwError(() => new AuthFailure('Too many attempts.', 'over_email_send_rate_limit', 429)),
    );

    submit('someone@example.com');
    expect(page.cooldown()).toBeGreaterThan(0);
  });

  it('will not send twice while cooling down', () => {
    submit('someone@example.com');
    page.onSubmit();

    expect(auth.requestPasswordReset).toHaveBeenCalledTimes(1);
  });
});
