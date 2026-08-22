import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Branch } from '../../../../branch/branch.types';
import { Profile } from '../../../staff.types';
import { StaffService } from '../../../services/staff.service';
import { ManageBranchesModalComponent } from './manage-branches-modal.component';

/**
 * Replacing a whole assignment set.
 *
 * Two rules carry this dialog. An empty selection is blocked *here*, because
 * the server answers 403 for it and a permission error is the wrong way to
 * report "staff must be assigned somewhere". And the whole set goes up every
 * time, never a diff — which is why an unchanged selection must not be sent at
 * all: it would be a pointless write plus a cache invalidation on someone
 * else's session.
 */
describe('ManageBranchesModalComponent', () => {

  let saveResult: Observable<Profile>;
  let sent: { id: string; branchIds: string[] } | null;
  let calls: number;

  const branches: Branch[] = [
    branch('b1', 'Main Campus'),
    branch('b2', 'North Annex'),
    branch('b3', 'South Wing'),
  ];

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

  function build(row: Profile = profile(), branchesFailed = false) {
    TestBed.configureTestingModule({
      imports: [ManageBranchesModalComponent],
      providers: [
        {
          provide: StaffService,
          useValue: {
            replaceBranches: (id: string, branchIds: string[]) => {
              sent = { id, branchIds };
              calls += 1;
              return saveResult;
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(ManageBranchesModalComponent);
    const component = fixture.componentInstance;
    component.isOpen = true;
    component.profile = row;
    component.branches = branches;
    component.branchesFailed = branchesFailed;
    component.ngOnChanges();
    return component;
  }

  beforeEach(() => {
    sent = null;
    calls = 0;
    saveResult = of(profile({ branch_ids: ['b1', 'b2'] }));
  });

  it('seeds the picker from the person it was opened on', () => {
    const component = build(profile({ branch_ids: ['b2', 'b3'] }));

    expect(component.selection).toEqual(['b2', 'b3']);
  });

  it('reseeds on every open, so one person\'s set never lands on another', () => {
    // The reason `MultiSelectComponent` became a `ControlValueAccessor`: a
    // stale selection here reassigns the wrong person's branches silently.
    const component = build(profile({ branch_ids: ['b1'] }));
    component.form.patchValue({ branch_ids: ['b1', 'b2', 'b3'] });

    component.profile = profile({ id: 'p2', branch_ids: ['b3'] });
    component.ngOnChanges();

    expect(component.selection).toEqual(['b3']);
    expect(component.canSave).toBe(false);
  });

  it('blocks an empty selection before it reaches the server', () => {
    // The server answers 403 for this, which reads as a permission problem
    // rather than the rule it actually is.
    const component = build();
    component.form.patchValue({ branch_ids: [] });

    component.onSubmit();

    expect(calls).toBe(0);
    expect(component.errorForBranches()).toContain('at least one branch');
  });

  it('disables Save while the selection is unchanged', () => {
    const component = build(profile({ branch_ids: ['b1', 'b2'] }));

    expect(component.canSave).toBe(false);

    component.onSubmit();

    expect(calls).toBe(0);
  });

  it('ignores order when deciding whether anything changed', () => {
    // The picker appends in click order; the server returns its own. A straight
    // array comparison would report a change for a set nobody touched.
    const component = build(profile({ branch_ids: ['b1', 'b2'] }));
    component.form.patchValue({ branch_ids: ['b2', 'b1'] });

    expect(component.canSave).toBe(false);
  });

  it('sends the full set, never a diff', () => {
    const component = build(profile({ branch_ids: ['b1'] }));
    component.form.patchValue({ branch_ids: ['b1', 'b2'] });

    component.onSubmit();

    expect(sent).toEqual({ id: 'p1', branchIds: ['b1', 'b2'] });
  });

  it('sends a removal as the smaller full set', () => {
    const component = build(profile({ branch_ids: ['b1', 'b2'] }));
    component.form.patchValue({ branch_ids: ['b2'] });

    component.onSubmit();

    expect(sent!.branchIds).toEqual(['b2']);
  });

  it('cannot save when the branch options failed to load', () => {
    const component = build(profile(), true);
    component.form.patchValue({ branch_ids: ['b2'] });

    expect(component.canSave).toBe(false);
  });

  it('puts a 403 on the field rather than in the banner', () => {
    saveResult = throwError(
      () => new ApiError('Staff must be assigned to at least one branch.', 'FORBIDDEN', 403),
    );
    const component = build();
    component.form.patchValue({ branch_ids: ['b2'] });

    component.onSubmit();

    expect(component.errorForBranches()).toBe(
      'Staff must be assigned to at least one branch.',
    );
    expect(component.errorMessage).toBeNull();
  });

  it('asks the page to reload its options on a 404', () => {
    saveResult = throwError(() => new ApiError('Branch not found', 'NOT_FOUND', 404));
    const component = build();
    component.form.patchValue({ branch_ids: ['b2'] });

    let reloaded = 0;
    component.branchesStale.subscribe(() => (reloaded += 1));

    component.onSubmit();

    expect(reloaded).toBe(1);
    expect(component.errorForBranches()).toBe(
      'One of the selected branches is no longer available.',
    );
  });

  it('maps a 400 on branch_ids onto the field', () => {
    saveResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.branch_ids', message: 'Too many branches', code: 'too_big' },
        ]),
    );
    const component = build();
    component.form.patchValue({ branch_ids: ['b2'] });

    component.onSubmit();

    expect(component.errorForBranches()).toBe('Too many branches');
  });

  it('falls back to a banner when a 400 names nothing it knows', () => {
    saveResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.role', message: 'Unknown key', code: 'unrecognized_keys' },
        ]),
    );
    const component = build();
    component.form.patchValue({ branch_ids: ['b2'] });

    component.onSubmit();

    expect(component.errorMessage).toBe('Validation failed');
  });

  it('does not fire twice while a save is in flight', () => {
    saveResult = new Observable<Profile>(() => {});
    const component = build();
    component.form.patchValue({ branch_ids: ['b2'] });

    component.onSubmit();
    component.onSubmit();

    expect(calls).toBe(1);
  });

  it('clears a previous refusal when the selection changes', () => {
    saveResult = throwError(() => new ApiError('nope', 'FORBIDDEN', 403));
    const component = build();
    component.form.patchValue({ branch_ids: ['b2'] });
    component.onSubmit();

    component.onSelectionChange();

    expect(component.errorForBranches()).toBeUndefined();
  });

  it('emits the updated profile on success', () => {
    const updated = profile({ branch_ids: ['b1', 'b2'] });
    saveResult = of(updated);
    const component = build();
    component.form.patchValue({ branch_ids: ['b1', 'b2'] });

    const emitted: Profile[] = [];
    component.saved.subscribe((row) => emitted.push(row));

    component.onSubmit();

    expect(emitted).toEqual([updated]);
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
