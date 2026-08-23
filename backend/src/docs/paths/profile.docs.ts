import {
  inviteProfileSchema,
  profileQuerySchema,
  replaceBranchesSchema,
  updateMeSchema,
  updateProfileSchema,
} from '../../modules/profile/profile.schema.js';
import { uuidParam } from '../../common/schema.js';
import { registry } from '../registry.js';
import { Me, ProfileWithBranches } from '../schemas.js';
import { data, errors, noContent, unpagedList } from '../responses.js';

registry.registerPath({
  method: 'get',
  path: '/api/v1/me',
  tags: ['Me'],
  summary: 'The caller’s own profile, role, organization and branches',
  description:
    'Open to every authenticated role, `platform_admin` included — whose ' +
    '`organization` is null. `organization.status` is how the frontend knows ' +
    'to render the suspension banner; no route is blocked by it.',
  responses: {
    200: data('The caller’s profile and organization.', Me),
    ...errors(401, 404),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/me',
  tags: ['Me'],
  summary: 'Update the caller’s own contact details',
  description:
    'The one write open to every authenticated role. The body carries no id — ' +
    'the row updated is always the token’s own — and no `role`, `status` or ' +
    '`email`: self-promotion and self-deactivation are what the admin gate on ' +
    '`/profiles` exists to prevent, and the contact email is an admin’s to ' +
    'manage. Returns the same payload as `GET /api/v1/me`.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: updateMeSchema } },
    },
  },
  responses: {
    200: data('The caller’s updated profile and organization.', Me),
    ...errors(400, 401, 404),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/profiles',
  tags: ['Profiles'],
  summary: 'List staff accounts',
  description:
    'Admin only, within their own organization. Staff read their own profile ' +
    'through `/me` and nothing else here. Not paginated — a school’s staff ' +
    'list is small and a UI shows all of it.',
  request: { query: profileQuerySchema },
  responses: {
    200: unpagedList(
      'Staff accounts, with branch assignments resolved.',
      ProfileWithBranches,
    ),
    ...errors(400, 401, 403),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/profiles/invite',
  tags: ['Profiles'],
  summary: 'Invite a staff account',
  description:
    'Sends a Supabase invite email and creates the profile plus one ' +
    '`profile_branches` row per assigned branch, in one transaction — a staff ' +
    'account that exists but is assigned nowhere sees nothing and looks broken ' +
    'to whoever just got the email.\n\n' +
    'The organization comes from the caller’s token, so an admin can only ever ' +
    'invite into their own school, and every id in `branch_ids` is checked ' +
    'against it. A `staff` invite with an empty `branch_ids` is rejected: that ' +
    'is the invariant the join table cannot express as a constraint.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: inviteProfileSchema } },
    },
  },
  responses: {
    201: data('Invited. `Location` points at the new profile.', ProfileWithBranches),
    ...errors(400, 401, 403, 409, 422),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/profiles/{id}',
  tags: ['Profiles'],
  summary: 'Update a staff account, or reactivate one',
  description:
    'Also the way back from deactivation: `{ "status": "active" }`. The email ' +
    'here is the contact address, not the login credential — only Supabase can ' +
    'change the latter.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: updateProfileSchema } },
    },
  },
  responses: {
    200: data('The updated profile.', ProfileWithBranches),
    ...errors(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'put',
  path: '/api/v1/profiles/{id}/branches',
  tags: ['Profiles'],
  summary: 'Replace a staff member’s branch assignments',
  description:
    'The one `PUT` in the API: replacing the whole set *is* the operation. A ' +
    'checkbox list submits the complete selection, and diffing it server-side ' +
    'is simpler and less racy than emitting add/remove calls. Invalidates the ' +
    'profile cache, so revoked access takes effect on the next request.',
  request: {
    params: uuidParam,
    body: {
      required: true,
      content: { 'application/json': { schema: replaceBranchesSchema } },
    },
  },
  responses: {
    200: data('The profile with its new assignments.', ProfileWithBranches),
    ...errors(400, 401, 403, 404, 422),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/profiles/{id}',
  tags: ['Profiles'],
  summary: 'Deactivate a staff account',
  description:
    'Sets `status = "inactive"`; the row is never deleted. Access is revoked ' +
    'immediately, while every class, session and attendance record that will ' +
    'reference this person keeps resolving.',
  request: { params: uuidParam },
  responses: { 204: noContent, ...errors(400, 401, 403, 404) },
});
