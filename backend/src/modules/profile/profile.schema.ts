import { z } from 'zod';
import {
  AT_LEAST_ONE_KEY_MESSAGE,
  atLeastOneKey,
  email,
  optionalText,
  phoneNo,
  text,
} from '../../common/schema.js';
import { ALL_ROLES, ROLES, TENANT_ROLES } from '../../common/roles.js';

export const profileRole = z.enum(TENANT_ROLES);
export const profileStatus = z.enum(['active', 'inactive']);

/**
 * Staff invites. `organization_id` is deliberately absent — it comes from
 * `req.auth`, so an admin can only ever invite into their own school.
 *
 * The "staff need at least one branch" rule is checked in the service and again
 * in the repository. It's the invariant a join table can't express as a constraint, so
 * it gets enforced wherever it can be rather than trusted to one layer.
 */
export const inviteProfileSchema = z
  .object({
    email,
    first_name: text(80),
    last_name: text(80),
    middle_name: optionalText(80),
    phone_no: phoneNo.nullish(),
    role: profileRole,
    branch_ids: z.array(z.string().uuid()).max(50).default([]),
  })
  .strict()
  .refine((input) => input.role !== ROLES.STAFF || input.branch_ids.length > 0, {
    message: 'A staff member must be assigned at least one branch',
    path: ['branch_ids'],
  });

export type InviteProfileInput = z.infer<typeof inviteProfileSchema>;

export const updateProfileSchema = z
  .object({
    first_name: text(80),
    middle_name: optionalText(80),
    last_name: text(80),
    phone_no: phoneNo.nullish(),
    email,
    role: profileRole,
    status: profileStatus,
  })
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/**
 * `PATCH /me` — what anyone may change about *themselves*.
 *
 * Deliberately a separate schema rather than a subset of `updateProfileSchema`:
 * this one is reachable without `requireAdmin`, so the fields it omits are the
 * point. `email` is left out because the contact address is what an admin
 * manages and the login credential lives in `auth.users`; `role` and `status`
 * are left out because self-promotion and self-deactivation are exactly what
 * the admin gate exists to prevent.
 */
export const updateMeSchema = z
  .object({
    first_name: text(80),
    middle_name: optionalText(80),
    last_name: text(80),
    phone_no: phoneNo.nullish(),
  })
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdateMeInput = z.infer<typeof updateMeSchema>;

/**
 * `PUT`, not `PATCH`: replacing the whole set *is* the operation. A checkbox
 * list submits the complete selection, and diffing it server-side is simpler
 * and less racy than having the client emit add/remove calls.
 */
export const replaceBranchesSchema = z
  .object({
    branch_ids: z.array(z.string().uuid()).max(50),
  })
  .strict();

export type ReplaceBranchesInput = z.infer<typeof replaceBranchesSchema>;

export const profileQuerySchema = z
  .object({
    branch_id: z.string().uuid().optional(),
    role: z.enum(ALL_ROLES).optional(),
    status: profileStatus.optional(),
  })
  .strict();

export type ProfileQuery = z.infer<typeof profileQuerySchema>;
