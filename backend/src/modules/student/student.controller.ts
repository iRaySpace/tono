import { Router, type Request, type Response } from 'express';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../common/async-handler.js';
import { created, noContent, ok, okList } from '../../common/response.js';
import { pageMeta } from '../../common/pagination.js';
import { fromAuth } from '../../common/tenant.js';
import { uuidParam } from '../../common/schema.js';
import {
  attachGuardianSchema,
  createEnrollmentSchema,
  createStudentSchema,
  studentBranchParams,
  studentGuardianParams,
  studentQuerySchema,
  updateEnrollmentSchema,
  updateGuardianLinkSchema,
  updateStudentSchema,
  type AttachGuardianInput,
  type CreateEnrollmentInput,
  type CreateStudentInput,
  type StudentQuery,
  type UpdateEnrollmentInput,
  type UpdateGuardianLinkInput,
  type UpdateStudentInput,
} from './student.schema.js';
import * as service from './student.service.js';

export const studentRouter = Router();

/*
 * No role gate on this module: both admin and staff work with students, and the
 * difference between them is *which* students, which the repository's
 * applyScope already enforces. Adding requireRole here would be redundant at
 * best and misleading at worst.
 */

studentRouter.get('/', validate({ query: studentQuerySchema }), asyncHandler(list));

studentRouter.post('/', validate({ body: createStudentSchema }), asyncHandler(create));

studentRouter.get('/:id', validate({ params: uuidParam }), asyncHandler(get));

studentRouter.patch(
  '/:id',
  validate({ params: uuidParam, body: updateStudentSchema }),
  asyncHandler(update),
);

studentRouter.delete('/:id', validate({ params: uuidParam }), asyncHandler(remove));

/* Enrollment ------------------------------------------------------------- */

studentRouter.get(
  '/:id/branches',
  validate({ params: uuidParam }),
  asyncHandler(listBranches),
);

studentRouter.post(
  '/:id/branches',
  validate({ params: uuidParam, body: createEnrollmentSchema }),
  asyncHandler(enroll),
);

studentRouter.patch(
  '/:id/branches/:branchId',
  validate({ params: studentBranchParams, body: updateEnrollmentSchema }),
  asyncHandler(updateEnrollment),
);

studentRouter.delete(
  '/:id/branches/:branchId',
  validate({ params: studentBranchParams }),
  asyncHandler(unenroll),
);

/* Guardian links --------------------------------------------------------- */

studentRouter.get(
  '/:id/guardians',
  validate({ params: uuidParam }),
  asyncHandler(listGuardians),
);

studentRouter.post(
  '/:id/guardians',
  validate({ params: uuidParam, body: attachGuardianSchema }),
  asyncHandler(attachGuardian),
);

studentRouter.patch(
  '/:id/guardians/:guardianId',
  validate({ params: studentGuardianParams, body: updateGuardianLinkSchema }),
  asyncHandler(updateGuardianLink),
);

studentRouter.delete(
  '/:id/guardians/:guardianId',
  validate({ params: studentGuardianParams }),
  asyncHandler(detachGuardian),
);

/** GET /api/v1/students */
/* Handlers -------------------------------------------------------------- */

async function list(req: Request, res: Response): Promise<void> {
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
async function get(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.getStudentDetail(fromAuth(req), id));
}

/** POST /api/v1/students */
async function create(req: Request, res: Response): Promise<void> {
  const student = await service.createStudent(
    fromAuth(req),
    req.body as CreateStudentInput,
  );

  created(res, student, `/api/v1/students/${student.id}`);
}

/** PATCH /api/v1/students/:id */
async function update(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.updateStudent(fromAuth(req), id, req.body as UpdateStudentInput));
}

/** DELETE /api/v1/students/:id — soft delete. */
async function remove(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  await service.deleteStudent(fromAuth(req), id);
  noContent(res);
}

/* Enrollment ------------------------------------------------------------- */

async function listBranches(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.listEnrollments(fromAuth(req), id));
}

async function enroll(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const enrollment = await service.enrollStudent(
    fromAuth(req),
    id,
    req.body as CreateEnrollmentInput,
  );

  created(res, enrollment, `/api/v1/students/${id}/branches/${enrollment.branch_id}`);
}

async function updateEnrollment(req: Request, res: Response): Promise<void> {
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

async function unenroll(req: Request, res: Response): Promise<void> {
  const { id, branchId } = req.params as { id: string; branchId: string };

  await service.unenrollStudent(fromAuth(req), id, branchId);
  noContent(res);
}

/* Guardian links --------------------------------------------------------- */

async function listGuardians(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.listGuardians(fromAuth(req), id));
}

async function attachGuardian(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  const guardian = await service.attachGuardian(
    fromAuth(req),
    id,
    req.body as AttachGuardianInput,
  );

  created(res, guardian, `/api/v1/students/${id}/guardians/${guardian.id}`);
}

async function updateGuardianLink(req: Request, res: Response): Promise<void> {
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

async function detachGuardian(req: Request, res: Response): Promise<void> {
  const { id, guardianId } = req.params as { id: string; guardianId: string };

  await service.detachGuardian(fromAuth(req), id, guardianId);
  noContent(res);
}
