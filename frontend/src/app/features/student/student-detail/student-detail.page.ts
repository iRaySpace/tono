import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiError } from '../../../core/http/api.types';
import { Branch } from '../../branch/branch.types';
import { BranchService } from '../../branch/services/branch.service';
import { StudentBalanceComponent } from '../../payment/student-balance/student-balance.component';
import { StudentFeesComponent } from '../../payment/student-fees/student-fees.component';
import { StudentPaymentsComponent } from '../../payment/student-payments/student-payments.component';
import { Student, StudentDetail } from '../student.types';
import { StudentService } from '../services/student.service';
import { StudentFormModalComponent } from '../students/components/student-form-modal/student-form-modal.component';
import { formatBirthdate } from '../students/components/student-table/student-table.component';

/**
 * `/students/:id`. One request carries the student *and* both relationships,
 * which is why this page exists at all rather than being a third modal.
 *
 * **Branches and Guardians are read-only here.** The payload carries them, so
 * hiding them would be a page that knows less than it does — but every control
 * that changes them belongs to `student-enrollment` and `student-guardians`,
 * the two modules this route was built to host. Adding one early would make
 * this module's acceptance criteria untestable.
 *
 * The save path is the subtle part. `PATCH /students/:id` answers with a plain
 * `Student` — no `branches`, no `guardians` — so the response is **merged**
 * into the loaded detail rather than assigned over it. Assigning would empty
 * both sections on a successful save, which is the kind of bug that looks like
 * data loss to whoever is watching.
 */
@Component({
  selector: 'app-student-detail',
  imports: [
    RouterLink,
    StudentFormModalComponent,
    StudentBalanceComponent,
    StudentFeesComponent,
    StudentPaymentsComponent,
  ],
  templateUrl: './student-detail.page.html',
})
export class StudentDetailPage {

  private readonly students = inject(StudentService);
  private readonly branches = inject(BranchService);
  private readonly route = inject(ActivatedRoute);

  readonly student = signal<StudentDetail | null>(null);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  /**
   * A 404. Another school's student and one enrolled only at branches this
   * person is not assigned to arrive as the same status, deliberately: the id
   * space must not confirm records the caller may not see. So the copy says
   * "not found" and never "no access".
   */
  readonly notFound = signal(false);

  /** A 403 — zero branch assignments, exactly as on the list. */
  readonly notAssigned = signal(false);

  readonly formOpen = signal(false);
  readonly notice = signal<string | null>(null);

  readonly branchOptions = signal<Branch[]>([]);
  readonly branchOptionsFailed = signal(false);

  readonly formatBirthdate = formatBirthdate;

  relationshipLabel(value: string): string {
    return RELATIONSHIP_LABELS[value] ?? value;
  }

  enrollmentStatusLabel(value: string): string {
    return ENROLLMENT_STATUS_LABELS[value] ?? value;
  }

  guardianName(guardian: { first_name: string; middle_name: string | null; last_name: string }): string {
    return [guardian.first_name, guardian.middle_name, guardian.last_name]
      .filter(Boolean)
      .join(' ');
  }

  readonly fullName = computed(() => {
    const student = this.student();
    if (!student) return '';
    return [student.first_name, student.middle_name, student.last_name]
      .filter(Boolean)
      .join(' ');
  });

  private readonly id = this.route.snapshot.paramMap.get('id') ?? '';

  constructor() {
    this.load();
    this.loadBranchOptions();
  }

  load() {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.notFound.set(false);
    this.notAssigned.set(false);

    this.students.get(this.id).subscribe({
      next: (student) => {
        this.loading.set(false);
        this.student.set(student);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.student.set(null);

        if (error instanceof ApiError) {
          if (error.status === 404) {
            this.notFound.set(true);
            return;
          }
          if (error.status === 403) {
            this.notAssigned.set(true);
            return;
          }
          this.errorMessage.set(error.message);
          return;
        }

        this.errorMessage.set('We could not load this student. Please try again.');
      },
    });
  }

  openEdit() {
    this.notice.set(null);
    this.formOpen.set(true);
  }

  closeForm() {
    this.formOpen.set(false);
  }

  /**
   * Merge, never assign. The `PATCH` response is a plain `Student`, so spreading
   * it over the loaded detail keeps `branches` and `guardians` — the two things
   * this page shows that the response does not carry.
   */
  onSaved(saved: Student) {
    this.closeForm();
    this.student.update((current) => (current ? { ...current, ...saved } : current));
    this.notice.set('Saved changes.');
  }

  /**
   * Options for the edit form. The picker itself is create-only, so this is
   * only here to keep the modal's inputs honest — and a failure changes nothing
   * on this page.
   */
  private loadBranchOptions() {
    this.branches.list({ page: 1, limit: 100 }).subscribe({
      next: (result) => this.branchOptions.set(result.items),
      error: () => this.branchOptionsFailed.set(true),
    });
  }
}

/** Wire values are lowercase; these are what a person reads. */
export const RELATIONSHIP_LABELS: Record<string, string> = {
  mother: 'Mother',
  father: 'Father',
  grandparent: 'Grandparent',
  sibling: 'Sibling',
  guardian: 'Guardian',
  other: 'Other',
};

export const ENROLLMENT_STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  inactive: 'Inactive',
  transferred: 'Transferred',
};
