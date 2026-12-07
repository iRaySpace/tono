import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { ApiError } from '../../../../../core/http/api.types';
import { Student } from '../../../student.types';
import { StudentService } from '../../../services/student.service';

/**
 * Confirming a **soft** delete — which is why the copy is careful.
 *
 * `DELETE /students/:id` sets `deleted_at` and every list filters it out. The
 * row itself survives, so every enrollment, session and attendance record that
 * references this student keeps resolving. Two things follow: the wording must
 * not say "permanently", because nothing is destroyed; and it must not offer to
 * restore, because no screen in this app can.
 *
 * Unlike `delete-branch-modal` there is no meaningful 409 here — nothing blocks
 * removing a student — so any failure is shown as it arrives.
 */
@Component({
  selector: 'app-delete-student-modal',
  imports: [ModalComponent],
  templateUrl: './delete-student-modal.component.html',
})
export class DeleteStudentModalComponent {

  private readonly students = inject(StudentService);

  @Input() isOpen = false;
  @Input() student: Student | null = null;

  @Output() deleted = new EventEmitter<Student>();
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
    const student = this.student;
    // The `submitting` guard is the double-click guard: the server would honour
    // a second DELETE, and the second answer would arrive after the dialog had
    // already closed.
    if (!student || this.submitting) return;

    this.submitting = true;
    this.errorMessage = null;

    this.students.remove(student.id).subscribe({
      next: () => {
        this.submitting = false;
        this.deleted.emit(student);
      },
      error: (error: unknown) => {
        this.submitting = false;

        if (error instanceof ApiError) {
          this.errorMessage =
            error.status === 404
              ? 'That student is no longer available.'
              : error.message;
          return;
        }

        this.errorMessage = 'We could not remove this student. Please try again.';
      },
    });
  }
}
