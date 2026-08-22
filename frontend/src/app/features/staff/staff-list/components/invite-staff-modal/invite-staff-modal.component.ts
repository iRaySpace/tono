import {
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
} from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { InputFieldComponent } from '../../../../../shared/components/form/input/input-field.component';
import { LabelComponent } from '../../../../../shared/components/form/label/label.component';
import {
  MultiSelectComponent,
  Option,
} from '../../../../../shared/components/form/multi-select/multi-select.component';
import { SelectComponent } from '../../../../../shared/components/form/select/select.component';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { Branch } from '../../../../branch/branch.types';
import { InviteStaffInput, Profile, TenantRole } from '../../../staff.types';
import { StaffService } from '../../../services/staff.service';

/**
 * `POST /profiles/invite`, behind the Invite staff button.
 *
 * This is the one form in the app whose submit has a side effect outside the
 * database: Supabase sends a real email. There is no dry run, no resend
 * endpoint and no way to withdraw one, so submit is disabled in flight rather
 * than trusting the server to deduplicate — a second press is a second email,
 * not a retry.
 *
 * Separate from the edit modal on purpose. Invite carries `email` and
 * `branch_ids` and no `status`; edit carries `status`, may never send
 * `branch_ids`, and sends a diff. One component would be two disjoint field
 * sets behind an `isEdit` flag.
 *
 * Validators mirror `inviteProfileSchema` to the character, which is what makes
 * a 400 from this form meaningful: it means the client and the server have
 * drifted, not that somebody typed something odd.
 */
@Component({
  selector: 'app-invite-staff-modal',
  imports: [
    ModalComponent,
    LabelComponent,
    InputFieldComponent,
    SelectComponent,
    MultiSelectComponent,
    ReactiveFormsModule,
  ],
  templateUrl: './invite-staff-modal.component.html',
})
export class InviteStaffModalComponent {

  private readonly fb = inject(FormBuilder);
  private readonly staff = inject(StaffService);

  @Input() isOpen = false;

  /**
   * The branches the page already loaded for its column and its filter. The
   * modal does not fetch: two requests for one list would let the picker and
   * the table disagree about what exists.
   */
  @Input() branches: Branch[] = [];

  /**
   * Whether that load failed. A staff invite must name at least one branch, so
   * without options there is no invite to send — the form says so and blocks
   * submit rather than posting something that can only come back 400.
   */
  @Input() branchesFailed = false;

  @Output() invited = new EventEmitter<Profile>();
  @Output() cancelled = new EventEmitter<void>();

  /** A 404 means the options are stale; the page reloads them. */
  @Output() branchesStale = new EventEmitter<void>();

  /** Limits are the server's, to the character. */
  readonly form = this.fb.nonNullable.group({
    first_name: ['', [Validators.required, Validators.maxLength(80)]],
    middle_name: ['', [Validators.maxLength(80)]],
    last_name: ['', [Validators.required, Validators.maxLength(80)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(320)]],
    phone_no: ['', [Validators.pattern(PHONE_INPUT)]],
    role: ['staff' as TenantRole, [Validators.required]],
    branch_ids: [[] as string[], [branchesForStaff]],
  });

  submitting = false;

  /** A form-level banner. Field-level problems go on the control instead. */
  errorMessage: string | null = null;

  /** Set when the failure is worth a second try with the same values. */
  retryable = false;

  private attempted = false;
  private serverErrors: Partial<Record<ControlName, string>> = {};

  readonly roleOptions = [
    { value: 'staff', label: 'Staff' },
    { value: 'admin', label: 'Admin' },
  ];

  get branchOptions(): Option[] {
    return this.branches.map((branch) => ({
      value: branch.id,
      text: branch.branch_name,
    }));
  }

  get isStaffInvite(): boolean {
    return this.form.controls.role.value === 'staff';
  }

  /**
   * Whether Send has anything it could do. An invite that cannot name a branch
   * cannot succeed, so a failed options load disables it for a staff invite —
   * and only for a staff invite, because an admin never carries branches.
   */
  get canSubmit(): boolean {
    if (this.submitting) return false;
    return !(this.branchesFailed && this.isStaffInvite);
  }

  /** Reset when the modal opens, so a cancelled invite never leaks into the next. */
  ngOnChanges() {
    if (!this.isOpen) return;

    this.attempted = false;
    this.submitting = false;
    this.errorMessage = null;
    this.retryable = false;
    this.serverErrors = {};

    this.form.reset(EMPTY_FORM);
    this.form.controls.branch_ids.enable();
  }

  /**
   * Role drives whether branches are collectable at all.
   *
   * Switching to Admin **clears** the selection rather than disabling it with
   * the values still inside: a disabled control keeps its value, and sending
   * branches for an admin is a 400. Clearing is also the honest reading — an
   * admin is not branch-scoped, so there is nothing to remember.
   */
  onRoleChange(role: string) {
    this.form.controls.role.setValue(role as TenantRole);

    if (role === 'admin') {
      this.form.controls.branch_ids.setValue([]);
      this.form.controls.branch_ids.disable();
    } else {
      this.form.controls.branch_ids.enable();
    }

    this.clearServerError('branch_ids');
    this.form.controls.branch_ids.updateValueAndValidity();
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
    if (errors['email']) return 'Enter a valid email address.';
    if (errors['pattern'])
      return 'Enter a phone number using digits, spaces, dashes or parentheses.';
    if (errors['branchRequired'])
      return 'A staff member must be assigned at least one branch.';
    if (errors['maxBranches']) return 'Choose 50 branches or fewer.';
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

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    // Belt and braces: the button is already disabled in both cases, and an
    // invite sent twice is a second email rather than a repeated write.
    if (!this.canSubmit) return;

    this.submitting = true;

    this.staff.invite(this.body()).subscribe({
      next: (profile) => {
        this.submitting = false;
        this.invited.emit(profile);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  /**
   * Only the non-empty fields; `inviteProfileSchema` is `.strict()` and prefers
   * an absent key to `""`.
   *
   * `branch_ids` is always present, `[]` for an admin: that empty array is the
   * documented way of saying "not branch-scoped", and the server reads it as
   * such rather than as an oversight.
   */
  private body(): InviteStaffInput {
    const value = this.trimmed();

    return {
      first_name: value.first_name,
      last_name: value.last_name,
      email: value.email,
      role: this.form.controls.role.value,
      branch_ids: this.isStaffInvite ? this.form.getRawValue().branch_ids : [],
      ...(value.middle_name ? { middle_name: value.middle_name } : {}),
      // Exactly as typed: the server normalizes to E.164, and a second
      // normalizer here would be a second answer to the same question.
      ...(value.phone_no ? { phone_no: value.phone_no } : {}),
    };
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
      this.errorMessage = 'We could not send this invite. Please try again.';
      this.retryable = true;
      return;
    }

    switch (error.status) {
      case 409:
        // Two different causes — the address already has a profile *here*, or
        // it belongs to an account in another organization — and their next
        // actions are nothing alike. The server's own words are the only text
        // that tells them apart, so they are rendered verbatim.
        this.serverErrors = { email: error.message };
        return;

      case 403:
        // The staff-needs-a-branch rule, caught in the service rather than the
        // schema. Same cause as the 400 below and therefore the same field.
        this.serverErrors = { branch_ids: error.message };
        return;

      case 400:
        this.applyIssues(error);
        return;

      case 404:
        // A branch id that is no longer in this organization. The options in
        // hand are stale, so the page reloads them.
        this.serverErrors = {
          branch_ids: 'One of the selected branches is no longer available.',
        };
        this.branchesStale.emit();
        return;

      case 429:
        this.errorMessage = 'Too many attempts. Please wait a few minutes and try again.';
        this.retryable = true;
        return;

      default:
        // `INVITE_FAILED` is a 502 and lands here: Supabase would not send the
        // email, which is nothing the person typed. The form keeps its values
        // so the retry costs no re-typing.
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
      // Paths arrive prefixed with the request part: `body.branch_ids`.
      const field = issue.path.split('.').pop() as ControlName | undefined;
      if (field && field in this.form.controls) {
        found[field] = issue.message;
        matched = true;
      }
    }

    this.serverErrors = found;
    if (!matched) this.errorMessage = error.message;
  }
}

/** Matches `PHONE_INPUT_REGEX` in the server's `common/schema.ts`. */
const PHONE_INPUT = /^\+?[0-9][0-9\s\-().]{4,24}$/;

/**
 * `inviteProfileSchema`'s `.refine()`, client-side: a staff member must be
 * assigned at least one branch. Read off the sibling control rather than
 * rewired on every role change, so there is one place this rule lives.
 */
function branchesForStaff(control: AbstractControl): ValidationErrors | null {
  const selected = (control.value as string[] | null) ?? [];

  if (selected.length > 50) return { maxBranches: true };

  const role = control.parent?.get('role')?.value;
  if (role !== 'staff') return null;

  return selected.length > 0 ? null : { branchRequired: true };
}

type ControlName =
  | 'first_name'
  | 'middle_name'
  | 'last_name'
  | 'email'
  | 'phone_no'
  | 'role'
  | 'branch_ids';

const TEXT_CONTROLS = [
  'first_name',
  'middle_name',
  'last_name',
  'email',
  'phone_no',
] as const;

type TextControl = (typeof TEXT_CONTROLS)[number];

const EMPTY_FORM = {
  first_name: '',
  middle_name: '',
  last_name: '',
  email: '',
  phone_no: '',
  role: 'staff' as TenantRole,
  branch_ids: [] as string[],
};

const LABELS: Record<ControlName, string> = {
  first_name: 'First name',
  middle_name: 'Middle name',
  last_name: 'Last name',
  email: 'Email',
  phone_no: 'Phone number',
  role: 'Role',
  branch_ids: 'Branches',
};
