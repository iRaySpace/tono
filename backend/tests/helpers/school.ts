import type {
  EnrollmentWithBranch,
  Student,
} from '../../src/modules/student/student.types.js';

/**
 * Fixtures for the attendance and money smoke suites.
 *
 * Those records live in process memory and are kept per school, so each test
 * takes a fresh organization id instead of resetting anything: nothing a test
 * writes can be seen by another.
 */

export function aSchool(
  id: string,
  overrides: { currency?: string; timezone?: string } = {},
) {
  return {
    id,
    name: 'Melody Music School',
    slug: 'melody-music-school',
    status: 'active' as const,
    plan: 'free',
    billing_exempt: false,
    timezone: overrides.timezone ?? 'Asia/Manila',
    currency: overrides.currency ?? 'PHP',
    locale: 'en-PH',
    default_country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

export function aStudent(
  organizationId: string,
  id: string,
  overrides: Partial<Student> = {},
): Student {
  return {
    id,
    organization_id: organizationId,
    first_name: 'Ana',
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

export function anEnrollment(
  organizationId: string,
  studentId: string,
  branchId: string,
  id: string,
  overrides: Partial<EnrollmentWithBranch> = {},
): EnrollmentWithBranch {
  return {
    id,
    organization_id: organizationId,
    student_id: studentId,
    branch_id: branchId,
    status: 'active',
    enrolled_at: '2026-01-05',
    created_at: '2026-01-05T00:00:00Z',
    updated_at: '2026-01-05T00:00:00Z',
    branch_name: 'Main Campus',
    ...overrides,
  };
}

export function aBranch(organizationId: string, id: string, branchName: string) {
  return {
    id,
    organization_id: organizationId,
    branch_name: branchName,
    phone_no: null,
    email: null,
    line_1: '1 Street',
    line_2: null,
    city_town: 'Makati',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}
