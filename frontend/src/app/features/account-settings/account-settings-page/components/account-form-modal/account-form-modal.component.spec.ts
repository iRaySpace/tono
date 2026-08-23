import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Me, Profile, UpdateMeInput } from '../../../../../core/me/me.types';
import { MeService } from '../../../../../core/me/me.service';
import { AccountFormModalComponent } from './account-form-modal.component';

/**
 * The diff this form sends, and the one key it must never send.
 *
 * `updateMeSchema` is `.partial().strict()` plus "at least one key", so an
 * unchanged form has no legal request to make — which is why Save is disabled
 * rather than firing a 400. `email` is refused from the other direction: the
 * schema has no such field at all, so sending it *even unchanged* is a 400. The
 * disabled control is the visible half of that rule; `patchFor` having no
 * branch that can emit the key is the half that matters, and it is what the
 * negative test below pins down.
 */
describe('AccountFormModalComponent', () => {

  let updateResult: Observable<Me>;
  let sent: UpdateMeInput | null;
  let calls: number;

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

  function meOf(profile: Profile): Me {
    return { profile, organization: null };
  }

  function build(profile: Profile = profileOf()) {
    sent = null;
    calls = 0;

    TestBed.configureTestingModule({
      imports: [AccountFormModalComponent],
      providers: [
        {
          provide: MeService,
          useValue: {
            update: (input: UpdateMeInput) => {
              calls += 1;
              sent = input;
              return updateResult;
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AccountFormModalComponent);
    const component = fixture.componentInstance;
    component.isOpen = true;
    component.profile = profile;
    component.ngOnChanges();
    fixture.detectChanges();

    return { fixture, component };
  }

  beforeEach(() => {
    updateResult = of(meOf(profileOf()));
  });

  it('has nothing to save on an untouched form', () => {
    const { component } = build();

    expect(component.canSave).toBe(false);

    component.onSubmit();

    expect(calls).toBe(0);
  });

  it('sends only the field that moved', () => {
    const { component } = build();
    component.form.controls.first_name.setValue('Ada');

    expect(component.canSave).toBe(true);
    component.onSubmit();

    expect(sent).toEqual({ first_name: 'Ada' });
  });

  it('clears a nullable column with an explicit null', () => {
    // Absence means "leave this column alone" server-side, so an omitted key
    // would turn a clear into a no-op — or a 400, when it is the only key.
    const { component } = build();
    component.form.controls.middle_name.setValue('');

    component.onSubmit();

    expect(sent).toEqual({ middle_name: null });
  });

  it('refuses to clear a name the schema will not accept as empty', () => {
    // `text(80)` is `min(1)`, so clearing is not a thing the API can do.
    // Saying so here beats a 400.
    const { component } = build();
    component.form.controls.first_name.setValue('   ');

    component.onSubmit();

    expect(calls).toBe(0);
    expect(component.errorFor('first_name')).toContain('cannot be cleared');
  });

  it('never sends email, even when something writes to that control', () => {
    // The regression this whole rule exists to prevent. `updateMeSchema` has no
    // `email` field and is `.strict()`, so the request would 400 while the form
    // looked perfectly reasonable on screen.
    const { component } = build();
    component.form.controls.email.setValue('someone-else@example.com');
    component.form.controls.first_name.setValue('Ada');

    component.onSubmit();

    expect(sent).toEqual({ first_name: 'Ada' });
    expect(Object.keys(sent ?? {})).not.toContain('email');
  });

  it('keeps the email control disabled', () => {
    const { component } = build();

    expect(component.form.controls.email.disabled).toBe(true);
  });

  it('hands the response straight back, so no one re-fetches it', () => {
    const updated = meOf(profileOf({ first_name: 'Ada' }));
    updateResult = of(updated);

    const { component } = build();
    const emitted: Me[] = [];
    component.saved.subscribe((value) => emitted.push(value));

    component.form.controls.first_name.setValue('Ada');
    component.onSubmit();

    expect(emitted).toEqual([updated]);
  });

  it('puts a 400 issue on the control it names', () => {
    updateResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.phone_no', message: 'Enter a valid phone number' },
        ]),
    );

    const { component } = build();
    component.form.controls.phone_no.setValue('0917 000 0000');
    component.onSubmit();

    expect(component.errorFor('phone_no')).toBe('Enter a valid phone number');
    expect(component.errorMessage).toBeNull();
  });

  it('falls back to a banner when a 400 names nothing it recognises', () => {
    updateResult = throwError(
      () =>
        new ApiError('Validation failed', 'VALIDATION_ERROR', 400, [
          { path: 'body.something_else', message: 'Nope' },
        ]),
    );

    const { component } = build();
    component.form.controls.first_name.setValue('Ada');
    component.onSubmit();

    expect(component.errorMessage).toBe('Validation failed');
  });

  it('treats a 404 as an account that is gone', () => {
    updateResult = throwError(() => new ApiError('Not found', 'NOT_FOUND', 404));

    const { component } = build();
    component.form.controls.first_name.setValue('Ada');
    component.onSubmit();

    expect(component.errorMessage).toContain('no longer available');
    expect(component.retryable).toBe(false);
  });

  /**
   * `retryable` decides whether the banner invites a second attempt, so it has
   * to distinguish "the server was briefly unable" from "the server has
   * answered and will answer the same way again". One case each, in their own
   * `it`: `TestBed` cannot be reconfigured once a fixture exists.
   */
  function retryableFor(error: ApiError): boolean {
    updateResult = throwError(() => error);
    const { component } = build();
    component.form.controls.first_name.setValue('Ada');
    component.onSubmit();
    return component.retryable;
  }

  it('invites a retry after a rate limit', () => {
    expect(retryableFor(new ApiError('Too many', 'RATE_LIMITED', 429))).toBe(true);
  });

  it('invites a retry after a transient server failure', () => {
    expect(retryableFor(new ApiError('Boom', 'INTERNAL', 500))).toBe(true);
  });

  it('does not invite a retry after a refusal', () => {
    // A 403 answers the same way every time. Offering "try again" would be a
    // promise the server has already declined to keep.
    expect(retryableFor(new ApiError('Nope', 'FORBIDDEN', 403))).toBe(false);
  });

  it('resets when it reopens, so one edit never leaks into the next', () => {
    const { component } = build();
    component.form.controls.first_name.setValue('Ada');

    component.profile = profileOf({ first_name: 'Grace' });
    component.ngOnChanges();

    expect(component.form.controls.first_name.value).toBe('Grace');
    expect(component.canSave).toBe(false);
  });
});
