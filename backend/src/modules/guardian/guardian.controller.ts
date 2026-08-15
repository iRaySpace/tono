import { Router, type Request, type Response } from 'express';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../common/async-handler.js';
import { created, noContent, ok, okList } from '../../common/response.js';
import { pageMeta } from '../../common/pagination.js';
import { fromAuth } from '../../common/tenant.js';
import { uuidParam } from '../../common/schema.js';
import {
  createGuardianSchema,
  guardianQuerySchema,
  updateGuardianSchema,
  type CreateGuardianInput,
  type GuardianQuery,
  type UpdateGuardianInput,
} from './guardian.schema.js';
import * as service from './guardian.service.js';

export const guardianRouter = Router();

guardianRouter.get('/', validate({ query: guardianQuerySchema }), asyncHandler(list));

guardianRouter.post('/', validate({ body: createGuardianSchema }), asyncHandler(create));

guardianRouter.get('/:id', validate({ params: uuidParam }), asyncHandler(get));

guardianRouter.patch(
  '/:id',
  validate({ params: uuidParam, body: updateGuardianSchema }),
  asyncHandler(update),
);

guardianRouter.delete('/:id', validate({ params: uuidParam }), asyncHandler(remove));

/** GET /api/v1/guardians */
/* Handlers -------------------------------------------------------------- */

async function list(req: Request, res: Response): Promise<void> {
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
async function get(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.getGuardianDetail(fromAuth(req), id));
}

/** POST /api/v1/guardians */
async function create(req: Request, res: Response): Promise<void> {
  const guardian = await service.createGuardian(
    fromAuth(req),
    req.body as CreateGuardianInput,
  );

  created(res, guardian, `/api/v1/guardians/${guardian.id}`);
}

/** PATCH /api/v1/guardians/:id */
async function update(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(
    res,
    await service.updateGuardian(fromAuth(req), id, req.body as UpdateGuardianInput),
  );
}

/** DELETE /api/v1/guardians/:id — soft delete. */
async function remove(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  await service.deleteGuardian(fromAuth(req), id);
  noContent(res);
}
