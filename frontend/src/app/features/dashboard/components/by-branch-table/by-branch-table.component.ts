import { Component, input } from '@angular/core';

export interface ByBranchRow {
  branch_id: string;
  branch_name: string;
  active_students: number;
  present: number;
  /** Already formatted. */
  collected: string;
  /** `—` while the balances are missing. */
  owing: string;
}

/** One row a branch. Each cell is the server's; the table has no totals row to add up. */
@Component({
  selector: 'app-by-branch-table',
  template: `
    <section aria-labelledby="branch-title" class="bg-white border border-gray-200 rounded-2xl dark:border-white/[0.05] dark:bg-white/[0.03]">
      <div class="px-5 pt-5 pb-3 lg:px-6">
        <h3 id="branch-title" class="font-semibold text-gray-800 dark:text-white/90">By branch</h3>
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">A student enrolled at two branches counts once in each row</p>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[620px] text-sm">
          <thead>
            <tr class="text-right text-gray-500 border-t border-gray-100 text-theme-xs dark:border-white/[0.05] dark:text-gray-400">
              <th scope="col" class="py-2.5 pl-5 pr-3 font-medium text-left lg:pl-6">Branch</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Active students</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Checked in today</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Collected this month</th>
              <th scope="col" class="py-2.5 pl-3 pr-5 font-medium lg:pr-6">Students who owe</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.branch_id) {
              <tr class="text-right text-gray-700 border-t border-gray-100 tabular-nums dark:border-white/[0.05] dark:text-gray-300">
                <th scope="row" class="py-3 pl-5 pr-3 font-medium text-left text-gray-800 dark:text-white/90 lg:pl-6">{{ row.branch_name }}</th>
                <td class="p-3">{{ row.active_students }}</td>
                <td class="p-3">{{ row.present }}</td>
                <td class="p-3">{{ row.collected }}</td>
                <td class="py-3 pl-3 pr-5 lg:pr-6">{{ row.owing }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
})
export class ByBranchTableComponent {
  readonly rows = input.required<ByBranchRow[]>();
}
