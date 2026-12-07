/**
 * The money rules, in one small file with its own spec, because they are the
 * rules most likely to be wrong quietly.
 *
 * An amount is a **string** from the input to the wire and back. It is never
 * added, rounded or parsed for anything but display: money in a float drifts by
 * cents, and the server's `numeric` is the only place arithmetic happens. Today
 * at the school, the other rule this module needs, lives in
 * `core/time/school-day.ts`.
 */

/** The server's pattern: up to ten digits, then optionally a point and more digits. */
const AMOUNT = /^\d{1,10}(\.\d+)?$/;

/** Every spelling of zero the pattern above lets through: `0`, `000`, `0.00`. */
const ZERO = /^0*(\.0*)?$/;

/**
 * Digits in a currency's minor unit: 2 for PHP, 0 for JPY, 3 for BHD.
 * `Intl` knows this from ISO 4217, so nothing here keeps a table of its own.
 */
export function minorUnits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch {
    // An unknown code is a data problem upstream; two decimals is the common case.
    return 2;
  }
}

/** Why an amount cannot be sent, or `null` when it can. */
export function amountError(value: string, currency: string): string | null {
  const amount = value.trim();
  if (!amount) return 'Amount is required.';
  if (!AMOUNT.test(amount)) return 'Use digits and a decimal point only, with no commas.';
  if (ZERO.test(amount)) return 'Amount must be more than zero.';

  const allowed = minorUnits(currency);
  const decimals = amount.split('.')[1]?.length ?? 0;
  if (decimals > allowed) {
    return allowed === 0
      ? `${currency} amounts have no decimals.`
      : `Use at most ${allowed} decimal places.`;
  }

  return null;
}

/**
 * `"1500.5"` in `PHP` for `en-PH` → `₱1,500.50`. **Display only.**
 *
 * Each payment is shown in the currency stored on it, not the school's current
 * one. Parsing to a number here is safe because nothing is computed with the
 * result: ten whole digits and three decimals sit well inside a double's
 * fifteen exact digits, and so does a summary total of up to thirteen whole
 * digits.
 */
export function formatMoney(amount: string, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(amount));
}

/**
 * `150000` in `PHP` for `en-PH` → `₱150K`, for the chart's axis ticks and its
 * `₱0`. **Display only:** the ticks are round numbers the chart picks, never
 * amounts from a payment.
 *
 * `minimumFractionDigits: 0` is what keeps `₱150K` from reading `₱150.0K`:
 * currency style otherwise forces the currency's decimals into compact form.
 */
export function compactMoney(value: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: 'compact',
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(value);
}

/** Whether a decimal string is zero in any spelling, `"0"` or `"0.00"`, without parsing it. */
export function isZeroAmount(amount: string): boolean {
  return ZERO.test(amount.trim());
}

/** The sign the amount field leads with: `₱` for pesos in `en-PH`. */
export function currencySymbol(currency: string, locale: string): string {
  const parts = new Intl.NumberFormat(locale, { style: 'currency', currency }).formatToParts(0);
  return parts.find((part) => part.type === 'currency')?.value ?? currency;
}
