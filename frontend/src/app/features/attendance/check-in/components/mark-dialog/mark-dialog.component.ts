import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ModalComponent } from '../../../../../shared/components/ui/modal/modal.component';
import { Student } from '../../../../student/student.types';
import { STATUS_LABELS, fullName, writeFailure } from '../../../attendance-text';
import { AttendanceMark, AttendanceStatus } from '../../../attendance.types';
import { AttendanceService } from '../../../services/attendance.service';

/** What the dialog did, so the page can show it and offer to undo it. */
export interface MarkChange {
  date: string;
  /** The mark this replaced, or `null` if there was none. Undo puts this back. */
  previous: AttendanceMark | null;
  /** The saved mark, or `null` when it was removed. */
  mark: AttendanceMark | null;
}

/** `note` on the proposed `PUT`: trimmed, at most this long. */
const NOTE_MAX = 200;

/**
 * Everything that is not a plain check-in: absent or excused with a reason,
 * changing a mark, removing one. It does its own write and emits the result,
 * the shape `student-form-modal` set, so the page only has to record it.
 *
 * Status is required and nothing is preselected for a student with no mark.
 * The front desk opens this when a parent calls, and a default would let a
 * hurried Save record the wrong thing.
 */
@Component({
  selector: 'app-mark-dialog',
  imports: [ModalComponent, ReactiveFormsModule],
  templateUrl: './mark-dialog.component.html',
})
export class MarkDialogComponent implements OnChanges {

  private readonly attendance = inject(AttendanceService);

  @Input() isOpen = false;
  @Input() student: Student | null = null;
  /** The student's mark for the day, if any. */
  @Input() current: AttendanceMark | null = null;
  @Input() branchId: string | null = null;
  @Input() branchName = '';
  /** The day being marked, `YYYY-MM-DD`: the page's, so it can never drift. */
  @Input() date = '';

  @Output() changed = new EventEmitter<MarkChange>();
  @Output() cancelled = new EventEmitter<void>();

  readonly options = (Object.keys(STATUS_LABELS) as AttendanceStatus[]).map((value) => ({
    value,
    label: STATUS_LABELS[value],
  }));

  status: AttendanceStatus | null = null;
  readonly note = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(NOTE_MAX)],
  });

  submitting = false;
  attempted = false;
  errorMessage: string | null = null;

  get studentName(): string {
    return this.student ? fullName(this.student) : '';
  }

  /** A reason only means something for a student who did not come. */
  get asksReason(): boolean {
    return this.status === 'absent' || this.status === 'excused';
  }

  /**
   * Reset on opening, and only then. Re-running this whenever any input
   * changed would wipe a half-typed reason if the page re-rendered underneath.
   */
  ngOnChanges(changes: SimpleChanges) {
    if (!this.isOpen || !(changes['isOpen'] || changes['student'])) return;

    this.status = this.current?.status ?? null;
    this.note.reset(this.current?.note ?? '');
    this.submitting = false;
    this.attempted = false;
    this.errorMessage = null;
  }

  /** Pressing the chosen status again clears it; Save then refuses. */
  pick(status: AttendanceStatus) {
    this.status = this.status === status ? null : status;
    if (!this.asksReason) this.note.reset('');
  }

  save() {
    this.attempted = true;
    this.errorMessage = null;

    const { student, branchId, status } = this;
    if (!student || !branchId || this.submitting || !status || this.note.invalid) return;

    const note = this.asksReason ? this.note.value.trim() || null : null;
    const previous = this.current;
    this.submitting = true;

    this.attendance.mark(branchId, this.date, student.id, { status, note }).subscribe({
      next: (mark) => {
        this.submitting = false;
        this.changed.emit({ date: this.date, previous, mark });
      },
      error: (error: unknown) => {
        this.submitting = false;
        this.errorMessage = writeFailure(error, fullName(student));
      },
    });
  }

  remove() {
    const { student, branchId, current } = this;
    if (!student || !branchId || !current || this.submitting) return;

    this.submitting = true;
    this.errorMessage = null;

    this.attendance.clear(branchId, this.date, student.id).subscribe({
      next: () => {
        this.submitting = false;
        this.changed.emit({ date: this.date, previous: current, mark: null });
      },
      error: (error: unknown) => {
        this.submitting = false;
        this.errorMessage = writeFailure(error, fullName(student));
      },
    });
  }

  statusClasses(value: AttendanceStatus): string {
    return this.status === value ? SELECTED[value] : UNSELECTED;
  }
}

/**
 * Filled when chosen. The three differ in lightness as well as hue, so they
 * stay apart for anyone who cannot tell green from red; the label and icon
 * carry the meaning regardless.
 */
const SELECTED: Record<AttendanceStatus, string> = {
  present: 'border-success-700 bg-success-700 text-white',
  absent: 'border-error-800 bg-error-800 text-white',
  excused: 'border-warning-500 bg-warning-500 text-gray-900',
};

const UNSELECTED =
  'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-white/[0.03]';
