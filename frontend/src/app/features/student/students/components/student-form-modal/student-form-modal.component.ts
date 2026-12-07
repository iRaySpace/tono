import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { InputFieldComponent } from '../../../../../shared/components/form/input/input-field.component';
import { LabelComponent } from '../../../../../shared/components/form/label/label.component';
import {
  MultiSelectComponent,
  Option,
} from '../../../../../shared/components/form/multi-select/multi-select.component';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { SessionStore } from '../../../../../core/auth/session.store';
import { Branch } from '../../../../branch/branch.types';
import {
  CreateStudentInput,
  Student,
  UpdateStudentInput,
} from '../../../student.types';
import { StudentService } from '../../../services/student.service';

/**
 * Create *and* edit, keyed by `student`. The field list is identical apart from
 * the branch picker, and two components would mean two places to update when
 * the schema moves.
 *
 * Validators mirror `student.schema.ts` exactly, which is what makes a 400 from
 * this form meaningful: it means the client and the server have drifted, not
 * that a person typed something odd.
 *
 * Two rules here are not in the schema, and both exist because the server's
 * permissiveness would strand the person using this form:
 *
 * - **`branch_ids` is required for staff.** `createStudentSchema` makes it
 *   optional, and the server will happily answer 201. But the list join is
 *   `!inner`, so a student with no enrollment is invisible to anyone
 *   branch-scoped — the row would save and then vanish from the roster of the
 *   person who just created it. Admins are unaffected and keep the field
 *   optional.
 * - **`branch_ids` never leaves this form on a PATCH.** `updateStudentSchema`
 *   omits it and is `.strict()`, so sending it — even unchanged — is a 400.
 *   Enrollment has its own endpoint; that is the whole reason the two are
 *   separate.
 */
@Component({
  selector: 'app-student-form-modal',
  imports: [
    ModalComponent,
    LabelComponent,
    InputFieldComponent,
    MultiSelectComponent,
    ReactiveFormsModule,
  ],
  templateUrl: './student-form-modal.component.html',
})
export class StudentFormModalComponent {

  private readonly fb = inject(FormBuilder);
  private readonly students = inject(StudentService);
  private readonly session = inject(SessionStore);

  @Input() isOpen = false;

  /** `null` creates; a row edits it. */
  @Input() student: Student | null = null;

  /** Options for the enrollment picker, from the page's one `GET /branches`. */
  @Input() branches: Branch[] = [];

  /** Whether that load failed. Without options there is nothing to pick. */
  @Input() branchesFailed = false;

  @Output() saved = new EventEmitter<Student>();
  @Output() cancelled = new EventEmitter<void>();

  /** Limits are the server's, to the character. */
  readonly form = this.fb.nonNullable.group({
    first_name: ['', [Validators.required, Validators.maxLength(80)]],
    middle_name: ['', [Validators.maxLength(80)]],
    last_name: ['', [Validators.required, Validators.maxLength(80)]],
    phone_no: ['', [Validators.pattern(PHONE_INPUT)]],
    birthdate: [''],
    school: ['', [Validators.maxLength(120)]],
    branch_ids: [[] as string[]],
  });

  submitting = false;

  /** A form-level banner. Field-level problems go on the control instead. */
  errorMessage: string | null = null;

  /** Set when the failure is worth a second try with the same values. */
  retryable = false;

  private attempted = false;
  private serverErrors: Partial<Record<ControlName, string>> = {};

  get isEdit(): boolean {
    return this.student !== null;
  }

  /** Enrollment is a create-time convenience; editing it is `PATCH`-forbidden. */
  get showBranchPicker(): boolean {
    return !this.isEdit && !this.branchesFailed;
  }

  /** Staff cannot see a student with no enrollment, so they may not make one. */
  get branchRequired(): boolean {
    return !this.isEdit && !this.session.isAdmin();
  }

  get branchOptions(): Option[] {
    return this.branches.map((branch) => ({
      value: branch.id,
      text: branch.branch_name,
    }));
  }

  /**
   * Whether Save has anything to do. Creating always does; editing does only
   * once a field actually moved, so the button is the affordance that says
   * "nothing to save here" rather than letting someone press it and watch the
   * modal close as though something happened.
   */
  get canSave(): boolean {
    if (this.submitting) return false;
    return this.student === null || this.patchFor(this.student) !== null;
  }

  /** Reset when the modal opens, so a cancelled edit does not leak into the next. */
  ngOnChanges() {
    if (!this.isOpen) return;

    this.attempted = false;
    this.submitting = false;
    this.errorMessage = null;
    this.retryable = false;
    this.serverErrors = {};

    this.form.reset(this.student ? toFormValue(this.student) : EMPTY_FORM);
  }

  showError(field: ControlName): boolean {
    if (this.serverErrors[field]) return true;
    const control = this.form.controls[field];
    return control.invalid && (control.touched || this.attempted);
  }

  errorFor(field: ControlName): string | undefined {
    const fromServer = this.serverErrors[field];
    if (fromServer) return fromServer;

    if (!this.showError(field)) return undefined;

    const errors = this.form.controls[field].errors ?? {};
    if (errors['required']) return `${LABELS[field]} is required.`;
    if (errors['maxlength'])
      return `${LABELS[field]} must be ${errors['maxlength'].requiredLength} characters or fewer.`;
    if (errors['pattern'])
      return 'Enter a phone number using digits, spaces, dashes or parentheses.';
    return 'This value is invalid.';
  }

  /** Server-side errors are stale the moment the person edits anything. */
  clearServerError(field: ControlName) {
    if (this.serverErrors[field]) {
      this.serverErrors = { ...this.serverErrors, [field]: undefined };
    }
  }

  onSubmit() {
    this.attempted = true;
    this.errorMessage = null;
    this.retryable = false;
    this.serverErrors = {};

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    if (!this.checkBranches()) return;

    const student = this.student;
    const body = student ? this.patchFor(student) : null;

    // Belt and braces: Save is already disabled when there is nothing to send,
    // and an empty PATCH body is a 400 rather than a no-op.
    if (student && !body) return;

    this.submitting = true;

    const call = student
      ? this.students.update(student.id, body!)
      : this.students.create(this.createBody());

    call.subscribe({
      next: (result) => {
        this.submitting = false;
        this.saved.emit(result);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  /**
   * The two branch rules the schema does not carry. Both land on the control
   * rather than in the banner, because both are about one field.
   */
  private checkBranches(): boolean {
    if (this.isEdit) return true;

    const selected = this.form.controls.branch_ids.value;

    if (this.branchRequired && selected.length === 0) {
      this.serverErrors = {
        branch_ids:
          'Pick at least one branch. A student with no branch will not appear in your list.',
      };
      return false;
    }

    if (selected.length > MAX_BRANCHES) {
      this.serverErrors = {
        branch_ids: `Pick ${MAX_BRANCHES} branches or fewer.`,
      };
      return false;
    }

    return true;
  }

  /** Only the non-empty fields; `.strict()` prefers an absent key to `""`. */
  private createBody(): CreateStudentInput {
    const value = this.trimmed();
    const branchIds = this.form.controls.branch_ids.value;

    return {
      first_name: value.first_name,
      last_name: value.last_name,
      ...(value.middle_name ? { middle_name: value.middle_name } : {}),
      // Exactly as typed: the server normalizes to E.164, and a second
      // normalizer here would be a second answer to the same question.
      ...(value.phone_no ? { phone_no: value.phone_no } : {}),
      ...(value.birthdate ? { birthdate: value.birthdate } : {}),
      ...(value.school ? { school: value.school } : {}),
      ...(branchIds.length > 0 ? { branch_ids: branchIds } : {}),
    };
  }

  /**
   * A diff against the loaded student, or `null` when nothing moved.
   *
   * Clearing an optional column sends an explicit `null` rather than omitting
   * the key: the server's `!== undefined` checks read absence as "leave this
   * column alone" and `null` as "clear it".
   *
   * `branch_ids` is never here, in either direction — see the class comment.
   * `birthdate` passes through as the string the date input produced, never via
   * `Date`.
   */
  private patchFor(student: Student): UpdateStudentInput | null {
    const value = this.trimmed();
    const body: UpdateStudentInput = {};

    for (const field of REQUIRED_FIELDS) {
      // A blank is either "was already blank" or a clear the validators have
      // refused; either way there is nothing to send.
      if (!value[field]) continue;
      if (value[field] !== student[field]) body[field] = value[field];
    }

    for (const field of CLEARABLE_FIELDS) {
      const next = value[field] === '' ? null : value[field];
      if (next !== student[field]) body[field] = next;
    }

    return Object.keys(body).length === 0 ? null : body;
  }

  private trimmed(): Record<TextControl, string> {
    const raw = this.form.getRawValue();
    const trimmed = {} as Record<TextControl, string>;

    for (const key of TEXT_CONTROLS) {
      trimmed[key] = raw[key].trim();
    }

    return trimmed;
  }

  private onFailure(error: unknown) {
    this.submitting = false;

    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not save this student. Please try again.';
      this.retryable = true;
      return;
    }

    switch (error.status) {
      case 400:
        // Shouldn't happen — the validators above are the real guard — so when
        // it does, put the server's own words on the offending control.
        this.applyIssues(error);
        return;

      case 403:
        // `assertBranchAccess`: a staff member named a branch they do not work
        // at. The branch is the only fixable part of the request.
        this.serverErrors = { branch_ids: error.message };
        return;

      case 404:
        // On create this is an unknown branch id (`assertBranchesExist`); on
        // edit it is a student that has since been deleted.
        this.errorMessage = this.isEdit
          ? 'That student is no longer available.'
          : 'One of those branches no longer exists. Reopen the form to reload them.';
        return;

      case 429:
        this.errorMessage = 'Too many attempts. Please wait a few minutes and try again.';
        this.retryable = true;
        return;

      default:
        this.errorMessage = error.message;
        this.retryable = error.isTransient;
        return;
    }
  }

  private applyIssues(error: ApiError) {
    const issues = toIssues(error.details);
    const found: Partial<Record<ControlName, string>> = {};
    let matched = false;

    for (const issue of issues) {
      // Paths arrive prefixed with the request part: `body.phone_no`.
      const field = issue.path.split('.').pop() as ControlName | undefined;
      if (field && field in this.form.controls) {
        found[field] = issue.message;
        matched = true;
      }
    }

    this.serverErrors = found;

    if (!matched) {
      this.errorMessage = error.message;
    }
  }
}

type ControlName = keyof StudentFormModalComponent['form']['controls'];
type TextControl = Exclude<ControlName, 'branch_ids'>;

/** Sendable only with a value: the schema's `min(1)` rejects `""`. */
const REQUIRED_FIELDS = ['first_name', 'last_name'] as const;

/** Sendable as an explicit `null`, which is how the server clears a column. */
const CLEARABLE_FIELDS = ['middle_name', 'phone_no', 'birthdate', 'school'] as const;

const TEXT_CONTROLS: readonly TextControl[] = [
  'first_name',
  'middle_name',
  'last_name',
  'phone_no',
  'birthdate',
  'school',
];

/** `.max(20)` on `branch_ids`, refused here rather than as a 400. */
const MAX_BRANCHES = 20;

/** The server's own `PHONE_INPUT_REGEX`, character for character. */
const PHONE_INPUT = /^\+?[0-9][0-9\s\-().]{4,24}$/;

const LABELS: Record<ControlName, string> = {
  first_name: 'First name',
  middle_name: 'Middle name',
  last_name: 'Last name',
  phone_no: 'Phone',
  birthdate: 'Birthdate',
  school: 'School',
  branch_ids: 'Branches',
};

const EMPTY_FORM = {
  first_name: '',
  middle_name: '',
  last_name: '',
  phone_no: '',
  birthdate: '',
  school: '',
  branch_ids: [] as string[],
};

/** Nulls become empty strings; the diff turns them back into nulls on the way out. */
function toFormValue(student: Student) {
  return {
    first_name: student.first_name,
    middle_name: student.middle_name ?? '',
    last_name: student.last_name,
    phone_no: student.phone_no ?? '',
    birthdate: student.birthdate ?? '',
    school: student.school ?? '',
    branch_ids: [] as string[],
  };
}
