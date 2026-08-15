import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAdmin } from '../../middleware/require-role.js';
import { asyncHandler } from '../../common/async-handler.js';
import { uuidParam } from '../../common/schema.js';
import {
  branchQuerySchema,
  branchStudentsQuerySchema,
  createBranchSchema,
  updateBranchSchema,
} from './branch.schema.js';
import * as controller from './branch.controller.js';

export const branchRouter = Router();

// Reads are open to both roles and scoped per-caller in the repository. Writes
// are admin-only: a 403 here, never a 404, because the branch is in the
// caller's own organization and only their role is the problem (§6).
branchRouter.get(
  '/',
  validate({ query: branchQuerySchema }),
  asyncHandler(controller.list),
);

branchRouter.post(
  '/',
  requireAdmin,
  validate({ body: createBranchSchema }),
  asyncHandler(controller.create),
);

branchRouter.get('/:id', validate({ params: uuidParam }), asyncHandler(controller.get));

branchRouter.patch(
  '/:id',
  requireAdmin,
  validate({ params: uuidParam, body: updateBranchSchema }),
  asyncHandler(controller.update),
);

branchRouter.delete(
  '/:id',
  requireAdmin,
  validate({ params: uuidParam }),
  asyncHandler(controller.remove),
);

branchRouter.get(
  '/:id/students',
  validate({ params: uuidParam, query: branchStudentsQuerySchema }),
  asyncHandler(controller.listStudents),
);
