import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { SessionState } from '../../../../../core/auth/session.store';
import { ApiError } from '../../../../../core/http/api.types';
import { Organization } from '../../../onboarding.types';
import { OnboardingService } from '../../../services/onboarding.service';
import { OrganizationFormComponent } from './organization-form.component';

/**
 * The 409 fork.
 *
 * `POST /organizations` answers `CONFLICT` for two unrelated things — "you
 * already have a school" and "we couldn't derive a free handle from that name"
 * — so the form re-asks `GET /me` and reads the answer off the resulting state
 * rather than off the message string. That works as long as the recheck itself
 * answers; these tests cover what happens when it doesn't.
 */
describe('OrganizationFormComponent — the 409 fork', () => {

  let createResult: Observable<Organization>;
  let recheckResult: Observable<SessionState>;

  const conflict = () =>
    throwError(() => new ApiError('already exists', 'CONFLICT', 409));

  function build() {
    TestBed.configureTestingModule({
      imports: [OrganizationFormComponent],
      providers: [
        provideRouter([]),
        {
          provide: OnboardingService,
          useValue: {
            createOrganization: () => createResult,
            recheckSession: () => recheckResult,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(OrganizationFormComponent);
    const component = fixture.componentInstance;
    component.form.controls.name.setValue('Harmony Music School');
    return component;
  }

  beforeEach(() => {
    createResult = conflict();
    recheckResult = of('unprovisioned' as SessionState);
  });

  it('treats "you already have a school" as success', () => {
    recheckResult = of('ready' as SessionState);
    const component = build();
    const emitted = spyOn(component.alreadyProvisioned, 'emit');

    component.onSubmit();

    expect(emitted).toHaveBeenCalled();
    expect(component.errorMessage).toBeNull();
  });

  it('blames the name when the account is still unprovisioned', () => {
    const component = build();

    component.onSubmit();

    expect(component.errorFor('name')).toBe('That name is taken. Try a variation.');
    expect(component.errorMessage).toBeNull();
  });

  it('does not blame the name when the recheck could not reach the server', () => {
    // The recheck is the only thing telling the two 409s apart. If it comes
    // back `unreachable` it told us nothing, and "that name is taken" would be
    // a guess presented as a fact — on the one field the person cannot fix.
    recheckResult = of('unreachable' as SessionState);
    const component = build();

    component.onSubmit();

    expect(component.errorFor('name')).toBeUndefined();
    expect(component.errorMessage).toBeTruthy();
    expect(component.retryable).toBeTrue();
    expect(component.submitting).toBeFalse();
  });

  it('keeps the form values so the retry costs nothing', () => {
    recheckResult = of('unreachable' as SessionState);
    const component = build();

    component.onSubmit();

    expect(component.form.controls.name.value).toBe('Harmony Music School');
  });
});
