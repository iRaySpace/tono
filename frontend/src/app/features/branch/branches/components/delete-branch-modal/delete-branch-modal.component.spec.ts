import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Branch } from '../../../branch.types';
import { BranchService } from '../../../services/branch.service';
import { DeleteBranchModalComponent } from './delete-branch-modal.component';

/**
 * Deleting a branch is a hard delete with no undo, and the server refuses it
 * with a **409** while anyone is still enrolled — a message that names the
 * count, which is the only genuinely useful thing to show.
 *
 * That 409 is not the same 409 the form modal handles. There, it means the
 * branch name is taken. The two are told apart by which call failed, never by
 * matching on the message, which is the same discipline `organization-form`
 * uses for its own pair of conflicts.
 */
describe('DeleteBranchModalComponent', () => {

  let removeResult: Observable<void>;
  let removedId: string | null;

  const branch: Branch = {
    id: 'b1',
    organization_id: 'org1',
    branch_name: 'Main Campus',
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

  function build() {
    TestBed.configureTestingModule({
      imports: [DeleteBranchModalComponent],
      providers: [
        {
          provide: BranchService,
          useValue: {
            remove: (id: string) => {
              removedId = id;
              return removeResult;
            },
          },
        },
      ],
    });

    const component = TestBed.createComponent(DeleteBranchModalComponent).componentInstance;
    component.isOpen = true;
    component.branch = branch;
    component.ngOnChanges();
    return component;
  }

  beforeEach(() => {
    removedId = null;
    removeResult = of(undefined);
  });

  it('deletes the branch it was opened on', () => {
    const component = build();
    const emitted = spyOn(component.deleted, 'emit');

    component.confirm();

    expect(removedId).toBe('b1');
    expect(emitted).toHaveBeenCalledWith(branch);
  });

  it('shows the enrollment refusal in the server’s own words', () => {
    // The count is the useful part, and only the server knows it.
    const message = 'Branch still has 12 active enrollment(s). Transfer or deactivate them first.';
    removeResult = throwError(() => new ApiError(message, 'CONFLICT', 409));
    const component = build();
    const emitted = spyOn(component.deleted, 'emit');

    component.confirm();

    expect(component.errorMessage).toBe(message);
    expect(emitted).not.toHaveBeenCalled();
    expect(component.submitting).toBe(false);
  });

  it('reads a 404 as the branch having already gone', () => {
    removeResult = throwError(() => new ApiError('Branch not found', 'NOT_FOUND', 404));
    const component = build();

    component.confirm();

    expect(component.errorMessage).toBe('That branch is no longer available.');
  });

  it('clears a previous refusal when reopened', () => {
    removeResult = throwError(() => new ApiError('still enrolled', 'CONFLICT', 409));
    const component = build();
    component.confirm();
    expect(component.errorMessage).not.toBeNull();

    component.ngOnChanges();

    expect(component.errorMessage).toBeNull();
  });
});
