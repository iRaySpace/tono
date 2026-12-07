import { randomUUID } from 'node:crypto';
import type { TenantContext } from '../../common/tenant.js';
import type { AttendanceMark, AttendanceStatus } from './attendance.types.js';

/*
 * **In memory, until this has a table.** Marks live in this process, so a
 * restart loses them, and `routes.ts` keeps these routes out of production for
 * that reason.
 *
 * Nothing above this file knows that. Each function takes the tenant context
 * first and returns a promise, the shape of every other repository, so replacing
 * this file with queries changes nothing in the service or the routes.
 */

/** Keyed by school, branch, day and student: the one-mark-per-day rule, as a key. */
const marks = new Map<string, AttendanceMark>();

function keyOf(
  organizationId: string,
  branchId: string,
  date: string,
  studentId: string,
): string {
  return `${organizationId}|${branchId}|${date}|${studentId}`;
}

/** One day at one branch, newest `marked_at` first. */
export async function listMarksForDay(
  ctx: TenantContext,
  branchId: string,
  date: string,
): Promise<AttendanceMark[]> {
  return [...marks.values()]
    .filter(
      (mark) =>
        mark.organization_id === ctx.organizationId &&
        mark.branch_id === branchId &&
        mark.date === date,
    )
    .sort((a, b) => b.marked_at.localeCompare(a.marked_at));
}

export type MarkUpsert = {
  enrollmentId: string;
  studentId: string;
  branchId: string;
  date: string;
  status: AttendanceStatus;
  note: string | null;
  markedByName: string | null;
  studentFirstName: string;
  studentLastName: string;
};

/**
 * Creates or replaces the student's mark for the day: idempotent, so a
 * double-pressed Check in records one mark.
 *
 * `marked_at` and `marked_by` move only with the status. Editing a reason must
 * not move a check-in time, or say someone else checked the student in.
 */
export async function upsertMark(
  ctx: TenantContext,
  input: MarkUpsert,
): Promise<AttendanceMark> {
  const key = keyOf(ctx.organizationId, input.branchId, input.date, input.studentId);
  const existing = marks.get(key);
  const now = new Date().toISOString();
  const kept = existing?.status === input.status ? existing : null;

  const mark: AttendanceMark = {
    id: existing?.id ?? randomUUID(),
    organization_id: ctx.organizationId,
    enrollment_id: input.enrollmentId,
    student_id: input.studentId,
    branch_id: input.branchId,
    date: input.date,
    status: input.status,
    note: input.note,
    marked_at: kept?.marked_at ?? now,
    marked_by: kept?.marked_by ?? ctx.userId,
    marked_by_name: kept ? kept.marked_by_name : input.markedByName,
    student_first_name: input.studentFirstName,
    student_last_name: input.studentLastName,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };

  marks.set(key, mark);
  return mark;
}

/** No error when there was no mark, so an Undo racing another clear cannot fail. */
export async function deleteMark(
  ctx: TenantContext,
  branchId: string,
  date: string,
  studentId: string,
): Promise<void> {
  marks.delete(keyOf(ctx.organizationId, branchId, date, studentId));
}

/** The dates of each enrollment's `present` marks: what uses up package lessons. */
export async function listPresentDatesByEnrollment(
  ctx: TenantContext,
): Promise<Map<string, string[]>> {
  const dates = new Map<string, string[]>();

  for (const mark of marks.values()) {
    if (mark.organization_id !== ctx.organizationId || mark.status !== 'present')
      continue;

    const forEnrollment = dates.get(mark.enrollment_id);
    if (forEnrollment) forEnrollment.push(mark.date);
    else dates.set(mark.enrollment_id, [mark.date]);
  }

  return dates;
}
