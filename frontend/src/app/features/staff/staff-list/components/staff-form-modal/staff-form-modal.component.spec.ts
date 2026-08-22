import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Profile, UpdateStaffInput } from '../../../staff.types';
import { StaffService } from '../../../services/staff.service';
import { StaffFormModalComponent } from './staff-form-modal.component';

/**
 * The diff this form sends, and the two things it refuses to send at all.
 *
 * `updateProfileSchema` is `.partial().strict()` plus "at least one key", so an
 * unchanged form has no legal request to make — which is why Save is disabled
 * rather than firing a 400. `branch_ids` is refused for the same reason from
 * the other direction: it has its own endpoint, and `.strict()` makes sending
 * it here a 400.
 *
 * The self-protection rule is the one place this UI is deliberately stricter
 * than the API: the server stops only the *last* admin, so demoting yourself
 * while a second admin exists succeeds and locks you out.
 */
describe('StaffFormModalComponent', () => {

  let updateResult: Observable<Profile>;
  let sent: { id: string; body: UpdateStaffInput } | null;
  let calls: number;

  const profile = (overrides: Partial<Profile> = {}): Profile => ({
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
  });

  function build(row: Profile = profile(), isSelf = false) {
    TestBed.configureTestingModule({
      imports: [StaffFormModalComponent],
      providers: [
        {
          provide: StaffService,
          useValue: {
            update: (id: string, body: UpdateStaffInput) => {
              sent = { id, body };
              calls += 1;
              return updateResult;
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(StaffFormModalComponent);
    const component = fixture.componentInstance;
    component.isOpen = true;
    component.profile = row;
    component.isSelf = isSelf;
    component.ngOnChanges();
    return component;
  }

  beforeEach(() => {
    sent = null;
    calls = 0;
    updateResult = of(profile());
  });

  it('disables Save and sends nothing while the form is unchanged', () => {
    // An empty PATCH is a 400, and a press that just closes the modal looks
    // exactly like a save that happened.
    const component = build();

    expect(component.canSave).toBe(false);

    component.onSubmit();

    expect(calls).toBe(0);
  });

  it('sends only the keys that changed', () => {
    const component = build();
    component.form.patchValue({ first_name: 'Marie' });

    component.onSubmit();

    expect(sent!.id).toBe('p1');
    expect(sent!.body).toEqual({ first_name: 'Marie' });
  });

  it('sends an explicit null when an optional field is cleared', () => {
    // Absence means "leave it alone"; `null` means "clear this column". They
    // are different intentions and the server reads them differently.
    const component = build();
    component.form.patchValue({ phone_no: '', middle_name: '' });

    component.onSubmit();

    expect(sent!.body).toEqual({ middle_name: null, phone_no: null });
  });

  it('never puts branch_ids in the body', () => {
    // `.strict()` makes it a 400, and assignments have their own endpoint so
    // that one dialog cannot half-succeed.
    const component = build();
    component.form.patchValue({ first_name: 'Marie' });

    component.onSubmit();

    expect('branch_ids' in sent!.body).toBe(false);
  });

  it('sends a role change', () => {
    const component = build();
    component.onRoleChange('admin');

    component.onSubmit();

    expect(sent!.body).toEqual({ role: 'admin' });
  });

  it('sends a status change, which is also how someone is reactivated', () => {
    const component = build(profile({ status: 'inactive' }));
    component.onStatusChange('active');

    component.onSubmit();

    expect(sent!.body).toEqual({ status: 'active' });
  });

  it('trims what it sends', () => {
    const component = build();
    component.form.patchValue({ first_name: '  Marie  ' });

    component.onSubmit();

    expect(sent!.body.first_name).toBe('Marie');
  });

  it('treats a re-typed identical value as no change at all', () => {
    const component = build();
    component.form.patchValue({ first_name: 'Maria' });

    expect(component.canSave).toBe(false);
  });

  it('offers neither Role nor Status on your own row', () => {
    // The server stops only the *last* admin. With a second admin present,
    // demoting yourself succeeds and locks you out with no way back in.
    const component = build(profile(), true);

    expect(component.canChangeAuthority).toBe(false);
  });

  it('cannot send a role or status change for your own row', () => {
    const component = build(profile(), true);
    component.form.patchValue({ first_name: 'Marie' });
    // Even if something reached the control directly, the diff ignores it.
    component.form.controls.role.setValue('admin');

    component.onSubmit();

    expect(sent!.body).toEqual({ first_name: 'Marie' });
  });

  it('does not offer role or status on a platform admin', () => {
    // The roster can show one; neither invite nor update may assign the role,
    // so the select has no option for it.
    const component = build(profile({ role: 'platform_admin' }));

    expect(component.canChangeAuthority).toBe(false);
  });

  it('refuses to clear a name that is already there', () => {
    // The schema is `.partial()`, so omitting a name is fine — but a name that
    // *is* sent must be 1–80 characters. Clearing one is not a thing the API
    // can do.
    const component = build();
    component.form.patchValue({ first_name: '' });

    component.onSubmit();

    expect(calls).toBe(0);
    expect(component.errorFor('first_name')).toContain('cannot be cleared');
  });

  it('lets a row whose name was always null be edited anyway', () => {
    // Every name column is nullable, so a hard `required` would block editing
    // this person's phone number until someone invented a surname for them.
    const component = build(profile({ last_name: null }));
    component.form.patchValue({ phone_no: '0917 123 4567' });

    component.onSubmit();

    expect(sent!.body).toEqual({ phone_no: '0917 123 4567' });
  });

  it('renders the last-admin 409 verbatim', () => {
    // The server's message names the remedy; nothing composed here says it
    // better.
    updateResult = throwError(
      () =>
        new ApiError('Promote someone else before changing this account.', 'CONFLICT', 409),
    );
    const component = build();
    component.onRoleChange('staff');
    component.form.patchValue({ first_name: 'Marie' });

    component.onSubmit();

    expect(component.errorMessage).toBe(
      'Promote someone else before changing this account.',
    );
    expect(component.retryable).toBe(false);
  });

  it('reports a 404 as gone and asks the page to refetch', () => {
    updateResult = throwError(() => new ApiError('Not found', 'NOT_FOUND', 404));
    const component = build();
    component.form.patchValue({ first_name: 'Marie' });

    let gone = 0;
    component.gone.subscribe(() => (gone += 1));

    component.onSubmit();

    expect(gone).toBe(1);
    expect(component.errorMessage).toBe('That account is no longer available.');
  });

  it('maps a 400 onto the control named by the last path segment', () => {
    updateResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.email', message: 'Already taken', code: 'custom' },
        ]),
    );
    const component = build();
    component.form.patchValue({ first_name: 'Marie' });

    component.onSubmit();

    expect(component.errorFor('email')).toBe('Already taken');
  });

  it('offers a retry on a transient failure', () => {
    updateResult = throwError(() => new ApiError('server broke', 'UNKNOWN', 500));
    const component = build();
    component.form.patchValue({ first_name: 'Marie' });

    component.onSubmit();

    expect(component.retryable).toBe(true);
    expect(component.errorMessage).toBe('server broke');
  });

  it('does not leak the previous person when reopened on another row', () => {
    const component = build();
    component.form.patchValue({ first_name: 'Marie' });

    component.profile = profile({
      id: 'p2',
      first_name: 'Ana',
      middle_name: null,
      last_name: 'Reyes',
      phone_no: null,
      email: 'ana@school.example',
    });
    component.ngOnChanges();

    expect(component.form.getRawValue()).toEqual({
      first_name: 'Ana',
      middle_name: '',
      last_name: 'Reyes',
      email: 'ana@school.example',
      phone_no: '',
      role: 'staff',
      status: 'active',
    });
    expect(component.canSave).toBe(false);
  });

  it('re-enables role and status when reopened on someone else after your own row', () => {
    const component = build(profile(), true);
    expect(component.form.controls.role.disabled).toBe(true);

    component.isSelf = false;
    component.profile = profile({ id: 'p2' });
    component.ngOnChanges();

    expect(component.form.controls.role.disabled).toBe(false);
    expect(component.canChangeAuthority).toBe(true);
  });

  it('emits the updated profile on success', () => {
    const updated = profile({ first_name: 'Marie' });
    updateResult = of(updated);
    const component = build();
    component.form.patchValue({ first_name: 'Marie' });

    const emitted: Profile[] = [];
    component.saved.subscribe((row) => emitted.push(row));

    component.onSubmit();

    expect(emitted).toEqual([updated]);
  });

  it('rejects a name longer than the server allows', () => {
    const component = build();
    component.form.patchValue({ first_name: 'x'.repeat(81) });

    component.onSubmit();

    expect(calls).toBe(0);
  });
});
