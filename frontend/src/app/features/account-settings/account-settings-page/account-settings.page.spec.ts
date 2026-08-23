import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { Session } from '@supabase/supabase-js';
import { SessionStore } from '../../../core/auth/session.store';
import { Me, Profile, Role, UpdateMeInput } from '../../../core/me/me.types';
import { MeService } from '../../../core/me/me.service';
import { AccountSettingsPage } from './account-settings.page';

/**
 * What is left of this page once the Branches card is gone: three read-only
 * cards over `SessionStore`, and the one write that comes back through
 * `applyMe`.
 *
 * The load-bearing assertion is still a *negative* one — `MeService.get` is
 * never called after a save. `PATCH /me` answers with the whole identity, so a
 * follow-up read would be a second round trip for a body already in hand.
 *
 * `SessionStore` is stubbed with real signals rather than plain functions: the
 * page reads them through `computed`, and a computed over a non-signal caches
 * its first answer forever.
 */
describe('AccountSettingsPage', () => {

  let fixture: ComponentFixture<AccountSettingsPage>;
  let applied: Me[];
  let getCalls: number;

  function profileOf(overrides: Partial<Profile> = {}): Profile {
    return {
      id: 'p1',
      organization_id: 'org1',
      first_name: 'Maria',
      middle_name: null,
      last_name: 'Cruz',
      phone_no: null,
      email: 'maria@school.example',
      role: 'staff',
      status: 'active',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      branch_ids: ['b1'],
      ...overrides,
    };
  }

  function meOf(profile: Profile): Me {
    return {
      profile,
      organization:
        profile.organization_id === null
          ? null
          : {
              id: 'org1',
              name: 'Tono Music School',
              slug: 'tono',
              status: 'active',
              timezone: 'Asia/Manila',
              currency: 'PHP',
              locale: 'en-PH',
            },
    };
  }

  function build(profile: Profile) {
    // Reset explicitly: one test below builds twice, and the module cannot be
    // reconfigured once a component has been created against it.
    TestBed.resetTestingModule();
    getCalls = 0;
    applied = [];
    const me = meOf(profile);

    TestBed.configureTestingModule({
      imports: [AccountSettingsPage],
      providers: [
        provideRouter([]),
        {
          provide: SessionStore,
          useValue: {
            me: signal<Me | null>(me),
            session: signal({
              user: { email: 'maria@login.example' },
            } as unknown as Session),
            role: signal<Role | null>(profile.role),
            applyMe: (value: Me) => applied.push(value),
          },
        },
        {
          provide: MeService,
          useValue: {
            get: () => {
              getCalls += 1;
              return of(me);
            },
            update: (_input: UpdateMeInput) => of(me),
          },
        },
      ],
    });

    fixture = TestBed.createComponent(AccountSettingsPage);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  it('renders a null column as an em dash rather than the word null', () => {
    build(profileOf({ middle_name: null, phone_no: null }));

    expect(text()).toContain('—');
    expect(text()).not.toContain('null');
  });

  it('shows the organization alongside the identity', () => {
    build(profileOf());

    expect(text()).toContain('Tono Music School');
    expect(text()).toContain('Maria Cruz');
  });

  it('says nothing about branches for any role', () => {
    // The card is gone, not hidden. Staff saw names here, admins saw an
    // every-branch sentence; neither should survive as stray copy.
    build(profileOf());
    expect(text()).not.toContain('Branches');

    build(profileOf({ role: 'admin', branch_ids: [] }));
    expect(text()).not.toContain('Admins have access to every branch');
  });

  it('caches the write response instead of re-asking for it', () => {
    // `PATCH /me` answers with the same payload `GET /me` would, so a follow-up
    // read would be a second round trip for a body already in hand — and a
    // window where the header and this page disagree about who is signed in.
    const page = build(profileOf());
    const updated = meOf(profileOf({ first_name: 'Ada' }));

    page.onSaved(updated);

    expect(applied).toEqual([updated]);
    expect(getCalls).toBe(0);
  });

  it('closes the modal once the write lands', () => {
    const page = build(profileOf());
    page.editing.set(true);

    page.onSaved(meOf(profileOf({ first_name: 'Ada' })));

    expect(page.editing()).toBe(false);
  });
});
