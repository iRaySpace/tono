import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { asAdmin, resetIdentities } from '../helpers/auth.js';

vi.mock('../../src/modules/guardian/guardian.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');

const guardianRepo = await import('../../src/modules/guardian/guardian.repository.js');
const organizationRepo =
  await import('../../src/modules/organization/organization.repository.js');

const app = createApp();
const ORG = randomUUID();

const guardian = {
  id: randomUUID(),
  organization_id: ORG,
  first_name: 'Maria',
  middle_name: null,
  last_name: 'Reyes',
  phone_no: '+639171234567',
  email: null,
  line_1: null,
  line_2: null,
  city_town: null,
  province: null,
  zip_code: null,
  country: 'Philippines',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  resetIdentities();

  vi.mocked(organizationRepo.findOrganizationById).mockResolvedValue({
    id: ORG,
    name: 'Melody Music School',
    slug: 'melody-music-school',
    status: 'active',
    plan: 'free',
    billing_exempt: false,
    timezone: 'Asia/Manila',
    currency: 'PHP',
    locale: 'en-PH',
    default_country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });
});

describe('POST /api/v1/guardians', () => {
  it('rejects a guardian with neither phone nor email', async () => {
    // Mirrors the `guardians_contactable` check constraint. Zod gives the clean
    // field-level 400; the constraint guarantees there is no path around it.
    const response = await request(app)
      .post('/api/v1/guardians')
      .set(asAdmin(ORG))
      .send({ first_name: 'Maria', last_name: 'Reyes' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(guardianRepo.insertGuardian).not.toHaveBeenCalled();
  });

  it('accepts a guardian with only a phone number', async () => {
    vi.mocked(guardianRepo.insertGuardian).mockResolvedValue(guardian);

    const response = await request(app)
      .post('/api/v1/guardians')
      .set(asAdmin(ORG))
      .send({ first_name: 'Maria', last_name: 'Reyes', phone_no: '+639171234567' });

    expect(response.status).toBe(201);
  });

  it('accepts a guardian with only an email', async () => {
    vi.mocked(guardianRepo.insertGuardian).mockResolvedValue(guardian);

    const response = await request(app)
      .post('/api/v1/guardians')
      .set(asAdmin(ORG))
      .send({ first_name: 'Maria', last_name: 'Reyes', email: 'maria@example.com' });

    expect(response.status).toBe(201);
  });

  it('rejects a malformed phone number', async () => {
    const response = await request(app)
      .post('/api/v1/guardians')
      .set(asAdmin(ORG))
      .send({ first_name: 'Maria', last_name: 'Reyes', phone_no: '0917' });

    expect(response.status).toBe(400);
  });
});

describe('PATCH /api/v1/guardians/:id', () => {
  it('rejects a patch that would leave the guardian uncontactable', async () => {
    // The rule is about the merged row, not the request body — a PATCH that
    // clears the only phone number has to be checked against what's stored.
    vi.mocked(guardianRepo.findGuardianById).mockResolvedValue(guardian);

    const response = await request(app)
      .patch(`/api/v1/guardians/${guardian.id}`)
      .set(asAdmin(ORG))
      .send({ phone_no: null });

    expect(response.status).toBe(400);
    expect(guardianRepo.updateGuardian).not.toHaveBeenCalled();
  });

  it('allows clearing the phone number when an email remains', async () => {
    vi.mocked(guardianRepo.findGuardianById).mockResolvedValue({
      ...guardian,
      email: 'maria@example.com',
    });
    vi.mocked(guardianRepo.updateGuardian).mockResolvedValue({
      ...guardian,
      phone_no: null,
      email: 'maria@example.com',
    });

    const response = await request(app)
      .patch(`/api/v1/guardians/${guardian.id}`)
      .set(asAdmin(ORG))
      .send({ phone_no: null });

    expect(response.status).toBe(200);
  });

  it('returns 404 for a guardian in another organization', async () => {
    vi.mocked(guardianRepo.findGuardianById).mockResolvedValue(null);

    const response = await request(app)
      .patch(`/api/v1/guardians/${randomUUID()}`)
      .set(asAdmin(ORG))
      .send({ first_name: 'Maria' });

    expect(response.status).toBe(404);
  });
});

describe('DELETE /api/v1/guardians/:id', () => {
  it('soft deletes and returns 204', async () => {
    vi.mocked(guardianRepo.findGuardianById).mockResolvedValue(guardian);
    vi.mocked(guardianRepo.softDeleteGuardian).mockResolvedValue(true);

    const response = await request(app)
      .delete(`/api/v1/guardians/${guardian.id}`)
      .set(asAdmin(ORG));

    expect(response.status).toBe(204);
    expect(guardianRepo.softDeleteGuardian).toHaveBeenCalled();
  });
});
