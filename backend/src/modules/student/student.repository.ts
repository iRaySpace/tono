import { db } from '../../db/supabase.js';
import { requireRow, withTransaction } from '../../db/pool.js';
import { translateDbError } from '../../db/errors.js';
import { applyScope, dedupeById } from '../../common/scope.js';
import { isBranchScoped, type TenantContext } from '../../common/tenant.js';
import { toRange, type PageParams, type Paginated } from '../../common/pagination.js';
import type { EnrollmentStatus, GuardianRelationship } from '../../db/database.types.js';
import { escapeLikePattern } from '../../db/filters.js';
import type { Guardian } from '../guardian/guardian.types.js';
import type {
  Enrollment,
  EnrollmentInScope,
  EnrollmentWithBranch,
  LinkedGuardian,
  Student,
  StudentListFilters,
} from './student.types.js';

const STUDENT_COLUMNS =
  'id, organization_id, first_name, middle_name, last_name, phone_no, birthdate, school, created_at, updated_at';

/**
 * Embed used to narrow students to a set of branches. The constraint name is
 * explicit because `student_branches` has two foreign keys and PostgREST needs
 * to be told which one to traverse.
 */
const ENROLLMENT_EMBED =
  'student_branches!student_branches_student_fkey!inner(branch_id, status)';

/* ---------------------------------------------------------------------------
 * Students
 * ------------------------------------------------------------------------ */

export async function listStudents(
  ctx: TenantContext,
  filters: StudentListFilters,
  page: PageParams,
): Promise<Paginated<Student>> {
  // The join is needed when the caller is branch-scoped, and also when an admin
  // narrows by ?branch_id= — both filter on a column that only exists on the
  // enrollment row.
  const needsJoin = isBranchScoped(ctx) || Boolean(filters.branchId);

  const columns = needsJoin ? `${STUDENT_COLUMNS}, ${ENROLLMENT_EMBED}` : STUDENT_COLUMNS;

  let query = db
    .from('students')
    .select(columns, { count: 'exact' })
    .is('deleted_at', null)
    .order('last_name', { ascending: true })
    .order('first_name', { ascending: true });

  if (filters.q) {
    const term = `%${escapeLikePattern(filters.q)}%`;
    query = query.or(
      `first_name.ilike.${term},last_name.ilike.${term},middle_name.ilike.${term}`,
    );
  }

  if (filters.school) query = query.eq('school', filters.school);

  const scoped = applyScope(query, ctx, {
    branchColumn: needsJoin ? 'student_branches.branch_id' : undefined,
    branchId: filters.branchId ?? null,
  });

  const { from, to } = toRange(page);
  const { data, error, count } = await scoped.range(from, to);

  if (error) throw translateDbError(error);

  // PostgREST aggregates an embedded resource into an array, so one parent row
  // comes back per student even when two of the caller's branches match. The
  // de-dupe is a safety net rather than a correction — §5 calls for it, and it
  // costs nothing if the assumption holds.
  const rows = dedupeById(stripEmbeds(data ?? []));

  return { rows, total: count ?? 0 };
}

/** Drops the embedded enrollment array so the API returns a plain student. */
function stripEmbeds(rows: unknown[]): Student[] {
  return rows.map((row) => {
    const { student_branches: _ignored, ...student } = row as Student & {
      student_branches?: unknown;
    };
    return student as Student;
  });
}

/**
 * A student in another organization returns null — indistinguishable from one
 * that doesn't exist, which is what stops the id space from confirming other
 * schools' records (§5). A staff member also gets null for a student enrolled
 * only at branches they aren't assigned to.
 */
export async function findStudentById(
  ctx: TenantContext,
  id: string,
): Promise<Student | null> {
  const needsJoin = isBranchScoped(ctx);
  const columns = needsJoin ? `${STUDENT_COLUMNS}, ${ENROLLMENT_EMBED}` : STUDENT_COLUMNS;

  const query = db.from('students').select(columns).eq('id', id).is('deleted_at', null);

  const scoped = applyScope(query, ctx, {
    branchColumn: needsJoin ? 'student_branches.branch_id' : undefined,
  });

  const { data, error } = await scoped.limit(1);

  if (error) throw translateDbError(error);

  const [row] = stripEmbeds(data ?? []);
  return row ?? null;
}

export type StudentInsert = {
  organization_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  phone_no: string | null;
  birthdate: string | null;
  school: string | null;
};

export async function insertStudent(input: StudentInsert): Promise<Student> {
  const { data, error } = await db
    .from('students')
    .insert(input)
    .select(STUDENT_COLUMNS)
    .single();

  if (error) throw translateDbError(error);
  return data as Student;
}

export type StudentPatch = Partial<Omit<StudentInsert, 'organization_id'>>;

export async function updateStudent(
  ctx: TenantContext,
  id: string,
  patch: StudentPatch,
): Promise<Student | null> {
  const { data, error } = await db
    .from('students')
    .update(patch)
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .is('deleted_at', null)
    .select(STUDENT_COLUMNS)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Student | null) ?? null;
}

/**
 * Soft delete. Student records are the ones you regret hard-deleting, and
 * Phase 6 will hang attendance and payments off their enrollments.
 */
export async function softDeleteStudent(
  ctx: TenantContext,
  id: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('students')
    .update({ deleted_at: new Date().toISOString() })
    .eq('organization_id', ctx.organizationId)
    .eq('id', id)
    .is('deleted_at', null)
    .select('id');

  if (error) throw translateDbError(error);
  return (data ?? []).length > 0;
}

/* ---------------------------------------------------------------------------
 * Enrollment (student_branches)
 * ------------------------------------------------------------------------ */

const ENROLLMENT_COLUMNS =
  'id, organization_id, student_id, branch_id, status, enrolled_at, created_at, updated_at';

export async function listEnrollments(
  ctx: TenantContext,
  studentId: string,
): Promise<EnrollmentWithBranch[]> {
  const query = db
    .from('student_branches')
    .select(`${ENROLLMENT_COLUMNS}, branches!student_branches_branch_fkey(branch_name)`)
    .eq('student_id', studentId)
    .order('enrolled_at', { ascending: false });

  // A staff member sees this student's enrollments at their own branches only,
  // even though the student row itself is shared across the school.
  const scoped = applyScope(query, ctx, { branchColumn: 'branch_id' });

  const { data, error } = await scoped;

  if (error) throw translateDbError(error);

  return (data ?? []).map((row) => {
    const { branches, ...enrollment } = row as Enrollment & {
      branches: { branch_name: string } | null;
    };
    return { ...enrollment, branch_name: branches?.branch_name ?? null };
  });
}

export async function findEnrollment(
  ctx: TenantContext,
  studentId: string,
  branchId: string,
): Promise<Enrollment | null> {
  const { data, error } = await db
    .from('student_branches')
    .select(ENROLLMENT_COLUMNS)
    .eq('organization_id', ctx.organizationId)
    .eq('student_id', studentId)
    .eq('branch_id', branchId)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Enrollment | null) ?? null;
}

/**
 * One of this student's enrollments, by its own id. Organization-scoped only, so
 * the caller can tell an enrollment that is not this student's (404) from one at
 * a branch they aren't assigned to (403, from `assertBranchAccess`).
 */
export async function findEnrollmentById(
  ctx: TenantContext,
  studentId: string,
  enrollmentId: string,
): Promise<Enrollment | null> {
  const { data, error } = await db
    .from('student_branches')
    .select(ENROLLMENT_COLUMNS)
    .eq('organization_id', ctx.organizationId)
    .eq('student_id', studentId)
    .eq('id', enrollmentId)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Enrollment | null) ?? null;
}

/** PostgREST's default ceiling on one response. */
const ENROLLMENT_BATCH = 1000;

/**
 * Every enrollment the caller can see, whatever its status, with its student's
 * names and its branch's. Powers `GET /balances`, which has to work out every
 * student's balance before it can sort or filter on one, so paging happens
 * after this rather than in the query.
 */
export async function listEnrollmentsInScope(
  ctx: TenantContext,
  branchId: string | null,
): Promise<EnrollmentInScope[]> {
  const enrollments: EnrollmentInScope[] = [];

  for (let from = 0; ; from += ENROLLMENT_BATCH) {
    const query = db
      .from('student_branches')
      .select(
        `id, student_id, branch_id,
         branches!student_branches_branch_fkey(branch_name),
         students!student_branches_student_fkey!inner(first_name, middle_name, last_name)`,
      )
      .is('students.deleted_at', null)
      .order('enrolled_at', { ascending: false })
      .order('id', { ascending: true });

    const { data, error } = await applyScope(query, ctx, {
      branchColumn: 'branch_id',
      branchId,
    }).range(from, from + ENROLLMENT_BATCH - 1);

    if (error) throw translateDbError(error);

    for (const row of data ?? []) {
      const { branches, students, ...enrollment } = row as unknown as {
        id: string;
        student_id: string;
        branch_id: string;
        branches: { branch_name: string } | null;
        students: { first_name: string; middle_name: string | null; last_name: string };
      };

      enrollments.push({
        ...enrollment,
        ...students,
        branch_name: branches?.branch_name ?? null,
      });
    }

    if ((data ?? []).length < ENROLLMENT_BATCH) return enrollments;
  }
}

export type EnrollmentInsert = {
  organization_id: string;
  student_id: string;
  branch_id: string;
  status?: EnrollmentStatus;
  enrolled_at?: string;
};

export async function insertEnrollment(input: EnrollmentInsert): Promise<Enrollment> {
  const { data, error } = await db
    .from('student_branches')
    .insert(input)
    .select(ENROLLMENT_COLUMNS)
    .single();

  if (error) {
    throw translateDbError(error, {
      conflict: 'This student is already enrolled at that branch',
      // The composite FK is what makes a cross-tenant enrollment impossible
      // rather than merely rejected — reaching this message means the service
      // layer's own check was bypassed.
      reference: 'That branch does not exist in this organization',
    });
  }

  return data as Enrollment;
}

export async function updateEnrollment(
  ctx: TenantContext,
  studentId: string,
  branchId: string,
  patch: { status?: EnrollmentStatus; enrolled_at?: string },
): Promise<Enrollment | null> {
  const { data, error } = await db
    .from('student_branches')
    .update(patch)
    .eq('organization_id', ctx.organizationId)
    .eq('student_id', studentId)
    .eq('branch_id', branchId)
    .select(ENROLLMENT_COLUMNS)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as Enrollment | null) ?? null;
}

export async function deleteEnrollment(
  ctx: TenantContext,
  studentId: string,
  branchId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('student_branches')
    .delete()
    .eq('organization_id', ctx.organizationId)
    .eq('student_id', studentId)
    .eq('branch_id', branchId)
    .select('id');

  if (error) {
    throw translateDbError(error, {
      reference: 'This enrollment has records attached and cannot be removed',
    });
  }

  return (data ?? []).length > 0;
}

/** Students enrolled at one branch — powers `GET /branches/:id/students`. */
export async function listStudentsAtBranch(
  ctx: TenantContext,
  branchId: string,
  filters: { status?: EnrollmentStatus | null },
  page: PageParams,
): Promise<Paginated<Student>> {
  let query = db
    .from('student_branches')
    .select(`students!student_branches_student_fkey!inner(${STUDENT_COLUMNS})`, {
      count: 'exact',
    })
    .eq('organization_id', ctx.organizationId)
    .eq('branch_id', branchId)
    .is('students.deleted_at', null);

  if (filters.status) query = query.eq('status', filters.status);

  const { from, to } = toRange(page);
  const { data, error, count } = await query.range(from, to);

  if (error) throw translateDbError(error);

  const rows = (data ?? [])
    .map((row) => (row as { students: Student | null }).students)
    .filter((student): student is Student => student !== null);

  return { rows: dedupeById(rows), total: count ?? 0 };
}

/* ---------------------------------------------------------------------------
 * Student <-> Guardian links
 * ------------------------------------------------------------------------ */

const GUARDIAN_COLUMNS =
  'id, organization_id, first_name, middle_name, last_name, phone_no, email, line_1, line_2, city_town, province, zip_code, country, created_at, updated_at';

export async function listGuardiansForStudent(
  ctx: TenantContext,
  studentId: string,
): Promise<LinkedGuardian[]> {
  const { data, error } = await db
    .from('student_guardians')
    .select(
      `relationship, is_primary, guardians!student_guardians_guardian_fkey(${GUARDIAN_COLUMNS}, deleted_at)`,
    )
    .eq('organization_id', ctx.organizationId)
    .eq('student_id', studentId)
    .order('is_primary', { ascending: false });

  if (error) throw translateDbError(error);

  return (data ?? [])
    .map((row) => {
      const typed = row as {
        relationship: GuardianRelationship;
        is_primary: boolean;
        guardians: (Guardian & { deleted_at: string | null }) | null;
      };

      // A soft-deleted guardian keeps its link row for history but is not a
      // contact any more, so it doesn't appear on the student.
      if (!typed.guardians || typed.guardians.deleted_at) return null;

      const { deleted_at: _deleted, ...guardian } = typed.guardians;

      return {
        ...guardian,
        relationship: typed.relationship,
        is_primary: typed.is_primary,
      };
    })
    .filter((guardian): guardian is LinkedGuardian => guardian !== null);
}

export type GuardianLink = {
  organization_id: string;
  student_id: string;
  guardian_id: string;
  relationship: GuardianRelationship;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
};

export async function findGuardianLink(
  ctx: TenantContext,
  studentId: string,
  guardianId: string,
): Promise<GuardianLink | null> {
  const { data, error } = await db
    .from('student_guardians')
    .select(
      'organization_id, student_id, guardian_id, relationship, is_primary, created_at, updated_at',
    )
    .eq('organization_id', ctx.organizationId)
    .eq('student_id', studentId)
    .eq('guardian_id', guardianId)
    .maybeSingle();

  if (error) throw translateDbError(error);
  return (data as GuardianLink | null) ?? null;
}

const GUARDIAN_LINK_COLUMNS =
  'organization_id, student_id, guardian_id, relationship, is_primary, created_at, updated_at';

/**
 * Insert-or-update, in one transaction, because promoting a new primary means
 * demoting the old one first.
 *
 * `student_guardians_one_primary` is a partial unique index, so doing this in
 * two round-trips leaves a window where the student has two primaries and the
 * second statement fails. See §4.
 */
export async function linkGuardian(
  ctx: TenantContext,
  studentId: string,
  guardianId: string,
  relationship: GuardianRelationship,
  isPrimary: boolean,
): Promise<GuardianLink> {
  return withTransaction(
    async (tx) => {
      if (isPrimary) {
        await tx.query(
          `update student_guardians
           set is_primary = false
           where student_id = $1
             and organization_id = $2
             and is_primary
             and guardian_id <> $3`,
          [studentId, ctx.organizationId, guardianId],
        );
      }

      const { rows } = await tx.query<GuardianLink>(
        `insert into student_guardians (
           organization_id, student_id, guardian_id, relationship, is_primary
         )
         values ($1, $2, $3, $4, $5)
         on conflict (student_id, guardian_id) do update
           set relationship = excluded.relationship,
               is_primary   = excluded.is_primary
         returning ${GUARDIAN_LINK_COLUMNS}`,
        [ctx.organizationId, studentId, guardianId, relationship, isPrimary],
      );

      return requireRow(rows, 'guardian link upsert');
    },
    {
      conflict: 'This guardian is already linked to this student',
      reference: 'That guardian does not exist in this organization',
    },
  );
}

export async function unlinkGuardian(
  ctx: TenantContext,
  studentId: string,
  guardianId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('student_guardians')
    .delete()
    .eq('organization_id', ctx.organizationId)
    .eq('student_id', studentId)
    .eq('guardian_id', guardianId)
    .select('guardian_id');

  if (error) throw translateDbError(error);
  return (data ?? []).length > 0;
}
