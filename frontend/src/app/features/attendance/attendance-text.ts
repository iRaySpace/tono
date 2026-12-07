import { ApiError } from '../../core/http/api.types';
import { Student } from '../student/student.types';
import { AttendanceStatus } from './attendance.types';

/** Wire values are lowercase; these are what a person reads. */
export const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'Present',
  absent: 'Absent',
  excused: 'Excused',
};

type Named = Pick<Student, 'first_name' | 'middle_name' | 'last_name'>;

/** First and last, the way a front desk says a name. */
export function fullName(student: Named): string {
  return `${student.first_name} ${student.last_name}`;
}

export function initials(student: Named): string {
  const last = student.last_name.trim().split(/\s+/).pop() ?? '';
  return `${student.first_name.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

/**
 * What a search compares: lower case, accents stripped, spaces collapsed.
 *
 * Filipino names carry accents that nobody types at a front desk, so `pena`
 * has to find `Peña`. `NFD` splits each accented letter into the letter plus a
 * combining mark, and the marks are what the range removes.
 */
export function searchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every name a student goes by, middle included, as one searchable string. */
export function searchableName(student: Named): string {
  return searchKey(
    [student.first_name, student.middle_name, student.last_name].filter(Boolean).join(' '),
  );
}

/**
 * Why a mark could not be saved, in words that say what to do next. The
 * statuses are the proposed contract's: 403 from `assertBranchAccess`, 404 for
 * a student not enrolled at the branch, 409 for an enrollment that is not
 * active.
 */
export function writeFailure(error: unknown, name: string): string {
  if (!(error instanceof ApiError)) {
    return `We could not save attendance for ${name}. Please try again.`;
  }

  switch (error.status) {
    case 403:
      return 'You are not assigned to this branch, so you cannot mark attendance here.';
    case 404:
      return `${name} is not enrolled at this branch. Reload the page to refresh the list.`;
    case 409:
      return `${name}'s enrollment at this branch is not active.`;
    default:
      return error.message;
  }
}
