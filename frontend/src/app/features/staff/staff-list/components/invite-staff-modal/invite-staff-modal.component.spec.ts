import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Branch } from '../../../../branch/branch.types';
import { InviteStaffInput, Profile } from '../../../staff.types';
import { StaffService } from '../../../services/staff.service';
import { InviteStaffModalComponent } from './invite-staff-modal.component';

/**
 * What this form puts on the wire, and what it does with the answers.
 *
 * `inviteProfileSchema` is `.strict()`, so anything extra is a 400 rather than
 * a dropped field — and the submit sends a real email, which makes "exactly
 * what gets sent, exactly once" the thing worth pinning. Three rules matter
 * most: a blank optional field is omitted rather than sent as `""`, an admin's
 * `branch_ids` is `[]` rather than whatever was picked before the role changed,
 * and a staff invite with no branches never leaves the browser.
 */
describe('InviteStaffModalComponent', () => {

  let inviteResult: Observable<Profile>;
  let sent: InviteStaffInput | null;
  let calls: number;

  const branches: Branch[] = [
    branch('b1', 'Main Campus'),
    branch('b2', 'North Annex'),
  ];

  const invited: Profile = {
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
  };

  function build(options: { branchesFailed?: boolean } = {}) {
    TestBed.configureTestingModule({
      imports: [InviteStaffModalComponent],
      providers: [
        {
          provide: StaffService,
          useValue: {
            invite: (input: InviteStaffInput) => {
              sent = input;
              calls += 1;
              return inviteResult;
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(InviteStaffModalComponent);
    const component = fixture.componentInstance;
    component.isOpen = true;
    component.branches = branches;
    component.branchesFailed = options.branchesFailed ?? false;
    component.ngOnChanges();
    return component;
  }

  /** The three required fields plus a branch, which is a valid staff invite. */
  function fillValidStaff(component: InviteStaffModalComponent) {
    component.form.patchValue({
      first_name: 'Maria',
      last_name: 'Cruz',
      email: 'maria@school.example',
      branch_ids: ['b1'],
    });
  }

  beforeEach(() => {
    sent = null;
    calls = 0;
    inviteResult = of(invited);
  });

  it('will not submit while a required field is missing', () => {
    const component = build();
    component.form.patchValue({ first_name: 'Maria', branch_ids: ['b1'] });

    component.onSubmit();

    expect(sent).toBeNull();
  });

  it('sends nothing for a staff invite with no branches', () => {
    // The schema's `.refine()` *and* the service both refuse this. Catching it
    // here means neither of those two statuses is ever seen in normal use.
    const component = build();
    component.form.patchValue({
      first_name: 'Maria',
      last_name: 'Cruz',
      email: 'maria@school.example',
    });

    component.onSubmit();

    expect(sent).toBeNull();
    expect(component.errorFor('branch_ids')).toContain('at least one branch');
  });

  it('omits blank optional fields instead of sending empty strings', () => {
    const component = build();
    fillValidStaff(component);

    component.onSubmit();

    expect(sent).toEqual({
      first_name: 'Maria',
      last_name: 'Cruz',
      email: 'maria@school.example',
      role: 'staff',
      branch_ids: ['b1'],
    });
    expect('middle_name' in sent!).toBe(false);
    expect('phone_no' in sent!).toBe(false);
  });

  it('sends a locally formatted phone number untouched', () => {
    // The server normalizes to E.164; a second normalizer here would be a
    // second answer to the same question.
    const component = build();
    fillValidStaff(component);
    component.form.patchValue({ phone_no: '0917 123 4567' });

    component.onSubmit();

    expect(sent!.phone_no).toBe('0917 123 4567');
  });

  it('trims what it sends', () => {
    const component = build();
    fillValidStaff(component);
    component.form.patchValue({ first_name: '  Maria  ' });

    component.onSubmit();

    expect(sent!.first_name).toBe('Maria');
  });

  it('clears the branch selection when the role becomes admin, and sends []', () => {
    // A disabled control keeps its value, so "disable the picker" alone would
    // still post branches for an admin — which is a 400.
    const component = build();
    fillValidStaff(component);

    component.onRoleChange('admin');
    component.onSubmit();

    expect(component.form.getRawValue().branch_ids).toEqual([]);
    expect(sent!.branch_ids).toEqual([]);
    expect(sent!.role).toBe('admin');
  });

  it('lets an admin invite through with no branches at all', () => {
    const component = build();
    component.form.patchValue({
      first_name: 'Ana',
      last_name: 'Reyes',
      email: 'ana@school.example',
    });

    component.onRoleChange('admin');
    component.onSubmit();

    expect(calls).toBe(1);
  });

  it('blocks a staff invite when the branch options failed to load', () => {
    // An invite that cannot name a branch cannot succeed, so there is nothing
    // worth posting.
    const component = build({ branchesFailed: true });
    fillValidStaff(component);

    expect(component.canSubmit).toBe(false);

    component.onSubmit();

    expect(calls).toBe(0);
  });

  it('still allows an admin invite when the branch options failed', () => {
    const component = build({ branchesFailed: true });
    component.form.patchValue({
      first_name: 'Ana',
      last_name: 'Reyes',
      email: 'ana@school.example',
    });
    component.onRoleChange('admin');

    expect(component.canSubmit).toBe(true);
  });

  it('disables submit while a request is in flight', () => {
    // Never a double POST: a second press is a second email, not a retry.
    const component = build();
    fillValidStaff(component);
    inviteResult = new Observable<Profile>(() => {});

    component.onSubmit();

    expect(component.canSubmit).toBe(false);
    component.onSubmit();
    expect(calls).toBe(1);
  });

  it('puts a 409 on the email field using the server\'s own words', () => {
    // Two causes with the same status — already here, or in another
    // organization — and only the server's text tells them apart.
    inviteResult = throwError(
      () => new ApiError('That email already belongs to someone at your school.', 'CONFLICT', 409),
    );
    const component = build();
    fillValidStaff(component);

    component.onSubmit();

    expect(component.errorFor('email')).toBe(
      'That email already belongs to someone at your school.',
    );
    expect(component.errorMessage).toBeNull();
  });

  it('renders the other 409 verbatim too', () => {
    inviteResult = throwError(
      () => new ApiError('That email belongs to an account in another organization.', 'CONFLICT', 409),
    );
    const component = build();
    fillValidStaff(component);

    component.onSubmit();

    expect(component.errorFor('email')).toBe(
      'That email belongs to an account in another organization.',
    );
  });

  it('treats a 403 as the branch problem it is, not a banner', () => {
    // Same cause as the 400 below — the service catches the rule the schema
    // already refused — so it belongs on the same control.
    inviteResult = throwError(
      () => new ApiError('Staff must be assigned to at least one branch.', 'FORBIDDEN', 403),
    );
    const component = build();
    fillValidStaff(component);

    component.onSubmit();

    expect(component.errorFor('branch_ids')).toBe(
      'Staff must be assigned to at least one branch.',
    );
    expect(component.errorMessage).toBeNull();
  });

  it('maps a 400 onto the control named by the last path segment', () => {
    inviteResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.branch_ids', message: 'Staff need a branch', code: 'custom' },
        ]),
    );
    const component = build();
    fillValidStaff(component);

    component.onSubmit();

    expect(component.errorFor('branch_ids')).toBe('Staff need a branch');
    expect(component.errorMessage).toBeNull();
  });

  it('falls back to a banner when a 400 names nothing it knows', () => {
    inviteResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.organization_id', message: 'Unknown key', code: 'unrecognized_keys' },
        ]),
    );
    const component = build();
    fillValidStaff(component);

    component.onSubmit();

    expect(component.errorMessage).toBe('Validation failed');
  });

  it('asks the page to reload its branch options on a 404', () => {
    inviteResult = throwError(() => new ApiError('Branch not found', 'NOT_FOUND', 404));
    const component = build();
    fillValidStaff(component);

    let reloaded = 0;
    component.branchesStale.subscribe(() => (reloaded += 1));

    component.onSubmit();

    expect(reloaded).toBe(1);
    expect(component.errorFor('branch_ids')).toBe(
      'One of the selected branches is no longer available.',
    );
  });

  it('puts INVITE_FAILED in the banner and keeps the form filled', () => {
    // A 502 means Supabase would not send. Nothing the person typed is wrong,
    // so the values stay and the retry costs no re-typing.
    inviteResult = throwError(
      () => new ApiError('We could not send the invite email.', 'INVITE_FAILED', 502),
    );
    const component = build();
    fillValidStaff(component);

    component.onSubmit();

    expect(component.errorMessage).toBe('We could not send the invite email.');
    expect(component.retryable).toBe(true);
    expect(component.errorFor('email')).toBeUndefined();
    expect(component.form.controls.email.value).toBe('maria@school.example');
  });

  it('does not offer a retry on a rate limit', () => {
    inviteResult = throwError(() => new ApiError('slow down', 'RATE_LIMITED', 429));
    const component = build();
    fillValidStaff(component);

    component.onSubmit();

    expect(component.errorMessage).toContain('Too many attempts');
  });

  it('emits the created profile on success', () => {
    const component = build();
    fillValidStaff(component);

    const emitted: Profile[] = [];
    component.invited.subscribe((profile) => emitted.push(profile));

    component.onSubmit();

    expect(emitted).toEqual([invited]);
  });

  it('does not leak the previous attempt when reopened', () => {
    // The reason `MultiSelectComponent` became a `ControlValueAccessor`: a
    // selection surviving a reopen is a wrong answer written silently.
    inviteResult = throwError(() => new ApiError('already here', 'CONFLICT', 409));
    const component = build();
    fillValidStaff(component);
    component.onSubmit();

    component.ngOnChanges();

    expect(component.form.getRawValue()).toEqual({
      first_name: '',
      middle_name: '',
      last_name: '',
      email: '',
      phone_no: '',
      role: 'staff',
      branch_ids: [],
    });
    expect(component.errorFor('email')).toBeUndefined();
    expect(component.errorMessage).toBeNull();
  });

  it('re-enables the branch picker when reopened after an admin invite', () => {
    // `onRoleChange` disables the control; a reopen that forgot to enable it
    // would leave the next staff invite unable to name a branch at all.
    const component = build();
    component.onRoleChange('admin');
    expect(component.form.controls.branch_ids.disabled).toBe(true);

    component.ngOnChanges();

    expect(component.form.controls.branch_ids.disabled).toBe(false);
  });

  it('rejects an email longer than the server allows', () => {
    const component = build();
    fillValidStaff(component);
    component.form.patchValue({ email: `${'x'.repeat(320)}@school.example` });

    component.onSubmit();

    expect(sent).toBeNull();
  });

  it('rejects a name longer than the server allows', () => {
    const component = build();
    fillValidStaff(component);
    component.form.patchValue({ first_name: 'x'.repeat(81) });

    component.onSubmit();

    expect(sent).toBeNull();
  });

  it('rejects more branches than the server accepts', () => {
    const component = build();
    fillValidStaff(component);
    component.form.patchValue({
      branch_ids: Array.from({ length: 51 }, (_, index) => `b${index}`),
    });

    component.onSubmit();

    expect(sent).toBeNull();
    expect(component.errorFor('branch_ids')).toContain('50 branches or fewer');
  });
});

function branch(id: string, branch_name: string): Branch {
  return {
    id,
    organization_id: 'org1',
    branch_name,
    phone_no: null,
    email: null,
    line_1: '12 Wilson Street',
    line_2: null,
    city_town: 'San Juan',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}
