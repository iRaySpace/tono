import type { Request, Response } from 'express';
import { created, noContent, ok, okList } from '../../common/response.js';
import { pageMeta } from '../../common/pagination.js';
import { fromAuth } from '../../common/tenant.js';
import * as studentService from '../student/student.service.js';
import type {
  BranchQuery,
  BranchStudentsQuery,
  CreateBranchInput,
  UpdateBranchInput,
} from './branch.schema.js';
import * as service from './branch.service.js';

/** GET /api/v1/branches — admin: all in org; staff: their assigned branches. */
export async function list(req: Request, res: Response): Promise<void> {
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
export async function get(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.getBranch(fromAuth(req), id));
}

/** POST /api/v1/branches */
export async function create(req: Request, res: Response): Promise<void> {
  const branch = await service.createBranch(fromAuth(req), req.body as CreateBranchInput);

  created(res, branch, `/api/v1/branches/${branch.id}`);
}

/** PATCH /api/v1/branches/:id */
export async function update(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const branch = await service.updateBranch(
    fromAuth(req),
    id,
    req.body as UpdateBranchInput,
  );

  ok(res, branch);
}

/** DELETE /api/v1/branches/:id — 409 while anyone is still enrolled. */
export async function remove(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  await service.deleteBranch(fromAuth(req), id);
  noContent(res);
}

/** GET /api/v1/branches/:id/students */
export async function listStudents(req: Request, res: Response): Promise<void> {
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
