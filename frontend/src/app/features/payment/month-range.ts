import { todayIn } from '../../core/time/school-day';

/**
 * Months at the school, for the payment summary.
 *
 * A month is a `YYYY-MM` string, moved by integer arithmetic and never through
 * `Date`. It buckets `paid_on`, which is already a calendar day at the school,
 * so the only zone that matters is the one `currentMonth` reads "today" in.
 */

/** A calendar month at the school, `YYYY-MM`. */
export type Month = string;

/** Both ends included. */
export interface MonthRange {
  from: Month;
  to: Month;
}

export type RangePreset = 'last12' | 'last6' | 'thisYear' | 'lastYear';

/**
 * The longest range one request may ask for, counting both ends. The server
 * refuses more, and the custom range offers exactly this many months.
 */
export const MAX_MONTHS = 36;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** The month of today at the school: not the browser's, as with `todayIn`. */
export function currentMonth(timeZone: string, now: Date = new Date()): Month {
  return todayIn(timeZone, now).slice(0, 7);
}

/**
 * `addMonths('2026-01', -1)` is `2025-12`. Counting months from year zero keeps
 * the year boundary out of the arithmetic, which is where hand-rolled month
 * math goes wrong.
 */
export function addMonths(month: Month, offset: number): Month {
  const index = monthIndex(month) + offset;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Months in a range, both ends counted: `2025-12` to `2026-11` is 12. Zero or less when backwards. */
export function monthCount(range: MonthRange): number {
  return monthIndex(range.to) - monthIndex(range.from) + 1;
}

/** Every month of a range, oldest first; none when it runs backwards. */
export function eachMonth(range: MonthRange): Month[] {
  return Array.from({ length: Math.max(0, monthCount(range)) }, (_, i) => addMonths(range.from, i));
}

/** Each preset as a range ending with `current`, except last year, which is whole. */
export function presetRange(preset: RangePreset, current: Month): MonthRange {
  const year = Number(current.slice(0, 4));
  switch (preset) {
    case 'last12':
      return { from: addMonths(current, -11), to: current };
    case 'last6':
      return { from: addMonths(current, -5), to: current };
    case 'thisYear':
      return { from: `${year}-01`, to: current };
    case 'lastYear':
      return { from: `${year - 1}-01`, to: `${year - 1}-12` };
  }
}

/** What the custom range offers: the `MAX_MONTHS` months ending with `current`, newest first. */
export function monthOptions(current: Month): Month[] {
  return Array.from({ length: MAX_MONTHS }, (_, i) => addMonths(current, -i));
}

/**
 * `2025-11` → `Nov 2025`, or `November 2025` when `long`. By splitting the
 * string, like `formatBirthdate`, so no zone can move it to a neighbour.
 */
export function formatMonth(month: Month, style: 'short' | 'long' = 'short'): string {
  const [year, m] = month.split('-');
  const name = MONTH_NAMES[Number(m) - 1];
  // Anything not shaped like the contract promises is shown as it came.
  if (!name || !year) return month;
  return `${style === 'long' ? name : name.slice(0, 3)} ${year}`;
}

/** `2025-11` → `Nov`, for the chart's axis. */
export function monthAbbr(month: Month): string {
  return MONTH_NAMES[Number(month.slice(5, 7)) - 1]?.slice(0, 3) ?? month;
}

function monthIndex(month: Month): number {
  const [year, m] = month.split('-').map(Number);
  return year * 12 + (m - 1);
}
