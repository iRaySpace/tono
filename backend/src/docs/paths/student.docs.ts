import {
  attachGuardianSchema,
  createEnrollmentSchema,
  createStudentSchema,
  studentBranchParams,
  studentGuardianParams,
  studentQuerySchema,
  updateEnrollmentSchema,
  updateGuardianLinkSchema,
  updateStudentSchema,
} from '../../modules/student/student.schema.js';
import { uuidParam } from '../../common/schema.js';
import { registry } from '../registry.js';
import {
  Enrollment,
  EnrollmentWithBranch,
  LinkedGuardian,
  Student,
  StudentDetail,
} from '../schemas.js';
import { data, errors, list, noContent, unpagedList } from '../responses.js';

registry.registerPath({
  method: 'get',
  path: '/api/v1/students',
  tags: ['Students'],
  summary: 'List students',
  description:
    'No role gate: both roles work with students, and the difference is *which* ' +
    'students, which the repository’s scoping already enforces.\n\n' +
    '`branch_id` narrows within what the caller can already see — it never ' +
    'widens it. A staff member passing a branch they are not assigned to gets ' +
    'an empty list, not a wider one.',
  request: { query: studentQuerySchema },
  responses: {
    200: list('Students visible to the caller.', Student),
    ...errors(400, 401),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/students',
  tags: ['Students'],
  summary: 'Create a student',
  description:
    'Note what the body cannot carry: `organization_id`. Tenant identifiers ' +
    'never come from a request — they come from the verified token and the ' +
    '`profiles` row.\n\n' +
    '`branch_ids` is optional; a student can be recorded before anyone decides ' +
    'which branch they attend. `phone_no` is accepted in human formats ' +
    '(`0917 123 4567`) and stored as E.164.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: createStudentSchema } },
    },
  },
  responses: {
    201: data('Created. `Location` points at the new student.', Student),
    ...errors(400, 401, 403, 422),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/students/{id}',
  tags: ['Students'],
  summary: 'Read one student, with branches and guardians',
  description:
    'The composed read: one request gives a detail page everything it needs. ' +
    'A student in another organization is a 404, never a 403 — a 403 would ' +
    'confirm that some other school has a student with that id.',
  request: { params: uuidParam },
  responses: {
    200: data('The student and both relationships.', StudentDetail),
    ...errors(400, 401, 404),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/students/{id}',
  tags: ['Students'],
  summary: 'Update a student',
  description:
    'Enrollment is not editable here — `branch_ids` is omitted from this body ' +
    'on purpose. Use the enrollment routes below.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: updateStudentSchema } },
    },
  },
  responses: { 200: data('The updated student.', Student), ...errors(400, 401, 404) },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/students/{id}',
  tags: ['Students'],
  summary: 'Soft-delete a student',
  description:
    'Sets `deleted_at`. Student records are the ones you would regret hard ' +
    'deleting, so the row stays and every subsequent read skips it.',
  request: { params: uuidParam },
  responses: { 204: noContent, ...errors(400, 401, 404) },
});

/* Enrollment ------------------------------------------------------------- */

registry.registerPath({
  method: 'get',
  path: '/api/v1/students/{id}/branches',
  tags: ['Students'],
  summary: 'Where a student is enrolled',
  request: { params: uuidParam },
  responses: {
    200: unpagedList('Enrollments, each with its branch name.', EnrollmentWithBranch),
    ...errors(400, 401, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/students/{id}/branches',
  tags: ['Students'],
  summary: 'Enroll a student at a branch',
  description:
    'A staff member can only enroll into a branch they work at — 403 otherwise. ' +
    'The composite foreign keys make a cross-organization enrollment ' +
    'unrepresentable in the database, not merely rejected in code.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: createEnrollmentSchema } },
    },
  },
  responses: {
    201: data('Enrolled.', Enrollment),
    ...errors(400, 401, 403, 404, 409, 422),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/students/{id}/branches/{branchId}',
  tags: ['Students'],
  summary: 'Update one enrollment',
  description: 'Branch-specific state — status and enrollment date — lives on this row.',
  request: {
    params: studentBranchParams,
    body: {
      required: true,
      content: { 'application/json': { schema: updateEnrollmentSchema } },
    },
  },
  responses: {
    200: data('The updated enrollment.', Enrollment),
    ...errors(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/students/{id}/branches/{branchId}',
  tags: ['Students'],
  summary: 'Unenroll a student from a branch',
  request: { params: studentBranchParams },
  responses: { 204: noContent, ...errors(400, 401, 403, 404) },
});

/* Guardian links --------------------------------------------------------- */

registry.registerPath({
  method: 'get',
  path: '/api/v1/students/{id}/guardians',
  tags: ['Students'],
  summary: 'A student’s guardians',
  request: { params: uuidParam },
  responses: {
    200: unpagedList('Guardians, each with the link’s attributes.', LinkedGuardian),
    ...errors(400, 401, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/students/{id}/guardians',
  tags: ['Students'],
  summary: 'Link an existing guardian, or create one inline',
  description:
    'Exactly one of the two shapes, so a request cannot half-specify both: ' +
    'either `guardian_id` for someone already on file (a sibling’s parent), or ' +
    'a full `guardian` object for a first child.\n\n' +
    'At most one guardian per student may be `is_primary`, enforced by a ' +
    'partial unique index — setting a new one demotes the old.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: attachGuardianSchema } },
    },
  },
  responses: {
    201: data('The linked guardian.', LinkedGuardian),
    ...errors(400, 401, 403, 404, 409, 422),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/students/{id}/guardians/{guardianId}',
  tags: ['Students'],
  summary: 'Update a guardian link',
  description:
    'The relationship and the primary flag belong to the link, not the guardian.',
  request: {
    params: studentGuardianParams,
    body: {
      required: true,
      content: { 'application/json': { schema: updateGuardianLinkSchema } },
    },
  },
  responses: {
    200: data('The updated link.', LinkedGuardian),
    ...errors(400, 401, 404, 409),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/students/{id}/guardians/{guardianId}',
  tags: ['Students'],
  summary: 'Unlink a guardian from a student',
  description:
    'Removes the link only. The guardian row survives for their other children.',
  request: { params: studentGuardianParams },
  responses: { 204: noContent, ...errors(400, 401, 404) },
});
