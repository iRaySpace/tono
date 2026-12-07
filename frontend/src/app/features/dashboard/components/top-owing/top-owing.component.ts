import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { owesLabel } from '../../../payment/fee-format';
import { BalanceRow } from '../../../payment/fee.types';
import { formatMoney } from '../../../payment/payment-format';
import { formatBirthdate } from '../../../student/students/components/student-table/student-table.component';

/** The largest balances, in the Balances page's wording. `rows` is `null` until they load. */
@Component({
  selector: 'app-top-owing',
  imports: [RouterLink],
  template: `
    <section aria-labelledby="owes-title" class="h-full bg-white border border-gray-200 rounded-2xl dark:border-white/[0.05] dark:bg-white/[0.03]">
      <div class="flex items-start justify-between gap-3 px-5 pt-5 pb-3 lg:px-6">
        <div>
          <h3 id="owes-title" class="font-semibold text-gray-800 dark:text-white/90">Who owes the most</h3>
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Largest balance first, as of today</p>
        </div>
        <a routerLink="/payments" class="py-3 text-sm font-medium whitespace-nowrap text-brand-600 dark:text-brand-400">See all balances</a>
      </div>

      @if (failed()) {
        <div class="px-5 pt-2 pb-8 text-center lg:px-6">
          <p class="text-sm font-medium text-gray-800 dark:text-white/90">We could not load the balances.</p>
          <p class="mt-1 mb-4 text-sm text-gray-500 dark:text-gray-400">Check your connection and try again.</p>
          <button type="button" (click)="retry.emit()" class="inline-flex items-center justify-center h-11 px-4 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">
            Try again
          </button>
        </div>
      } @else if (rows(); as loaded) {
        @if (loaded.length === 0) {
          <p class="px-5 py-8 text-sm text-center text-gray-500 border-t border-gray-100 dark:border-white/[0.05] dark:text-gray-400 lg:px-6">Nobody owes anything at {{ scope() }}.</p>
        } @else {
          <div class="overflow-x-auto">
            <table class="w-full min-w-[460px] text-sm">
              <thead>
                <tr class="text-left text-gray-500 border-t border-gray-100 text-theme-xs dark:border-white/[0.05] dark:text-gray-400">
                  <th scope="col" class="py-2.5 pl-5 pr-3 font-medium lg:pl-6">Student</th>
                  <th scope="col" class="px-3 py-2.5 font-medium">Branch</th>
                  <th scope="col" class="px-3 py-2.5 font-medium text-right">Owed</th>
                  <th scope="col" class="py-2.5 pl-3 pr-5 font-medium lg:pr-6">Last payment</th>
                </tr>
              </thead>
              <tbody>
                @for (row of loaded; track row.student_id) {
                  <tr class="border-t border-gray-100 dark:border-white/[0.05]">
                    <td class="py-2.5 pl-5 pr-3 lg:pl-6">
                      <a [routerLink]="['/students', row.student_id]" class="font-medium text-gray-800 dark:text-white/90">{{ row.last_name }}, {{ row.first_name }}</a>
                    </td>
                    <td class="px-3 py-2.5 text-gray-600 dark:text-gray-400">{{ branchNames(row) }}</td>
                    <td class="px-3 py-2.5 font-medium text-right text-gray-800 whitespace-nowrap tabular-nums dark:text-white/90">{{ owed(row) }}</td>
                    <td class="py-2.5 pl-3 pr-5 text-gray-600 whitespace-nowrap dark:text-gray-400 lg:pr-6">{{ lastPayment(row) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      } @else {
        <div class="px-5 pt-2 pb-6 animate-pulse lg:px-6" aria-busy="true">
          @for (bar of [1, 2, 3]; track bar) {
            <div class="h-4 mb-4 bg-gray-100 rounded dark:bg-white/[0.06]"></div>
          }
        </div>
      }
    </section>
  `,
})
export class TopOwingComponent {
  readonly rows = input.required<BalanceRow[] | null>();
  readonly failed = input.required<boolean>();
  readonly scope = input.required<string>();
  readonly locale = input.required<string>();
  readonly retry = output<void>();

  readonly branchNames = (row: BalanceRow) => row.branches.map((branch) => branch.branch_name).join(', ');
  readonly owed = (row: BalanceRow) => owesLabel(row.owes, row.currency, this.locale());

  lastPayment(row: BalanceRow): string {
    if (!row.last_payment) return 'None yet';
    const { paid_on, amount } = row.last_payment;
    return `${formatBirthdate(paid_on)} · ${formatMoney(amount, row.currency, this.locale())}`;
  }
}
