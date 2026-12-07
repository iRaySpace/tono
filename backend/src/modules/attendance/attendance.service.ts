import {
  ConflictError,
  NotFoundError,
  ValidationError,
  fieldIssue,
} from '../../common/errors.js';
import { assertBranchAccess } from '../../common/scope.js';
import { todayIn } from '../../common/school-day.js';
import type { TenantContext } from '../../common/tenant.js';
import { assertBranchesExist, getBranch } from '../branch/branch.service.js';
import { requireOrganization } from '../organization/organization.service.js';
import { profileDisplayName } from '../profile/profile.service.js';
import * as studentRepository from '../student/student.repository.js';
import { getStudent } from '../student/student.service.js';
import type { MarkInput } from './attendance.schema.js';
import type { AttendanceMark } from './attendance.types.js';
import * as repository from './attendance.repository.js';

export async function listDay(
  ctx: TenantContext,
  branchId: string,
  date: string,
): Promise<AttendanceMark[]> {
  // The scoped read: 404 for a branch this caller can't see, and 403 for staff
  // with no assignments.
  await getBranch(ctx, branchId);

  return repository.listMarksForDay(ctx, branchId, date);
}

/**
 * Sets one student's mark for the day. Keyed by student and branch rather than
 * enrollment id, because the check-in roster holds plain students: the server
 * resolves the enrollment.
 */
export async function setMark(
  ctx: TenantContext,
  branchId: string,
  date: string,
  studentId: string,
  input: MarkInput,
): Promise<AttendanceMark> {
  const organization = await requireOrganization(ctx);

  if (date > todayIn(organization.timezone)) {
    throw new ValidationError(undefined, [
      fieldIssue('params.date', 'Cannot be after today'),
    ]);
  }

  await assertBranchesExist(ctx, [branchId]);
  assertBranchAccess(ctx, branchId);

  const student = await getStudent(ctx, studentId);
  const enrollment = await studentRepository.findEnrollment(ctx, studentId, branchId);

  if (!enrollment) {
    throw new NotFoundError('This student is not enrolled at this branch');
  }

  if (enrollment.status !== 'active') {
    throw new ConflictError("This student's enrollment at this branch is not active");
  }

  return repository.upsertMark(ctx, {
    enrollmentId: enrollment.id,
    studentId,
    branchId,
    date,
    status: input.status,
    note: input.note ?? null,
    markedByName: await profileDisplayName(ctx, ctx.userId),
    studentFirstName: student.first_name,
    studentLastName: student.last_name,
  });
}

export async function clearMark(
  ctx: TenantContext,
  branchId: string,
  date: string,
  studentId: string,
): Promise<void> {
  await assertBranchesExist(ctx, [branchId]);
  assertBranchAccess(ctx, branchId);

  await repository.deleteMark(ctx, branchId, date, studentId);
}
