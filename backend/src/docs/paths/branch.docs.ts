import {
  branchQuerySchema,
  branchStudentsQuerySchema,
  createBranchSchema,
  updateBranchSchema,
} from '../../modules/branch/branch.schema.js';
import { uuidParam } from '../../common/schema.js';
import { registry } from '../registry.js';
import { Branch, Student } from '../schemas.js';
import { data, errors, list, noContent } from '../responses.js';

registry.registerPath({
  method: 'get',
  path: '/api/v1/branches',
  tags: ['Branches'],
  summary: 'List branches',
  description:
    'Both roles read; the result is scoped per caller. An admin sees every ' +
    'branch in the school, a staff member only the ones they are assigned to.',
  request: { query: branchQuerySchema },
  responses: {
    200: list('Branches visible to the caller.', Branch),
    ...errors(400, 401),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/branches',
  tags: ['Branches'],
  summary: 'Create a branch',
  description:
    'Admin only. `country` is optional: the service fills it from the ' +
    'organization’s `default_country`. Branch names are unique per school, ' +
    'case-insensitively.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: createBranchSchema } },
    },
  },
  responses: {
    201: data('Created. `Location` points at the new branch.', Branch),
    ...errors(400, 401, 403, 409),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/branches/{id}',
  tags: ['Branches'],
  summary: 'Read one branch',
  request: { params: uuidParam },
  responses: { 200: data('The branch.', Branch), ...errors(400, 401, 404) },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/branches/{id}',
  tags: ['Branches'],
  summary: 'Update a branch',
  description:
    'Admin only — a 403 here, never a 404, because the branch is in the ' +
    'caller’s own organization and only their role is the problem.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: updateBranchSchema } },
    },
  },
  responses: { 200: data('The updated branch.', Branch), ...errors(400, 401, 403, 404) },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/branches/{id}',
  tags: ['Branches'],
  summary: 'Delete a branch',
  description:
    'Admin only, and a hard delete — branches are few and deliberate. Refused ' +
    'with a 409 while anyone is still enrolled.',
  request: { params: uuidParam },
  responses: { 204: noContent, ...errors(400, 401, 403, 404, 409) },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/branches/{id}/students',
  tags: ['Branches'],
  summary: 'The roster at one branch',
  description: 'Filterable by enrollment status.',
  request: { params: uuidParam, query: branchStudentsQuerySchema },
  responses: {
    200: list('Students enrolled at this branch.', Student),
    ...errors(400, 401, 403, 404),
  },
});
