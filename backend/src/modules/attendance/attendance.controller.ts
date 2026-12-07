import { Router, type Request, type Response } from 'express';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../common/async-handler.js';
import { noContent, ok } from '../../common/response.js';
import { fromAuth } from '../../common/tenant.js';
import {
  attendanceDayQuery,
  attendanceMarkParams,
  branchAttendanceParams,
  markSchema,
  type MarkInput,
} from './attendance.schema.js';
import * as service from './attendance.service.js';

/** Mounted at `/branches`, beside `branchRouter`. */
export const attendanceRouter = Router();

/*
 * No role gate: checking students in is front-desk work, and the front desk is
 * staff. The difference between roles is *which* branches, which the service's
 * scoping decides.
 */

attendanceRouter.get(
  '/:branchId/attendance',
  validate({ params: branchAttendanceParams, query: attendanceDayQuery }),
  asyncHandler(day),
);

attendanceRouter.put(
  '/:branchId/attendance/:date/students/:studentId',
  validate({ params: attendanceMarkParams, body: markSchema }),
  asyncHandler(mark),
);

attendanceRouter.delete(
  '/:branchId/attendance/:date/students/:studentId',
  validate({ params: attendanceMarkParams }),
  asyncHandler(clear),
);

type MarkParams = { branchId: string; date: string; studentId: string };

/** GET /api/v1/branches/:branchId/attendance?date= */
async function day(req: Request, res: Response): Promise<void> {
  const { branchId } = req.params as { branchId: string };
  const { date } = req.query as unknown as { date: string };

  ok(res, await service.listDay(fromAuth(req), branchId, date));
}

/** PUT /api/v1/branches/:branchId/attendance/:date/students/:studentId */
async function mark(req: Request, res: Response): Promise<void> {
  const { branchId, date, studentId } = req.params as MarkParams;

  ok(
    res,
    await service.setMark(
      fromAuth(req),
      branchId,
      date,
      studentId,
      req.body as MarkInput,
    ),
  );
}

/** DELETE /api/v1/branches/:branchId/attendance/:date/students/:studentId */
async function clear(req: Request, res: Response): Promise<void> {
  const { branchId, date, studentId } = req.params as MarkParams;

  await service.clearMark(fromAuth(req), branchId, date, studentId);
  noContent(res);
}
