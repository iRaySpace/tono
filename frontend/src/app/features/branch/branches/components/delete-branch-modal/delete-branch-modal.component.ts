import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError } from '../../../../../core/http/api.types';
import { Branch } from '../../../branch.types';
import { BranchService } from '../../../services/branch.service';

/**
 * Confirming a hard delete. Branches are not soft-deleted, so there is nothing
 * to undo afterwards and the copy says so plainly.
 *
 * The 409 here means "people are still enrolled", and the server's message
 * names how many — so it is shown verbatim rather than replaced with something
 * friendlier that would drop the number. It is a *different* 409 from the one
 * the form modal handles; they are told apart by which call failed.
 */
@Component({
  selector: 'app-delete-branch-modal',
  imports: [ModalComponent],
  templateUrl: './delete-branch-modal.component.html',
})
export class DeleteBranchModalComponent {

  private readonly branches = inject(BranchService);

  @Input() isOpen = false;
  @Input() branch: Branch | null = null;

  @Output() deleted = new EventEmitter<Branch>();
  @Output() cancelled = new EventEmitter<void>();

  submitting = false;
  errorMessage: string | null = null;

  /** A refusal from a previous attempt is not about this one. */
  ngOnChanges() {
    if (!this.isOpen) return;
    this.submitting = false;
    this.errorMessage = null;
  }

  confirm() {
    const branch = this.branch;
    if (!branch || this.submitting) return;

    this.submitting = true;
    this.errorMessage = null;

    this.branches.remove(branch.id).subscribe({
      next: () => {
        this.submitting = false;
        this.deleted.emit(branch);
      },
      error: (error: unknown) => {
        this.submitting = false;

        if (error instanceof ApiError) {
          // 409 keeps the modal open with the row intact: the person has to go
          // and move those enrollments before this can succeed.
          this.errorMessage =
            error.status === 404 ? 'That branch is no longer available.' : error.message;
          return;
        }

        this.errorMessage = 'We could not delete this branch. Please try again.';
      },
    });
  }
}
