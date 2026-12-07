import { Router, type Request, type Response } from 'express';
import { requireAdmin } from '../../middleware/require-role.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../common/async-handler.js';
import { created, ok, okList } from '../../common/response.js';
import { pageMeta, type PageParams } from '../../common/pagination.js';
import { uuidParam } from '../../common/schema.js';
import { fromAuth } from '../../common/tenant.js';
import {
  ledgerPageQuery,
  voidSchema,
  type VoidInput,
} from '../payment/payment.schema.js';
import {
  balancesQuerySchema,
  createChargeSchema,
  createPriceItemSchema,
  noQuerySchema,
  priceItemQuerySchema,
  studentChargeParams,
  updatePriceItemSchema,
  type BalancesQuery,
  type CreateChargeInput,
  type CreatePriceItemInput,
  type PriceItemQuery,
  type UpdatePriceItemInput,
} from './fee.schema.js';
import * as service from './fee.service.js';

/** Mounted at `/price-items`. Reads for everyone; only admins change the list. */
export const priceItemRouter = Router();

/** Mounted at `/students`, beside `studentRouter`. */
export const studentFeeRouter = Router();

/** Mounted at `/balances`. */
export const balanceRouter = Router();

priceItemRouter.get(
  '/',
  validate({ query: priceItemQuerySchema }),
  asyncHandler(listItems),
);

priceItemRouter.post(
  '/',
  requireAdmin,
  validate({ body: createPriceItemSchema }),
  asyncHandler(createItem),
);

priceItemRouter.patch(
  '/:id',
  requireAdmin,
  validate({ params: uuidParam, body: updatePriceItemSchema }),
  asyncHandler(updateItem),
);

priceItemRouter.post(
  '/:id/archive',
  requireAdmin,
  validate({ params: uuidParam }),
  asyncHandler(archiveItem),
);

priceItemRouter.post(
  '/:id/restore',
  requireAdmin,
  validate({ params: uuidParam }),
  asyncHandler(restoreItem),
);

/*
 * No role gate on charges: whoever can record a payment can add and void a
 * charge, at their own branches. The service's scoping decides which.
 */

studentFeeRouter.get(
  '/:id/charges',
  validate({ params: uuidParam, query: ledgerPageQuery }),
  asyncHandler(listCharges),
);

studentFeeRouter.post(
  '/:id/charges',
  validate({ params: uuidParam, body: createChargeSchema }),
  asyncHandler(createCharge),
);

studentFeeRouter.post(
  '/:id/charges/:chargeId/void',
  validate({ params: studentChargeParams, body: voidSchema }),
  asyncHandler(voidCharge),
);

studentFeeRouter.get(
  '/:id/balance',
  validate({ params: uuidParam, query: noQuerySchema }),
  asyncHandler(studentBalance),
);

balanceRouter.get(
  '/',
  validate({ query: balancesQuerySchema }),
  asyncHandler(listBalances),
);

/* Handlers -------------------------------------------------------------- */

async function listItems(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PriceItemQuery;
  const page = { page: query.page, limit: query.limit };

  const { rows, total } = await service.listItems(
    fromAuth(req),
    query.include_archived ?? false,
    page,
  );

  okList(res, rows, pageMeta(page, total));
}

async function createItem(req: Request, res: Response): Promise<void> {
  const item = await service.createItem(fromAuth(req), req.body as CreatePriceItemInput);

  created(res, item, `/api/v1/price-items/${item.id}`);
}

async function updateItem(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.updateItem(fromAuth(req), id, req.body as UpdatePriceItemInput));
}

async function archiveItem(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.setItemArchived(fromAuth(req), id, true));
}

async function restoreItem(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.setItemArchived(fromAuth(req), id, false));
}

async function listCharges(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };
  const page = req.query as unknown as PageParams;

  const { rows, total } = await service.listCharges(fromAuth(req), id, page);
  okList(res, rows, pageMeta(page, total));
}

async function createCharge(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  created(
    res,
    await service.createCharge(fromAuth(req), id, req.body as CreateChargeInput),
  );
}

async function voidCharge(req: Request, res: Response): Promise<void> {
  const { id, chargeId } = req.params as { id: string; chargeId: string };

  ok(res, await service.voidCharge(fromAuth(req), id, chargeId, req.body as VoidInput));
}

async function studentBalance(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };

  ok(res, await service.getStudentBalance(fromAuth(req), id));
}

async function listBalances(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as BalancesQuery;

  const { rows, total } = await service.listBalances(fromAuth(req), query);
  okList(res, rows, pageMeta(query, total));
}
