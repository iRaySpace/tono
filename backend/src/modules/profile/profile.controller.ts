import { Router, type Request, type Response } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAdmin } from '../../middleware/require-role.js';
import { asyncHandler } from '../../common/async-handler.js';
import { created, noContent, ok } from '../../common/response.js';
import { fromAuth } from '../../common/tenant.js';
import { UnauthorizedError } from '../../common/errors.js';
import { uuidParam } from '../../common/schema.js';
import {
  inviteProfileSchema,
  profileQuerySchema,
  replaceBranchesSchema,
  updateProfileSchema,
  type InviteProfileInput,
  type ProfileQuery,
  type ReplaceBranchesInput,
  type UpdateProfileInput,
} from './profile.schema.js';
import * as service from './profile.service.js';

/** GET /api/v1/me — any authenticated role, including platform_admin. */
export const meRouter = Router();

meRouter.get('/me', asyncHandler(me));

/**
 * Staff account management. Admin-only across the board: staff can read their
 * own profile through /me and nothing else here.
 */
export const profileRouter = Router();

profileRouter.use(requireAdmin);

profileRouter.get('/', validate({ query: profileQuerySchema }), asyncHandler(list));

profileRouter.post(
  '/invite',
  validate({ body: inviteProfileSchema }),
  asyncHandler(invite),
);

profileRouter.patch(
  '/:id',
  validate({ params: uuidParam, body: updateProfileSchema }),
  asyncHandler(update),
);

profileRouter.put(
  '/:id/branches',
  validate({ params: uuidParam, body: replaceBranchesSchema }),
  asyncHandler(replaceBranches),
);

profileRouter.delete('/:id', validate({ params: uuidParam }), asyncHandler(deactivate));

/** GET /api/v1/me */
/* Handlers -------------------------------------------------------------- */

async function me(req: Request, res: Response): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');

  ok(res, await service.getMe(req.auth));
}

/** GET /api/v1/profiles */
async function list(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as ProfileQuery;

  const profiles = await service.listProfiles(fromAuth(req), {
    branchId: query.branch_id ?? null,
    role: query.role ?? null,
    status: query.status ?? null,
  });

  ok(res, profiles);
}

/** POST /api/v1/profiles/invite */
async function invite(req: Request, res: Response): Promise<void> {
  const profile = await service.inviteProfile(
    fromAuth(req),
    req.body as InviteProfileInput,
  );

  created(res, profile, `/api/v1/profiles/${profile.id}`);
}

/** PATCH /api/v1/profiles/:id */
async function update(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const profile = await service.updateProfile(
    fromAuth(req),
    id,
    req.body as UpdateProfileInput,
  );

  ok(res, profile);
}

/** PUT /api/v1/profiles/:id/branches */
async function replaceBranches(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const profile = await service.replaceBranches(
    fromAuth(req),
    id,
    req.body as ReplaceBranchesInput,
  );

  ok(res, profile);
}

/** DELETE /api/v1/profiles/:id — deactivates, never deletes. */
async function deactivate(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  await service.deactivateProfile(fromAuth(req), id);
  noContent(res);
}
