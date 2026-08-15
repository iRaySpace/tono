import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAdmin } from '../../middleware/require-role.js';
import { asyncHandler } from '../../common/async-handler.js';
import { uuidParam } from '../../common/schema.js';
import {
  inviteProfileSchema,
  profileQuerySchema,
  replaceBranchesSchema,
  updateProfileSchema,
} from './profile.schema.js';
import * as controller from './profile.controller.js';

/** GET /api/v1/me — any authenticated role, including platform_admin. */
export const meRouter = Router();

meRouter.get('/me', asyncHandler(controller.me));

/**
 * Staff account management. Admin-only across the board: staff can read their
 * own profile through /me and nothing else here.
 */
export const profileRouter = Router();

profileRouter.use(requireAdmin);

profileRouter.get(
  '/',
  validate({ query: profileQuerySchema }),
  asyncHandler(controller.list),
);

profileRouter.post(
  '/invite',
  validate({ body: inviteProfileSchema }),
  asyncHandler(controller.invite),
);

profileRouter.patch(
  '/:id',
  validate({ params: uuidParam, body: updateProfileSchema }),
  asyncHandler(controller.update),
);

profileRouter.put(
  '/:id/branches',
  validate({ params: uuidParam, body: replaceBranchesSchema }),
  asyncHandler(controller.replaceBranches),
);

profileRouter.delete(
  '/:id',
  validate({ params: uuidParam }),
  asyncHandler(controller.deactivate),
);
