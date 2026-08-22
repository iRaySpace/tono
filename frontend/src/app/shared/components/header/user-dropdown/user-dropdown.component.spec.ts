import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { Session } from '@supabase/supabase-js';
import { AuthService } from '../../../../core/auth/auth.service';
import { SessionStore } from '../../../../core/auth/session.store';
import { Me, Profile } from '../../../../core/me/me.types';
import { UserDropdownComponent } from './user-dropdown.component';

/**
 * The header's identity. It renders on every screen inside `AppLayoutComponent`,
 * which includes the states where `GET /me` never answered — `unreachable` and
 * `unprovisioned` both put a person in this layout with `me()` still `null`.
 * That is why every derivation here has a fallback and why four of these tests
 * are about the fallbacks rather than the happy path.
 *
 * `SessionStore` is stubbed with real signals rather than plain functions: the
 * component reads them through `computed`, and a computed over a non-signal
 * caches its first answer forever.
 */
describe('UserDropdownComponent', () => {

  let fixture: ComponentFixture<UserDropdownComponent>;
  let component: UserDropdownComponent;
  let auth: { signOut: jasmine.Spy };
  let router: Router;

  function profileOf(overrides: Partial<Profile> = {}): Profile {
    return {
      id: 'profile-abc',
      organization_id: 'org-1',
      first_name: 'Ada',
      middle_name: null,
      last_name: 'Lovelace',
      phone_no: null,
      email: 'ada@contact.test',
      role: 'admin',
      status: 'active',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      branch_ids: [],
      ...overrides,
    };
  }

  /** Renders with a given `/me` answer and Supabase session. */
  function render(
    me: Me | null,
    session: Partial<Session['user']> | null = { id: 'auth-xyz', email: 'ada@school.test' },
  ) {
    auth = { signOut: jasmine.createSpy('signOut') };
    auth.signOut.and.returnValue(new Observable<void>((s) => { s.next(); s.complete(); }));

    TestBed.configureTestingModule({
      imports: [UserDropdownComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        {
          provide: SessionStore,
          useValue: {
            me: signal(me),
            session: signal(session ? ({ user: session } as Session) : null),
          },
        },
      ],
    });

    router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);

    fixture = TestBed.createComponent(UserDropdownComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  /** The panel only exists in the DOM while open — `DropdownComponent` gates it. */
  function open() {
    component.toggleDropdown();
    fixture.detectChanges();
  }

  function text(testId: string): string {
    const el = fixture.debugElement.query(By.css(`[data-testid="${testId}"]`));
    return el ? (el.nativeElement.textContent as string).trim() : '';
  }

  it('shows the full name on the trigger and in the panel', () => {
    render({ profile: profileOf(), organization: null });
    open();

    expect(text('user-name')).toBe('Ada Lovelace');
    expect(text('user-full-name')).toBe('Ada Lovelace');
  });

  it('shows whatever the fallback chain yields on the trigger too', () => {
    render(null);

    expect(text('user-name')).toBe('ada');
  });

  it('does not leave a trailing space when there is no last name', () => {
    render({ profile: profileOf({ last_name: null }), organization: null });
    open();

    expect(text('user-full-name')).toBe('Ada');
  });

  it('falls back to the email local part when /me never answered', () => {
    render(null);
    open();

    expect(text('user-full-name')).toBe('ada');
  });

  it('falls back to Account when there is no profile and no email', () => {
    render(null, { id: 'auth-xyz' });
    open();

    expect(text('user-full-name')).toBe('Account');
  });

  it('shows the Supabase login email, not the profile contact address', () => {
    render({ profile: profileOf({ email: 'ada@contact.test' }), organization: null });
    open();

    expect(text('user-email')).toBe('ada@school.test');
  });

  it('seeds the avatar with the profile id, never the email', () => {
    render({ profile: profileOf(), organization: null });

    const src = fixture.debugElement
      .query(By.css('[data-testid="user-avatar"]'))
      .nativeElement.getAttribute('src') as string;

    expect(src).toContain('i.pravatar.cc');
    expect(src).toContain('profile-abc');
    expect(src).not.toContain('ada@');
  });

  it('swaps the image for initials when pravatar does not load', () => {
    render({ profile: profileOf(), organization: null });

    const img = fixture.debugElement.query(By.css('[data-testid="user-avatar"]'));
    img.nativeElement.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(text('user-initials')).toBe('AL');
    expect(fixture.debugElement.query(By.css('[data-testid="user-avatar"]'))).toBeNull();
  });

  it('derives the initials from the same fallback chain as the name', () => {
    render(null);

    fixture.debugElement
      .query(By.css('[data-testid="user-avatar"]'))
      .nativeElement.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(text('user-initials')).toBe('A');
  });

  it('seeds the avatar with the auth user id while /me is unresolved', () => {
    render(null);

    const src = fixture.debugElement
      .query(By.css('[data-testid="user-avatar"]'))
      .nativeElement.getAttribute('src') as string;

    expect(src).toContain('auth-xyz');
  });

  it('offers Account Settings and Sign out, and nothing else', () => {
    render({ profile: profileOf(), organization: null });
    open();

    const panel = fixture.debugElement.query(By.css('app-dropdown')).nativeElement.textContent as string;

    expect(panel).toContain('Account Settings');
    expect(panel).not.toContain('Edit profile');
    expect(panel).not.toContain('Support');
    expect(fixture.debugElement.query(By.css('[data-testid="sign-out"]'))).not.toBeNull();
  });

  it('signs out through AuthService and lands on /signin', () => {
    render({ profile: profileOf(), organization: null });
    open();

    fixture.debugElement.query(By.css('[data-testid="sign-out"]')).nativeElement.click();

    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/signin');
  });

  it('leaves anyway when the sign-out call fails', () => {
    render({ profile: profileOf(), organization: null });
    auth.signOut.and.returnValue(throwError(() => new Error('offline')));
    open();

    fixture.debugElement.query(By.css('[data-testid="sign-out"]')).nativeElement.click();

    expect(router.navigateByUrl).toHaveBeenCalledWith('/signin');
  });

  it('does not sign out twice when the button is double-clicked', () => {
    render({ profile: profileOf(), organization: null });
    auth.signOut.and.returnValue(new Observable<void>(() => { /* never settles */ }));
    open();

    component.signOut();
    component.signOut();

    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });
});
