import { Router } from 'express';
import { requireAuth } from './middleware/require-auth.js';
import {
  organizationRouter,
  platformRouter,
  signupRouter,
} from './modules/organization/organization.controller.js';
import { meRouter, profileRouter } from './modules/profile/profile.controller.js';
import { branchRouter } from './modules/branch/branch.controller.js';
import { studentRouter } from './modules/student/student.controller.js';
import { guardianRouter } from './modules/guardian/guardian.controller.js';

export const apiRouter = Router();

/*
 * Order matters here.
 *
 * Signup and the platform router mount their own auth middleware, so they go
 * above the router-wide `requireAuth`:
 *
 *   - POST /organizations runs on `requireVerifiedUser`, because a missing
 *     profile is its expected input rather than a rejection. It is the only
 *     route in the API that does.
 *   - /platform runs on `requireAuth` + `requirePlatformAdmin`, and its
 *     handlers never build a TenantContext — a platform admin has no
 *     organization to scope to.
 *
 * Everything below the `apiRouter.use(requireAuth)` line is authenticated by
 * default, so adding a route can't accidentally leave it open. Opting out is
 * the deliberate act, and it happens above this line where it's visible.
 */
apiRouter.use(signupRouter);
apiRouter.use('/platform', platformRouter);

apiRouter.use(requireAuth);

apiRouter.use(meRouter);
apiRouter.use('/organization', organizationRouter);
apiRouter.use('/profiles', profileRouter);
apiRouter.use('/branches', branchRouter);
apiRouter.use('/students', studentRouter);
apiRouter.use('/guardians', guardianRouter);
