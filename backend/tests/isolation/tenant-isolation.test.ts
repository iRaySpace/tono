import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { db } from '../../src/db/supabase.js';
import {
  dropOrganization,
  seedOrganization,
  type SeededOrganization,
} from './helpers/seed.js';

/**
 * The suite that replaces RLS.
 *
 * With no row-level security, the API is the only thing between two schools'
 * data, and the composite-FK design is the only guarantee that doesn't depend
 * on application code being correct. Both are tested here, against a live
 * database, because a mocked query builder would return whatever it was told to.
 */

const app = createApp();

let orgA: SeededOrganization;
let orgB: SeededOrganization;

beforeAll(async () => {
  orgA = await seedOrganization('alpha');
  orgB = await seedOrganization('bravo');
});

afterAll(async () => {
  if (orgA) await dropOrganization(orgA.id);
  if (orgB) await dropOrganization(orgB.id);
});

describe('cross-tenant reads are 404, never 403', () => {
  it("hides another school's student behind a 404", async () => {
    // 403 would confirm that some other school has a student with that id.
    // Non-existent and not-yours must be indistinguishable from outside.
    const response = await request(app)
      .get(`/api/v1/students/${orgA.studentAtOne.id}`)
      .set(orgB.admin);

    expect(response.status).toBe(404);
  });

  it("hides another school's branch behind a 404", async () => {
    const response = await request(app)
      .get(`/api/v1/branches/${orgA.branchOne.id}`)
      .set(orgB.admin);

    expect(response.status).toBe(404);
  });

  it("hides another school's guardian behind a 404", async () => {
    const response = await request(app)
      .get(`/api/v1/guardians/${orgA.guardian.id}`)
      .set(orgB.admin);

    expect(response.status).toBe(404);
  });

  it('gives the same 404 for an id that does not exist anywhere', async () => {
    const response = await request(app)
      .get(`/api/v1/students/${randomUUID()}`)
      .set(orgB.admin);

    expect(response.status).toBe(404);
  });
});

describe('cross-tenant writes are refused', () => {
  it("refuses to patch another school's student", async () => {
    const response = await request(app)
      .patch(`/api/v1/students/${orgA.studentAtOne.id}`)
      .set(orgB.admin)
      .send({ first_name: 'Hijacked' });

    expect(response.status).toBe(404);

    const { data } = await db
      .from('students')
      .select('first_name')
      .eq('id', orgA.studentAtOne.id)
      .single();

    expect(data?.first_name).toBe('Ana');
  });

  it("refuses to delete another school's branch", async () => {
    const response = await request(app)
      .delete(`/api/v1/branches/${orgA.branchOne.id}`)
      .set(orgB.admin);

    expect(response.status).toBe(404);

    const { count } = await db
      .from('branches')
      .select('id', { head: true, count: 'exact' })
      .eq('id', orgA.branchOne.id);

    expect(count).toBe(1);
  });

  it("refuses to enrol its own student into another school's branch", async () => {
    const response = await request(app)
      .post(`/api/v1/students/${orgB.studentAtOne.id}/branches`)
      .set(orgB.admin)
      .send({ branch_id: orgA.branchOne.id });

    expect(response.status).toBe(404);
  });

  it("refuses to assign a profile to another school's branch", async () => {
    const response = await request(app)
      .put(`/api/v1/profiles/${orgB.staffUserId}/branches`)
      .set(orgB.admin)
      .send({ branch_ids: [orgA.branchOne.id] });

    expect(response.status).toBe(404);
  });
});

describe('organization-scoped lists never leak', () => {
  it("returns only the caller's own students to an admin", async () => {
    const response = await request(app).get('/api/v1/students?limit=100').set(orgA.admin);

    expect(response.status).toBe(200);

    const ids = response.body.data.map((student: { id: string }) => student.id);

    expect(ids).toContain(orgA.studentAtOne.id);
    expect(ids).not.toContain(orgB.studentAtOne.id);
    expect(ids).toHaveLength(3);
  });

  it("returns only the caller's own branches", async () => {
    const response = await request(app).get('/api/v1/branches?limit=100').set(orgA.admin);

    const ids = response.body.data.map((branch: { id: string }) => branch.id);

    expect(ids).toEqual(expect.arrayContaining([orgA.branchOne.id, orgA.branchTwo.id]));
    expect(ids).not.toContain(orgB.branchOne.id);
  });

  it("returns only the caller's own guardians", async () => {
    const response = await request(app)
      .get('/api/v1/guardians?limit=100')
      .set(orgA.admin);

    const ids = response.body.data.map((guardian: { id: string }) => guardian.id);

    expect(ids).toContain(orgA.guardian.id);
    expect(ids).not.toContain(orgB.guardian.id);
  });
});

describe('branch scoping for staff', () => {
  it('shows a single-branch staff member only their branch roster', async () => {
    const response = await request(app).get('/api/v1/students?limit=100').set(orgA.staff);

    expect(response.status).toBe(200);

    const ids = response.body.data.map((student: { id: string }) => student.id);

    expect(ids).toContain(orgA.studentAtOne.id);
    expect(ids).toContain(orgA.studentAtBoth.id);
    // Enrolled only at the branch they don't work at.
    expect(ids).not.toContain(orgA.studentAtTwo.id);
  });

  it('shows a two-branch staff member the union, each student once', async () => {
    const response = await request(app)
      .get('/api/v1/students?limit=100')
      .set(orgA.roamingStaff);

    const ids: string[] = response.body.data.map((student: { id: string }) => student.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        orgA.studentAtOne.id,
        orgA.studentAtTwo.id,
        orgA.studentAtBoth.id,
      ]),
    );
  });

  it('lists only assigned branches for staff', async () => {
    const response = await request(app).get('/api/v1/branches?limit=100').set(orgA.staff);

    const ids = response.body.data.map((branch: { id: string }) => branch.id);

    expect(ids).toEqual([orgA.branchOne.id]);
  });

  it('404s a branch in their own school they are not assigned to', async () => {
    const response = await request(app)
      .get(`/api/v1/branches/${orgA.branchTwo.id}`)
      .set(orgA.staff);

    expect(response.status).toBe(404);
  });

  it('403s an enrollment into a branch they do not work at', async () => {
    // 403, not 404: the branch is in their own school. Only their assignment
    // is the problem, and saying so is not a leak.
    const response = await request(app)
      .post(`/api/v1/students/${orgA.studentAtOne.id}/branches`)
      .set(orgA.staff)
      .send({ branch_id: orgA.branchTwo.id });

    expect(response.status).toBe(403);
  });

  it('returns an empty list when staff filter by an unassigned branch', async () => {
    // The filter narrows within what they can see; it never widens it.
    const response = await request(app)
      .get(`/api/v1/students?branch_id=${orgA.branchTwo.id}`)
      .set(orgA.staff);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
  });

  it('lets an admin filter to any branch in their school', async () => {
    const response = await request(app)
      .get(`/api/v1/students?branch_id=${orgA.branchTwo.id}`)
      .set(orgA.admin);

    const ids = response.body.data.map((student: { id: string }) => student.id);

    expect(ids).toEqual(
      expect.arrayContaining([orgA.studentAtTwo.id, orgA.studentAtBoth.id]),
    );
    expect(ids).not.toContain(orgA.studentAtOne.id);
  });
});

describe('the database guarantee behind all of it', () => {
  it('refuses a cross-tenant enrollment inserted directly in SQL', async () => {
    // No application code produces this. It is the test that proves the
    // composite-FK design actually works, and it fails loudly if someone later
    // "simplifies" the schema by dropping a unique (id, organization_id).
    const { error } = await db.from('student_branches').insert({
      organization_id: orgA.id,
      student_id: orgA.studentAtOne.id,
      branch_id: orgB.branchOne.id,
    });

    expect(error).not.toBeNull();
    expect(error?.code).toBe('23503');
  });

  it('refuses a cross-tenant guardian link inserted directly in SQL', async () => {
    const { error } = await db.from('student_guardians').insert({
      organization_id: orgA.id,
      student_id: orgA.studentAtOne.id,
      guardian_id: orgB.guardian.id,
    });

    expect(error).not.toBeNull();
    expect(error?.code).toBe('23503');
  });

  it('refuses a cross-tenant branch assignment inserted directly in SQL', async () => {
    const { error } = await db.from('profile_branches').insert({
      organization_id: orgA.id,
      profile_id: orgA.staffUserId,
      branch_id: orgB.branchOne.id,
    });

    expect(error).not.toBeNull();
    expect(error?.code).toBe('23503');
  });

  it('allows at most one primary guardian per student', async () => {
    const { data: second } = await db
      .from('guardians')
      .insert({
        organization_id: orgA.id,
        first_name: 'Second',
        last_name: 'Parent',
        phone_no: '+639170000002',
      })
      .select('id')
      .single();

    const { error } = await db.from('student_guardians').insert({
      organization_id: orgA.id,
      student_id: orgA.studentAtOne.id,
      guardian_id: second!.id,
      is_primary: true,
    });

    expect(error?.code).toBe('23505');

    await db.from('guardians').delete().eq('id', second!.id);
  });

  it('refuses a guardian with neither phone nor email', async () => {
    const { error } = await db.from('guardians').insert({
      organization_id: orgA.id,
      first_name: 'Unreachable',
      last_name: 'Parent',
    });

    expect(error?.code).toBe('23514');
  });

  it('refuses to delete an organization that still has records', async () => {
    // `on delete restrict`, so one stray DELETE cannot erase a paying customer.
    const { error } = await db.from('organizations').delete().eq('id', orgA.id);

    expect(error?.code).toBe('23503');
  });
});

describe('billable metric', () => {
  it('counts a student enrolled at two branches once', async () => {
    const response = await request(app).get('/api/v1/organization').set(orgA.admin);

    expect(response.status).toBe(200);
    expect(response.body.data.usage.active_students).toBe(3);
  });

  it('excludes soft-deleted students', async () => {
    await request(app).delete(`/api/v1/students/${orgA.studentAtTwo.id}`).set(orgA.admin);

    const response = await request(app).get('/api/v1/organization').set(orgA.admin);

    expect(response.body.data.usage.active_students).toBe(2);

    // Restore, so ordering between test files can't matter.
    await db.from('students').update({ deleted_at: null }).eq('id', orgA.studentAtTwo.id);
  });
});
