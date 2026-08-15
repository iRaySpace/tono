import type { Request, Response } from 'express';
import { created, noContent, ok, okList } from '../../common/response.js';
import { pageMeta } from '../../common/pagination.js';
import { fromAuth } from '../../common/tenant.js';
import type {
  CreateGuardianInput,
  GuardianQuery,
  UpdateGuardianInput,
} from './guardian.schema.js';
import * as service from './guardian.service.js';

/** GET /api/v1/guardians */
export async function list(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as GuardianQuery;
  const page = { page: query.page, limit: query.limit };

  const { rows, total } = await service.listGuardians(
    fromAuth(req),
    { q: query.q ?? null },
    page,
  );

  okList(res, rows, pageMeta(page, total));
}

/** GET /api/v1/guardians/:id — includes linked students. */
export async function get(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.getGuardianDetail(fromAuth(req), id));
}

/** POST /api/v1/guardians */
export async function create(req: Request, res: Response): Promise<void> {
  const guardian = await service.createGuardian(
    fromAuth(req),
    req.body as CreateGuardianInput,
  );

  created(res, guardian, `/api/v1/guardians/${guardian.id}`);
}

/** PATCH /api/v1/guardians/:id */
export async function update(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(
    res,
    await service.updateGuardian(fromAuth(req), id, req.body as UpdateGuardianInput),
  );
}

/** DELETE /api/v1/guardians/:id — soft delete. */
export async function remove(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  await service.deleteGuardian(fromAuth(req), id);
  noContent(res);
}
