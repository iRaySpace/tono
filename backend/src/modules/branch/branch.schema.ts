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
 * `.strict()` so an unknown key is a 400 rather than a silently dropped field —
 * it catches frontend typos on the first request instead of in support.
 *
 * `country` is optional on the way in: the service fills it from the
 * organization's `default_country` when omitted.
 */
export const createBranchSchema = z
  .object({
    branch_name: text(120),
    phone_no: phoneNo.nullish(),
    email: email.nullish(),
    line_1: text(200),
    line_2: optionalText(200),
    city_town: text(120),
    province: text(120),
    zip_code: optionalText(20),
    country: text(80).optional(),
  })
  .strict();

export type CreateBranchInput = z.infer<typeof createBranchSchema>;

export const updateBranchSchema = createBranchSchema
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

export const branchQuerySchema = paginationQuery
  .extend({
    q: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type BranchQuery = z.infer<typeof branchQuerySchema>;

/** GET /branches/:id/students */
export const branchStudentsQuerySchema = paginationQuery
  .extend({
    status: z.enum(['active', 'inactive', 'transferred']).optional(),
  })
  .strict();

export type BranchStudentsQuery = z.infer<typeof branchStudentsQuerySchema>;
