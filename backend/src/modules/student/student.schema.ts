import { z } from 'zod';
import {
  AT_LEAST_ONE_KEY_MESSAGE,
  atLeastOneKey,
  isoDate,
  optionalText,
  paginationQuery,
  phoneNo,
  text,
} from '../../common/schema.js';
import { createGuardianSchema } from '../guardian/guardian.schema.js';

export const enrollmentStatus = z.enum(['active', 'inactive', 'transferred']);

export const relationship = z.enum([
  'mother',
  'father',
  'grandparent',
  'sibling',
  'guardian',
  'other',
]);

/**
 * Note what's missing: `organization_id`. Tenant identifiers never come from the
 * request — if this schema ever gains one, that's a bug (§5).
 *
 * `branch_ids` is optional: a student can be created before anyone decides
 * which branch they attend.
 */
export const createStudentSchema = z
  .object({
    first_name: text(80),
    middle_name: optionalText(80),
    last_name: text(80),
    phone_no: phoneNo.nullish(),
    birthdate: isoDate.nullish(),
    school: optionalText(120),
    branch_ids: z.array(z.string().uuid()).max(20).optional(),
  })
  .strict();

export type CreateStudentInput = z.infer<typeof createStudentSchema>;

export const updateStudentSchema = createStudentSchema
  .omit({ branch_ids: true })
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;

export const studentQuerySchema = paginationQuery
  .extend({
    q: z.string().trim().min(1).max(120).optional(),
    branch_id: z.string().uuid().optional(),
    school: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type StudentQuery = z.infer<typeof studentQuerySchema>;

/* Enrollment: POST/PATCH /students/:id/branches -------------------------- */

export const createEnrollmentSchema = z
  .object({
    branch_id: z.string().uuid(),
    enrolled_at: isoDate.optional(),
    status: enrollmentStatus.optional(),
  })
  .strict();

export type CreateEnrollmentInput = z.infer<typeof createEnrollmentSchema>;

export const updateEnrollmentSchema = z
  .object({
    status: enrollmentStatus,
    enrolled_at: isoDate,
  })
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdateEnrollmentInput = z.infer<typeof updateEnrollmentSchema>;

/** `/students/:id/branches/:branchId` carries two ids. */
export const studentBranchParams = z.object({
  id: z.string().uuid(),
  branchId: z.string().uuid(),
});

/* Guardian links: POST/PATCH /students/:id/guardians ---------------------- */

/**
 * Either link a guardian that already exists, or create one inline — a sibling
 * usually already has the parent on file, a first child does not. Exactly one
 * of the two, so the request can't half-specify both.
 */
export const attachGuardianSchema = z
  .union([
    z
      .object({
        guardian_id: z.string().uuid(),
        relationship: relationship.optional(),
        is_primary: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        guardian: createGuardianSchema,
        relationship: relationship.optional(),
        is_primary: z.boolean().optional(),
      })
      .strict(),
  ])
  .refine((value) => 'guardian_id' in value || 'guardian' in value, {
    message: 'Provide either guardian_id or a guardian object',
  });

export type AttachGuardianInput = z.infer<typeof attachGuardianSchema>;

export const updateGuardianLinkSchema = z
  .object({
    relationship,
    is_primary: z.boolean(),
  })
  .partial()
  .strict()
  .refine(atLeastOneKey, { message: AT_LEAST_ONE_KEY_MESSAGE });

export type UpdateGuardianLinkInput = z.infer<typeof updateGuardianLinkSchema>;

export const studentGuardianParams = z.object({
  id: z.string().uuid(),
  guardianId: z.string().uuid(),
});
