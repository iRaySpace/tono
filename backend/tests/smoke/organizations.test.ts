import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import {
  asAdmin,
  asPlatformAdmin,
  asStaff,
  asUnprovisioned,
  resetIdentities,
} from '../helpers/auth.js';

vi.mock('../../src/modules/organization/organization.repository.js');

const organizationRepo =
  await import('../../src/modules/organization/organization.repository.js');
const profileRepo = await import('../../src/modules/profile/profile.repository.js');

const app = createApp();
const ORG = randomUUID();

const organization = {
  id: ORG,
  name: 'Melody Music School',
  slug: 'melody-music-school',
  status: 'active' as const,
  plan: 'free',
  billing_exempt: false,
  timezone: 'Asia/Manila',
  currency: 'PHP',
  locale: 'en-PH',
  default_country: 'Philippines',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  resetIdentities();

  vi.mocked(profileRepo.findAnyProfileById).mockResolvedValue(null);
  vi.mocked(organizationRepo.findOrganizationById).mockResolvedValue(organization);
  vi.mocked(organizationRepo.countActiveStudents).mockResolvedValue(42);
});

describe('POST /api/v1/organizations — self-serve signup', () => {
  it('provisions a school for a confirmed account with no profile', async () => {
    vi.mocked(organizationRepo.provisionOrganization).mockResolvedValue(organization);

    const response = await request(app)
      .post('/api/v1/organizations')
      .set(asUnprovisioned({ email: 'owner@melody.ph' }))
      .send({ name: 'Melody Music School' });

    expect(response.status).toBe(201);
    expect(response.body.data.slug).toBe('melody-music-school');
  });

  it('returns 403 when the email is not confirmed', async () => {
    // Otherwise anyone can provision tenants under an address they don't own.
    const response = await request(app)
      .post('/api/v1/organizations')
      .set(asUnprovisioned({ emailConfirmed: false }))
      .send({ name: 'Melody Music School' });

    expect(response.status).toBe(403);
    expect(organizationRepo.provisionOrganization).not.toHaveBeenCalled();
  });

  it('returns 409 when the caller already has a profile', async () => {
    // One organization per user — what stops a signup loop creating a thousand
    // tenants.
    vi.mocked(profileRepo.findAnyProfileById).mockResolvedValue({
      id: randomUUID(),
      organization_id: ORG,
      first_name: null,
      middle_name: null,
      last_name: null,
      phone_no: null,
      email: 'owner@melody.ph',
      role: 'admin',
      status: 'active',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });

    const response = await request(app)
      .post('/api/v1/organizations')
      .set(asUnprovisioned())
      .send({ name: 'Second School' });

    expect(response.status).toBe(409);
    expect(organizationRepo.provisionOrganization).not.toHaveBeenCalled();
  });

  it('refuses a slug supplied in the body rather than honoring it', async () => {
    const response = await request(app)
      .post('/api/v1/organizations')
      .set(asUnprovisioned())
      .send({ name: 'Melody Music School', slug: 'api' });

    expect(response.status).toBe(400);
  });

  it('returns 401 without a token', async () => {
    const response = await request(app)
      .post('/api/v1/organizations')
      .send({ name: 'Melody Music School' });

    expect(response.status).toBe(401);
  });

  it('rejects an invalid timezone against the real IANA registry', async () => {
    const response = await request(app)
      .post('/api/v1/organizations')
      .set(asUnprovisioned())
      .send({ name: 'Melody Music School', timezone: 'Asia/Manilla' });

    expect(response.status).toBe(400);
  });

  it('rejects an invalid ISO 4217 currency', async () => {
    const response = await request(app)
      .post('/api/v1/organizations')
      .set(asUnprovisioned())
      .send({ name: 'Melody Music School', currency: 'PESO' });

    expect(response.status).toBe(400);
  });
});

describe('GET /api/v1/organization', () => {
  it('returns settings and usage for an admin', async () => {
    const response = await request(app).get('/api/v1/organization').set(asAdmin(ORG));

    expect(response.status).toBe(200);
    expect(response.body.data.usage.active_students).toBe(42);
  });

  it('returns 403 for staff', async () => {
    const response = await request(app)
      .get('/api/v1/organization')
      .set(asStaff(ORG, [randomUUID()]));

    expect(response.status).toBe(403);
  });
});

describe('/api/v1/platform', () => {
  it('returns 403 for a school admin', async () => {
    const response = await request(app)
      .get('/api/v1/platform/organizations')
      .set(asAdmin(ORG));

    expect(response.status).toBe(403);
  });

  it('lists every tenant for a platform admin', async () => {
    vi.mocked(organizationRepo.listOrganizations).mockResolvedValue({
      rows: [organization],
      total: 1,
    });

    const response = await request(app)
      .get('/api/v1/platform/organizations')
      .set(asPlatformAdmin());

    expect(response.status).toBe(200);
    expect(response.body.meta.total).toBe(1);
  });

  it('lets a platform admin suspend a school', async () => {
    vi.mocked(organizationRepo.updateOrganization).mockResolvedValue({
      ...organization,
      status: 'suspended',
    });

    const response = await request(app)
      .patch(`/api/v1/platform/organizations/${ORG}`)
      .set(asPlatformAdmin())
      .send({ status: 'suspended' });

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('suspended');
  });

  it('refuses to let a platform admin rename a school through this route', async () => {
    // The support surface is deliberately narrow: status, plan, billing_exempt.
    const response = await request(app)
      .patch(`/api/v1/platform/organizations/${ORG}`)
      .set(asPlatformAdmin())
      .send({ name: 'Renamed' });

    expect(response.status).toBe(400);
  });
});
