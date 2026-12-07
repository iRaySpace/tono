import { z } from 'zod';
import { AMOUNT_PATTERN, ZERO_PATTERN } from '../../common/money.js';
import { isoDate, optionalText, paginationQuery, text } from '../../common/schema.js';

export const paymentMethod = z.enum([
  'cash',
  'bank_transfer',
  'e_wallet',
  'card',
  'cheque',
  'other',
]);

/**
 * A positive decimal string. Whether its decimals suit the school's currency is
 * for the service, which knows the currency: Zod validates shape, the service
 * validates meaning.
 */
export const amount = z
  .string()
  .trim()
  .regex(AMOUNT_PATTERN, 'Use digits and a decimal point only, with no commas.')
  .refine((value) => !ZERO_PATTERN.test(value), 'Amount must be more than zero.');

/**
 * Absent on purpose: `currency` (the school's, copied server-side), and
 * `organization_id` and `recorded_by` (both from the token). Under `.strict()`
 * each of them is a 400.
 */
export const recordPaymentSchema = z
  .object({
    enrollment_id: z.string().uuid(),
    amount,
    paid_on: isoDate,
    method: paymentMethod,
    reference: optionalText(60),
    note: optionalText(500),
  })
  .strict();

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

/** The body of voiding a payment, and of voiding a charge. */
export const voidSchema = z.object({ reason: text(200) }).strict();

export type VoidInput = z.infer<typeof voidSchema>;

export const ledgerPageQuery = paginationQuery.strict();

export const studentPaymentParams = z.object({
  id: z.string().uuid(),
  paymentId: z.string().uuid(),
});

export const MAX_SUMMARY_MONTHS = 36;

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const month = z.string().regex(MONTH_PATTERN, 'Must be a month (YYYY-MM)');

/** `2026-03` as a count of months from year zero, so a range is a subtraction. */
export function monthIndex(value: string): number {
  return Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
}

export const summaryQuerySchema = z
  .object({
    from: month,
    to: month,
    branch_id: z.string().uuid().optional(),
  })
  .strict()
  .superRefine(({ from, to }, issues) => {
    if (!MONTH_PATTERN.test(from) || !MONTH_PATTERN.test(to)) return;

    const count = monthIndex(to) - monthIndex(from) + 1;

    if (count < 1) {
      issues.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'Must not be before from',
      });
    } else if (count > MAX_SUMMARY_MONTHS) {
      issues.addIssue({
        code: 'custom',
        path: ['to'],
        message: `At most ${MAX_SUMMARY_MONTHS} months, counting both`,
      });
    }
  });

export type SummaryQuery = z.infer<typeof summaryQuerySchema>;
