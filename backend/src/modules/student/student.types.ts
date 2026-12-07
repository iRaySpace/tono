import type { EnrollmentStatus, GuardianRelationship } from '../../db/database.types.js';
import type { Guardian } from '../guardian/guardian.types.js';

export type Student = {
  id: string;
  organization_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  phone_no: string | null;
  birthdate: string | null;
  school: string | null;
  created_at: string;
  updated_at: string;
};

/**
 * One student at one branch. Branch-specific state lives here rather than on
 * the student, because the student row is shared across the school's branches.
 *
 * The surrogate `id` is what Phase 6 hangs off: "enrollment 5 missed session
 * 12" is exact where "student 5 was absent" is ambiguous in a multi-branch
 * school, and a student attending two branches keeps separate balances at each.
 */
export type Enrollment = {
  id: string;
  organization_id: string;
  student_id: string;
  branch_id: string;
  status: EnrollmentStatus;
  enrolled_at: string;
  created_at: string;
  updated_at: string;
};

export type EnrollmentWithBranch = Enrollment & {
  branch_name: string | null;
};

/** One enrollment with the names a school-wide list needs: `GET /balances`. */
export type EnrollmentInScope = {
  id: string;
  student_id: string;
  branch_id: string;
  branch_name: string | null;
  first_name: string;
  middle_name: string | null;
  last_name: string;
};

/** A guardian as seen through a student, carrying the link's own attributes. */
export type LinkedGuardian = Guardian & {
  relationship: GuardianRelationship;
  is_primary: boolean;
};

/** What `GET /students/:id` composes: the student plus both relationships. */
export type StudentDetail = Student & {
  branches: EnrollmentWithBranch[];
  guardians: LinkedGuardian[];
};

export type StudentListFilters = {
  q?: string | null;
  branchId?: string | null;
  school?: string | null;
};
