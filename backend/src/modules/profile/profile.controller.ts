import type { Request, Response } from 'express';
import { created, noContent, ok } from '../../common/response.js';
import { fromAuth } from '../../common/tenant.js';
import { UnauthorizedError } from '../../common/errors.js';
import type {
  InviteProfileInput,
  ProfileQuery,
  ReplaceBranchesInput,
  UpdateProfileInput,
} from './profile.schema.js';
import * as service from './profile.service.js';

/** GET /api/v1/me */
export async function me(req: Request, res: Response): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');

  ok(res, await service.getMe(req.auth));
}

/** GET /api/v1/profiles */
export async function list(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as ProfileQuery;

  const profiles = await service.listProfiles(fromAuth(req), {
    branchId: query.branch_id ?? null,
    role: query.role ?? null,
    status: query.status ?? null,
  });

  ok(res, profiles);
}

/** POST /api/v1/profiles/invite */
export async function invite(req: Request, res: Response): Promise<void> {
  const profile = await service.inviteProfile(
    fromAuth(req),
    req.body as InviteProfileInput,
  );

  created(res, profile, `/api/v1/profiles/${profile.id}`);
}

/** PATCH /api/v1/profiles/:id */
export async function update(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const profile = await service.updateProfile(
    fromAuth(req),
    id,
    req.body as UpdateProfileInput,
  );

  ok(res, profile);
}

/** PUT /api/v1/profiles/:id/branches */
export async function replaceBranches(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const profile = await service.replaceBranches(
    fromAuth(req),
    id,
    req.body as ReplaceBranchesInput,
  );

  ok(res, profile);
}

/** DELETE /api/v1/profiles/:id — deactivates, never deletes. */
export async function deactivate(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  await service.deactivateProfile(fromAuth(req), id);
  noContent(res);
}
