export type AttendanceStatus = 'present' | 'absent' | 'excused';

/**
 * One student's mark at one branch on one calendar day. **Unmarked is not
 * absent:** with no lesson schedules, nothing here knows who was expected.
 */
export type AttendanceMark = {
  id: string;
  organization_id: string;
  enrollment_id: string;
  student_id: string;
  branch_id: string;
  /** The school's calendar day, `YYYY-MM-DD`. */
  date: string;
  status: AttendanceStatus;
  note: string | null;
  /** When the current status was set: it moves only when the status does. */
  marked_at: string;
  marked_by: string;
  marked_by_name: string | null;
  student_first_name: string;
  student_last_name: string;
  created_at: string;
  updated_at: string;
};
