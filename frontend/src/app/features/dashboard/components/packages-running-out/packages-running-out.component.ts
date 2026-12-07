import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { balanceLessonsLabel } from '../../../payment/fee-format';
import { BalanceRow } from '../../../payment/fee.types';

/** Students about to need a new package, in the Balances page's wording. */
@Component({
  selector: 'app-packages-running-out',
  imports: [RouterLink],
  template: `
    <section aria-labelledby="packages-title" class="h-full bg-white border border-gray-200 rounded-2xl dark:border-white/[0.05] dark:bg-white/[0.03]">
      <div class="px-5 pt-5 pb-3 lg:px-6">
        <h3 id="packages-title" class="font-semibold text-gray-800 dark:text-white/90">Packages running out</h3>
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">2 lessons or fewer, or expiring within 14 days</p>
      </div>

      @for (row of rows(); track row.student_id) {
        <div class="flex items-center justify-between gap-3 px-5 py-2 border-t border-gray-100 min-h-15 dark:border-white/[0.05] lg:px-6">
          <span class="min-w-0">
            <a [routerLink]="['/students', row.student_id]" class="block text-sm font-medium text-gray-800 dark:text-white/90">{{ row.last_name }}, {{ row.first_name }}</a>
            <span class="block text-gray-500 text-theme-xs dark:text-gray-400">{{ branchNames(row) }}</span>
          </span>
          <span class="flex-none text-sm text-right text-gray-700 dark:text-gray-300">{{ lessons(row) }}</span>
        </div>
      } @empty {
        <p class="px-5 py-8 text-sm text-center text-gray-500 border-t border-gray-100 dark:border-white/[0.05] dark:text-gray-400 lg:px-6">No packages running out at {{ scope() }}.</p>
      }
    </section>
  `,
})
export class PackagesRunningOutComponent {
  readonly rows = input.required<BalanceRow[]>();
  readonly scope = input.required<string>();

  readonly lessons = balanceLessonsLabel;
  readonly branchNames = (row: BalanceRow) => row.branches.map((branch) => branch.branch_name).join(', ');
}
