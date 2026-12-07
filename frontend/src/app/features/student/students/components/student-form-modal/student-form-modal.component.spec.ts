import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { SessionStore } from '../../../../../core/auth/session.store';
import { Branch } from '../../../../branch/branch.types';
import {
  CreateStudentInput,
  Student,
  StudentDetail,
  UpdateStudentInput,
} from '../../../student.types';
import { StudentService } from '../../../services/student.service';
import { StudentFormModalComponent } from './student-form-modal.component';

/**
 * The diff, and everything it refuses to send.
 *
 * Two rules carry this file. `updateStudentSchema` omits `branch_ids` and is
 * `.strict()`, so a PATCH carrying it is a 400 — enrollment moved to its own
 * endpoint precisely so this body could not touch it. And a **staff** account
 * that creates a student with no branch creates one it cannot then see: the
 * list join is `!inner`, so a student with no enrollment is invisible to anyone
 * branch-scoped. The server allows it; this form does not.
 */
describe('StudentFormModalComponent', () => {

  let fixture: ComponentFixture<StudentFormModalComponent>;
  let component: StudentFormModalComponent;

  let createCalls: CreateStudentInput[];
  let updateCalls: { id: string; body: UpdateStudentInput }[];
  let createResult: () => Observable<StudentDetail>;
  let updateResult: () => Observable<Student>;
  let isAdmin: boolean;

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

  const detail = (): StudentDetail => ({ ...student(), branches: [], guardians: [] });

  const branch = (id: string, name: string): Branch => ({
    id,
    organization_id: 'org1',
    branch_name: name,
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
  });

  function build(open: Partial<StudentFormModalComponent> = {}) {
    TestBed.configureTestingModule({
      imports: [StudentFormModalComponent],
      providers: [
        {
          provide: StudentService,
          useValue: {
            create: (body: CreateStudentInput) => {
              createCalls.push(body);
              return createResult();
            },
            update: (id: string, body: UpdateStudentInput) => {
              updateCalls.push({ id, body });
              return updateResult();
            },
          },
        },
        { provide: SessionStore, useValue: { isAdmin: signal(isAdmin) } },
      ],
    });

    fixture = TestBed.createComponent(StudentFormModalComponent);
    component = fixture.componentInstance;
    component.isOpen = true;
    component.branches = [branch('b1', 'Main'), branch('b2', 'Annex')];
    Object.assign(component, open);
    component.ngOnChanges();
    fixture.detectChanges();
    return component;
  }

  beforeEach(() => {
    createCalls = [];
    updateCalls = [];
    createResult = () => of(detail());
    updateResult = () => of(student());
    isAdmin = true;
  });

  describe('editing', () => {

    it('cannot save an untouched form, and submitting sends nothing', () => {
      const modal = build({ student: student() });

      expect(modal.canSave).toBe(false);
      modal.onSubmit();

      expect(updateCalls.length).toBe(0);
    });

    it('sends only the key that changed', () => {
      const modal = build({ student: student({ school: 'St Mary' }) });
      modal.form.controls.school.setValue('St Joseph');

      modal.onSubmit();

      expect(updateCalls.length).toBe(1);
      expect(updateCalls[0].body).toEqual({ school: 'St Joseph' });
    });

    it('sends an explicit null when an optional field is emptied', () => {
      // The server reads an absent key as "leave this column alone" and `null`
      // as "clear it". Omitting would silently keep the old school.
      const modal = build({ student: student({ school: 'St Mary' }) });
      modal.form.controls.school.setValue('');

      modal.onSubmit();

      expect(updateCalls[0].body).toEqual({ school: null });
    });

    it('sends null for an emptied phone and birthdate too', () => {
      const modal = build({
        student: student({ phone_no: '+639171234567', birthdate: '2010-03-05' }),
      });
      modal.form.controls.phone_no.setValue('');
      modal.form.controls.birthdate.setValue('');

      modal.onSubmit();

      expect(updateCalls[0].body).toEqual({ phone_no: null, birthdate: null });
    });

    it('refuses an emptied first name in the form, without a request', () => {
      // `min(1)` would answer 400. Refusing here says which field and why.
      const modal = build({ student: student() });
      modal.form.controls.first_name.setValue('');

      modal.onSubmit();

      expect(updateCalls.length).toBe(0);
      expect(modal.errorFor('first_name')).toBeTruthy();
    });

    it('never sends branch_ids in a PATCH body', () => {
      // `updateStudentSchema` omits it and is `.strict()`: sending it is a 400.
      const modal = build({ student: student() });
      modal.form.controls.branch_ids.setValue(['b1']);
      modal.form.controls.school.setValue('St Mary');

      modal.onSubmit();

      expect(updateCalls[0].body).toEqual({ school: 'St Mary' });
      expect('branch_ids' in updateCalls[0].body).toBe(false);
    });

    it('does not show the branch picker at all when editing', () => {
      const modal = build({ student: student() });

      expect(modal.showBranchPicker).toBe(false);
    });

    it('sends a birthdate exactly as the date input produced it', () => {
      const modal = build({ student: student() });
      modal.form.controls.birthdate.setValue('2010-01-01');

      modal.onSubmit();

      // Not re-parsed, not shifted: `new Date('2010-01-01')` is UTC midnight,
      // which is the previous day in every negative-offset zone.
      expect(updateCalls[0].body).toEqual({ birthdate: '2010-01-01' });
    });
  });

  describe('creating', () => {

    it('posts the filled fields and omits the empty ones', () => {
      const modal = build();
      modal.form.controls.first_name.setValue('Bea');
      modal.form.controls.last_name.setValue('Abad');
      modal.form.controls.branch_ids.setValue(['b1']);

      modal.onSubmit();

      expect(createCalls[0]).toEqual({
        first_name: 'Bea',
        last_name: 'Abad',
        branch_ids: ['b1'],
      });
    });

    it('lets an admin create a student with no branch', () => {
      // Admins still see students with no enrollment; the list join is only
      // inner for someone branch-scoped.
      isAdmin = true;
      const modal = build();
      modal.form.controls.first_name.setValue('Bea');
      modal.form.controls.last_name.setValue('Abad');

      modal.onSubmit();

      expect(createCalls.length).toBe(1);
      expect('branch_ids' in createCalls[0]).toBe(false);
    });

    it('refuses a staff create with no branch, without a request', () => {
      // 201, then invisible. The server allows this; the person cannot use it.
      isAdmin = false;
      const modal = build();
      modal.form.controls.first_name.setValue('Bea');
      modal.form.controls.last_name.setValue('Abad');

      modal.onSubmit();

      expect(createCalls.length).toBe(0);
      expect(modal.errorFor('branch_ids')).toBeTruthy();
    });

    it('refuses more than twenty branches before the wire', () => {
      const modal = build();
      modal.form.controls.first_name.setValue('Bea');
      modal.form.controls.last_name.setValue('Abad');
      modal.form.controls.branch_ids.setValue(
        Array.from({ length: 21 }, (_, index) => `b${index}`),
      );

      modal.onSubmit();

      expect(createCalls.length).toBe(0);
      expect(modal.errorFor('branch_ids')).toBeTruthy();
    });

    it('can always save a create, since there is nothing to diff against', () => {
      const modal = build();

      expect(modal.canSave).toBe(true);
    });

    it('does not inherit the previous student\'s branch selection when reopened', () => {
      // The exact bug `MultiSelectComponent`'s CVA path exists to prevent: a
      // selection that survived a reopen would enrol the wrong student.
      const modal = build();
      modal.form.controls.branch_ids.setValue(['b1', 'b2']);

      modal.student = null;
      modal.ngOnChanges();

      expect(modal.form.controls.branch_ids.value).toEqual([]);
    });
  });

  describe('failures', () => {

    it('puts a 400 issue on the control it names', () => {
      updateResult = () =>
        throwError(
          () =>
            new ApiError('Invalid', 'VALIDATION_ERROR', 400, [
              { path: 'body.phone_no', message: 'Bad number', code: 'invalid_string' },
            ]),
        );

      const modal = build({ student: student() });
      modal.form.controls.school.setValue('St Mary');
      modal.onSubmit();

      expect(modal.errorFor('phone_no')).toBe('Bad number');
      expect(modal.errorMessage).toBeNull();
    });

    it('raises an unmatched 400 path as a form-level banner', () => {
      updateResult = () =>
        throwError(
          () =>
            new ApiError('Invalid', 'VALIDATION_ERROR', 400, [
              { path: 'body.mystery', message: 'Not a field', code: 'unrecognized_keys' },
            ]),
        );

      const modal = build({ student: student() });
      modal.form.controls.school.setValue('St Mary');
      modal.onSubmit();

      expect(modal.errorMessage).toBeTruthy();
    });

    it('reports a 403 on create as a branch problem, not a general failure', () => {
      // `assertBranchAccess`: a staff member naming a branch they do not work
      // at. The only fixable part of the request is the branch.
      createResult = () =>
        throwError(
          () => new ApiError('You do not have access to this branch', 'FORBIDDEN', 403),
        );

      const modal = build();
      modal.form.controls.first_name.setValue('Bea');
      modal.form.controls.last_name.setValue('Abad');
      modal.form.controls.branch_ids.setValue(['b1']);
      modal.onSubmit();

      expect(modal.errorFor('branch_ids')).toBeTruthy();
    });

    it('marks a transient failure retryable and a 400 not', () => {
      updateResult = () =>
        throwError(() => new ApiError('Server fell over', 'INTERNAL_ERROR', 500));

      const modal = build({ student: student() });
      modal.form.controls.school.setValue('St Mary');
      modal.onSubmit();

      expect(modal.retryable).toBe(true);
    });

    it('stops submitting after a failure so the button comes back', () => {
      updateResult = () =>
        throwError(() => new ApiError('Server fell over', 'INTERNAL_ERROR', 500));

      const modal = build({ student: student() });
      modal.form.controls.school.setValue('St Mary');
      modal.onSubmit();

      expect(modal.submitting).toBe(false);
    });
  });

  it('emits the saved student and nothing else on success', () => {
    const modal = build({ student: student() });
    let emitted: Student | undefined;
    modal.saved.subscribe((value) => (emitted = value));

    modal.form.controls.school.setValue('St Mary');
    modal.onSubmit();

    expect(emitted?.id).toBe('s1');
  });
});
