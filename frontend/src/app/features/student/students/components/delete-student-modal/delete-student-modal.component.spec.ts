import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Student } from '../../../student.types';
import { StudentService } from '../../../services/student.service';
import { DeleteStudentModalComponent } from './delete-student-modal.component';

/**
 * Confirming a **soft** delete.
 *
 * `DELETE /students/:id` sets `deleted_at` and every list filters it out; the
 * row survives so that the enrollments, sessions and attendance records that
 * reference this student keep resolving. There is no undo in this UI, so the
 * copy may not promise one — and it is not a hard delete, so it may not claim
 * the record is destroyed either.
 */
describe('DeleteStudentModalComponent', () => {

  let fixture: ComponentFixture<DeleteStudentModalComponent>;
  let component: DeleteStudentModalComponent;

  let removeCalls: string[];
  let removeResult: () => Observable<void>;

  const student = (overrides: Partial<Student> = {}): Student => ({
    id: 's1',
    organization_id: 'org1',
    first_name: 'Ana',
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  });

  function build(row: Student | null = student()) {
    TestBed.configureTestingModule({
      imports: [DeleteStudentModalComponent],
      providers: [
        {
          provide: StudentService,
          useValue: {
            remove: (id: string) => {
              removeCalls.push(id);
              return removeResult();
            },
          },
        },
      ],
    });

    fixture = TestBed.createComponent(DeleteStudentModalComponent);
    component = fixture.componentInstance;
    component.isOpen = true;
    component.student = row;
    component.ngOnChanges();
    fixture.detectChanges();
    return component;
  }

  beforeEach(() => {
    removeCalls = [];
    removeResult = () => of(undefined);
  });

  it('names the student being removed', () => {
    build(student({ first_name: 'Bea', last_name: 'Abad' }));

    expect(fixture.nativeElement.textContent).toContain('Bea Abad');
  });

  it('promises neither destruction nor recovery', () => {
    // A soft delete is neither. Saying "permanently" is wrong; saying "you can
    // restore this later" is a promise no screen in this app can keep.
    build();
    const text: string = fixture.nativeElement.textContent.toLowerCase();

    expect(text).not.toContain('permanent');
    expect(text).not.toContain('cannot be undone');
    expect(text).not.toContain('restore');
  });

  it('emits deleted on a 204', () => {
    const row = student();
    const modal = build(row);
    let deleted: Student | undefined;
    modal.deleted.subscribe((value) => (deleted = value));

    modal.confirm();

    expect(removeCalls).toEqual(['s1']);
    expect(deleted).toBe(row);
  });

  it('keeps the dialog open with the server message on a failure', () => {
    removeResult = () =>
      throwError(() => new ApiError('Student is enrolled', 'CONFLICT', 409));

    const modal = build();
    let deleted: Student | undefined;
    modal.deleted.subscribe((value) => (deleted = value));

    modal.confirm();

    expect(modal.errorMessage).toBe('Student is enrolled');
    expect(deleted).toBeUndefined();
    expect(modal.submitting).toBe(false);
  });

  it('explains a 404 rather than echoing it', () => {
    removeResult = () => throwError(() => new ApiError('Not found', 'NOT_FOUND', 404));

    const modal = build();
    modal.confirm();

    expect(modal.errorMessage).toBe('That student is no longer available.');
  });

  it('cannot double-submit while a delete is in flight', () => {
    const pending = new Subject<void>();
    removeResult = () => pending.asObservable();

    const modal = build();
    modal.confirm();
    modal.confirm();

    expect(removeCalls.length).toBe(1);

    pending.next();
    pending.complete();
  });

  it('forgets a previous refusal when reopened', () => {
    removeResult = () => throwError(() => new ApiError('Nope', 'CONFLICT', 409));
    const modal = build();
    modal.confirm();
    expect(modal.errorMessage).toBeTruthy();

    modal.student = student({ id: 's2' });
    modal.ngOnChanges();

    expect(modal.errorMessage).toBeNull();
  });

  it('does nothing without a student', () => {
    const modal = build(null);

    modal.confirm();

    expect(removeCalls.length).toBe(0);
  });
});
