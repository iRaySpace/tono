/**
 * Neutralizes a user-supplied search term before it goes into a PostgREST
 * filter.
 *
 * Two separate hazards: `%` and `_` are wildcards in LIKE, so an unescaped term
 * silently matches far more than the user typed; and commas and parentheses are
 * structural in PostgREST's `or=(...)` syntax, so an unescaped one changes the
 * shape of the query rather than the value being matched.
 */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (match) => `\\${match}`).replace(/[(),]/g, ' ');
}
