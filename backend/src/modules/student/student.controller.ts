import type { Request, Response } from 'express';
import { created, noContent, ok, okList } from '../../common/response.js';
import { pageMeta } from '../../common/pagination.js';
import { fromAuth } from '../../common/tenant.js';
import type {
  AttachGuardianInput,
  CreateEnrollmentInput,
  CreateStudentInput,
  StudentQuery,
  UpdateEnrollmentInput,
  UpdateGuardianLinkInput,
  UpdateStudentInput,
} from './student.schema.js';
import * as service from './student.service.js';

/** GET /api/v1/students */
export async function list(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as StudentQuery;
  const page = { page: query.page, limit: query.limit };

  const { rows, total } = await service.listStudents(
    fromAuth(req),
    {
      q: query.q ?? null,
      // Narrows within what the caller can already see; it never widens it.
      branchId: query.branch_id ?? null,
      school: query.school ?? null,
    },
    page,
  );

  okList(res, rows, pageMeta(page, total));
}

/** GET /api/v1/students/:id — includes branches and guardians. */
export async function get(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.getStudentDetail(fromAuth(req), id));
}

/** POST /api/v1/students */
export async function create(req: Request, res: Response): Promise<void> {
  const student = await service.createStudent(
    fromAuth(req),
    req.body as CreateStudentInput,
  );

  created(res, student, `/api/v1/students/${student.id}`);
}

/** PATCH /api/v1/students/:id */
export async function update(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.updateStudent(fromAuth(req), id, req.body as UpdateStudentInput));
}

/** DELETE /api/v1/students/:id — soft delete. */
export async function remove(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  await service.deleteStudent(fromAuth(req), id);
  noContent(res);
}

/* Enrollment ------------------------------------------------------------- */

export async function listBranches(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.listEnrollments(fromAuth(req), id));
}

export async function enroll(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const enrollment = await service.enrollStudent(
    fromAuth(req),
    id,
    req.body as CreateEnrollmentInput,
  );

  created(res, enrollment, `/api/v1/students/${id}/branches/${enrollment.branch_id}`);
}

export async function updateEnrollment(req: Request, res: Response): Promise<void> {
  const { id, branchId } = req.params as { id: string; branchId: string };

  ok(
    res,
    await service.updateEnrollment(
      fromAuth(req),
      id,
      branchId,
      req.body as UpdateEnrollmentInput,
    ),
  );
}

export async function unenroll(req: Request, res: Response): Promise<void> {
  const { id, branchId } = req.params as { id: string; branchId: string };

  await service.unenrollStudent(fromAuth(req), id, branchId);
  noContent(res);
}

/* Guardian links --------------------------------------------------------- */

export async function listGuardians(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.listGuardians(fromAuth(req), id));
}

export async function attachGuardian(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const guardian = await service.attachGuardian(
    fromAuth(req),
    id,
    req.body as AttachGuardianInput,
  );

  created(res, guardian, `/api/v1/students/${id}/guardians/${guardian.id}`);
}

export async function updateGuardianLink(req: Request, res: Response): Promise<void> {
  const { id, guardianId } = req.params as { id: string; guardianId: string };

  ok(
    res,
    await service.updateGuardianLink(
      fromAuth(req),
      id,
      guardianId,
      req.body as UpdateGuardianLinkInput,
    ),
  );
}

export async function detachGuardian(req: Request, res: Response): Promise<void> {
  const { id, guardianId } = req.params as { id: string; guardianId: string };

  await service.detachGuardian(fromAuth(req), id, guardianId);
  noContent(res);
}
