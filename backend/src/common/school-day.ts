/**
 * Today **at the school**, as `YYYY-MM-DD`. The server's own clock is the wrong
 * one: a 7 a.m. check-in in Manila is still yesterday in UTC.
 *
 * Built from `formatToParts` rather than from a locale whose pattern happens to
 * look like ISO, because locale patterns move between ICU releases.
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';

  return `${part('year')}-${part('month')}-${part('day')}`;
}
