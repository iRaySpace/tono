import { z } from 'zod';
import { isoDate, optionalText } from '../../common/schema.js';

export const attendanceStatus = z.enum(['present', 'absent', 'excused']);

export const branchAttendanceParams = z.object({ branchId: z.string().uuid() });

export const attendanceDayQuery = z.object({ date: isoDate }).strict();

/** `/branches/:branchId/attendance/:date/students/:studentId`. */
export const attendanceMarkParams = z.object({
  branchId: z.string().uuid(),
  date: isoDate,
  studentId: z.string().uuid(),
});

/** A `PUT` replaces the whole mark, so an absent `note` stores `null`. */
export const markSchema = z
  .object({
    status: attendanceStatus,
    note: optionalText(200),
  })
  .strict();

export type MarkInput = z.infer<typeof markSchema>;
