import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import {
  MultiSelectComponent,
  Option,
} from '../../../../../shared/components/form/multi-select/multi-select.component';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError, toIssues } from '../../../../../core/http/api.types';
import { Branch } from '../../../../branch/branch.types';
import { Profile } from '../../../staff.types';
import { StaffService } from '../../../services/staff.service';
import { displayName } from '../staff-table/staff-table.component';

/**
 * `PUT /profiles/:id/branches`.
 *
 * Its own dialog rather than a section of the edit modal, because replacing the
 * set *is* the operation and it is a separate call. One dialog firing `PATCH`
 * and then `PUT` can half-succeed — the name saved, the branch change lost —
 * and there is no honest way to report that in a single dialog.
 *
 * The multi-select is bound with `formControlName`, which is the whole reason
 * `MultiSelectComponent` became a `ControlValueAccessor`: this modal is
 * reopened for a different person constantly, and a selection that survived a
 * reopen would silently reassign the wrong person's branches.
 */
@Component({
  selector: 'app-manage-branches-modal',
  imports: [ModalComponent, MultiSelectComponent, ReactiveFormsModule],
  templateUrl: './manage-branches-modal.component.html',
})
export class ManageBranchesModalComponent {

  private readonly fb = inject(FormBuilder);
  private readonly staff = inject(StaffService);

  @Input() isOpen = false;

  /** The person whose assignments these are. */
  @Input() profile: Profile | null = null;

  /** The branches this organization has, from the page's one `GET /branches`. */
  @Input() branches: Branch[] = [];

  /** Whether that load failed. Without options there is nothing to assign. */
  @Input() branchesFailed = false;

  @Output() saved = new EventEmitter<Profile>();
  @Output() cancelled = new EventEmitter<void>();

  /** A 404 means the options are stale; the page reloads them. */
  @Output() branchesStale = new EventEmitter<void>();

  readonly form = this.fb.nonNullable.group({
    branch_ids: [[] as string[]],
  });

  submitting = false;
  errorMessage: string | null = null;
  fieldError: string | null = null;

  private attempted = false;

  get displayName(): string {
    return this.profile ? displayName(this.profile) : '';
  }

  get branchOptions(): Option[] {
    return this.branches.map((branch) => ({
      value: branch.id,
      text: branch.branch_name,
    }));
  }

  get selection(): string[] {
    return this.form.getRawValue().branch_ids;
  }

  /**
   * Whether the selection differs from what the person already has.
   *
   * Order is ignored: the picker appends in click order while the server
   * returns them in its own, so a straight array comparison would report a
   * change for a set nobody touched.
   */
  get hasChanged(): boolean {
    const current = [...(this.profile?.branch_ids ?? [])].sort();
    const next = [...this.selection].sort();
    return current.length !== next.length || current.some((id, i) => id !== next[i]);
  }

  /**
   * The whole set is sent every time, so an unchanged PUT is a pointless write
   * plus a cache invalidation on someone else's session.
   */
  get canSave(): boolean {
    if (this.submitting || !this.profile || this.branchesFailed) return false;
    return this.hasChanged;
  }

  /** Seeded on **every** open — the case `MultiSelectComponent`'s CVA exists for. */
  ngOnChanges() {
    if (!this.isOpen) return;

    this.attempted = false;
    this.submitting = false;
    this.errorMessage = null;
    this.fieldError = null;

    this.form.reset({ branch_ids: [...(this.profile?.branch_ids ?? [])] });
  }

  /** A refusal from a previous attempt is not about the current selection. */
  onSelectionChange() {
    this.fieldError = null;
  }

  showFieldError(): boolean {
    return !!this.fieldError || (this.attempted && this.selection.length === 0);
  }

  errorForBranches(): string | undefined {
    if (this.fieldError) return this.fieldError;
    if (this.attempted && this.selection.length === 0) {
      return 'A staff member must be assigned at least one branch.';
    }
    return undefined;
  }

  onSubmit() {
    this.attempted = true;
    this.errorMessage = null;
    this.fieldError = null;

    const profile = this.profile;
    if (!profile || this.submitting) return;

    // Blocked here rather than sent: the server answers 403 for an empty set,
    // and stating its own rule beats rendering a permission error for something
    // that is not a permission problem.
    if (this.selection.length === 0) return;

    if (!this.hasChanged) return;

    this.submitting = true;

    this.staff.replaceBranches(profile.id, this.selection).subscribe({
      next: (updated) => {
        this.submitting = false;
        this.saved.emit(updated);
      },
      error: (error: unknown) => this.onFailure(error),
    });
  }

  private onFailure(error: unknown) {
    this.submitting = false;

    if (!(error instanceof ApiError)) {
      this.errorMessage = 'We could not save these branches. Please try again.';
      return;
    }

    switch (error.status) {
      case 403:
        // The empty-set rule again, caught server-side. Not a permission
        // problem despite the status, so it goes on the field.
        this.fieldError = error.message;
        return;

      case 400:
        this.applyIssues(error);
        return;

      case 404:
        this.fieldError = 'One of the selected branches is no longer available.';
        this.branchesStale.emit();
        return;

      case 429:
        this.errorMessage = 'Too many attempts. Please wait a few minutes and try again.';
        return;

      default:
        this.errorMessage = error.message;
        return;
    }
  }

  private applyIssues(error: ApiError) {
    const issues = toIssues(error.details);
    const onBranches = issues.find((issue) => issue.path.endsWith('branch_ids'));

    if (onBranches) this.fieldError = onBranches.message;
    else this.errorMessage = error.message;
  }
}
