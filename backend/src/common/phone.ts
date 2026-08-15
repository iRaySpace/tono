import { E164_REGEX } from './schema.js';
import { ValidationError } from './errors.js';

/** Digits typed by a human: spaces, dashes, parentheses, dots. */
const SEPARATORS = /[\s\-().]/g;

/**
 * Normalizes a phone number to E.164 before it reaches the repository, so two
 * spellings of the same number are the same string in the database.
 *
 * `defaultCountryCode` is the org's dialing prefix (e.g. `+63`), used to expand
 * a local number like `0917 123 4567` into `+639171234567`. Without it, a
 * number that isn't already international is rejected rather than guessed at.
 */
export function normalizePhone(
  input: string | null | undefined,
  defaultCountryCode?: string | null,
): string | null {
  if (input === null || input === undefined) return null;

  const trimmed = input.trim();
  if (trimmed === '') return null;

  let candidate = trimmed.replace(SEPARATORS, '');

  // 00 is the international prefix in most of the world; + is the same thing.
  if (candidate.startsWith('00')) candidate = `+${candidate.slice(2)}`;

  if (!candidate.startsWith('+')) {
    if (!defaultCountryCode) {
      throw new ValidationError(
        `Phone number "${input}" is not in E.164 format and no default country code is available`,
      );
    }
    const prefix = defaultCountryCode.startsWith('+')
      ? defaultCountryCode
      : `+${defaultCountryCode}`;
    // A national trunk prefix ("0917...") is dropped when the country code is added.
    const national = candidate.startsWith('0') ? candidate.slice(1) : candidate;
    candidate = `${prefix}${national}`;
  }

  if (!E164_REGEX.test(candidate)) {
    throw new ValidationError(`Phone number "${input}" is not a valid E.164 number`);
  }

  return candidate;
}
