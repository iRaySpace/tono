import { z } from 'zod';
import {
  AT_LEAST_ONE_KEY_MESSAGE,
  atLeastOneKey,
  isoDate,
  optionalText,
  paginationQuery,
  queryBoolean,
  text,
} from '../../common/schema.js';
import { amount } from '../payment/payment.schema.js';

const lessons = z.number().int().min(1).max(100);

/**
 * Shape only. Which of `lessons`, `valid_for` and `valid_unit` an item may carry
 * depends on its kind, and on a `PATCH` the kind can be the stored one, so the
 * service checks that.
 */
export const createPriceItemSchema = z
  .object({
    kind: z.enum(['fee', 'package']),
    name: text(80),
    price: amount,
    lessons: lessons.optional(),
    valid_for: z.number().int().min(1).max(99).optional(),
    valid_unit: z.enum(['weeks', 'months']).optional(),
  })
  .strict();

export type CreatePriceItemInput = z.infer<typeof createPriceItemSchema>;

export const updatePriceItemSchema = createPriceItemSchema
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdatePriceItemInput = z.infer<typeof updatePriceItemSchema>;

export const priceItemQuerySchema = paginationQuery
  .extend({ include_archived: queryBoolean.optional() })
  .strict();

export type PriceItemQuery = z.infer<typeof priceItemQuerySchema>;

/**
 * Absent on purpose: `kind`, `name` and `currency` (from the item and the
 * school), `organization_id` and `charged_by` (from the token).
 *
 * `expires_on` is `null` for a package that never expires, so "no expiry" is
 * said rather than assumed. Which keys may come depends on the item's kind.
 */
export const createChargeSchema = z
  .object({
    enrollment_id: z.string().uuid(),
    price_item_id: z.string().uuid(),
    amount,
    charged_on: isoDate,
    lessons: lessons.optional(),
    expires_on: isoDate.nullable().optional(),
    note: optionalText(500),
  })
  .strict();

export type CreateChargeInput = z.infer<typeof createChargeSchema>;

export const studentChargeParams = z.object({
  id: z.string().uuid(),
  chargeId: z.string().uuid(),
});

export const noQuerySchema = z.object({}).strict();

export const balancesQuerySchema = paginationQuery
  .extend({
    q: z.string().trim().min(1).max(120).optional(),
    branch_id: z.string().uuid().optional(),
    owing: queryBoolean.optional(),
    sort: z.enum(['owed', 'name']).default('owed'),
  })
  .strict();

export type BalancesQuery = z.infer<typeof balancesQuerySchema>;
