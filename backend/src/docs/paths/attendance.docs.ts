import {
  attendanceDayQuery,
  attendanceMarkParams,
  branchAttendanceParams,
  markSchema,
} from '../../modules/attendance/attendance.schema.js';
import { registry } from '../registry.js';
import { AttendanceMark } from '../schemas.js';
import { data, errors, noContent, unpagedList } from '../responses.js';

registry.registerPath({
  method: 'get',
  path: '/api/v1/branches/{branchId}/attendance',
  tags: ['Attendance'],
  summary: 'One day’s marks at a branch',
  description:
    'Newest `marked_at` first, and unpaginated: a day is bounded by the branch’s ' +
    'roster. Unmarked is not absent, because nothing here knows who was expected.',
  request: { params: branchAttendanceParams, query: attendanceDayQuery },
  responses: {
    200: unpagedList('The day’s marks.', AttendanceMark),
    ...errors(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'put',
  path: '/api/v1/branches/{branchId}/attendance/{date}/students/{studentId}',
  tags: ['Attendance'],
  summary: 'Set one student’s mark for the day',
  description:
    'Replaces any mark, and is idempotent: a double-pressed Check in records one ' +
    'mark. `date` is a real calendar day, not after today in the school’s ' +
    'timezone. `marked_at` moves only when the status does.',
  request: {
    params: attendanceMarkParams,
    body: {
      required: true,
      content: { 'application/json': { schema: markSchema } },
    },
  },
  responses: {
    200: data('The mark, created or replaced alike.', AttendanceMark),
    ...errors(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/branches/{branchId}/attendance/{date}/students/{studentId}',
  tags: ['Attendance'],
  summary: 'Clear one student’s mark for the day',
  description:
    '204 also when there was no mark, so an Undo racing another clear cannot fail.',
  request: { params: attendanceMarkParams },
  responses: { 204: noContent, ...errors(400, 401, 403, 404) },
});
