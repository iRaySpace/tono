import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Profile } from '../../../staff.types';
import { StaffService } from '../../../services/staff.service';
import { DeactivateStaffModalComponent } from './deactivate-staff-modal.component';

/**
 * Deactivation, and the refusal that keeps a school from locking itself out.
 *
 * The 409 means "this is the last active admin". It must leave the modal open
 * and the row intact, and it must be shown verbatim — the server's message
 * names the remedy, and a friendlier rewrite would drop it.
 *
 * The copy is also under test, in one respect: nothing here may say "delete".
 * The endpoint sets `status = 'inactive'` and the row survives.
 */
describe('DeactivateStaffModalComponent', () => {

  let deactivateResult: Observable<void>;
  let sent: string | null;
  let calls: number;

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

  function build(row: Profile = profile()) {
    TestBed.configureTestingModule({
      imports: [DeactivateStaffModalComponent],
      providers: [
        {
          provide: StaffService,
          useValue: {
            deactivate: (id: string) => {
              sent = id;
              calls += 1;
              return deactivateResult;
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(DeactivateStaffModalComponent);
    fixture.componentInstance.isOpen = true;
    fixture.componentInstance.profile = row;
    fixture.componentInstance.ngOnChanges();
    return fixture;
  }

  beforeEach(() => {
    sent = null;
    calls = 0;
    deactivateResult = of(undefined);
  });

  it('names the person it is about', () => {
    const fixture = build();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Maria Cruz');
  });

  it('never uses the word delete', () => {
    // Nothing is deleted. Saying otherwise describes an operation the API does
    // not offer and cannot be asked for.
    const fixture = build();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent!.toLowerCase();
    expect(text).not.toContain('delete');
    expect(text).not.toContain('remove');
  });

  it('deactivates the row it was opened on', () => {
    const fixture = build(profile({ id: 'p7' }));

    fixture.componentInstance.confirm();

    expect(sent).toBe('p7');
  });

  it('emits on 204 so the page can refetch', () => {
    const row = profile();
    const fixture = build(row);

    const emitted: Profile[] = [];
    fixture.componentInstance.deactivated.subscribe((value) => emitted.push(value));

    fixture.componentInstance.confirm();

    expect(emitted).toEqual([row]);
  });

  it('resolves for someone who is already inactive', () => {
    // The endpoint returns early rather than erroring, so this is idempotent
    // and the UI must not treat the second call as a failure.
    const fixture = build(profile({ status: 'inactive' }));

    const emitted: Profile[] = [];
    fixture.componentInstance.deactivated.subscribe((value) => emitted.push(value));

    fixture.componentInstance.confirm();

    expect(emitted.length).toBe(1);
    expect(fixture.componentInstance.errorMessage).toBeNull();
  });

  it('renders the last-admin 409 verbatim and emits nothing', () => {
    deactivateResult = throwError(
      () =>
        new ApiError('Promote someone else before changing this account.', 'CONFLICT', 409),
    );
    const fixture = build();

    const emitted: Profile[] = [];
    fixture.componentInstance.deactivated.subscribe((value) => emitted.push(value));

    fixture.componentInstance.confirm();

    expect(fixture.componentInstance.errorMessage).toBe(
      'Promote someone else before changing this account.',
    );
    expect(emitted).toEqual([]);
  });

  it('reads a 404 as gone rather than as a refusal', () => {
    deactivateResult = throwError(() => new ApiError('Not found', 'NOT_FOUND', 404));
    const fixture = build();

    fixture.componentInstance.confirm();

    expect(fixture.componentInstance.errorMessage).toBe(
      'That account is no longer available.',
    );
  });

  it('clears a previous refusal when reopened', () => {
    deactivateResult = throwError(() => new ApiError('last admin', 'CONFLICT', 409));
    const fixture = build();
    fixture.componentInstance.confirm();
    expect(fixture.componentInstance.errorMessage).not.toBeNull();

    fixture.componentInstance.profile = profile({ id: 'p2' });
    fixture.componentInstance.ngOnChanges();

    expect(fixture.componentInstance.errorMessage).toBeNull();
  });

  it('does not fire twice while a request is in flight', () => {
    deactivateResult = new Observable<void>(() => {});
    const fixture = build();

    fixture.componentInstance.confirm();
    fixture.componentInstance.confirm();

    expect(calls).toBe(1);
  });
});
