import { Router, type Request, type Response } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireVerifiedUser } from '../../middleware/require-auth.js';
import { requireAdmin, requirePlatformAdmin } from '../../middleware/require-role.js';
import { signupRateLimit } from '../../middleware/rate-limit.js';
import { asyncHandler } from '../../common/async-handler.js';
import { created, ok, okList } from '../../common/response.js';
import { pageMeta } from '../../common/pagination.js';
import { fromAuth } from '../../common/tenant.js';
import { UnauthorizedError } from '../../common/errors.js';
import { uuidParam } from '../../common/schema.js';
import {
  createOrganizationSchema,
  platformOrganizationQuerySchema,
  platformUpdateOrganizationSchema,
  updateOrganizationSchema,
  type CreateOrganizationInput,
  type PlatformOrganizationQuery,
  type PlatformUpdateOrganizationInput,
  type UpdateOrganizationInput,
} from './organization.schema.js';
import * as service from './organization.service.js';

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
  asyncHandler(create),
);

/** The caller's own school. Admin-only; staff have no business editing settings. */
export const organizationRouter = Router();

organizationRouter.get('/', requireAdmin, asyncHandler(getOwn));

organizationRouter.patch(
  '/',
  requireAdmin,
  validate({ body: updateOrganizationSchema }),
  asyncHandler(updateOwn),
);

/** Support and oversight across every tenant. Us, not a customer role. */
export const platformRouter = Router();

platformRouter.use(requireAuth, requirePlatformAdmin);

platformRouter.get(
  '/organizations',
  validate({ query: platformOrganizationQuerySchema }),
  asyncHandler(listPlatform),
);

platformRouter.patch(
  '/organizations/:id',
  validate({ params: uuidParam, body: platformUpdateOrganizationSchema }),
  asyncHandler(updatePlatform),
);

/** POST /api/v1/organizations — self-serve signup. */
/* Handlers -------------------------------------------------------------- */

async function create(req: Request, res: Response): Promise<void> {
  const user = req.verifiedUser;

  if (!user) {
    throw new UnauthorizedError('Authentication required');
  }

  const organization = await service.provisionOrganization(
    user,
    req.body as CreateOrganizationInput,
  );

  created(res, organization, `/api/v1/organization`);
}

/** GET /api/v1/organization */
async function getOwn(req: Request, res: Response): Promise<void> {
  const organization = await service.getOwnOrganization(fromAuth(req));
  ok(res, organization);
}

/** PATCH /api/v1/organization */
async function updateOwn(req: Request, res: Response): Promise<void> {
  const organization = await service.updateOwnOrganization(
    fromAuth(req),
    req.body as UpdateOrganizationInput,
  );
  ok(res, organization);
}

/** GET /api/v1/platform/organizations */
async function listPlatform(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PlatformOrganizationQuery;

  const { rows, total } = await service.listAllOrganizations(
    { status: query.status ?? null, q: query.q ?? null },
    { page: query.page, limit: query.limit },
  );

  okList(res, rows, pageMeta({ page: query.page, limit: query.limit }, total));
}

/** PATCH /api/v1/platform/organizations/:id */
async function updatePlatform(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const organization = await service.platformUpdateOrganization(
    id,
    req.body as PlatformUpdateOrganizationInput,
  );

  ok(res, organization);
}
