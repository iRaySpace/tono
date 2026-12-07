import { registry, z } from './registry.js';
import { ALL_ROLES } from '../common/roles.js';

/*
 * Response schemas. These mirror the `*.types.ts` shapes by hand, because those
 * are TypeScript types and a type erases at runtime — there is nothing for a
 * generator to read.
 *
 * Request schemas are never redeclared here: those come straight from the
 * modules' `*.schema.ts`, which is what keeps the documented request contract
 * identical to the enforced one.
 */

const uuid = z.string().uuid();
const timestamp = z.string().datetime({ offset: true });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PageMeta = registry.register(
  'PageMeta',
  z
    .object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
    })
    .openapi({ description: 'Pagination counters carried by every collection.' }),
);

export const ErrorBody = registry.register(
  'Error',
  z
    .object({
      error: z.object({
        code: z.string().openapi({ example: 'NOT_FOUND' }),
        message: z.string(),
        details: z
          .array(
            z.object({
              path: z.string().openapi({ example: 'body.last_name' }),
              message: z.string(),
              code: z.string(),
            }),
          )
          .optional()
          .openapi({
            description:
              'Present on validation failures: one entry per Zod issue, path ' +
              'prefixed with the request part it came from.',
          }),
        requestId: z
          .string()
          .optional()
          .openapi({ description: 'Also returned as the `x-request-id` header.' }),
      }),
    })
    .openapi({ description: 'The one error envelope, returned by every failure.' }),
);

export const HealthReport = registry.register(
  'HealthReport',
  z.object({
    status: z.enum(['ok', 'degraded']),
    uptime_seconds: z.number().int().nonnegative(),
    checks: z.object({
      database: z.object({
        status: z.enum(['ok', 'error']),
        latency_ms: z.number(),
        message: z.string().optional(),
      }),
    }),
  }),
);

export const Organization = registry.register(
  'Organization',
  z.object({
    id: uuid,
    name: z.string(),
    slug: z.string().openapi({
      description: 'Derived server-side from the name; never accepted from a request.',
      example: 'melody-music-school',
    }),
    status: z.enum(['active', 'suspended']),
    plan: z.string(),
    billing_exempt: z.boolean(),
    timezone: z.string().openapi({ example: 'Asia/Manila' }),
    currency: z.string().openapi({ example: 'PHP' }),
    locale: z.string().openapi({ example: 'en-PH' }),
    default_country: z.string().openapi({ example: 'Philippines' }),
    created_at: timestamp,
    updated_at: timestamp,
  }),
);

export const OrganizationWithUsage = registry.register(
  'OrganizationWithUsage',
  Organization.extend({
    usage: z.object({
      active_students: z
        .number()
        .int()
        .nonnegative()
        .openapi({
          description:
            'The billable metric: students with at least one active enrollment, ' +
            'soft-deleted excluded, counted once even across branches.',
        }),
    }),
  }),
);

export const Profile = registry.register(
  'Profile',
  z.object({
    id: uuid.openapi({ description: 'Same id as the `auth.users` row.' }),
    organization_id: uuid.nullable().openapi({
      description: 'Null only for `platform_admin`, who sits outside every tenant.',
    }),
    first_name: z.string().nullable(),
    middle_name: z.string().nullable(),
    last_name: z.string().nullable(),
    phone_no: z.string().nullable(),
    email: z
      .string()
      .nullable()
      .openapi({
        description:
          'Contact address. Starts equal to the login address in `auth.users` ' +
          'but is ours to display and change.',
      }),
    role: z.enum(ALL_ROLES),
    status: z.enum(['active', 'inactive']),
    created_at: timestamp,
    updated_at: timestamp,
  }),
);

export const ProfileWithBranches = registry.register(
  'ProfileWithBranches',
  Profile.extend({
    branch_ids: z.array(uuid).openapi({
      description: 'Empty for admins, who are scoped to the whole organization.',
    }),
  }),
);

export const Me = registry.register(
  'Me',
  z.object({
    profile: ProfileWithBranches,
    organization: z
      .object({
        id: uuid,
        name: z.string(),
        slug: z.string(),
        status: z.string().openapi({
          description:
            'Suspension is advisory — no route is blocked by it. The frontend ' +
            'renders a banner off this field.',
        }),
        timezone: z.string(),
        currency: z.string(),
        locale: z.string(),
      })
      .nullable(),
  }),
);

export const Branch = registry.register(
  'Branch',
  z.object({
    id: uuid,
    organization_id: uuid,
    branch_name: z.string(),
    phone_no: z.string().nullable().openapi({
      description: 'Stored E.164, whatever format it was written in.',
      example: '+6328123456',
    }),
    email: z.string().nullable(),
    line_1: z.string(),
    line_2: z.string().nullable(),
    city_town: z.string(),
    province: z.string(),
    zip_code: z.string().nullable(),
    country: z.string(),
    created_at: timestamp,
    updated_at: timestamp,
  }),
);

export const Guardian = registry.register(
  'Guardian',
  z.object({
    id: uuid,
    organization_id: uuid,
    first_name: z.string(),
    middle_name: z.string().nullable(),
    last_name: z.string(),
    phone_no: z.string().nullable(),
    email: z.string().nullable(),
    line_1: z.string().nullable(),
    line_2: z.string().nullable(),
    city_town: z.string().nullable(),
    province: z.string().nullable(),
    zip_code: z.string().nullable(),
    country: z.string().nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  }),
);

const relationship = z.enum([
  'mother',
  'father',
  'grandparent',
  'sibling',
  'guardian',
  'other',
]);

export const LinkedGuardian = registry.register(
  'LinkedGuardian',
  Guardian.extend({ relationship, is_primary: z.boolean() }).openapi({
    description: 'A guardian seen through a student, carrying the link’s attributes.',
  }),
);

export const LinkedStudent = registry.register(
  'LinkedStudent',
  z.object({
    id: uuid,
    first_name: z.string(),
    middle_name: z.string().nullable(),
    last_name: z.string(),
    relationship,
    is_primary: z.boolean(),
  }),
);

export const GuardianDetail = registry.register(
  'GuardianDetail',
  Guardian.extend({ students: z.array(LinkedStudent) }),
);

export const Student = registry.register(
  'Student',
  z.object({
    id: uuid,
    organization_id: uuid,
    first_name: z.string(),
    middle_name: z.string().nullable(),
    last_name: z.string(),
    phone_no: z.string().nullable(),
    birthdate: date.nullable(),
    school: z.string().nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  }),
);

export const Enrollment = registry.register(
  'Enrollment',
  z
    .object({
      id: uuid,
      organization_id: uuid,
      student_id: uuid,
      branch_id: uuid,
      status: z.enum(['active', 'inactive', 'transferred']),
      enrolled_at: date,
      created_at: timestamp,
      updated_at: timestamp,
    })
    .openapi({
      description:
        'One student at one branch. Branch-specific state lives here rather ' +
        'than on the student, whose row is shared across the school.',
    }),
);

export const EnrollmentWithBranch = registry.register(
  'EnrollmentWithBranch',
  Enrollment.extend({ branch_name: z.string().nullable() }),
);

export const StudentDetail = registry.register(
  'StudentDetail',
  Student.extend({
    branches: z.array(EnrollmentWithBranch),
    guardians: z.array(LinkedGuardian),
  }),
);

/* Attendance and money --------------------------------------------------- */

const amount = z.string().openapi({ example: '1500.00' });
const signedAmount = z.string().openapi({
  example: '-500.00',
  description: 'Charged minus paid; negative is credit.',
});

export const AttendanceMark = registry.register(
  'AttendanceMark',
  z
    .object({
      id: uuid,
      organization_id: uuid,
      enrollment_id: uuid,
      student_id: uuid,
      branch_id: uuid,
      date,
      status: z.enum(['present', 'absent', 'excused']),
      note: z.string().nullable(),
      marked_at: timestamp.openapi({
        description: 'When the current status was set. Moves only when the status does.',
      }),
      marked_by: uuid,
      marked_by_name: z.string().nullable(),
      student_first_name: z.string(),
      student_last_name: z.string(),
      created_at: timestamp,
      updated_at: timestamp,
    })
    .openapi({ description: 'One mark per student, per branch, per day.' }),
);

export const Payment = registry.register(
  'Payment',
  z
    .object({
      id: uuid,
      organization_id: uuid,
      enrollment_id: uuid,
      amount,
      currency: z.string().openapi({ example: 'PHP' }),
      paid_on: date,
      method: z.enum(['cash', 'bank_transfer', 'e_wallet', 'card', 'cheque', 'other']),
      reference: z.string().nullable(),
      note: z.string().nullable(),
      recorded_by: uuid,
      recorded_by_name: z.string().nullable(),
      created_at: timestamp,
      voided_at: timestamp.nullable(),
      voided_by: uuid.nullable(),
      voided_by_name: z.string().nullable(),
      void_reason: z.string().nullable(),
    })
    .openapi({
      description:
        'A ledger row: void exactly when `voided_at` is set, otherwise immutable.',
    }),
);

export const PaymentSummary = registry.register(
  'PaymentSummary',
  z
    .object({
      currency: z.string(),
      from: z.string().openapi({ example: '2026-01' }),
      to: z.string().openapi({ example: '2026-06' }),
      branches: z.array(
        z.object({ branch_id: uuid, branch_name: z.string(), total: amount }),
      ),
      months: z.array(
        z.object({
          month: z.string().openapi({ example: '2026-03' }),
          total: amount,
          by_branch: z.array(z.object({ branch_id: uuid, amount })),
        }),
      ),
      total: amount,
    })
    .openapi({
      description:
        'Every month in the range and every branch in every month, zero where ' +
        'nothing was collected, with every total included.',
    }),
);

export const PriceItem = registry.register(
  'PriceItem',
  z.object({
    id: uuid,
    organization_id: uuid,
    kind: z.enum(['fee', 'package']),
    name: z.string(),
    price: amount,
    currency: z.string(),
    lessons: z.number().int().nullable(),
    valid_for: z.number().int().nullable(),
    valid_unit: z.enum(['weeks', 'months']).nullable(),
    charge_count: z.number().int().nonnegative(),
    archived_at: timestamp.nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  }),
);

export const Charge = registry.register(
  'Charge',
  z
    .object({
      id: uuid,
      organization_id: uuid,
      enrollment_id: uuid,
      price_item_id: uuid,
      kind: z.enum(['fee', 'package']),
      name: z.string(),
      amount,
      currency: z.string(),
      charged_on: date,
      lessons: z.number().int().nullable(),
      expires_on: date.nullable(),
      note: z.string().nullable(),
      charged_by: uuid,
      charged_by_name: z.string().nullable(),
      created_at: timestamp,
      voided_at: timestamp.nullable(),
      voided_by: uuid.nullable(),
      voided_by_name: z.string().nullable(),
      void_reason: z.string().nullable(),
      lessons_used: z.number().int().nullable(),
      lessons_left: z.number().int().nullable(),
      expired: z.boolean(),
    })
    .openapi({
      description:
        'A fee or lesson package charged to one enrollment. Lesson counts are ' +
        'worked out on every read from `present` attendance marks.',
    }),
);

export const StudentBalance = registry.register(
  'StudentBalance',
  z.object({
    currency: z.string(),
    owes: signedAmount,
    enrollments: z.array(
      z.object({
        enrollment_id: uuid,
        charged: amount,
        paid: amount,
        owes: signedAmount,
        lessons_left: z.number().int().nonnegative(),
        next_expiry: date.nullable(),
      }),
    ),
  }),
);

export const BalanceRow = registry.register(
  'BalanceRow',
  z.object({
    student_id: uuid,
    first_name: z.string(),
    middle_name: z.string().nullable(),
    last_name: z.string(),
    branches: z.array(z.object({ branch_id: uuid, branch_name: z.string().nullable() })),
    currency: z.string(),
    owes: signedAmount,
    lessons_left: z.number().int().nonnegative(),
    next_expiry: date.nullable(),
    lessons_expired: z.number().int().nonnegative(),
    packages: z.number().int().nonnegative(),
    last_payment: z.object({ paid_on: date, amount }).nullable(),
  }),
);
