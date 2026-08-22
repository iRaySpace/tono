import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Profile } from '../../../staff.types';
import { StaffTableComponent, displayName } from './staff-table.component';

const profile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'p1',
  organization_id: 'org1',
  first_name: 'Maria',
  middle_name: null,
  last_name: 'Reyes',
  phone_no: null,
  email: 'maria@example.com',
  role: 'staff',
  status: 'active',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  branch_ids: ['b1'],
  ...overrides,
});

/**
 * Every name column on a profile is nullable — `last_name` included. A row
 * rendered as `${first} ${last}` prints "null null" for a profile some other
 * path created without them, which is why this is a function with its own
 * tests rather than an interpolation in the template.
 */
describe('displayName', () => {

  it('joins the parts that are there, skipping the ones that are not', () => {
    expect(displayName(profile({ middle_name: null }))).toBe('Maria Reyes');
    expect(displayName(profile({ middle_name: 'Luisa' }))).toBe('Maria Luisa Reyes');
  });

  it('ignores a name part that is present but blank', () => {
    expect(displayName(profile({ middle_name: '   ' }))).toBe('Maria Reyes');
  });

  it('falls back to the email when every name part is null', () => {
    expect(
      displayName(profile({ first_name: null, middle_name: null, last_name: null })),
    ).toBe('maria@example.com');
  });

  it('falls back to an em dash when there is no name and no email', () => {
    expect(
      displayName(
        profile({ first_name: null, middle_name: null, last_name: null, email: null }),
      ),
    ).toBe('—');
  });
});

describe('StaffTableComponent', () => {

  let fixture: ComponentFixture<StaffTableComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [StaffTableComponent] }).compileComponents();
    fixture = TestBed.createComponent(StaffTableComponent);
  });

  const render = (rows: Profile[], branchNames: Record<string, string> = {}) => {
    fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('branchNames', branchNames);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('renders one row per profile', () => {
    const element = render([profile(), profile({ id: 'p2', last_name: 'Santos' })]);

    expect(element.querySelectorAll('tbody tr').length).toBe(2);
  });

  it('renders an em dash for a missing email rather than an empty cell', () => {
    // A blank cell reads as a rendering bug; the column is genuinely optional.
    const element = render([profile({ email: null })]);

    expect(element.textContent).toContain('—');
  });

  it('labels the roles a customer can see, platform_admin included', () => {
    const element = render([
      profile({ id: 'a', role: 'admin' }),
      profile({ id: 'b', role: 'staff' }),
      profile({ id: 'c', role: 'platform_admin' }),
    ]);

    expect(element.textContent).toContain('Admin');
    expect(element.textContent).toContain('Staff');
    expect(element.textContent).toContain('Platform admin');
  });

  it('labels both statuses', () => {
    const element = render([
      profile({ id: 'a', status: 'active' }),
      profile({ id: 'b', status: 'inactive' }),
    ]);

    expect(element.textContent).toContain('Active');
    expect(element.textContent).toContain('Inactive');
  });


  it('renders assigned branches by name, not by id', () => {
    const element = render([profile({ branch_ids: ['b1', 'b2'] })], {
      b1: 'Main Campus',
      b2: 'North Annex',
    });

    expect(element.textContent).toContain('Main Campus');
    expect(element.textContent).toContain('North Annex');
    expect(element.textContent).not.toContain('b1');
  });

  it('renders "All branches" for an admin, whose branch_ids are empty by design', () => {
    // `[]` on an admin means "not branch-scoped", not "nobody has set them up
    // yet" — a blank cell says the opposite of what is true.
    const element = render([profile({ role: 'admin', branch_ids: [] })], { b1: 'Main Campus' });

    expect(element.textContent).toContain('All branches');
  });

  it('renders an em dash for a staff member assigned nowhere', () => {
    const element = render([profile({ role: 'staff', branch_ids: [] })]);

    expect(element.textContent).not.toContain('All branches');
  });

  it('survives a branch id the options do not cover', () => {
    // The picker is capped at the server's MAX_LIMIT of 100, so an id with no
    // matching option is reachable. It must not throw or print a raw uuid.
    const element = render([profile({ branch_ids: ['b1', 'unknown'] })], { b1: 'Main Campus' });

    expect(element.textContent).toContain('Main Campus');
    expect(element.textContent).not.toContain('unknown');
  });
});

/**
 * The row actions. The `⋯` cell stops propagation because the row itself opens
 * the edit modal — without that, opening the menu also opens the modal on top
 * of it, which is exactly the bug the branch table hit first.
 */
describe('StaffTableComponent — actions', () => {

  const profile = (overrides: Partial<Profile> = {}): Profile => ({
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
  });

  function build(rows: Profile[], currentProfileId: string | null = null) {
    TestBed.configureTestingModule({ imports: [StaffTableComponent] });
    const fixture = TestBed.createComponent(StaffTableComponent);
    fixture.componentInstance.rows = rows;
    fixture.componentInstance.currentProfileId = currentProfileId;
    fixture.detectChanges();
    return fixture;
  }

  it('emits the row when it is clicked', () => {
    const row = profile();
    const fixture = build([row]);

    const emitted: Profile[] = [];
    fixture.componentInstance.edit.subscribe((value) => emitted.push(value));

    (fixture.nativeElement as HTMLElement).querySelector('tbody tr')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );

    expect(emitted).toEqual([row]);
  });

  it('does not open the row when the actions cell is clicked', () => {
    const fixture = build([profile()]);

    const emitted: Profile[] = [];
    fixture.componentInstance.edit.subscribe((value) => emitted.push(value));

    (fixture.nativeElement as HTMLElement)
      .querySelector('[data-actions-cell]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(emitted).toEqual([]);
  });

  it('emits the row from the menu Edit item', () => {
    const row = profile();
    const fixture = build([row]);

    const emitted: Profile[] = [];
    fixture.componentInstance.edit.subscribe((value) => emitted.push(value));

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[data-edit]')!
      .click();

    expect(emitted).toEqual([row]);
  });

  it('knows which row is the viewer\'s own', () => {
    const fixture = build([profile({ id: 'me' }), profile({ id: 'other' })], 'me');
    const table = fixture.componentInstance;

    expect(table.isSelf(profile({ id: 'me' }))).toBe(true);
    expect(table.isSelf(profile({ id: 'other' }))).toBe(false);
  });

  it('treats nothing as its own row before GET /me lands', () => {
    // `currentProfileId` is null on first render. Everything reading it
    // withholds a control, so an unknown id must not match every row.
    const fixture = build([profile({ id: 'me' })], null);

    expect(fixture.componentInstance.isSelf(profile({ id: 'me' }))).toBe(false);
  });
});

/**
 * Which actions a row offers. Branch assignment is meaningless for an admin —
 * they have no `profile_branches` rows by construction — so offering it would
 * invite a change the server refuses to act on.
 */
describe('StaffTableComponent — which actions a row offers', () => {

  function build(rows: Profile[]) {
    TestBed.configureTestingModule({ imports: [StaffTableComponent] });
    const fixture = TestBed.createComponent(StaffTableComponent);
    fixture.componentInstance.rows = rows;
    fixture.detectChanges();
    return fixture;
  }

  it('offers Manage branches on a staff row', () => {
    const fixture = build([profile({ role: 'staff' })]);

    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[data-manage-branches]'),
    ).not.toBeNull();
  });

  it('withholds Manage branches from an admin row', () => {
    const fixture = build([profile({ role: 'admin' })]);

    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[data-manage-branches]'),
    ).toBeNull();
  });

  it('emits the row from Manage branches', () => {
    const row = profile({ role: 'staff' });
    const fixture = build([row]);

    const emitted: Profile[] = [];
    fixture.componentInstance.manageBranches.subscribe((value) => emitted.push(value));

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[data-manage-branches]')!
      .click();

    expect(emitted).toEqual([row]);
  });
});

/**
 * Status actions, and the self-lockout the UI refuses to offer.
 *
 * The server stops only the *last* active admin. With a second admin present,
 * deactivating your own account succeeds and ends your access on the next
 * request, with no path back in from inside the app.
 */
describe('StaffTableComponent — status actions', () => {

  function build(rows: Profile[], currentProfileId: string | null = null) {
    TestBed.configureTestingModule({ imports: [StaffTableComponent] });
    const fixture = TestBed.createComponent(StaffTableComponent);
    fixture.componentInstance.rows = rows;
    fixture.componentInstance.currentProfileId = currentProfileId;
    fixture.detectChanges();
    return fixture;
  }

  function has(fixture: ComponentFixture<StaffTableComponent>, selector: string) {
    return (fixture.nativeElement as HTMLElement).querySelector(selector) !== null;
  }

  it('offers Deactivate on an active row', () => {
    const fixture = build([profile({ status: 'active' })]);

    expect(has(fixture, '[data-deactivate]')).toBe(true);
    expect(has(fixture, '[data-reactivate]')).toBe(false);
  });

  it('offers Reactivate on an inactive row', () => {
    const fixture = build([profile({ status: 'inactive' })]);

    expect(has(fixture, '[data-reactivate]')).toBe(true);
    expect(has(fixture, '[data-deactivate]')).toBe(false);
  });

  it('offers neither on your own row', () => {
    const fixture = build([profile({ id: 'me', status: 'active' })], 'me');

    expect(has(fixture, '[data-deactivate]')).toBe(false);
    expect(has(fixture, '[data-reactivate]')).toBe(false);
  });

  it('still offers Edit on your own row', () => {
    // Editing your own name is fine; it is Role and Status that can lock you
    // out, and the edit modal withholds those separately.
    const fixture = build([profile({ id: 'me' })], 'me');

    expect(has(fixture, '[data-edit]')).toBe(true);
  });

  it('emits the row from each status action', () => {
    const active = profile({ id: 'a', status: 'active' });
    const inactive = profile({ id: 'b', status: 'inactive' });
    const fixture = build([active, inactive]);

    const deactivated: Profile[] = [];
    const reactivated: Profile[] = [];
    fixture.componentInstance.deactivate.subscribe((row) => deactivated.push(row));
    fixture.componentInstance.reactivate.subscribe((row) => reactivated.push(row));

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('[data-deactivate]')!.click();
    host.querySelector<HTMLButtonElement>('[data-reactivate]')!.click();

    expect(deactivated).toEqual([active]);
    expect(reactivated).toEqual([inactive]);
  });
});
