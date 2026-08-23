import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MeOrganization } from '../../../../../core/me/me.types';
import { AccountOrgCardComponent } from './account-org-card.component';

/**
 * `me().organization` is narrowed server-side and legitimately `null` — a
 * platform admin belongs to no organization, which is a fact about the account
 * rather than a load that failed. Rendering an empty card there would read as a
 * bug and invite someone to wait for data that is never coming.
 */
describe('AccountOrgCardComponent', () => {

  let fixture: ComponentFixture<AccountOrgCardComponent>;

  function orgOf(overrides: Partial<MeOrganization> = {}): MeOrganization {
    return {
      id: 'org1',
      name: 'Tono Music School',
      slug: 'tono',
      status: 'active',
      timezone: 'Asia/Manila',
      currency: 'PHP',
      locale: 'en-PH',
      ...overrides,
    };
  }

  function render(organization: MeOrganization | null): string {
    TestBed.configureTestingModule({ imports: [AccountOrgCardComponent] });
    fixture = TestBed.createComponent(AccountOrgCardComponent);
    fixture.componentInstance.organization = organization;
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('shows the organization the account belongs to', () => {
    const text = render(orgOf());

    expect(text).toContain('Tono Music School');
    expect(text).toContain('tono');
    expect(text).toContain('Asia/Manila');
    expect(text).toContain('PHP');
    expect(text).toContain('en-PH');
  });

  it('badges a suspended organization', () => {
    expect(render(orgOf({ status: 'suspended' }))).toContain('Suspended');
  });

  it('does not badge an active one', () => {
    expect(render(orgOf())).not.toContain('Suspended');
  });

  it('explains a platform admin rather than rendering an empty card', () => {
    const text = render(null);

    expect(text).toContain('no organization');
    expect(text).not.toContain('Timezone');
  });
});
