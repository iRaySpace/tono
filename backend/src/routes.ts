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
import { attendanceRouter } from './modules/attendance/attendance.controller.js';
import {
  paymentRouter,
  studentPaymentRouter,
} from './modules/payment/payment.controller.js';
import {
  balanceRouter,
  priceItemRouter,
  studentFeeRouter,
} from './modules/fee/fee.controller.js';
import { isProduction } from './config/env.js';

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

/*
 * Attendance and money have no tables yet: their repositories keep records in
 * this process, and a restart loses them. Harmless on a laptop, but in production
 * it would be a school's payments quietly disappearing on the next deploy, so
 * there these routes are a plain 404 until the tables exist.
 */
if (!isProduction) {
  apiRouter.use('/branches', attendanceRouter);
  apiRouter.use('/students', studentPaymentRouter);
  apiRouter.use('/students', studentFeeRouter);
  apiRouter.use('/payments', paymentRouter);
  apiRouter.use('/price-items', priceItemRouter);
  apiRouter.use('/balances', balanceRouter);
}
