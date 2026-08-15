import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireVerifiedUser } from '../../middleware/require-auth.js';
import { requireAdmin, requirePlatformAdmin } from '../../middleware/require-role.js';
import { signupRateLimit } from '../../middleware/rate-limit.js';
import { asyncHandler } from '../../common/async-handler.js';
import { uuidParam } from '../../common/schema.js';
import {
  createOrganizationSchema,
  platformOrganizationQuerySchema,
  platformUpdateOrganizationSchema,
  updateOrganizationSchema,
} from './organization.schema.js';
import * as controller from './organization.controller.js';

/**
 * Signup. Mounted before the router-wide `requireAuth` because a missing
 * profile is this route's expected input rather than a rejection — it runs on
 * `requireVerifiedUser` instead, and it is the only route that does.
 */
export const signupRouter = Router();

signupRouter.post(
  '/organizations',
  signupRateLimit,
  requireVerifiedUser,
  validate({ body: createOrganizationSchema }),
  asyncHandler(controller.create),
);

/** The caller's own school. Admin-only; staff have no business editing settings. */
export const organizationRouter = Router();

organizationRouter.get('/', requireAdmin, asyncHandler(controller.getOwn));

organizationRouter.patch(
  '/',
  requireAdmin,
  validate({ body: updateOrganizationSchema }),
  asyncHandler(controller.updateOwn),
);

/** Support and oversight across every tenant. Us, not a customer role. */
export const platformRouter = Router();

platformRouter.use(requireAuth, requirePlatformAdmin);

platformRouter.get(
  '/organizations',
  validate({ query: platformOrganizationQuerySchema }),
  asyncHandler(controller.listPlatform),
);

platformRouter.patch(
  '/organizations/:id',
  validate({ params: uuidParam, body: platformUpdateOrganizationSchema }),
  asyncHandler(controller.updatePlatform),
);
