import { InjectionToken } from '@angular/core';

/**
 * Days and clock times **at the school**, not at the browser.
 *
 * Tono's dates are calendar days — `YYYY-MM-DD`, no time, no zone — and the day
 * that counts is the school's own, `organizations.timezone`. A front-desk laptop
 * left on UTC would otherwise date a 7 a.m. Manila check-in to the day before:
 * wrong only for some people, only at some hours, and invisible to whoever wrote
 * it.
 */

/**
 * The current instant, injectable so a screen that cares about midnight can be
 * tested across one. Everything else should simply call `new Date()`.
 */
export const NOW = new InjectionToken<() => Date>('NOW', {
  providedIn: 'root',
  factory: () => () => new Date(),
});

/**
 * Today at the school, as `YYYY-MM-DD`.
 *
 * Built from `formatToParts` rather than from a locale whose pattern happens to
 * look like ISO: locale patterns move between ICU releases, and parts do not.
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * An instant on the school's clock: `2026-11-03T07:44:00Z` → `3:44 PM` in
 * Manila. Instants are absolute, so going through `Date` is safe here in a way
 * it is not for a calendar day.
 */
export function clockTimeIn(instant: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(instant));
}

/**
 * `2026-11-03` → `Tue, Nov 3, 2026`.
 *
 * The string is read as UTC midnight and formatted **in UTC**, so no timezone
 * can move it onto a neighbouring day. `new Date('2026-11-03')` formatted in the
 * browser's own zone is exactly the bug this avoids.
 */
export function formatSchoolDay(date: string, locale: string): string {
  const [year, month, day] = date.split('-').map(Number);

  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}
