import { Router, type Request, type Response } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAdmin } from '../../middleware/require-role.js';
import { asyncHandler } from '../../common/async-handler.js';
import { created, noContent, ok, okList } from '../../common/response.js';
import { pageMeta } from '../../common/pagination.js';
import { fromAuth } from '../../common/tenant.js';
import { uuidParam } from '../../common/schema.js';
import * as studentService from '../student/student.service.js';
import {
  branchQuerySchema,
  branchStudentsQuerySchema,
  createBranchSchema,
  updateBranchSchema,
  type BranchQuery,
  type BranchStudentsQuery,
  type CreateBranchInput,
  type UpdateBranchInput,
} from './branch.schema.js';
import * as service from './branch.service.js';

export const branchRouter = Router();

// Reads are open to both roles and scoped per-caller in the repository. Writes
// are admin-only: a 403 here, never a 404, because the branch is in the
// caller's own organization and only their role is the problem (§6).
branchRouter.get('/', validate({ query: branchQuerySchema }), asyncHandler(list));

branchRouter.post(
  '/',
  requireAdmin,
  validate({ body: createBranchSchema }),
  asyncHandler(create),
);

branchRouter.get('/:id', validate({ params: uuidParam }), asyncHandler(get));

branchRouter.patch(
  '/:id',
  requireAdmin,
  validate({ params: uuidParam, body: updateBranchSchema }),
  asyncHandler(update),
);

branchRouter.delete(
  '/:id',
  requireAdmin,
  validate({ params: uuidParam }),
  asyncHandler(remove),
);

branchRouter.get(
  '/:id/students',
  validate({ params: uuidParam, query: branchStudentsQuerySchema }),
  asyncHandler(listStudents),
);

/** GET /api/v1/branches — admin: all in org; staff: their assigned branches. */
/* Handlers -------------------------------------------------------------- */

async function list(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as BranchQuery;
  const page = { page: query.page, limit: query.limit };

  const { rows, total } = await service.listBranches(
    fromAuth(req),
    { q: query.q ?? null },
    page,
  );

  okList(res, rows, pageMeta(page, total));
}

/** GET /api/v1/branches/:id */
async function get(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.getBranch(fromAuth(req), id));
}

/** POST /api/v1/branches */
async function create(req: Request, res: Response): Promise<void> {
  const branch = await service.createBranch(fromAuth(req), req.body as CreateBranchInput);

  created(res, branch, `/api/v1/branches/${branch.id}`);
}

/** PATCH /api/v1/branches/:id */
async function update(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const branch = await service.updateBranch(
    fromAuth(req),
    id,
    req.body as UpdateBranchInput,
  );

  ok(res, branch);
}

/** DELETE /api/v1/branches/:id — 409 while anyone is still enrolled. */
async function remove(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  await service.deleteBranch(fromAuth(req), id);
  noContent(res);
}

/** GET /api/v1/branches/:id/students */
async function listStudents(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };
  const query = req.query as unknown as BranchStudentsQuery;
  const page = { page: query.page, limit: query.limit };

  const { rows, total } = await studentService.listStudentsAtBranch(
    fromAuth(req),
    id,
    { status: query.status ?? null },
    page,
  );

  okList(res, rows, pageMeta(page, total));
}
