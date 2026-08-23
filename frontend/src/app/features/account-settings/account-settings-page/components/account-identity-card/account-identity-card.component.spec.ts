import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Profile } from '../../../../../core/me/me.types';
import { AccountIdentityCardComponent } from './account-identity-card.component';

/**
 * The face of the page, and the one card that depends on a third party loading.
 *
 * Three of these tests are about things being *absent*: the avatar failing, the
 * name columns being null, and the email staying out of the avatar URL. The
 * happy path is one line; the fallbacks are the component.
 */
describe('AccountIdentityCardComponent', () => {

  let fixture: ComponentFixture<AccountIdentityCardComponent>;

  function profileOf(overrides: Partial<Profile> = {}): Profile {
    return {
      id: 'profile-abc',
      organization_id: 'org1',
      first_name: 'Maria',
      middle_name: null,
      last_name: 'Cruz',
      phone_no: null,
      email: 'contact@school.example',
      role: 'staff',
      status: 'active',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      branch_ids: ['b1'],
      ...overrides,
    };
  }

  function build(profile: Profile | null, loginEmail = 'maria@login.example') {
    TestBed.configureTestingModule({ imports: [AccountIdentityCardComponent] });
    fixture = TestBed.createComponent(AccountIdentityCardComponent);
    fixture.componentInstance.profile = profile;
    fixture.componentInstance.loginEmail = loginEmail;
    fixture.componentInstance.organizationName = 'Tono Music School';
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  it('shows the full name, role and organization', () => {
    build(profileOf());

    expect(text()).toContain('Maria Cruz');
    expect(text()).toContain('Staff');
    expect(text()).toContain('Tono Music School');
  });

  it('seeds the avatar with the profile id, never the email', () => {
    // The id survives a change of address and keeps the address out of a URL
    // handed to a third party.
    const component = build(profileOf());

    expect(component.avatarUrl()).toContain('profile-abc');
    expect(component.avatarUrl()).not.toContain('contact@school.example');
    expect(component.avatarUrl()).not.toContain('maria@login.example');
  });

  it('falls back to initials when the avatar will not load', () => {
    const component = build(profileOf());
    expect(fixture.debugElement.query(By.css('img'))).toBeTruthy();

    component.avatarFailed.set(true);
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('img'))).toBeNull();
    expect(text()).toContain('MC');
  });

  it('still yields a name and initials when both name columns are null', () => {
    // An invited account can legitimately arrive with no names at all. Blank
    // initials in a circle look like a broken component.
    const component = build(
      profileOf({ first_name: null, last_name: null }),
      'ada@login.example',
    );

    expect(component.fullName()).toBe('ada');
    expect(component.initials()).toBe('A');
  });

  it('names the role a platform admin actually has', () => {
    build(profileOf({ role: 'platform_admin', organization_id: null }));

    expect(text()).toContain('Platform admin');
  });

  it('emits edit when the button is pressed', () => {
    const component = build(profileOf());
    let emitted = 0;
    component.edit.subscribe(() => (emitted += 1));

    fixture.debugElement
      .query(By.css('[data-testid="edit-profile"]'))
      .nativeElement.click();

    expect(emitted).toBe(1);
  });
});
