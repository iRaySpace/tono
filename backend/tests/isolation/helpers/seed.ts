import { randomUUID } from 'node:crypto';
import { db } from '../../../src/db/supabase.js';
import { tokenFor } from '../../helpers/auth.js';

/**
 * Builds a complete, realistic school in the live database: two branches, an
 * admin, a single-branch staff member, a two-branch staff member, students at
 * each branch (including one enrolled at both), and guardians.
 *
 * Two of these are seeded per isolation run so every cross-tenant assertion has
 * a real other-school row to aim at, rather than a made-up uuid that would pass
 * for the wrong reason.
 */

export type SeededOrganization = Awaited<ReturnType<typeof seedOrganization>>;

async function createAuthUser(email: string): Promise<string> {
  const { data, error } = await db.auth.admin.createUser({
    email,
    password: `Test-${randomUUID()}`,
    email_confirm: true,
  });

  if (error || !data.user) {
    throw new Error(`Could not create auth user ${email}: ${error?.message}`);
  }

  return data.user.id;
}

export async function seedOrganization(slugPrefix: string) {
  const suffix = randomUUID().slice(0, 8);

  const { data: organization, error: orgError } = await db
    .from('organizations')
    .insert({
      name: `${slugPrefix} Music School`,
      slug: `${slugPrefix}-${suffix}`,
      default_country: 'Philippines',
    })
    .select('*')
    .single();

  if (orgError || !organization) {
    throw new Error(`Could not seed organization: ${orgError?.message}`);
  }

  const organizationId = organization.id;

  const { data: branches, error: branchError } = await db
    .from('branches')
    .insert([
      {
        organization_id: organizationId,
        branch_name: `${slugPrefix} Makati`,
        line_1: '12 Ayala Ave',
        city_town: 'Makati',
        province: 'Metro Manila',
        country: 'Philippines',
      },
      {
        organization_id: organizationId,
        branch_name: `${slugPrefix} Ortigas`,
        line_1: '1 Emerald Ave',
        city_town: 'Pasig',
        province: 'Metro Manila',
        country: 'Philippines',
      },
    ])
    .select('*');

  if (branchError || !branches || branches.length !== 2) {
    throw new Error(`Could not seed branches: ${branchError?.message}`);
  }

  const [branchOne, branchTwo] = branches as [
    (typeof branches)[number],
    (typeof branches)[number],
  ];

  // Staff accounts, each with a real auth.users row so requireAuth resolves a
  // genuine profile.
  const adminEmail = `admin-${suffix}@example.com`;
  const staffEmail = `staff-${suffix}@example.com`;
  const roamingEmail = `roaming-${suffix}@example.com`;

  const adminUserId = await createAuthUser(adminEmail);
  const staffUserId = await createAuthUser(staffEmail);
  const roamingUserId = await createAuthUser(roamingEmail);

  const { error: profileError } = await db.from('profiles').insert([
    {
      id: adminUserId,
      organization_id: organizationId,
      first_name: 'Admin',
      last_name: slugPrefix,
      email: adminEmail,
      role: 'admin',
    },
    {
      id: staffUserId,
      organization_id: organizationId,
      first_name: 'Staff',
      last_name: slugPrefix,
      email: staffEmail,
      role: 'staff',
    },
    {
      id: roamingUserId,
      organization_id: organizationId,
      first_name: 'Roaming',
      last_name: slugPrefix,
      email: roamingEmail,
      role: 'staff',
    },
  ]);

  if (profileError) {
    throw new Error(`Could not seed profiles: ${profileError.message}`);
  }

  const { error: assignmentError } = await db.from('profile_branches').insert([
    { organization_id: organizationId, profile_id: staffUserId, branch_id: branchOne.id },
    {
      organization_id: organizationId,
      profile_id: roamingUserId,
      branch_id: branchOne.id,
    },
    {
      organization_id: organizationId,
      profile_id: roamingUserId,
      branch_id: branchTwo.id,
    },
  ]);

  if (assignmentError) {
    throw new Error(`Could not seed branch assignments: ${assignmentError.message}`);
  }

  const { data: students, error: studentError } = await db
    .from('students')
    .insert([
      {
        organization_id: organizationId,
        first_name: 'Ana',
        last_name: `${slugPrefix}One`,
      },
      {
        organization_id: organizationId,
        first_name: 'Ben',
        last_name: `${slugPrefix}Two`,
      },
      {
        organization_id: organizationId,
        first_name: 'Cara',
        last_name: `${slugPrefix}Both`,
      },
    ])
    .select('*');

  if (studentError || !students || students.length !== 3) {
    throw new Error(`Could not seed students: ${studentError?.message}`);
  }

  const [studentAtOne, studentAtTwo, studentAtBoth] = students as [
    (typeof students)[number],
    (typeof students)[number],
    (typeof students)[number],
  ];

  const { error: enrollmentError } = await db.from('student_branches').insert([
    {
      organization_id: organizationId,
      student_id: studentAtOne.id,
      branch_id: branchOne.id,
    },
    {
      organization_id: organizationId,
      student_id: studentAtTwo.id,
      branch_id: branchTwo.id,
    },
    // Enrolled at both, so the two-branch staff member's list can be checked
    // for duplicates.
    {
      organization_id: organizationId,
      student_id: studentAtBoth.id,
      branch_id: branchOne.id,
    },
    {
      organization_id: organizationId,
      student_id: studentAtBoth.id,
      branch_id: branchTwo.id,
    },
  ]);

  if (enrollmentError) {
    throw new Error(`Could not seed enrollments: ${enrollmentError.message}`);
  }

  const { data: guardians, error: guardianError } = await db
    .from('guardians')
    .insert([
      {
        organization_id: organizationId,
        first_name: 'Maria',
        last_name: `${slugPrefix}Parent`,
        phone_no: '+639170000001',
      },
    ])
    .select('*');

  if (guardianError || !guardians?.[0]) {
    throw new Error(`Could not seed guardians: ${guardianError?.message}`);
  }

  const guardian = guardians[0];

  const { error: linkError } = await db.from('student_guardians').insert({
    organization_id: organizationId,
    student_id: studentAtOne.id,
    guardian_id: guardian.id,
    relationship: 'mother',
    is_primary: true,
  });

  if (linkError) {
    throw new Error(`Could not seed guardian links: ${linkError.message}`);
  }

  return {
    id: organizationId,
    slug: organization.slug,
    branchOne,
    branchTwo,
    studentAtOne,
    studentAtTwo,
    studentAtBoth,
    guardian,
    adminUserId,
    staffUserId,
    roamingUserId,
    /** Whole school, every branch. */
    admin: tokenFor(adminUserId, adminEmail),
    /** Assigned to branchOne only. */
    staff: tokenFor(staffUserId, staffEmail),
    /** Assigned to both branches. */
    roamingStaff: tokenFor(roamingUserId, roamingEmail),
  };
}

/**
 * Tears a seeded school down in dependency order. `organizations` is referenced
 * with `on delete restrict` precisely so a stray delete can't erase a customer,
 * which means cleanup has to be explicit.
 */
export async function dropOrganization(organizationId: string): Promise<void> {
  await db.from('student_guardians').delete().eq('organization_id', organizationId);
  await db.from('student_branches').delete().eq('organization_id', organizationId);
  await db.from('students').delete().eq('organization_id', organizationId);
  await db.from('guardians').delete().eq('organization_id', organizationId);
  await db.from('profile_branches').delete().eq('organization_id', organizationId);

  const { data: profiles } = await db
    .from('profiles')
    .select('id')
    .eq('organization_id', organizationId);

  await db.from('profiles').delete().eq('organization_id', organizationId);
  await db.from('branches').delete().eq('organization_id', organizationId);
  await db.from('organizations').delete().eq('id', organizationId);

  for (const profile of profiles ?? []) {
    await db.auth.admin.deleteUser(profile.id);
  }
}

export async function dropAuthUser(userId: string): Promise<void> {
  await db.auth.admin.deleteUser(userId);
}
