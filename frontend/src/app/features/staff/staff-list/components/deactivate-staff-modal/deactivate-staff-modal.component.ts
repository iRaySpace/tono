import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError } from '../../../../../core/http/api.types';
import { Profile } from '../../../staff.types';
import { StaffService } from '../../../services/staff.service';
import { displayName } from '../staff-table/staff-table.component';

/**
 * Confirming a deactivation.
 *
 * `DELETE /profiles/:id` sets `status = 'inactive'` and nothing else — the row
 * survives so that every class, session and attendance record that will
 * reference this person keeps resolving. **The word "delete" appears nowhere in
 * this dialog**, because saying it would describe an operation the API does not
 * offer and cannot be asked for.
 *
 * The 409 here means "this is the last active admin". It keeps the modal open
 * with the row intact, and it is rendered verbatim: the server's message names
 * the remedy, and nothing composed here would say it better.
 */
@Component({
  selector: 'app-deactivate-staff-modal',
  imports: [ModalComponent],
  templateUrl: './deactivate-staff-modal.component.html',
})
export class DeactivateStaffModalComponent {

  private readonly staff = inject(StaffService);

  @Input() isOpen = false;
  @Input() profile: Profile | null = null;

  @Output() deactivated = new EventEmitter<Profile>();
  @Output() cancelled = new EventEmitter<void>();

  submitting = false;
  errorMessage: string | null = null;

  get displayName(): string {
    return this.profile ? displayName(this.profile) : '';
  }

  /** A refusal from a previous attempt is not about this one. */
  ngOnChanges() {
    if (!this.isOpen) return;
    this.submitting = false;
    this.errorMessage = null;
  }

  confirm() {
    const profile = this.profile;
    if (!profile || this.submitting) return;

    this.submitting = true;
    this.errorMessage = null;

    this.staff.deactivate(profile.id).subscribe({
      next: () => {
        this.submitting = false;
        this.deactivated.emit(profile);
      },
      error: (error: unknown) => {
        this.submitting = false;

        if (error instanceof ApiError) {
          // A 409 leaves the modal open and the row where it is: someone has to
          // promote another admin before this can succeed.
          this.errorMessage =
            error.status === 404 ? 'That account is no longer available.' : error.message;
          return;
        }

        this.errorMessage = 'We could not deactivate this account. Please try again.';
      },
    });
  }
}
