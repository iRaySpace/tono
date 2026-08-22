import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Branch, CreateBranchInput, UpdateBranchInput } from '../../../branch.types';
import { BranchService } from '../../../services/branch.service';
import { BranchFormModalComponent } from './branch-form-modal.component';

/**
 * The body this form puts on the wire, and what it does with the answers.
 *
 * `createBranchSchema` is `.strict()`, so anything extra is a 400 rather than a
 * dropped field — which makes "what exactly gets sent" the thing worth pinning.
 * Two rules matter most: a blank optional field is *omitted* rather than sent as
 * `""`, and the phone number goes up exactly as typed because the server owns
 * normalization.
 */
describe('BranchFormModalComponent — create', () => {

  let createResult: Observable<Branch>;
  let sent: CreateBranchInput | null;

  const created: Branch = {
    id: 'b1',
    organization_id: 'org1',
    branch_name: 'Main Campus',
    phone_no: '+639171234567',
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

  function build() {
    TestBed.configureTestingModule({
      imports: [BranchFormModalComponent],
      providers: [
        {
          provide: BranchService,
          useValue: {
            create: (input: CreateBranchInput) => {
              sent = input;
              return createResult;
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(BranchFormModalComponent);
    const component = fixture.componentInstance;
    component.isOpen = true;
    component.ngOnChanges();
    return component;
  }

  /** The four required fields, filled in. */
  function fillRequired(component: BranchFormModalComponent) {
    component.form.patchValue({
      branch_name: 'Main Campus',
      line_1: '12 Wilson Street',
      city_town: 'San Juan',
      province: 'Metro Manila',
    });
  }

  beforeEach(() => {
    sent = null;
    createResult = of(created);
  });

  it('will not submit while a required field is missing', () => {
    const component = build();
    component.form.patchValue({ branch_name: 'Main Campus' });

    component.onSubmit();

    expect(sent).toBeNull();
  });

  it('blocks a name longer than the server allows', () => {
    // 120 is the Zod limit. Catching it here means a 400 signals real drift.
    const component = build();
    fillRequired(component);
    component.form.patchValue({ branch_name: 'x'.repeat(121) });

    component.onSubmit();

    expect(sent).toBeNull();
  });

  it('omits blank optional fields instead of sending empty strings', () => {
    const component = build();
    fillRequired(component);

    component.onSubmit();

    expect(sent).toEqual({
      branch_name: 'Main Campus',
      line_1: '12 Wilson Street',
      city_town: 'San Juan',
      province: 'Metro Manila',
    });
    // Explicit: absence, not `""`. `optionalText` would store `""` as null, but
    // `.strict()` is happier with a key that simply is not there.
    expect('phone_no' in sent!).toBe(false);
    expect('email' in sent!).toBe(false);
  });

  it('never sends country or organization_id', () => {
    // `country` is filled server-side from the org default, which this app
    // cannot read; `organization_id` comes off the bearer token.
    const component = build();
    fillRequired(component);

    component.onSubmit();

    expect('country' in sent!).toBe(false);
    expect('organization_id' in sent!).toBe(false);
  });

  it('sends a locally formatted phone number untouched', () => {
    // The server normalizes to E.164. A second normalizer here would be a
    // second answer to the same question.
    const component = build();
    fillRequired(component);
    component.form.patchValue({ phone_no: '0917 123 4567' });

    component.onSubmit();

    expect(sent!.phone_no).toBe('0917 123 4567');
  });

  it('trims what it sends', () => {
    const component = build();
    fillRequired(component);
    component.form.patchValue({ branch_name: '  Main Campus  ' });

    component.onSubmit();

    expect(sent!.branch_name).toBe('Main Campus');
  });

  it('puts a duplicate-name 409 on the field, not in the banner', () => {
    createResult = throwError(() => new ApiError('already exists', 'CONFLICT', 409));
    const component = build();
    fillRequired(component);

    component.onSubmit();

    expect(component.errorFor('branch_name')).toContain('already exists');
    expect(component.errorMessage).toBeNull();
  });

  it('maps a 400 onto the control named by the last path segment', () => {
    createResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.city_town', message: 'Too long', code: 'too_big' },
        ]),
    );
    const component = build();
    fillRequired(component);

    component.onSubmit();

    expect(component.errorFor('city_town')).toBe('Too long');
  });

  it('falls back to a banner when a 400 names nothing it knows', () => {
    createResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.country', message: 'Unknown key', code: 'unrecognized_keys' },
        ]),
    );
    const component = build();
    fillRequired(component);

    component.onSubmit();

    expect(component.errorMessage).toBe('Validation failed');
  });

  it('offers a retry on a transient failure', () => {
    createResult = throwError(() => new ApiError('server broke', 'UNKNOWN', 500));
    const component = build();
    fillRequired(component);

    component.onSubmit();

    expect(component.retryable).toBe(true);
    expect(component.errorMessage).toBe('server broke');
  });

  it('does not offer a retry on a rejection', () => {
    // A 403 is the backend refusing this role. Trying again changes nothing —
    // and it should be unreachable anyway, since the button is admin-only.
    createResult = throwError(() => new ApiError('nope', 'FORBIDDEN', 403));
    const component = build();
    fillRequired(component);

    component.onSubmit();

    expect(component.retryable).toBe(false);
  });

  it('clears a server error on the field as soon as it is edited', () => {
    createResult = throwError(() => new ApiError('already exists', 'CONFLICT', 409));
    const component = build();
    fillRequired(component);
    component.onSubmit();
    expect(component.errorFor('branch_name')).toBeTruthy();

    component.clearServerError('branch_name');

    expect(component.errorFor('branch_name')).toBeFalsy();
  });

  it('emits the created branch and stops submitting', () => {
    const component = build();
    const emitted = spyOn(component.saved, 'emit');
    fillRequired(component);

    component.onSubmit();

    expect(emitted).toHaveBeenCalledWith(created);
    expect(component.submitting).toBe(false);
  });
});

/**
 * Editing sends a **diff**, and that is the whole design.
 *
 * `updateBranchSchema` is `create.partial().strict()` plus "at least one key",
 * so an empty body is a 400 rather than a no-op — and the service reads an
 * absent key as "leave it alone" but an explicit `null` as "clear this column".
 * Sending the whole form every time would work by accident and break the moment
 * two people edit different fields of the same branch.
 */
describe('BranchFormModalComponent — edit', () => {

  let updateResult: Observable<Branch>;
  let sent: UpdateBranchInput | null;
  let sentId: string | null;

  const existing: Branch = {
    id: 'b1',
    organization_id: 'org1',
    branch_name: 'Main Campus',
    phone_no: '+639171234567',
    email: 'main@school.example',
    line_1: '12 Wilson Street',
    line_2: 'Unit 4B',
    city_town: 'San Juan',
    province: 'Metro Manila',
    zip_code: '1500',
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  function build() {
    TestBed.configureTestingModule({
      imports: [BranchFormModalComponent],
      providers: [
        {
          provide: BranchService,
          useValue: {
            update: (id: string, input: UpdateBranchInput) => {
              sentId = id;
              sent = input;
              return updateResult;
            },
          },
        },
      ],
    });

    const component = TestBed.createComponent(BranchFormModalComponent).componentInstance;
    component.isOpen = true;
    component.branch = existing;
    component.ngOnChanges();
    return component;
  }

  beforeEach(() => {
    sent = null;
    sentId = null;
    updateResult = of(existing);
  });

  it('opens populated from the row', () => {
    const component = build();

    expect(component.form.getRawValue().branch_name).toBe('Main Campus');
    expect(component.form.getRawValue().zip_code).toBe('1500');
    expect(component.isEdit).toBe(true);
  });

  it('sends only the field that changed', () => {
    const component = build();
    component.form.patchValue({ branch_name: 'Main Campus Annex' });

    component.onSubmit();

    expect(sentId).toBe('b1');
    expect(sent).toEqual({ branch_name: 'Main Campus Annex' });
  });

  it('makes no request when nothing changed', () => {
    // An empty PATCH body is a 400 on the server, not a no-op.
    const component = build();

    component.onSubmit();

    expect(sent).toBeNull();
  });

  it('disables Save until something actually changes', () => {
    // The button is the affordance for "nothing to save"; letting it be pressed
    // and closing the modal would look like a save that never happened.
    const component = build();
    expect(component.canSave).toBe(false);

    component.form.patchValue({ province: 'Rizal' });

    expect(component.canSave).toBe(true);
  });

  it('keeps Save available on a new branch', () => {
    // Creating always has something to send, even before anything is typed —
    // the required-field validators are what stop an empty submit there.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [BranchFormModalComponent],
      providers: [{ provide: BranchService, useValue: { create: () => of(existing) } }],
    });
    const component = TestBed.createComponent(BranchFormModalComponent).componentInstance;
    component.isOpen = true;
    component.branch = null;
    component.ngOnChanges();

    expect(component.canSave).toBe(true);
  });

  it('clears an optional field with an explicit null, not by omitting it', () => {
    // Omission means "leave it alone". Only `null` empties the column.
    const component = build();
    component.form.patchValue({ zip_code: '' });

    component.onSubmit();

    expect(sent).toEqual({ zip_code: null });
  });

  it('reads a 404 as the branch having gone', () => {
    updateResult = throwError(() => new ApiError('Branch not found', 'NOT_FOUND', 404));
    const component = build();
    component.form.patchValue({ branch_name: 'Renamed' });

    component.onSubmit();

    expect(component.errorMessage).toBe('That branch is no longer available.');
  });

  it('starts clean when reopened on a different branch', () => {
    // A cancelled edit must not leak its values into the next one.
    const component = build();
    component.form.patchValue({ branch_name: 'Half-typed' });

    component.branch = { ...existing, id: 'b2', branch_name: 'North Annex' };
    component.ngOnChanges();

    expect(component.form.getRawValue().branch_name).toBe('North Annex');
  });
});
