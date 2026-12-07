import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import type { OpenAPIObject } from 'openapi3-ts/oas31';
import { registry, tags } from './registry.js';

/*
 * Importing these registers their paths as a side effect. Adding a module means
 * adding one line here — and if the file is forgotten, the docs smoke test that
 * counts documented routes against mounted ones fails.
 */
import './paths/health.docs.js';
import './paths/profile.docs.js';
import './paths/organization.docs.js';
import './paths/branch.docs.js';
import './paths/student.docs.js';
import './paths/guardian.docs.js';
import './paths/attendance.docs.js';
import './paths/payment.docs.js';
import './paths/fee.docs.js';

/** Bump alongside `package.json`. Not the API version — that's the `/v1` path. */
const VERSION = '0.1.0';

const description = `
Backend for Tono, a multi-tenant system for music schools.

**Envelope.** One resource is \`{ "data": {...} }\`, a collection is
\`{ "data": [...], "meta": { "page": 1, "limit": 20, "total": 137 } }\`, and every
failure is \`{ "error": { "code": "...", "message": "...", "details": [...] } }\`.
One unwrap helper on the frontend, one error handler, forever.

**Auth.** Every route except \`/health\` takes \`Authorization: Bearer <token>\`,
where the token is a Supabase access token the frontend obtained with the anon
key. Identity comes from the token; *authority* — role, organization, branch
assignments — is read from the \`profiles\` row on every request, so a role change
or an offboarding takes effect without waiting for a token to refresh.

**Tenancy.** Every route is implicitly scoped to the caller's organization, which
is why no \`organization_id\` parameter appears anywhere below. Tenant identifiers
are never accepted from a request.

**401 vs 403 vs 404.** A 401 means refresh the session and retry. A 403 means
don't bother: valid token, wrong role — and it is only ever used for a resource
inside your own organization. Anything belonging to another school is a 404, so
a response can't confirm that it exists.
`.trim();

let cached: OpenAPIObject | undefined;

/**
 * Built once, on first request, then memoized — generation walks every
 * registered Zod schema, which is cheap but not free, and the spec can't change
 * while the process is up.
 */
export function openApiDocument(): OpenAPIObject {
  cached ??= new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Tono API',
      version: VERSION,
      description,
    },
    servers: [{ url: '/', description: 'This server' }],
    // Applies to every operation; `/health` opts out with its own `security: []`.
    security: [{ bearerAuth: [] }],
    tags,
  });

  return cached;
}
