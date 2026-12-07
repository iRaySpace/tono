import { BalanceRow, Charge, PriceItem, ValidUnit } from './fee.types';
import { formatMoney, isZeroAmount } from './payment-format';

/**
 * How a balance and a package are put into words. Kept in one file with its
 * own spec because this is where a correct number can still mislead: a credit
 * that reads as a debt, or an expired package that reads as lessons left.
 *
 * Nothing here computes money. A sign is read off the server's string; every
 * count is the server's.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-12-31` → `Dec 31`, by splitting the string. */
export function dayMonth(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  const name = MONTHS[month - 1];
  return name && day ? `${name} ${day}` : date;
}

/**
 * What a package has left, in the words the Fees list uses. The numbers are
 * the server's: it counted the present marks (D7) and knows today at the school.
 */
export function lessonsLabel(charge: Charge): string {
  if (charge.kind !== 'package' || charge.voided_at) return '—';
  const total = charge.lessons ?? 0;
  const left = charge.lessons_left ?? 0;
  if (left === 0) return `All ${total} used`;
  if (charge.expired && charge.expires_on) {
    return `Expired ${dayMonth(charge.expires_on)} · ${left} unused`;
  }
  return `${left} of ${total} left` + (charge.expires_on ? ` · expires ${dayMonth(charge.expires_on)}` : '');
}

/** An enrollment's lessons left: `7 left · next expiry Dec 31`, or `None`. */
export function lessonsLeftLabel(left: number, nextExpiry: string | null): string {
  if (left <= 0) return 'None';
  return `${left} left` + (nextExpiry ? ` · next expiry ${dayMonth(nextExpiry)}` : '');
}

/**
 * A student's lessons on the Balances list: what is left, else lessons lost to
 * an expiry, else used up, else no package at all.
 */
export function balanceLessonsLabel(
  row: Pick<BalanceRow, 'lessons_left' | 'next_expiry' | 'lessons_expired' | 'packages'>,
): string {
  if (row.lessons_left > 0) return lessonsLeftLabel(row.lessons_left, row.next_expiry);
  if (row.lessons_expired > 0) return `Expired · ${row.lessons_expired} unused`;
  if (row.packages > 0) return 'None left';
  return '—';
}

/** `"-500.00"` reads as credit. A sign is read off the string; nothing is subtracted. */
export function owesLabel(owes: string, currency: string, locale: string): string {
  if (isZeroAmount(owes.replace('-', ''))) return 'Paid up';
  return owes.startsWith('-')
    ? `${formatMoney(owes.slice(1), currency, locale)} credit`
    : formatMoney(owes, currency, locale);
}

export type BalanceTone = 'owes' | 'credit' | 'clear';

/** The Balance section's headline: what the student owes, holds in credit, or that they are paid up. */
export function balanceHeadline(
  owes: string,
  currency: string,
  locale: string,
): { label: string; value: string; tone: BalanceTone } {
  if (isZeroAmount(owes.replace('-', ''))) return { label: 'Balance', value: 'Paid up', tone: 'clear' };
  if (owes.startsWith('-')) {
    return { label: 'In credit', value: formatMoney(owes.slice(1), currency, locale), tone: 'credit' };
  }
  return { label: 'Owes', value: formatMoney(owes, currency, locale), tone: 'owes' };
}

/**
 * Whether two decimal strings name the same amount, `"4500"` and `"4500.00"`
 * alike, by comparing their digits. No float is made, even to compare.
 */
export function sameAmount(a: string, b: string): boolean {
  const digits = (amount: string) => {
    const [whole, fraction = ''] = amount.trim().split('.');
    return `${whole.replace(/^0+(?=\d)/, '')}.${fraction.replace(/0+$/, '')}`;
  };
  return digits(a) === digits(b);
}

/** A price item's validity: `2 months`, `No expiry`, or — for a fee. */
export function validForLabel(item: Pick<PriceItem, 'kind' | 'valid_for' | 'valid_unit'>): string {
  if (item.kind !== 'package') return '—';
  if (!item.valid_for) return 'No expiry';
  const unit = item.valid_unit === 'weeks' ? 'week' : 'month';
  return `${item.valid_for} ${item.valid_for === 1 ? unit : unit + 's'}`;
}

/**
 * The expiry a package gets by default: the day it is charged, plus the item's
 * validity. A month on lands on the same day, or the month's last when that day
 * does not exist (Jan 31 + 1 month is Feb 28). Worked in UTC on the string's
 * own numbers, so no zone can move the day.
 */
export function defaultExpiry(chargedOn: string, validFor: number | null, unit: ValidUnit | null): string | null {
  if (!chargedOn || !validFor || !unit) return null;
  const [year, month, day] = chargedOn.split('-').map(Number);

  if (unit === 'weeks') {
    return isoDay(new Date(Date.UTC(year, month - 1, day + 7 * validFor)));
  }

  const index = year * 12 + (month - 1) + validFor;
  const lastDay = new Date(Date.UTC(Math.floor(index / 12), (index % 12) + 1, 0)).getUTCDate();
  return isoDay(new Date(Date.UTC(Math.floor(index / 12), index % 12, Math.min(day, lastDay))));
}

function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}
