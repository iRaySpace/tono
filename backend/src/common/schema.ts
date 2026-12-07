import { z } from 'zod';
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from './pagination.js';

/** `/resource/:id` — always a uuid, never a sequential integer. */
export const uuidParam = z.object({ id: z.string().uuid() });

/**
 * E.164: a leading `+`, a non-zero country digit, up to 15 digits total. This is
 * the *storage* format — every phone column holds exactly this, so lookups are
 * exact-match.
 */
export const E164_REGEX = /^\+[1-9]\d{6,14}$/;

/**
 * What a phone number may look like on the way *in*.
 *
 * Deliberately looser than `E164_REGEX`: people type `0917 123 4567` and
 * `+63 (2) 8123-456`, and rejecting those at the edge would make
 * `normalizePhone` unreachable for real input. Zod validates the shape — digits
 * with conventional separators — and the service converts it to E.164, throwing
 * its own `ValidationError` if the result isn't a real number.
 *
 * That split is the §7 rule in practice: Zod validates shape, the service
 * validates meaning.
 */
const PHONE_INPUT_REGEX = /^\+?[0-9][0-9\s\-().]{4,24}$/;

export const phoneNo = z
  .string()
  .trim()
  .regex(
    PHONE_INPUT_REGEX,
    'Phone number may contain digits, spaces, dashes, dots and parentheses, optionally starting with +',
  );

/** For values that must already be E.164 — never for request input. */
export const e164Phone = z
  .string()
  .trim()
  .regex(E164_REGEX, 'Phone number must be in E.164 format, e.g. +639171234567');

export const email = z.string().trim().toLowerCase().email().max(320);

/**
 * Whether `YYYY-MM-DD` names a day that exists. Round-tripped, because
 * `Date.parse('2026-02-30')` is not NaN: it rolls over into March.
 */
function isRealCalendarDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** A plain calendar date, no time and no zone: birthdates, enrollment dates. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be an ISO date (YYYY-MM-DD)')
  .refine(isRealCalendarDate, 'Must be a real calendar date');

/** A `?flag=true|false`. `z.coerce.boolean()` would read the string "false" as true. */
export const queryBoolean = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

/** Trimmed, non-empty, bounded — the default for every free-text column. */
export function text(max = 120) {
  return z.string().trim().min(1).max(max);
}

/** Optional free text where the client may send "" to clear the column. */
export function optionalText(max = 120) {
  return z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
}

export const paginationQuery = z.object({
  page: z.coerce.number().int().positive().default(DEFAULT_PAGE),
  limit: z.coerce.number().int().positive().max(MAX_LIMIT).default(DEFAULT_LIMIT),
});

/**
 * Org settings validate against the real registries rather than free text. A
 * typo'd timezone shows up as wrong class times weeks later, which is a
 * miserable bug to trace back to a settings form.
 */
const supportedTimeZones = new Set(Intl.supportedValuesOf('timeZone'));
const supportedCurrencies = new Set(Intl.supportedValuesOf('currency'));

export const timezone = z
  .string()
  .trim()
  .refine((value) => supportedTimeZones.has(value), 'Must be a valid IANA timezone name');

export const currency = z
  .string()
  .trim()
  .toUpperCase()
  .refine((value) => supportedCurrencies.has(value), 'Must be a valid ISO 4217 currency');

export const locale = z
  .string()
  .trim()
  .refine((value) => {
    try {
      return Intl.getCanonicalLocales(value).length === 1;
    } catch {
      return false;
    }
  }, 'Must be a valid BCP 47 locale');

/**
 * Update schemas are `create.partial().strict()` plus this — an empty PATCH
 * body is a client bug, not a no-op.
 */
export function atLeastOneKey<T extends object>(value: T): boolean {
  return Object.keys(value).length > 0;
}

export const AT_LEAST_ONE_KEY_MESSAGE = 'At least one field must be provided';
