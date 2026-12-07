import { Router, type Request, type Response } from 'express';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../common/async-handler.js';
import { created, ok, okList } from '../../common/response.js';
import { pageMeta, type PageParams } from '../../common/pagination.js';
import { uuidParam } from '../../common/schema.js';
import { fromAuth } from '../../common/tenant.js';
import {
  ledgerPageQuery,
  recordPaymentSchema,
  studentPaymentParams,
  summaryQuerySchema,
  voidSchema,
  type RecordPaymentInput,
  type SummaryQuery,
  type VoidInput,
} from './payment.schema.js';
import * as service from './payment.service.js';

/** Mounted at `/students`, beside `studentRouter`. */
export const studentPaymentRouter = Router();

/** Mounted at `/payments`. */
export const paymentRouter = Router();

/*
 * No role gate on either (roadmap D2, D5): staff record, void and see the
 * summary too, narrowed to their own branches by the service's scoping. There is
 * no PATCH and no DELETE: a payment is immutable once written.
 */

studentPaymentRouter.get(
  '/:id/payments',
  validate({ params: uuidParam, query: ledgerPageQuery }),
  asyncHandler(list),
);

studentPaymentRouter.post(
  '/:id/payments',
  validate({ params: uuidParam, body: recordPaymentSchema }),
  asyncHandler(record),
);

studentPaymentRouter.post(
  '/:id/payments/:paymentId/void',
  validate({ params: studentPaymentParams, body: voidSchema }),
  asyncHandler(voidOne),
);

paymentRouter.get(
  '/summary',
  validate({ query: summaryQuerySchema }),
  asyncHandler(summary),
);

/** GET /api/v1/students/:id/payments */
async function list(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };
  const page = req.query as unknown as PageParams;

  const { rows, total } = await service.listPayments(fromAuth(req), id, page);
  okList(res, rows, pageMeta(page, total));
}

/** POST /api/v1/students/:id/payments */
async function record(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  created(
    res,
    await service.recordPayment(fromAuth(req), id, req.body as RecordPaymentInput),
  );
}

/** POST /api/v1/students/:id/payments/:paymentId/void */
async function voidOne(req: Request, res: Response): Promise<void> {
  const { id, paymentId } = req.params as { id: string; paymentId: string };

  ok(res, await service.voidPayment(fromAuth(req), id, paymentId, req.body as VoidInput));
}

/** GET /api/v1/payments/summary */
async function summary(req: Request, res: Response): Promise<void> {
  ok(res, await service.getSummary(fromAuth(req), req.query as unknown as SummaryQuery));
}
