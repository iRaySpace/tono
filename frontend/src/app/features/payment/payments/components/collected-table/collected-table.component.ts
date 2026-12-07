import { Component, computed, input } from '@angular/core';
import { Month, formatMonth } from '../../../month-range';
import { formatMoney, isZeroAmount } from '../../../payment-format';
import { PaymentSummary } from '../../../payment.types';

export interface TableCell {
  text: string;
  zero: boolean;
  /** The Total column, and the whole footer. */
  strong: boolean;
}

export interface CollectedTableView {
  columns: { label: string; strong: boolean }[];
  rows: { month: Month; label: string; cells: TableCell[] }[];
  footer: TableCell[];
}

/**
 * The table's rows and columns, as a function so its spec reads plain data.
 *
 * Every number is a string from the response, formatted and never combined:
 * the footer is `branches[].total` and `total`, the Total column is each
 * month's `total`. The server already summed them in `numeric`.
 *
 * One column per branch, then Total when there is more than one. With one
 * branch its column already is the total, and with none (a branch filter that
 * matched nothing) Total stands alone.
 */
export function collectedTable(summary: PaymentSummary, current: Month, locale: string): CollectedTableView {
  const { branches, currency } = summary;
  const split = branches.length > 1;
  const money = (amount: string | undefined, strong = false): TableCell =>
    amount === undefined
      ? // The contract promises every cell; a missing one shows as missing, never as 0.
        { text: '—', zero: false, strong }
      : { text: formatMoney(amount, currency, locale), zero: isZeroAmount(amount), strong };

  const columns =
    branches.length === 0
      ? [{ label: 'Total', strong: true }]
      : [
          ...branches.map((branch) => ({ label: branch.branch_name, strong: false })),
          ...(split ? [{ label: 'Total', strong: true }] : []),
        ];

  const rows = summary.months.map((month) => ({
    month: month.month,
    label: `${formatMonth(month.month, 'long')}${month.month === current ? ' (to date)' : ''}`,
    cells:
      branches.length === 0
        ? [money(month.total, true)]
        : [
            ...branches.map((branch) =>
              money(month.by_branch.find((cell) => cell.branch_id === branch.branch_id)?.amount),
            ),
            ...(split ? [money(month.total, true)] : []),
          ],
  }));

  const footer =
    branches.length === 0
      ? [money(summary.total, true)]
      : [
          ...branches.map((branch) => money(branch.total, true)),
          ...(split ? [money(summary.total, true)] : []),
        ];

  return { columns, rows, footer };
}

/**
 * "Month by month": the numbers behind the chart, oldest first, one column per
 * branch. Display only, like the chart: it takes the summary and does no HTTP.
 *
 * This is the version a screen reader reads and the one someone copies into a
 * spreadsheet, so it is a real table with a caption and scoped headers.
 */
@Component({
  selector: 'app-collected-table',
  templateUrl: './collected-table.component.html',
})
export class CollectedTableComponent {
  readonly summary = input.required<PaymentSummary>();
  /** This month at the school when the summary was asked for: marked "(to date)". */
  readonly current = input.required<Month>();
  readonly locale = input('en-PH');
  readonly caption = input('');

  readonly view = computed(() => collectedTable(this.summary(), this.current(), this.locale()));
}
