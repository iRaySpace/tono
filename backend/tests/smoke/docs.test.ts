import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Router } from 'express';
import { createApp } from '../../src/app.js';
import { openApiDocument } from '../../src/docs/openapi.js';
import { healthRouter } from '../../src/health/health.controller.js';
import {
  organizationRouter,
  platformRouter,
  signupRouter,
} from '../../src/modules/organization/organization.controller.js';
import { meRouter, profileRouter } from '../../src/modules/profile/profile.controller.js';
import { branchRouter } from '../../src/modules/branch/branch.controller.js';
import { studentRouter } from '../../src/modules/student/student.controller.js';
import { guardianRouter } from '../../src/modules/guardian/guardian.controller.js';
import { attendanceRouter } from '../../src/modules/attendance/attendance.controller.js';
import {
  paymentRouter,
  studentPaymentRouter,
} from '../../src/modules/payment/payment.controller.js';
import {
  balanceRouter,
  priceItemRouter,
  studentFeeRouter,
} from '../../src/modules/fee/fee.controller.js';

/**
 * `/docs` is mounted only under `NODE_ENV=development`, and this suite runs as
 * `test` — so the app under test here is built from a module graph re-imported
 * with that variable flipped. `env.ts` parses `process.env` once at import
 * time, which is what makes the reset necessary.
 */
const app = await developmentApp();

async function developmentApp() {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';

  vi.resetModules();
  const { createApp: create } = await import('../../src/app.js');

  process.env.NODE_ENV = previous;
  vi.resetModules();

  return create();
}

describe('GET /docs/openapi.json', () => {
  it('serves the spec without a token', async () => {
    const response = await request(app).get('/docs/openapi.json');

    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe('3.1.0');
    expect(response.body.info.title).toBe('Tono API');
  });

  it('requires a bearer token everywhere except /health', async () => {
    const document = openApiDocument();

    expect(document.security).toEqual([{ bearerAuth: [] }]);
    expect(document.paths?.['/health']?.get?.security).toEqual([]);
  });
});

describe('GET /docs', () => {
  it('serves swagger-ui with a CSP that lets it boot', async () => {
    const response = await request(app).get('/docs/');

    expect(response.status).toBe(200);
    // helmet's default policy has no 'unsafe-inline', and swagger-ui starts
    // from an inline script — without the override the page renders blank.
    expect(response.headers['content-security-policy']).toContain(
      "script-src 'self' 'unsafe-inline'",
    );
  });
});

describe('outside development', () => {
  it('does not mount /docs at all', async () => {
    // `createApp` imported normally: this suite's NODE_ENV is `test`, so this
    // is the same app production builds.
    const other = createApp();

    expect((await request(other).get('/docs/')).status).toBe(404);
    expect((await request(other).get('/docs/openapi.json')).status).toBe(404);
  });
});

/**
 * The check that keeps the spec honest: every route the app actually mounts has
 * to appear in the document. Request bodies can't drift — they're the same Zod
 * schemas the routes validate with — but a whole endpoint added without a
 * `*.docs.ts` entry would otherwise go unnoticed.
 *
 * The mount prefixes are restated here rather than read off the Express layers:
 * Express 5 keeps a matcher function instead of the mount path string, so
 * there's nothing to read back.
 */
const mounts: Array<[prefix: string, router: Router]> = [
  ['', healthRouter],
  ['/api/v1', signupRouter],
  ['/api/v1', meRouter],
  ['/api/v1/platform', platformRouter],
  ['/api/v1/organization', organizationRouter],
  ['/api/v1/profiles', profileRouter],
  ['/api/v1/branches', branchRouter],
  ['/api/v1/students', studentRouter],
  ['/api/v1/guardians', guardianRouter],
  ['/api/v1/branches', attendanceRouter],
  ['/api/v1/students', studentPaymentRouter],
  ['/api/v1/students', studentFeeRouter],
  ['/api/v1/payments', paymentRouter],
  ['/api/v1/price-items', priceItemRouter],
  ['/api/v1/balances', balanceRouter],
];

type RouteLayer = { route?: { path: string; methods: Record<string, boolean> } };

function mountedOperations(): string[] {
  const operations: string[] = [];

  for (const [prefix, router] of mounts) {
    for (const layer of router.stack as RouteLayer[]) {
      if (!layer.route) continue;

      // `/students/:id` in Express is `/students/{id}` in OpenAPI, and a route
      // mounted at `/` contributes nothing beyond its prefix.
      const path = (prefix + layer.route.path)
        .replace(/:(\w+)/g, '{$1}')
        .replace(/\/$/, '');

      for (const method of Object.keys(layer.route.methods)) {
        operations.push(`${method.toUpperCase()} ${path}`);
      }
    }
  }

  return operations.sort();
}

function documentedOperations(): string[] {
  const paths = openApiDocument().paths ?? {};

  return Object.entries(paths)
    .flatMap(([path, item]) =>
      Object.keys(item as object).map((method) => `${method.toUpperCase()} ${path}`),
    )
    .sort();
}

describe('spec coverage', () => {
  it('documents every mounted route, and no route that does not exist', () => {
    expect(documentedOperations()).toEqual(mountedOperations());
  });
});
