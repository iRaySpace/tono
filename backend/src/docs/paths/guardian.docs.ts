import {
  createGuardianSchema,
  guardianQuerySchema,
  updateGuardianSchema,
} from '../../modules/guardian/guardian.schema.js';
import { uuidParam } from '../../common/schema.js';
import { registry } from '../registry.js';
import { Guardian, GuardianDetail } from '../schemas.js';
import { data, errors, list, noContent } from '../responses.js';

registry.registerPath({
  method: 'get',
  path: '/api/v1/guardians',
  tags: ['Guardians'],
  summary: 'List guardians',
  description:
    'An admin sees every guardian in the school; a staff member sees only ' +
    'those linked to a student at one of their branches.',
  request: { query: guardianQuerySchema },
  responses: {
    200: list('Guardians visible to the caller.', Guardian),
    ...errors(400, 401),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/guardians',
  tags: ['Guardians'],
  summary: 'Create a guardian',
  description:
    'Contact details are "and/or": both `phone_no` and `email` are nullable ' +
    'individually, but at least one is required. That rule is expressed twice ' +
    'on purpose — here for a clean field-level 400, and as a check constraint ' +
    'so there is no path around it.\n\n' +
    'Guardians are usually created through `POST /students/{id}/guardians` ' +
    'instead, which links them to a student in the same request.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: createGuardianSchema } },
    },
  },
  responses: {
    201: data('Created. `Location` points at the new guardian.', Guardian),
    ...errors(400, 401, 403),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/guardians/{id}',
  tags: ['Guardians'],
  summary: 'Read one guardian, with their students',
  request: { params: uuidParam },
  responses: {
    200: data('The guardian and their linked students.', GuardianDetail),
    ...errors(400, 401, 404),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/guardians/{id}',
  tags: ['Guardians'],
  summary: 'Update a guardian',
  description:
    'The contactable rule is re-checked against the merged row, not just the ' +
    'patch — a PATCH that clears the only phone number while sending no email ' +
    'is a 400.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: updateGuardianSchema } },
    },
  },
  responses: { 200: data('The updated guardian.', Guardian), ...errors(400, 401, 404) },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/guardians/{id}',
  tags: ['Guardians'],
  summary: 'Soft-delete a guardian',
  description: 'Sets `deleted_at`, and the links to their students go with them.',
  request: { params: uuidParam },
  responses: { 204: noContent, ...errors(400, 401, 404) },
});
