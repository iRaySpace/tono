import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Profile } from '../../../../../core/me/me.types';
import { AccountInfoCardComponent } from './account-info-card.component';

/**
 * Every column this card renders is nullable, and three of them routinely are:
 * an admin invites someone with a first and last name and nothing else. A blank
 * cell reads as a rendering bug and `{{ null }}` reads as a worse one, so the
 * em dash is asserted rather than left to the template.
 */
describe('AccountInfoCardComponent', () => {

  let fixture: ComponentFixture<AccountInfoCardComponent>;

  function profileOf(overrides: Partial<Profile> = {}): Profile {
    return {
      id: 'p1',
      organization_id: 'org1',
      first_name: 'Maria',
      middle_name: 'Santos',
      last_name: 'Cruz',
      phone_no: '+639171234567',
      email: 'maria@school.example',
      role: 'staff',
      status: 'active',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      branch_ids: ['b1'],
      ...overrides,
    };
  }

  function render(profile: Profile | null): string {
    TestBed.configureTestingModule({ imports: [AccountInfoCardComponent] });
    fixture = TestBed.createComponent(AccountInfoCardComponent);
    fixture.componentInstance.profile = profile;
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('renders the five contact fields', () => {
    const text = render(profileOf());

    expect(text).toContain('Maria');
    expect(text).toContain('Santos');
    expect(text).toContain('Cruz');
    expect(text).toContain('+639171234567');
    expect(text).toContain('maria@school.example');
  });

  it('renders an em dash for a null column, never the word null', () => {
    const text = render(profileOf({ middle_name: null, phone_no: null }));

    expect(text).toContain('—');
    expect(text).not.toContain('null');
  });

  it('treats a whitespace-only value as nothing recorded', () => {
    // Not reachable through `PATCH /me` — the schema trims and requires 1 char —
    // but a row predating that rule would otherwise render a blank cell.
    const component = TestBed.configureTestingModule({
      imports: [AccountInfoCardComponent],
    }).createComponent(AccountInfoCardComponent).componentInstance;

    expect(component.show('   ')).toBe('—');
    expect(component.show(undefined)).toBe('—');
  });

  it('renders no field rows at all when there is no profile', () => {
    // `me()` is legitimately null in the `unreachable` and `unprovisioned`
    // states. An empty card beats five em dashes pretending to be data.
    const text = render(null);

    expect(text).toContain('Personal Information');
    expect(text).not.toContain('First name');
  });
});
