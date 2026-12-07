import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { clockTimeIn } from '../../../../core/time/school-day';
import { fullName, initials, STATUS_LABELS } from '../../../attendance/attendance-text';
import { AttendanceStatus } from '../../../attendance/attendance.types';
import { DashboardMark } from '../../dashboard.types';

const BADGES: Record<AttendanceStatus, string> = {
  present: 'bg-success-50 text-success-700 dark:bg-success-500/15 dark:text-success-500',
  absent: 'bg-error-50 text-error-700 dark:bg-error-500/15 dark:text-error-500',
  excused: 'bg-warning-50 text-warning-700 dark:bg-warning-500/15 dark:text-orange-400',
};

/** The day's latest marks. Unmarked is not absent, so it lists only what was marked. */
@Component({
  selector: 'app-today-marks',
  imports: [RouterLink],
  template: `
    <section aria-labelledby="today-title" class="h-full bg-white border border-gray-200 rounded-2xl dark:border-white/[0.05] dark:bg-white/[0.03]">
      <div class="flex items-start justify-between gap-3 px-5 pt-5 pb-3 lg:px-6">
        <div>
          <h3 id="today-title" class="font-semibold text-gray-800 dark:text-white/90">Today at the desk</h3>
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Latest marks first</p>
        </div>
        <a routerLink="/attendance" class="py-3 text-sm font-medium whitespace-nowrap text-brand-600 dark:text-brand-400">Open check-in</a>
      </div>

      @for (mark of marks(); track mark.id) {
        <div class="flex items-center gap-3 px-5 py-2 border-t border-gray-100 min-h-15 dark:border-white/[0.05] lg:px-6">
          <span aria-hidden="true" class="flex items-center justify-center flex-none font-semibold text-gray-700 bg-gray-100 rounded-full size-9 text-theme-xs dark:bg-gray-800 dark:text-white/90">{{ initialsOf(mark) }}</span>
          <span class="flex-auto min-w-0">
            <a [routerLink]="['/students', mark.student_id]" class="block text-sm font-medium text-gray-800 truncate dark:text-white/90">{{ nameOf(mark) }}</a>
            <span class="block text-gray-500 text-theme-xs dark:text-gray-400">{{ mark.branch_name }} · {{ time(mark) }}</span>
          </span>
          <span class="flex-none px-2.5 py-0.5 rounded-full text-theme-xs font-medium" [class]="badge(mark)">{{ statusLabel(mark) }}</span>
        </div>
      } @empty {
        <p class="px-5 py-8 text-sm text-center text-gray-500 border-t border-gray-100 dark:border-white/[0.05] dark:text-gray-400 lg:px-6">Nobody marked yet today at {{ scope() }}.</p>
      }
    </section>
  `,
})
export class TodayMarksComponent {
  readonly marks = input.required<DashboardMark[]>();
  readonly scope = input.required<string>();
  readonly timezone = input.required<string>();
  readonly locale = input.required<string>();

  readonly nameOf = (mark: DashboardMark) => fullName({ ...mark, middle_name: null });
  readonly initialsOf = (mark: DashboardMark) => initials({ ...mark, middle_name: null });
  readonly badge = (mark: DashboardMark) => BADGES[mark.status];
  readonly statusLabel = (mark: DashboardMark) => STATUS_LABELS[mark.status];
  readonly time = (mark: DashboardMark) => clockTimeIn(mark.marked_at, this.timezone(), this.locale());
}
