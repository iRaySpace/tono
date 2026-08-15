import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../common/async-handler.js';
import { uuidParam } from '../../common/schema.js';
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
} from './student.schema.js';
import * as controller from './student.controller.js';

export const studentRouter = Router();

/*
 * No role gate on this module: both admin and staff work with students, and the
 * difference between them is *which* students, which the repository's
 * applyScope already enforces. Adding requireRole here would be redundant at
 * best and misleading at worst.
 */

studentRouter.get(
  '/',
  validate({ query: studentQuerySchema }),
  asyncHandler(controller.list),
);

studentRouter.post(
  '/',
  validate({ body: createStudentSchema }),
  asyncHandler(controller.create),
);

studentRouter.get('/:id', validate({ params: uuidParam }), asyncHandler(controller.get));

studentRouter.patch(
  '/:id',
  validate({ params: uuidParam, body: updateStudentSchema }),
  asyncHandler(controller.update),
);

studentRouter.delete(
  '/:id',
  validate({ params: uuidParam }),
  asyncHandler(controller.remove),
);

/* Enrollment ------------------------------------------------------------- */

studentRouter.get(
  '/:id/branches',
  validate({ params: uuidParam }),
  asyncHandler(controller.listBranches),
);

studentRouter.post(
  '/:id/branches',
  validate({ params: uuidParam, body: createEnrollmentSchema }),
  asyncHandler(controller.enroll),
);

studentRouter.patch(
  '/:id/branches/:branchId',
  validate({ params: studentBranchParams, body: updateEnrollmentSchema }),
  asyncHandler(controller.updateEnrollment),
);

studentRouter.delete(
  '/:id/branches/:branchId',
  validate({ params: studentBranchParams }),
  asyncHandler(controller.unenroll),
);

/* Guardian links --------------------------------------------------------- */

studentRouter.get(
  '/:id/guardians',
  validate({ params: uuidParam }),
  asyncHandler(controller.listGuardians),
);

studentRouter.post(
  '/:id/guardians',
  validate({ params: uuidParam, body: attachGuardianSchema }),
  asyncHandler(controller.attachGuardian),
);

studentRouter.patch(
  '/:id/guardians/:guardianId',
  validate({ params: studentGuardianParams, body: updateGuardianLinkSchema }),
  asyncHandler(controller.updateGuardianLink),
);

studentRouter.delete(
  '/:id/guardians/:guardianId',
  validate({ params: studentGuardianParams }),
  asyncHandler(controller.detachGuardian),
);
