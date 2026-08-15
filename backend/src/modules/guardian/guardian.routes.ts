import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../common/async-handler.js';
import { uuidParam } from '../../common/schema.js';
import {
  createGuardianSchema,
  guardianQuerySchema,
  updateGuardianSchema,
} from './guardian.schema.js';
import * as controller from './guardian.controller.js';

export const guardianRouter = Router();

guardianRouter.get(
  '/',
  validate({ query: guardianQuerySchema }),
  asyncHandler(controller.list),
);

guardianRouter.post(
  '/',
  validate({ body: createGuardianSchema }),
  asyncHandler(controller.create),
);

guardianRouter.get('/:id', validate({ params: uuidParam }), asyncHandler(controller.get));

guardianRouter.patch(
  '/:id',
  validate({ params: uuidParam, body: updateGuardianSchema }),
  asyncHandler(controller.update),
);

guardianRouter.delete(
  '/:id',
  validate({ params: uuidParam }),
  asyncHandler(controller.remove),
);
