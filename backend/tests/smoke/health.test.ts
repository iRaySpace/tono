import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';

vi.mock('../../src/health/health.repository.js', () => ({
  pingDatabase: vi.fn(async () => undefined),
}));

const { pingDatabase } = await import('../../src/health/health.repository.js');

const app = createApp();

afterEach(() => {
  vi.mocked(pingDatabase).mockReset();
  vi.mocked(pingDatabase).mockResolvedValue(undefined);
});

describe('GET /health', () => {
  it('returns 200 without a token', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.checks.database.status).toBe('ok');
  });

  it('reports 503 when the database is unreachable, so a load balancer can act', async () => {
    vi.mocked(pingDatabase).mockRejectedValue(new Error('connection refused'));

    const response = await request(app).get('/health');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('degraded');
    expect(response.body.checks.database.status).toBe('error');
  });

  it('assigns a request id every response can be traced by', async () => {
    const response = await request(app).get('/health');

    expect(response.headers['x-request-id']).toBeDefined();
  });
});

describe('unmatched routes', () => {
  it('returns a 404 in the standard error envelope', async () => {
    const response = await request(app).get('/no-such-route');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
