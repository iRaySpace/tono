import type { Request, Response } from 'express';
import { created, ok, okList } from '../../common/response.js';
import { pageMeta } from '../../common/pagination.js';
import { fromAuth } from '../../common/tenant.js';
import { UnauthorizedError } from '../../common/errors.js';
import type {
  CreateOrganizationInput,
  PlatformOrganizationQuery,
  PlatformUpdateOrganizationInput,
  UpdateOrganizationInput,
} from './organization.schema.js';
import * as service from './organization.service.js';

/** POST /api/v1/organizations — self-serve signup. */
export async function create(req: Request, res: Response): Promise<void> {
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
export async function getOwn(req: Request, res: Response): Promise<void> {
  const organization = await service.getOwnOrganization(fromAuth(req));
  ok(res, organization);
}

/** PATCH /api/v1/organization */
export async function updateOwn(req: Request, res: Response): Promise<void> {
  const organization = await service.updateOwnOrganization(
    fromAuth(req),
    req.body as UpdateOrganizationInput,
  );
  ok(res, organization);
}

/** GET /api/v1/platform/organizations */
export async function listPlatform(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PlatformOrganizationQuery;

  const { rows, total } = await service.listAllOrganizations(
    { status: query.status ?? null, q: query.q ?? null },
    { page: query.page, limit: query.limit },
  );

  okList(res, rows, pageMeta({ page: query.page, limit: query.limit }, total));
}

/** PATCH /api/v1/platform/organizations/:id */
export async function updatePlatform(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const organization = await service.platformUpdateOrganization(
    id,
    req.body as PlatformUpdateOrganizationInput,
  );

  ok(res, organization);
}
