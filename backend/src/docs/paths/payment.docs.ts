import {
  ledgerPageQuery,
  recordPaymentSchema,
  studentPaymentParams,
  summaryQuerySchema,
  voidSchema,
} from '../../modules/payment/payment.schema.js';
import { uuidParam } from '../../common/schema.js';
import { registry } from '../registry.js';
import { Payment, PaymentSummary } from '../schemas.js';
import { data, errors, list } from '../responses.js';

registry.registerPath({
  method: 'get',
  path: '/api/v1/students/{id}/payments',
  tags: ['Payments'],
  summary: 'A student’s payment history',
  description:
    'Newest `paid_on` first, voided payments included. Staff see only payments ' +
    'at their own branches.',
  request: { params: uuidParam, query: ledgerPageQuery },
  responses: {
    200: list('Payments visible to the caller.', Payment),
    ...errors(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/students/{id}/payments',
  tags: ['Payments'],
  summary: 'Record a payment',
  description:
    '`amount` is a decimal string, with no more decimals than the school’s ' +
    'currency allows. `paid_on` may not be after today in the school’s timezone.' +
    '\n\n**Not safe to retry:** a repeated request records a second payment, and ' +
    'the duplicate has to be voided.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: recordPaymentSchema } },
    },
  },
  responses: {
    201: data('The new payment.', Payment),
    ...errors(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/students/{id}/payments/{paymentId}/void',
  tags: ['Payments'],
  summary: 'Void a payment',
  description:
    'A `POST` and not a `DELETE`: the row survives and gains who, when and why. ' +
    'Anyone who could record it may void it.',
  request: {
    params: studentPaymentParams,
    body: {
      required: true,
      content: { 'application/json': { schema: voidSchema } },
    },
  },
  responses: {
    200: data('The voided payment.', Payment),
    ...errors(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/payments/summary',
  tags: ['Payments'],
  summary: 'Gross collected per month',
  description:
    'Non-void payments by `paid_on` month and branch, at most 36 months. A ' +
    '`branch_id` the caller cannot see narrows to no columns rather than failing, ' +
    'because a 403 or 404 would confirm the branch exists.',
  request: { query: summaryQuerySchema },
  responses: {
    200: data('Every month and branch, with every total.', PaymentSummary),
    ...errors(400, 401, 403),
  },
});
