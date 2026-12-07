/**
 * Money is a decimal **string** from the request to the response, and arithmetic
 * happens in integer minor units — never in a float, where 0.1 + 0.2 drifts by
 * cents. Postgres `numeric` takes that job over once these records have tables.
 */

/** Up to ten whole digits, then optionally a point and more digits. */
export const AMOUNT_PATTERN = /^\d{1,10}(\.\d+)?$/;

/** Every spelling of zero that pattern lets through: `0`, `000`, `0.00`. */
export const ZERO_PATTERN = /^0*(\.0*)?$/;

/** Digits in a currency's minor unit: 2 for PHP, 0 for JPY, 3 for BHD. */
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

/** Why an amount has more decimals than its currency allows, or `null` if it fits. */
export function decimalsProblem(amount: string, currency: string): string | null {
  const allowed = minorUnits(currency);
  const decimals = amount.split('.')[1]?.length ?? 0;

  if (decimals <= allowed) return null;

  return allowed === 0
    ? `${currency} amounts have no decimals.`
    : `Use at most ${allowed} decimal places.`;
}

/** How a `numeric` column hands an amount back: `"0150.5"` is `"150.50"` in pesos. */
export function normalizeAmount(amount: string, currency: string): string {
  const [whole = '0', fraction = ''] = amount.split('.');
  const digits = minorUnits(currency);
  const integer = whole.replace(/^0+(?=\d)/, '');

  return digits === 0 ? integer : `${integer}.${fraction.padEnd(digits, '0')}`;
}

/** `"1500.50"` is `150050n` at two decimals. */
export function toMinor(amount: string, digits: number): bigint {
  const [whole = '0', fraction = ''] = amount.split('.');
  return BigInt(whole + fraction.padEnd(digits, '0').slice(0, digits));
}

/** `150050n` is `"1500.50"`, `0n` is `"0.00"`, `-50000n` is `"-500.00"`, and no point in yen. */
export function fromMinor(value: bigint, digits: number): string {
  const sign = value < 0n ? '-' : '';
  const magnitude = value < 0n ? -value : value;

  if (digits === 0) return sign + magnitude.toString();

  const text = magnitude.toString().padStart(digits + 1, '0');
  return `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}`;
}
