import { z } from 'zod';
import {
  AT_LEAST_ONE_KEY_MESSAGE,
  atLeastOneKey,
  currency,
  locale,
  paginationQuery,
  text,
  timezone,
} from '../../common/schema.js';

/**
 * Self-serve signup. Note what is absent: no `slug` and no `organization_id`.
 * The slug is derived server-side, and a tenant id in a request body is the
 * single most common way multi-tenant apps leak data (§5).
 */
export const createOrganizationSchema = z
  .object({
    name: text(120),
    timezone: timezone.default('Asia/Manila'),
    currency: currency.default('PHP'),
    locale: locale.default('en-PH'),
    default_country: text(80).default('Philippines'),
    // Optional, for prefilling the admin's own profile from the signup form.
    first_name: text(80).optional(),
    last_name: text(80).optional(),
  })
  .strict();

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

/** Own-organization settings. Status, plan, and billing are platform-only. */
export const updateOrganizationSchema = z
  .object({
    name: text(120),
    timezone,
    currency,
    locale,
    default_country: text(80),
  })
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

export const platformOrganizationQuerySchema = paginationQuery
  .extend({
    status: z.enum(['active', 'suspended']).optional(),
    q: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type PlatformOrganizationQuery = z.infer<typeof platformOrganizationQuerySchema>;

/** The levers support has over a tenant. Deliberately narrow. */
export const platformUpdateOrganizationSchema = z
  .object({
    status: z.enum(['active', 'suspended']),
    plan: text(40),
    billing_exempt: z.boolean(),
  })
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type PlatformUpdateOrganizationInput = z.infer<
  typeof platformUpdateOrganizationSchema
>;
