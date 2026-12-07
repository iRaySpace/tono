import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { NOW, clockTimeIn, formatSchoolDay, todayIn } from '../../../core/time/school-day';
import { Branch } from '../../branch/branch.types';
import { BranchService } from '../../branch/services/branch.service';
import { Student } from '../../student/student.types';
import {
  STATUS_LABELS,
  fullName,
  initials,
  searchKey,
  searchableName,
  writeFailure,
} from '../attendance-text';
import { AttendanceMark, AttendanceStatus } from '../attendance.types';
import { AttendanceService } from '../services/attendance.service';
import {
  MarkChange,
  MarkDialogComponent,
} from './components/mark-dialog/mark-dialog.component';

/** Results shown at once. Past six, typing another letter is faster than scrolling. */
const MAX_RESULTS = 6;

/** One settled load of a branch's day — `switchMap` needs a single type. */
type DayLoad =
  | { ok: true; roster: Student[]; marks: AttendanceMark[] }
  | { ok: false; error: unknown };

/** What the last action replaced, so Undo can put exactly that back. */
interface UndoStep {
  branchId: string;
  date: string;
  studentId: string;
  previous: AttendanceMark | null;
}

interface Notice {
  tone: 'success' | 'error' | 'info';
  text: string;
  undo: UndoStep | null;
}

/**
 * `/attendance`: the front desk checking students in one at a time, as they
 * arrive. Not a register to fill in — a name box and one button.
 *
 * Three rules shape it:
 *
 * - **The day is the school's,** worked out in `organization.timezone` when the
 *   branch loads and again before every write, so a desk left open overnight
 *   cannot check the morning's students in to yesterday.
 * - **Search is local.** The whole active roster loads with the branch, and
 *   matching runs in the browser on every keystroke, accents and all. A front
 *   desk types fast; a request per letter would be the slowest part of the job.
 * - **Every action saves at once.** There is no Save; the confirmation carries
 *   an Undo instead, and Undo puts back exactly what the action replaced.
 *
 * Nobody is ever marked absent by default. With no lesson schedules, Tono
 * cannot know who was expected, so "not checked in yet" stays just that.
 */
@Component({
  selector: 'app-check-in',
  imports: [MarkDialogComponent],
  templateUrl: './check-in.page.html',
})
export class CheckInPage {

  private readonly attendance = inject(AttendanceService);
  private readonly branchService = inject(BranchService);
  private readonly session = inject(SessionStore);
  private readonly now = inject(NOW);

  // `appGuard` keeps anyone without an organization off this screen; the
  // fallbacks only keep the types honest.
  private readonly timeZone = computed(() => this.session.organization()?.timezone ?? 'UTC');
  private readonly locale = computed(() => this.session.organization()?.locale ?? 'en-US');

  readonly branches = signal<Branch[]>([]);
  readonly branchesLoading = signal(true);
  readonly branchesError = signal<string | null>(null);

  /**
   * A staff account with no branch assignments — a 403 from `GET /branches` or
   * from the day itself. A state rather than an error, with no Retry, exactly
   * as on Branches and Students.
   */
  readonly notAssigned = signal(false);

  readonly branchId = signal<string | null>(null);
  readonly branchName = computed(
    () => this.branches().find((branch) => branch.id === this.branchId())?.branch_name ?? '',
  );

  /** The day on screen, `YYYY-MM-DD`. Writes compare it with a fresh `todayIn`. */
  readonly day = signal('');
  readonly dayLabel = computed(() => (this.day() ? formatSchoolDay(this.day(), this.locale()) : ''));

  readonly roster = signal<Student[]>([]);
  readonly marks = signal<AttendanceMark[]>([]);
  readonly dayLoading = signal(false);
  readonly dayError = signal<string | null>(null);

  readonly query = signal('');

  /** Students with a write in flight. A second press does nothing until it lands. */
  readonly pending = signal<ReadonlySet<string>>(new Set());

  readonly notice = signal<Notice | null>(null);
  readonly undoing = signal(false);

  /** The student the dialog is open for, or `null`. */
  readonly dialogStudent = signal<Student | null>(null);

  readonly markByStudent = computed(
    () => new Map(this.marks().map((mark) => [mark.student_id, mark])),
  );

  readonly rosterById = computed(
    () => new Map(this.roster().map((student) => [student.id, student])),
  );

  readonly dialogMark = computed(() => {
    const student = this.dialogStudent();
    return student ? (this.markByStudent().get(student.id) ?? null) : null;
  });

  /** Everyone whose name contains what was typed — first, middle or last. */
  readonly matches = computed(() => {
    const key = searchKey(this.query());
    if (!key) return [];
    return this.roster().filter((student) => searchableName(student).includes(key));
  });

  readonly results = computed(() =>
    this.matches()
      .slice(0, MAX_RESULTS)
      .map((student) => ({ student, mark: this.markByStudent().get(student.id) ?? null })),
  );

  readonly moreMatches = computed(() => Math.max(0, this.matches().length - MAX_RESULTS));

  readonly todaysMarks = computed(() =>
    [...this.marks()].sort((a, b) => b.marked_at.localeCompare(a.marked_at)),
  );

  readonly counts = computed(() => {
    const counts: Record<AttendanceStatus, number> = { present: 0, absent: 0, excused: 0 };
    for (const mark of this.marks()) counts[mark.status] += 1;
    return counts;
  });

  readonly statusLabels = STATUS_LABELS;
  readonly fullName = fullName;
  readonly initials = initials;

  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('search');

  /** Branch ids to load. One `switchMap` behind it, so a fast switch drops the slow answer. */
  private readonly loads = new Subject<string>();

  constructor() {
    this.loads
      .pipe(
        tap(() => {
          this.dayLoading.set(true);
          this.dayError.set(null);
          this.day.set(this.today());
        }),
        // Roster and marks arrive together or not at all: one branch's marks
        // can never be shown against another branch's students.
        switchMap((branchId) =>
          forkJoin({
            roster: this.attendance.roster(branchId),
            marks: this.attendance.day(branchId, this.day()),
          }).pipe(
            map(({ roster, marks }): DayLoad => ({ ok: true, roster, marks })),
            catchError((error: unknown) => of<DayLoad>({ ok: false, error })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this.applyDay(result));

    this.loadBranches();
  }

  loadBranches() {
    this.branchesLoading.set(true);
    this.branchesError.set(null);
    this.notAssigned.set(false);

    this.branchService.list({ page: 1, limit: 100 }).subscribe({
      next: ({ items }) => {
        this.branchesLoading.set(false);
        this.branches.set(items);
        if (items.length > 0) this.selectBranch(items[0].id);
      },
      error: (error: unknown) => {
        this.branchesLoading.set(false);
        if (error instanceof ApiError && error.status === 403) {
          this.notAssigned.set(true);
          return;
        }
        this.branchesError.set(
          error instanceof ApiError ? error.message : 'We could not load your branches. Please try again.',
        );
      },
    });
  }

  selectBranch(branchId: string) {
    this.branchId.set(branchId);
    this.query.set('');
    // An Undo always belongs to the branch it was offered on.
    this.notice.set(null);
    this.dialogStudent.set(null);
    this.loads.next(branchId);
  }

  onBranchChange(event: Event) {
    this.selectBranch((event.target as HTMLSelectElement).value);
  }

  reloadDay() {
    const branchId = this.branchId();
    if (branchId) this.loads.next(branchId);
  }

  onSearchInput(event: Event) {
    this.query.set((event.target as HTMLInputElement).value);
  }

  checkIn(student: Student) {
    const branchId = this.branchId();
    if (!branchId || this.pending().has(student.id) || this.dayRolledOver()) return;

    const date = this.day();
    const previous = this.markByStudent().get(student.id) ?? null;
    const typed = this.query();
    this.setPending(student.id, true);

    this.attendance.mark(branchId, date, student.id, { status: 'present', note: null }).subscribe({
      next: (mark) => {
        this.setPending(student.id, false);
        this.upsert(mark);
        // Ready for the next arrival — unless someone has already started typing them.
        if (this.query() === typed) this.query.set('');
        this.searchBox()?.nativeElement.focus();
        this.notice.set({
          tone: 'success',
          text: this.describe(student, mark),
          undo: { branchId, date, studentId: student.id, previous },
        });
      },
      error: (error: unknown) => {
        this.setPending(student.id, false);
        this.notice.set({ tone: 'error', text: writeFailure(error, fullName(student)), undo: null });
      },
    });
  }

  openDialog(student: Student) {
    if (this.dayRolledOver()) return;
    this.dialogStudent.set(student);
  }

  closeDialog() {
    this.dialogStudent.set(null);
  }

  onMarkChanged(change: MarkChange) {
    const student = this.dialogStudent();
    const branchId = this.branchId();
    this.dialogStudent.set(null);
    if (!student || !branchId) return;

    const undo: UndoStep = {
      branchId,
      date: change.date,
      studentId: student.id,
      previous: change.previous,
    };

    if (change.mark) {
      this.upsert(change.mark);
      this.notice.set({ tone: 'success', text: this.describe(student, change.mark), undo });
    } else {
      this.drop(branchId, change.date, student.id);
      this.notice.set({
        tone: 'success',
        text: `Removed today’s mark for ${fullName(student)}.`,
        undo,
      });
    }
  }

  /** Puts back whatever the last action replaced: the earlier mark, or nothing. */
  undo() {
    const step = this.notice()?.undo;
    if (!step || this.undoing()) return;
    this.undoing.set(true);

    const done = () => {
      this.undoing.set(false);
      this.notice.set({ tone: 'success', text: 'Undone.', undo: null });
    };
    const failed = (error: unknown) => {
      this.undoing.set(false);
      // The step stays, so a passing failure can be undone again.
      this.notice.set({ tone: 'error', text: writeFailure(error, this.nameFor(step.studentId)), undo: step });
    };

    if (step.previous) {
      const { status, note } = step.previous;
      this.attendance.mark(step.branchId, step.date, step.studentId, { status, note }).subscribe({
        next: (mark) => {
          this.upsert(mark);
          done();
        },
        error: failed,
      });
      return;
    }

    this.attendance.clear(step.branchId, step.date, step.studentId).subscribe({
      next: () => {
        this.drop(step.branchId, step.date, step.studentId);
        done();
      },
      error: failed,
    });
  }

  dismissNotice() {
    this.notice.set(null);
  }

  clock(instant: string): string {
    return clockTimeIn(instant, this.timeZone(), this.locale());
  }

  /** The line under a search result: where this student stands today. */
  stateLine(mark: AttendanceMark | null): string {
    if (!mark) return 'Not checked in yet';
    if (mark.status === 'present') return `Checked in at ${this.clock(mark.marked_at)}`;
    const label = mark.status === 'absent' ? 'Marked absent today' : 'Excused today';
    return mark.note ? `${label} · ${mark.note}` : label;
  }

  stateTone(mark: AttendanceMark | null): string {
    return mark ? TONES[mark.status] : 'text-gray-500 dark:text-gray-400';
  }

  /** The line under a name in Today. */
  detailLine(mark: AttendanceMark): string {
    if (mark.status === 'present') return `Checked in at ${this.clock(mark.marked_at)}`;
    const at = `Marked at ${this.clock(mark.marked_at)}`;
    return mark.note ? `${at} · ${mark.note}` : at;
  }

  /** The roster's copy of the name, or the mark's own if the student has since left the branch. */
  nameOf(mark: AttendanceMark): string {
    const student = this.rosterById().get(mark.student_id);
    return student ? fullName(student) : `${mark.student_first_name} ${mark.student_last_name}`;
  }

  initialsOf(mark: AttendanceMark): string {
    const student = this.rosterById().get(mark.student_id);
    return initials(
      student ?? { first_name: mark.student_first_name, middle_name: null, last_name: mark.student_last_name },
    );
  }

  studentFor(mark: AttendanceMark): Student | null {
    return this.rosterById().get(mark.student_id) ?? null;
  }

  badgeClasses(status: AttendanceStatus): string {
    return BADGES[status];
  }

  noticeClasses(tone: Notice['tone']): string {
    return NOTICE_TONES[tone];
  }

  isPending(student: Student): boolean {
    return this.pending().has(student.id);
  }

  private applyDay(result: DayLoad) {
    this.dayLoading.set(false);

    if (result.ok) {
      this.roster.set(result.roster);
      this.marks.set(result.marks);
      return;
    }

    this.roster.set([]);
    this.marks.set([]);

    if (result.error instanceof ApiError && result.error.status === 403) {
      this.notAssigned.set(true);
      return;
    }

    this.dayError.set(
      result.error instanceof ApiError
        ? result.error.message
        : 'We could not load this branch. Please try again.',
    );
  }

  /**
   * True when midnight has passed at the school since this day loaded. Then
   * nothing is written: the new day loads, and the screen says so. A desk left
   * open overnight must not check the morning's students in to yesterday.
   */
  private dayRolledOver(): boolean {
    const today = this.today();
    if (today === this.day()) return false;

    this.notice.set({
      tone: 'info',
      text: `It is now ${formatSchoolDay(today, this.locale())}, so the new day has been loaded. Nothing was saved; please try again.`,
      undo: null,
    });
    this.reloadDay();
    return true;
  }

  private today(): string {
    return todayIn(this.timeZone(), this.now());
  }

  private describe(student: Student, mark: AttendanceMark): string {
    const name = fullName(student);
    if (mark.status === 'present') return `${name} checked in at ${this.clock(mark.marked_at)}.`;
    return `${name} marked ${STATUS_LABELS[mark.status].toLowerCase()} for today.`;
  }

  private nameFor(studentId: string): string {
    const student = this.rosterById().get(studentId);
    return student ? fullName(student) : 'this student';
  }

  /** Applies a saved mark — unless the screen has moved to another branch or day since it was sent. */
  private upsert(mark: AttendanceMark) {
    if (mark.branch_id !== this.branchId() || mark.date !== this.day()) return;
    this.marks.update((marks) => [mark, ...marks.filter((m) => m.student_id !== mark.student_id)]);
  }

  private drop(branchId: string, date: string, studentId: string) {
    if (branchId !== this.branchId() || date !== this.day()) return;
    this.marks.update((marks) => marks.filter((m) => m.student_id !== studentId));
  }

  private setPending(studentId: string, on: boolean) {
    this.pending.update((ids) => {
      const next = new Set(ids);
      if (on) next.add(studentId);
      else next.delete(studentId);
      return next;
    });
  }
}

const TONES: Record<AttendanceStatus, string> = {
  present: 'text-success-700 dark:text-success-500',
  absent: 'text-error-700 dark:text-error-400',
  excused: 'text-warning-700 dark:text-warning-500',
};

const BADGES: Record<AttendanceStatus, string> = {
  present: 'bg-success-50 text-success-700 dark:bg-success-500/15 dark:text-success-500',
  absent: 'bg-error-50 text-error-700 dark:bg-error-500/15 dark:text-error-400',
  excused: 'bg-warning-50 text-warning-700 dark:bg-warning-500/15 dark:text-warning-500',
};

const NOTICE_TONES: Record<Notice['tone'], string> = {
  success:
    'border-success-200 bg-success-50 text-success-800 dark:border-success-500/30 dark:bg-success-500/15 dark:text-success-500',
  error:
    'border-error-200 bg-error-50 text-error-700 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-400',
  info:
    'border-blue-light-200 bg-blue-light-50 text-blue-light-800 dark:border-blue-light-500/30 dark:bg-blue-light-500/15 dark:text-blue-light-500',
};
