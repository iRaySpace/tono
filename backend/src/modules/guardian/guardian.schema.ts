import { z } from 'zod';
import {
  AT_LEAST_ONE_KEY_MESSAGE,
  atLeastOneKey,
  email,
  optionalText,
  paginationQuery,
  phoneNo,
  text,
} from '../../common/schema.js';

/**
 * Address fields are all optional — unlike a branch, a guardian's address is
 * nice to have. Contact details are "and/or": both nullable individually, at
 * least one required.
 *
 * That last rule is deliberately expressed twice — here, and as the
 * `guardians_contactable` check constraint. Zod gives a clean field-level 400;
 * the constraint guarantees there is no path around it. The duplication is the
 * point (§7).
 */
export const createGuardianSchema = z
  .object({
    first_name: text(80),
    middle_name: optionalText(80),
    last_name: text(80),
    phone_no: phoneNo.nullish(),
    email: email.nullish(),
    line_1: optionalText(200),
    line_2: optionalText(200),
    city_town: optionalText(120),
    province: optionalText(120),
    zip_code: optionalText(20),
    country: optionalText(80),
  })
  .strict()
  .refine((guardian) => Boolean(guardian.phone_no) || Boolean(guardian.email), {
    message: 'A guardian needs at least a phone number or an email address',
    path: ['phone_no'],
  });

export type CreateGuardianInput = z.infer<typeof createGuardianSchema>;

/**
 * Built from the same shape rather than from `createGuardianSchema` itself,
 * because `.refine()` returns a ZodEffects, which has no `.partial()`.
 *
 * The contactable rule can't be re-checked here: a PATCH that only sets
 * `line_1` doesn't carry the contact fields, so the service re-reads the row
 * and validates the merged result. The check constraint backs that up.
 */
export const updateGuardianSchema = z
  .object({
    first_name: text(80),
    middle_name: optionalText(80),
    last_name: text(80),
    phone_no: phoneNo.nullish(),
    email: email.nullish(),
    line_1: optionalText(200),
    line_2: optionalText(200),
    city_town: optionalText(120),
    province: optionalText(120),
    zip_code: optionalText(20),
    country: optionalText(80),
  })
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdateGuardianInput = z.infer<typeof updateGuardianSchema>;

export const guardianQuerySchema = paginationQuery
  .extend({
    q: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type GuardianQuery = z.infer<typeof guardianQuerySchema>;
