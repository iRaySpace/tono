import {
  createOrganizationSchema,
  platformOrganizationQuerySchema,
  platformUpdateOrganizationSchema,
  updateOrganizationSchema,
} from '../../modules/organization/organization.schema.js';
import { uuidParam } from '../../common/schema.js';
import { registry } from '../registry.js';
import { Organization, OrganizationWithUsage } from '../schemas.js';
import { data, errors, list } from '../responses.js';

registry.registerPath({
  method: 'post',
  path: '/api/v1/organizations',
  tags: ['Organizations'],
  summary: 'Self-serve signup: create a school and its first admin',
  description:
    'The only route reachable by a caller who has no profile yet — a valid, ' +
    'email-confirmed token is still required. Supabase owns account creation ' +
    '(`signUp()` with the anon key); this provisions the organization and the ' +
    'caller’s `admin` profile in one Postgres function, because an org with no ' +
    'admin is unrecoverable without support.\n\n' +
    'The slug is derived from the name server-side, with a numeric suffix on ' +
    'collision. A slug in the body is rejected: unknown keys are a 400.\n\n' +
    'Guards: confirmed email required (403 otherwise), one organization per ' +
    'user (409 on the second), and a much tighter rate limit than the rest of ' +
    'the API.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: createOrganizationSchema } },
    },
  },
  responses: {
    201: data('Provisioned. `Location` is `/api/v1/organization`.', Organization),
    ...errors(400, 401, 403, 409),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/organization',
  tags: ['Organizations'],
  summary: 'The caller’s own school, with usage',
  description: 'Admin only. Staff have no business reading billing state.',
  responses: {
    200: data('The organization, its settings and its usage.', OrganizationWithUsage),
    ...errors(401, 403, 404),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/organization',
  tags: ['Organizations'],
  summary: 'Update own school settings',
  description:
    'Admin only, and deliberately narrow: name and localization. `status`, ' +
    '`plan`, `billing_exempt` and `slug` are not settable by a customer.\n\n' +
    '`timezone`, `currency` and `locale` validate against the real registries ' +
    '(IANA, ISO 4217, BCP 47) rather than as free text — a typo’d timezone ' +
    'surfaces as wrong class times weeks later.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: updateOrganizationSchema } },
    },
  },
  responses: {
    200: data('The updated organization.', Organization),
    ...errors(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/platform/organizations',
  tags: ['Platform'],
  summary: 'List every tenant',
  description:
    '`platform_admin` only — that is us, not a customer role. Handlers under ' +
    '`/platform` build no tenant context at all: a platform admin has no ' +
    'organization to be scoped to.',
  request: { query: platformOrganizationQuerySchema },
  responses: {
    200: list('Organizations across all tenants.', Organization),
    ...errors(400, 401, 403),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/platform/organizations/{id}',
  tags: ['Platform'],
  summary: 'Suspend, reactivate, or set a tenant’s plan',
  description:
    'The levers support has over a tenant. Suspension is advisory: a suspended ' +
    'school keeps working and the frontend shows a banner, because locking a ' +
    'paying customer out of their own records over a billing state is a ' +
    'support ticket waiting to happen.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: platformUpdateOrganizationSchema } },
    },
  },
  responses: {
    200: data('The updated organization.', Organization),
    ...errors(400, 401, 403, 404),
  },
});
