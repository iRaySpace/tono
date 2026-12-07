/**
 * The student wire contract, mirroring `backend/src/modules/student/` field for
 * field. Names stay `snake_case` end to end: they *are* the contract, and a
 * camelCase mapping layer would be a second source of truth for no gain.
 *
 * A student is really three things — the person, their enrollments
 * (`student_branches`) and their guardians (`student_guardians`). This module
 * owns the person and reads the other two; writing them is
 * `student-enrollment` and `student-guardians`.
 */

/**
 * One student, as every **list** returns them.
 *
 * Note what is *not* here: any branch. Students have no branch column — the
 * dimension lives on `student_branches`, and `stripEmbeds` drops the embed
 * server-side before the row reaches the API. So the table cannot show a branch
 * column without an N+1 of detail calls. Branches appear on the detail page,
 * where one request carries them.
 */
export interface Student {
  id: string;
  organization_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  phone_no: string | null;
  /** A plain calendar date, `YYYY-MM-DD`. No time, no zone — see `formatBirthdate`. */
  birthdate: string | null;
  school: string | null;
  created_at: string;
  updated_at: string;
}

export type EnrollmentStatus = 'active' | 'inactive' | 'transferred';

export type GuardianRelationship =
  | 'mother'
  | 'father'
  | 'grandparent'
  | 'sibling'
  | 'guardian'
  | 'other';

/**
 * One student at one branch. Branch-specific state lives here rather than on
 * the student, because the student row is shared across a school's branches.
 */
export interface Enrollment {
  id: string;
  organization_id: string;
  student_id: string;
  branch_id: string;
  status: EnrollmentStatus;
  enrolled_at: string;
  created_at: string;
  updated_at: string;
}

/** `GET /students/:id` resolves the branch name alongside each enrollment. */
export interface EnrollmentWithBranch extends Enrollment {
  branch_name: string | null;
}

/** A guardian as seen through a student, carrying the link's own attributes. */
export interface LinkedGuardian {
  id: string;
  organization_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  phone_no: string | null;
  email: string | null;
  line_1: string | null;
  line_2: string | null;
  city_town: string | null;
  province: string | null;
  zip_code: string | null;
  country: string | null;
  created_at: string;
  updated_at: string;
  relationship: GuardianRelationship;
  is_primary: boolean;
}

/**
 * What `GET /students/:id` composes: the student plus both relationships,
 * resolved server-side so the detail screen is one request rather than three.
 *
 * `PATCH /students/:id` answers with a plain `Student` — **not** this. A page
 * holding a `StudentDetail` must merge a save's response rather than assign it,
 * or both arrays vanish silently.
 */
export interface StudentDetail extends Student {
  branches: EnrollmentWithBranch[];
  guardians: LinkedGuardian[];
}

/**
 * The body of `POST /students`, mirroring `createStudentSchema`.
 *
 * That schema is `.strict()`: an unknown key is a 400, not a silently dropped
 * field. So this is the exact set of keys that may be sent.
 *
 * `organization_id` is absent because it comes off the bearer token — a tenant
 * id in a request body is the classic multi-tenant leak.
 *
 * `branch_ids` enrols on create and is capped at 20 by the schema. It is
 * optional on the wire, but a **staff** account that omits it creates a student
 * it cannot then see: the list join is `!inner`, so a student with no
 * enrollment is invisible to anyone branch-scoped. The form enforces what the
 * schema does not.
 */
export interface CreateStudentInput {
  first_name: string;
  middle_name?: string | null;
  last_name: string;
  /** Sent exactly as typed; the server normalizes to E.164. */
  phone_no?: string | null;
  /** `YYYY-MM-DD`, and a real calendar date. */
  birthdate?: string | null;
  school?: string | null;
  branch_ids?: string[];
}

/**
 * The body of `PATCH /students/:id` — the same object `.omit({ branch_ids })`,
 * `.partial()`, `.strict()`, plus "at least one key", so an empty body is a 400
 * rather than a no-op.
 *
 * `null` is meaningful and distinct from absence: the server's `!== undefined`
 * checks read an omitted key as "leave this column alone" and an explicit
 * `null` as "clear it".
 *
 * **`branch_ids` is deliberately absent.** Enrollment has its own endpoint, and
 * `.strict()` makes sending it here a 400.
 */
export interface UpdateStudentInput {
  first_name?: string;
  middle_name?: string | null;
  last_name?: string;
  phone_no?: string | null;
  birthdate?: string | null;
  school?: string | null;
}

/**
 * `GET /students` query, mirroring `studentQuerySchema`.
 *
 * `q` matches `first_name`, `last_name` and `middle_name` with `ilike` — not
 * `school`, not `phone_no`. `school` is an **exact** `.eq`, not a search.
 *
 * Both are `z.string().trim().min(1)` inside a `.strict()` schema, so an
 * emptied box must omit the parameter rather than send it empty.
 * `StudentService.list` is what enforces that.
 */
export interface StudentQuery {
  page: number;
  limit: number;
  q?: string;
  branch_id?: string;
  school?: string;
}
