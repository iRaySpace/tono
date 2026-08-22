import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { Observable, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthFailure } from '../../../core/auth/auth.types';
import { SessionState, SessionStore } from '../../../core/auth/session.store';
import { SetPasswordPage } from './set-password.page';

/**
 * The screen an invited person is forwarded to, and the one thing that stops
 * the staff invite handing out accounts nobody can ever sign back into.
 *
 * Two arrivals share it: the invite (no query param, because the invite link's
 * destination is the Supabase project's Site URL and carries nothing of ours)
 * and recovery (`?flow=recovery`, which we set ourselves). Nothing here reads
 * `window.location.hash` — `detectSessionInUrl` consumes the fragment while the
 * Supabase client is constructed, long before this component exists.
 */
describe('SetPasswordPage', () => {

  let auth: { updatePassword: jasmine.Spy; signOut: jasmine.Spy };
  let store: { state: () => SessionState; refreshMe: jasmine.Spy };

  let router: Router;
  let fixture: ComponentFixture<SetPasswordPage>;
  let page: SetPasswordPage;

  /** Builds the component with a given `?flow=` and resolved session state. */
  function render(flow: string | null = null, state: SessionState = 'ready') {
    auth = {
      updatePassword: jasmine.createSpy('updatePassword'),
      signOut: jasmine.createSpy('signOut'),
    };
    auth.updatePassword.and.returnValue(new Observable<void>((s) => { s.next(); s.complete(); }));
    auth.signOut.and.returnValue(new Observable<void>((s) => { s.next(); s.complete(); }));
    store = {
      state: () => state,
      session: () => ({ user: { email: 'invited@example.com' } }),
      refreshMe: jasmine.createSpy('refreshMe').and.resolveTo(state),
    } as never;

    TestBed.configureTestingModule({
      imports: [SetPasswordPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: SessionStore, useValue: store },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap(flow ? { flow } : {}),
            },
          },
        },
      ],
    });

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(SetPasswordPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  const fill = (password: string, confirm = password) => {
    page.form.setValue({ password, confirm });
    fixture.detectChanges();
  };

  afterEach(() => TestBed.resetTestingModule());

  describe('copy', () => {

    it('greets an invited person by default', () => {
      // The invite link cannot carry a parameter, so the parameterless arrival
      // must be the invite one.
      render();
      expect(text()).toContain('Set your password');
    });

    it('addresses a recovery arrival differently', () => {
      render('recovery');
      expect(text()).toContain('Choose a new password');
      expect(text()).not.toContain('Your account is ready');
    });

    it('treats an unrecognised flow as an invite', () => {
      render('nonsense');
      expect(text()).toContain('Set your password');
    });
  });

  describe('validation', () => {

    it('does not submit when the two fields disagree', () => {
      render();
      fill('correct horse', 'correct hors');
      page.onSubmit();
      fixture.detectChanges();

      expect(auth.updatePassword).not.toHaveBeenCalled();
      expect(text()).toContain('Both passwords must match.');
    });

    it('does not submit a password shorter than the sign-up rule', () => {
      // Same `minLength(8)` sign-up uses. The policy is not re-invented here.
      render();
      fill('short');
      page.onSubmit();

      expect(auth.updatePassword).not.toHaveBeenCalled();
    });

    it('submits a matching password of adequate length', () => {
      render();
      fill('correct horse battery');
      page.onSubmit();

      expect(auth.updatePassword).toHaveBeenCalledOnceWith('correct horse battery');
    });
  });

  describe('failure', () => {

    it('renders a weak password verbatim on the field', () => {
      // Supabase's policy lives in the dashboard and may be stricter than
      // ours. Rewording it would state a rule the server does not enforce.
      render();
      auth.updatePassword.and.returnValue(
        throwError(() => new AuthFailure('Password needs a symbol.', 'weak_password', 422)),
      );

      fill('correct horse battery');
      page.onSubmit();
      fixture.detectChanges();

      expect(page.fieldError()).toBe('Password needs a symbol.');
      expect(text()).toContain('Password needs a symbol.');
    });

    it('offers a way out when the link has expired', () => {
      // Copy that names a remedy with no route to it is half a fix, and this
      // is the likeliest real failure: an invite that sat in an inbox.
      render();
      auth.updatePassword.and.returnValue(
        throwError(
          () => new AuthFailure('This link has expired. Request a new one.', 'session_expired', 401),
        ),
      );

      fill('correct horse battery');
      page.onSubmit();
      fixture.detectChanges();

      const link = (fixture.nativeElement as HTMLElement).querySelector(
        'a[href="/forgot-password"]',
      );
      expect(text()).toContain('This link has expired.');
      expect(link).toBeTruthy();
    });

    it('keeps the person on the form after a failure', () => {
      render();
      auth.updatePassword.and.returnValue(
        throwError(() => new AuthFailure('Nope.', 'weak_password', 422)),
      );

      fill('correct horse battery');
      page.onSubmit();
      fixture.detectChanges();

      expect(page.done()).toBe(false);
      expect(store.refreshMe).not.toHaveBeenCalled();
    });
  });

  describe('success', () => {

    it('re-resolves the session, because nothing else will', async () => {
      // `updateUser` fires `USER_UPDATED` with an unchanged `identityOf()`, so
      // `SessionStore.apply` short-circuits and keeps answering
      // `needs_password`. Without this call the person is stuck on the screen
      // they just finished.
      render();
      fill('correct horse battery');
      page.onSubmit();
      await fixture.whenStable();

      expect(store.refreshMe).toHaveBeenCalledTimes(1);
    });

    it('shows a done state instead of navigating on its own', async () => {
      render();
      fill('correct horse battery');
      page.onSubmit();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(page.done()).toBe(true);
      expect(text()).toContain('Password set');
    });

    it('routes onward by session state, not to a hardcoded dashboard', async () => {
      // An account with no organization belongs on /onboarding. Hardcoding '/'
      // would bounce them straight back off it.
      render(null, 'unprovisioned');
      const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);

      fill('correct horse battery');
      page.onSubmit();
      await fixture.whenStable();
      page.onContinue();

      expect(router.serializeUrl(navigate.calls.mostRecent().args[0] as never)).toBe(
        '/onboarding',
      );
    });

    it('sends a ready account to the dashboard', async () => {
      render(null, 'ready');
      const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);

      fill('correct horse battery');
      page.onSubmit();
      await fixture.whenStable();
      page.onContinue();

      expect(router.serializeUrl(navigate.calls.mostRecent().args[0] as never)).toBe('/');
    });
  });

  describe('whose account this is', () => {

    it('names the signed-in address on an invite', () => {
      // An invite link signs you in as whoever the admin typed. Someone who
      // already has an account here — a personal address, a shared machine —
      // has no other way to notice they are about to set a password on the
      // wrong one.
      render();
      expect(text()).toContain('invited@example.com');
    });

    it('names it on a recovery arrival too', () => {
      render('recovery');
      expect(text()).toContain('invited@example.com');
    });

    it('offers a way out to whoever this is not', () => {
      render();
      const button = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="sign-out"]',
      ) as HTMLButtonElement;

      expect(button).toBeTruthy();
      button.click();

      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });

    it('lands on sign-in after signing out', async () => {
      render();
      const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);

      page.signOut();
      await fixture.whenStable();

      expect(navigate).toHaveBeenCalledWith('/signin');
    });

    it('lands on sign-in even when the sign-out call fails', async () => {
      // Same as /verify-email: the point of the button is leaving, and a
      // failed network call must not strand them on a form for an account
      // they have already disowned.
      render();
      auth.signOut.and.returnValue(throwError(() => new Error('offline')));
      const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);

      page.signOut();
      await fixture.whenStable();

      expect(navigate).toHaveBeenCalledWith('/signin');
    });

    it('does not offer it once the password is set', async () => {
      // By then the question "is this you?" is answered, and the only useful
      // control is the one that moves forward.
      render();
      fill('correct horse battery');
      page.onSubmit();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(
        (fixture.nativeElement as HTMLElement).querySelector('[data-testid="sign-out"]'),
      ).toBeNull();
    });
  });
});
