/**
 * The attendance wire contract — **proposed, not read.** No attendance table or
 * module exists yet; these types mirror `.spec/attendance-checkin.md`, which the
 * backend slice will implement. When it ships, every field here is re-checked
 * against the backend source and the spec corrected wherever the two disagree.
 *
 * One mark per student, per branch, per day. **Unmarked is not absent:** with
 * no lesson schedules, nothing here can know who was expected on a given day.
 */

export type AttendanceStatus = 'present' | 'absent' | 'excused';

export interface AttendanceMark {
  id: string;
  organization_id: string;
  enrollment_id: string;
  student_id: string;
  branch_id: string;
  /** The school's calendar day, `YYYY-MM-DD`. Never parsed through `Date`. */
  date: string;
  status: AttendanceStatus;
  note: string | null;
  /**
   * When the current status was set — "checked in at" for `present`. It moves
   * only when the status does, so editing a reason never moves a check-in time.
   */
  marked_at: string;
  marked_by: string;
  marked_by_name: string | null;
  /** Resolved server-side, like `branch_name` on an enrollment. */
  student_first_name: string;
  student_last_name: string;
  created_at: string;
  updated_at: string;
}

/**
 * The body of `PUT /branches/:branchId/attendance/:date/students/:studentId`.
 *
 * A `PUT` replaces the whole mark, so an absent `note` stores `null`. It is
 * idempotent on purpose: a double-pressed Check in records one mark.
 */
export interface MarkInput {
  status: AttendanceStatus;
  note?: string | null;
}
