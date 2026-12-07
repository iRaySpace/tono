import {
  balancesQuerySchema,
  createChargeSchema,
  createPriceItemSchema,
  noQuerySchema,
  priceItemQuerySchema,
  studentChargeParams,
  updatePriceItemSchema,
} from '../../modules/fee/fee.schema.js';
import { ledgerPageQuery, voidSchema } from '../../modules/payment/payment.schema.js';
import { uuidParam } from '../../common/schema.js';
import { registry } from '../registry.js';
import { BalanceRow, Charge, PriceItem, StudentBalance } from '../schemas.js';
import { data, errors, list } from '../responses.js';

registry.registerPath({
  method: 'get',
  path: '/api/v1/price-items',
  tags: ['Fees'],
  summary: 'The price list',
  description: 'Packages first, then fees, each by name. Archived items only when asked.',
  request: { query: priceItemQuerySchema },
  responses: {
    200: list('The school’s price list.', PriceItem),
    ...errors(400, 401, 403),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/price-items',
  tags: ['Fees'],
  summary: 'Add an item to the price list',
  description:
    'Admin only. A fee carries no `lessons` or validity; a package requires ' +
    '`lessons`, and `valid_unit` comes only with `valid_for`.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: createPriceItemSchema } },
    },
  },
  responses: {
    201: data('The new item.', PriceItem),
    ...errors(400, 401, 403, 409),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/price-items/{id}',
  tags: ['Fees'],
  summary: 'Change an item on the price list',
  description:
    'Admin only. Only the keys sent change, except that a body naming `kind` ' +
    'describes the whole item, so package fields it leaves out are cleared. ' +
    'Charges already made keep their own copy.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: updatePriceItemSchema } },
    },
  },
  responses: {
    200: data('The updated item.', PriceItem),
    ...errors(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/price-items/{id}/archive',
  tags: ['Fees'],
  summary: 'Stop offering an item',
  description: 'Admin only, and idempotent. Charges made from it stand.',
  request: { params: uuidParam },
  responses: { 200: data('The item.', PriceItem), ...errors(400, 401, 403, 404) },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/price-items/{id}/restore',
  tags: ['Fees'],
  summary: 'Offer an archived item again',
  description: 'Admin only, and idempotent. 409 if another item now has its name.',
  request: { params: uuidParam },
  responses: { 200: data('The item.', PriceItem), ...errors(400, 401, 403, 404, 409) },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/students/{id}/charges',
  tags: ['Fees'],
  summary: 'A student’s charges',
  description: 'Newest `charged_on` first, voided charges included.',
  request: { params: uuidParam, query: ledgerPageQuery },
  responses: {
    200: list('Charges visible to the caller.', Charge),
    ...errors(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/students/{id}/charges',
  tags: ['Fees'],
  summary: 'Charge a student from the price list',
  description:
    'The name, kind and currency come from the item and the school. A package ' +
    'must send `lessons` and `expires_on`, `null` for never; a fee sends neither.' +
    '\n\n**Not safe to retry:** a repeated request makes a second charge.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: createChargeSchema } },
    },
  },
  responses: {
    201: data('The new charge.', Charge),
    ...errors(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/students/{id}/charges/{chargeId}/void',
  tags: ['Fees'],
  summary: 'Void a charge',
  description: 'The row survives with a reason. Voiding a package frees its lessons.',
  request: {
    params: studentChargeParams,
    body: {
      required: true,
      content: { 'application/json': { schema: voidSchema } },
    },
  },
  responses: {
    200: data('The voided charge.', Charge),
    ...errors(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/students/{id}/balance',
  tags: ['Fees'],
  summary: 'What a student owes, and lessons left',
  description:
    'Per enrollment the caller can see, and summed. Staff see their own ' +
    'branches’ share, so their total is the sum of what they can see.',
  request: { params: uuidParam, query: noQuerySchema },
  responses: {
    200: data('The balance.', StudentBalance),
    ...errors(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/balances',
  tags: ['Fees'],
  summary: 'Every student’s balance',
  description:
    'Students with an enrollment in scope, whatever its status: a student who ' +
    'left can still owe. `sort` is `owed` (most first, the default) or `name`.',
  request: { query: balancesQuerySchema },
  responses: {
    200: list('One row per student.', BalanceRow),
    ...errors(400, 401, 403),
  },
});
