import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { db } from '../../src/db/supabase.js';
import { tokenFor } from '../helpers/auth.js';
import { dropOrganization } from './helpers/seed.js';

/**
 * Signup gets its own set because it is the only surface an unprovisioned
 * stranger can reach.
 */

const app = createApp();

const createdOrganizations: string[] = [];
const createdUsers: string[] = [];

afterEach(async () => {
  for (const id of createdOrganizations.splice(0)) {
    await dropOrganization(id);
  }
  for (const id of createdUsers.splice(0)) {
    await db.auth.admin.deleteUser(id);
  }
});

async function newConfirmedUser(): Promise<{ id: string; email: string }> {
  const email = `signup-${randomUUID().slice(0, 8)}@example.com`;

  const { data, error } = await db.auth.admin.createUser({
    email,
    password: `Test-${randomUUID()}`,
    email_confirm: true,
  });

  if (error || !data.user) throw new Error(error?.message ?? 'could not create user');

  createdUsers.push(data.user.id);
  return { id: data.user.id, email };
}

describe('POST /api/v1/organizations', () => {
  it('provisions the school and the caller as its admin, in one transaction', async () => {
    const user = await newConfirmedUser();

    const response = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(user.id, user.email))
      .send({ name: 'Harmony Music School' });

    expect(response.status).toBe(201);
    createdOrganizations.push(response.body.data.id);

    const { data: profile } = await db
      .from('profiles')
      .select('role, organization_id')
      .eq('id', user.id)
      .single();

    expect(profile?.role).toBe('admin');
    expect(profile?.organization_id).toBe(response.body.data.id);
  });

  it('derives the slug from the name', async () => {
    const user = await newConfirmedUser();

    const response = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(user.id, user.email))
      .send({ name: 'Melody Music School' });

    createdOrganizations.push(response.body.data.id);

    expect(response.body.data.slug).toMatch(/^melody-music-school/);
  });

  it('gives colliding school names distinct slugs', async () => {
    const first = await newConfirmedUser();
    const second = await newConfirmedUser();

    const one = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(first.id, first.email))
      .send({ name: 'Crescendo Studio' });

    const two = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(second.id, second.email))
      .send({ name: 'Crescendo Studio' });

    createdOrganizations.push(one.body.data.id, two.body.data.id);

    expect(one.body.data.slug).not.toBe(two.body.data.slug);
  });

  it('returns 403 for an unconfirmed email', async () => {
    const email = `unconfirmed-${randomUUID().slice(0, 8)}@example.com`;
    const { data } = await db.auth.admin.createUser({
      email,
      password: `Test-${randomUUID()}`,
      email_confirm: false,
    });

    if (data.user) createdUsers.push(data.user.id);

    const response = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(data.user!.id, email, { emailConfirmed: false }))
      .send({ name: 'Ghost School' });

    expect(response.status).toBe(403);
  });

  it('returns 409 on a second signup by the same user', async () => {
    const user = await newConfirmedUser();

    const first = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(user.id, user.email))
      .send({ name: 'First School' });

    createdOrganizations.push(first.body.data.id);

    const second = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(user.id, user.email))
      .send({ name: 'Second School' });

    expect(second.status).toBe(409);
  });

  it('leaves no orphan organization when the profile insert fails', async () => {
    // The reason this is one transaction rather than two PostgREST calls: an
    // organization with no admin is unrecoverable without support.
    const user = await newConfirmedUser();

    const first = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(user.id, user.email))
      .send({ name: 'Only School' });

    createdOrganizations.push(first.body.data.id);

    const { count: before } = await db
      .from('organizations')
      .select('id', { head: true, count: 'exact' });

    await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(user.id, user.email))
      .send({ name: 'Doomed School' });

    const { count: after } = await db
      .from('organizations')
      .select('id', { head: true, count: 'exact' });

    expect(after).toBe(before);
  });

  it('rejects a slug supplied in the body rather than honoring it', async () => {
    const user = await newConfirmedUser();

    const response = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(user.id, user.email))
      .send({ name: 'Sneaky School', slug: 'api' });

    expect(response.status).toBe(400);
  });

  it('never issues a reserved slug', async () => {
    const user = await newConfirmedUser();

    const response = await request(app)
      .post('/api/v1/organizations')
      .set(tokenFor(user.id, user.email))
      .send({ name: 'api' });

    createdOrganizations.push(response.body.data.id);

    expect(response.body.data.slug).not.toBe('api');
  });
});

describe('an unprovisioned account', () => {
  it('gets 401 everywhere except signup', async () => {
    // The state an abandoned signup sits in — a confirmed user with no profile.
    // They can still come back and finish.
    const user = await newConfirmedUser();
    const headers = tokenFor(user.id, user.email);

    expect((await request(app).get('/api/v1/me').set(headers)).status).toBe(401);
    expect((await request(app).get('/api/v1/students').set(headers)).status).toBe(401);
    expect((await request(app).get('/api/v1/branches').set(headers)).status).toBe(401);
  });
});
