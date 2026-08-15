import { ConflictError, NotFoundError } from '../../common/errors.js';
import { normalizePhone } from '../../common/phone.js';
import { assertBranchAccess } from '../../common/scope.js';
import type { PageParams, Paginated } from '../../common/pagination.js';
import type { TenantContext } from '../../common/tenant.js';
import type { EnrollmentStatus } from '../../db/database.types.js';
import { findOrganizationById } from '../organization/organization.repository.js';
import { assertBranchesExist, dialingCode, getBranch } from '../branch/branch.service.js';
import * as guardianRepository from '../guardian/guardian.repository.js';
import type {
  AttachGuardianInput,
  CreateEnrollmentInput,
  CreateStudentInput,
  UpdateEnrollmentInput,
  UpdateGuardianLinkInput,
  UpdateStudentInput,
} from './student.schema.js';
import type {
  Enrollment,
  EnrollmentWithBranch,
  LinkedGuardian,
  Student,
  StudentDetail,
  StudentListFilters,
} from './student.types.js';
import * as repository from './student.repository.js';

export function listStudents(
  ctx: TenantContext,
  filters: StudentListFilters,
  page: PageParams,
): Promise<Paginated<Student>> {
  return repository.listStudents(ctx, filters, page);
}

export async function getStudent(ctx: TenantContext, id: string): Promise<Student> {
  const student = await repository.findStudentById(ctx, id);

  if (!student) {
    throw new NotFoundError('Student not found');
  }

  return student;
}

/**
 * `GET /students/:id` — the student with both relationships resolved, so the
 * detail screen is one request rather than three.
 */
export async function getStudentDetail(
  ctx: TenantContext,
  id: string,
): Promise<StudentDetail> {
  const student = await getStudent(ctx, id);

  const [branches, guardians] = await Promise.all([
    repository.listEnrollments(ctx, id),
    repository.listGuardiansForStudent(ctx, id),
  ]);

  return { ...student, branches, guardians };
}

export async function createStudent(
  ctx: TenantContext,
  input: CreateStudentInput,
): Promise<StudentDetail> {
  const organization = await findOrganizationById(ctx.organizationId);
  const branchIds = [...new Set(input.branch_ids ?? [])];

  // Validate the branches before creating anything: a student who exists but
  // failed to enroll is a worse outcome than a rejected request. Cross-tenant
  // ids fail here as a 404 rather than reaching the composite FK.
  if (branchIds.length > 0) {
    await assertBranchesExist(ctx, branchIds);
    for (const branchId of branchIds) {
      assertBranchAccess(ctx, branchId);
    }
  }

  const student = await repository.insertStudent({
    organization_id: ctx.organizationId,
    first_name: input.first_name,
    middle_name: input.middle_name ?? null,
    last_name: input.last_name,
    // Normalized before it reaches the repository, so two spellings of the same
    // number are one string in the database and lookups stay exact-match.
    phone_no: normalizePhone(input.phone_no, dialingCode(organization?.default_country)),
    birthdate: input.birthdate ?? null,
    school: input.school ?? null,
  });

  for (const branchId of branchIds) {
    await repository.insertEnrollment({
      organization_id: ctx.organizationId,
      student_id: student.id,
      branch_id: branchId,
    });
  }

  const branches = await repository.listEnrollments(ctx, student.id);
  return { ...student, branches, guardians: [] };
}

export async function updateStudent(
  ctx: TenantContext,
  id: string,
  input: UpdateStudentInput,
): Promise<Student> {
  // Read through the scoped finder first, so a staff member can't patch a
  // student they can't see — the update itself is only org-scoped.
  await getStudent(ctx, id);

  const organization = await findOrganizationById(ctx.organizationId);

  const patch: repository.StudentPatch = {};

  if (input.first_name !== undefined) patch.first_name = input.first_name;
  if (input.middle_name !== undefined) patch.middle_name = input.middle_name ?? null;
  if (input.last_name !== undefined) patch.last_name = input.last_name;
  if (input.phone_no !== undefined) {
    patch.phone_no = normalizePhone(
      input.phone_no,
      dialingCode(organization?.default_country),
    );
  }
  if (input.birthdate !== undefined) patch.birthdate = input.birthdate ?? null;
  if (input.school !== undefined) patch.school = input.school ?? null;

  const updated = await repository.updateStudent(ctx, id, patch);

  if (!updated) {
    throw new NotFoundError('Student not found');
  }

  return updated;
}

export async function deleteStudent(ctx: TenantContext, id: string): Promise<void> {
  await getStudent(ctx, id);

  const deleted = await repository.softDeleteStudent(ctx, id);

  if (!deleted) {
    throw new NotFoundError('Student not found');
  }
}

/* ---------------------------------------------------------------------------
 * Enrollment
 * ------------------------------------------------------------------------ */

export async function listEnrollments(
  ctx: TenantContext,
  studentId: string,
): Promise<EnrollmentWithBranch[]> {
  await getStudent(ctx, studentId);
  return repository.listEnrollments(ctx, studentId);
}

export async function enrollStudent(
  ctx: TenantContext,
  studentId: string,
  input: CreateEnrollmentInput,
): Promise<Enrollment> {
  await getStudent(ctx, studentId);
  await assertBranchesExist(ctx, [input.branch_id]);

  // The write-side mirror of applyScope: a staff member cannot enroll anyone
  // into a branch they don't work at, even one they can otherwise see.
  assertBranchAccess(ctx, input.branch_id);

  const existing = await repository.findEnrollment(ctx, studentId, input.branch_id);

  if (existing) {
    throw new ConflictError('This student is already enrolled at that branch');
  }

  return repository.insertEnrollment({
    organization_id: ctx.organizationId,
    student_id: studentId,
    branch_id: input.branch_id,
    ...(input.status ? { status: input.status } : {}),
    ...(input.enrolled_at ? { enrolled_at: input.enrolled_at } : {}),
  });
}

export async function updateEnrollment(
  ctx: TenantContext,
  studentId: string,
  branchId: string,
  input: UpdateEnrollmentInput,
): Promise<Enrollment> {
  await getStudent(ctx, studentId);
  assertBranchAccess(ctx, branchId);

  const patch: { status?: EnrollmentStatus; enrolled_at?: string } = {};
  if (input.status !== undefined) patch.status = input.status;
  if (input.enrolled_at !== undefined) patch.enrolled_at = input.enrolled_at;

  const updated = await repository.updateEnrollment(ctx, studentId, branchId, patch);

  if (!updated) {
    throw new NotFoundError('Enrollment not found');
  }

  return updated;
}

export async function unenrollStudent(
  ctx: TenantContext,
  studentId: string,
  branchId: string,
): Promise<void> {
  await getStudent(ctx, studentId);
  assertBranchAccess(ctx, branchId);

  const deleted = await repository.deleteEnrollment(ctx, studentId, branchId);

  if (!deleted) {
    throw new NotFoundError('Enrollment not found');
  }
}

export async function listStudentsAtBranch(
  ctx: TenantContext,
  branchId: string,
  filters: { status?: EnrollmentStatus | null },
  page: PageParams,
): Promise<Paginated<Student>> {
  // Scoped read of the branch itself first: this 404s for another school's
  // branch, and for a branch a staff member isn't assigned to.
  await getBranch(ctx, branchId);

  return repository.listStudentsAtBranch(ctx, branchId, filters, page);
}

/* ---------------------------------------------------------------------------
 * Guardian links
 * ------------------------------------------------------------------------ */

export async function listGuardians(
  ctx: TenantContext,
  studentId: string,
): Promise<LinkedGuardian[]> {
  await getStudent(ctx, studentId);
  return repository.listGuardiansForStudent(ctx, studentId);
}

/**
 * Link an existing guardian, or create one inline and link it.
 *
 * Siblings sharing a parent is the normal case in a music school, which is why
 * this is many-to-many: linking the existing guardian keeps one row whose phone
 * number can't drift out of sync between children.
 */
export async function attachGuardian(
  ctx: TenantContext,
  studentId: string,
  input: AttachGuardianInput,
): Promise<LinkedGuardian> {
  await getStudent(ctx, studentId);

  const guardianId =
    'guardian_id' in input
      ? await resolveExistingGuardian(ctx, input.guardian_id)
      : (
          await guardianRepository.insertGuardian(
            await buildGuardianInsert(ctx, input.guardian),
          )
        ).id;

  const existing = await repository.findGuardianLink(ctx, studentId, guardianId);

  if (existing) {
    throw new ConflictError('This guardian is already linked to this student');
  }

  await repository.linkGuardian(
    ctx,
    studentId,
    guardianId,
    input.relationship ?? 'guardian',
    input.is_primary ?? false,
  );

  const guardians = await repository.listGuardiansForStudent(ctx, studentId);
  const linked = guardians.find((guardian) => guardian.id === guardianId);

  if (!linked) {
    throw new NotFoundError('Guardian not found after linking');
  }

  return linked;
}

async function resolveExistingGuardian(
  ctx: TenantContext,
  guardianId: string,
): Promise<string> {
  const guardian = await guardianRepository.findGuardianById(ctx, guardianId);

  if (!guardian) {
    throw new NotFoundError('Guardian not found');
  }

  return guardian.id;
}

async function buildGuardianInsert(
  ctx: TenantContext,
  input: NonNullable<Extract<AttachGuardianInput, { guardian: unknown }>['guardian']>,
): Promise<guardianRepository.GuardianInsert> {
  const organization = await findOrganizationById(ctx.organizationId);

  return {
    organization_id: ctx.organizationId,
    first_name: input.first_name,
    middle_name: input.middle_name ?? null,
    last_name: input.last_name,
    phone_no: normalizePhone(input.phone_no, dialingCode(organization?.default_country)),
    email: input.email ?? null,
    line_1: input.line_1 ?? null,
    line_2: input.line_2 ?? null,
    city_town: input.city_town ?? null,
    province: input.province ?? null,
    zip_code: input.zip_code ?? null,
    country: input.country ?? organization?.default_country ?? null,
  };
}

/**
 * Change a link's relationship or promote it to primary.
 *
 * Promotion goes through the repository transaction, which demotes the existing primary in the
 * same transaction — `student_guardians_one_primary` is a partial unique index,
 * so there is no ordering of two separate statements that avoids either a
 * failure or a window with two primaries.
 */
export async function updateGuardianLink(
  ctx: TenantContext,
  studentId: string,
  guardianId: string,
  input: UpdateGuardianLinkInput,
): Promise<LinkedGuardian> {
  await getStudent(ctx, studentId);

  const existing = await repository.findGuardianLink(ctx, studentId, guardianId);

  if (!existing) {
    throw new NotFoundError('This guardian is not linked to this student');
  }

  await repository.linkGuardian(
    ctx,
    studentId,
    guardianId,
    input.relationship ?? existing.relationship,
    input.is_primary ?? existing.is_primary,
  );

  const guardians = await repository.listGuardiansForStudent(ctx, studentId);
  const linked = guardians.find((guardian) => guardian.id === guardianId);

  if (!linked) {
    throw new NotFoundError('Guardian not found after update');
  }

  return linked;
}

export async function detachGuardian(
  ctx: TenantContext,
  studentId: string,
  guardianId: string,
): Promise<void> {
  await getStudent(ctx, studentId);

  const deleted = await repository.unlinkGuardian(ctx, studentId, guardianId);

  if (!deleted) {
    throw new NotFoundError('This guardian is not linked to this student');
  }
}
