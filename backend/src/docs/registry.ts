import { OpenAPIRegistry, extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

/**
 * Patches `.openapi()` onto the Zod prototype. It has to run before any doc
 * module calls that method, which import order guarantees: every file under
 * `src/docs/` imports this one.
 *
 * Nothing outside `src/docs/` imports from here — the module schemas stay plain
 * Zod, and the spec is assembled around them. That's the whole point of
 * generating rather than hand-writing: `createStudentSchema` is the request
 * body in the docs because it *is* the request body at runtime, so the two
 * cannot drift.
 */
extendZodWithOpenApi(z);

export { z };

export const registry = new OpenAPIRegistry();

registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description:
    'Supabase access token. The frontend obtains it with the anon key via ' +
    '`supabase.auth.signInWithPassword()`; this API verifies it against the ' +
    "project's JWKS. Every route except `/health` requires one.",
});

/** Tags in the order swagger-ui should list them. */
export const tags = [
  { name: 'Health', description: 'Liveness and database reachability. Public.' },
  { name: 'Me', description: "The caller's own profile, role, and organization." },
  {
    name: 'Organizations',
    description: 'Self-serve signup and the caller’s own school settings.',
  },
  {
    name: 'Platform',
    description: 'Cross-tenant support and oversight. `platform_admin` only.',
  },
  { name: 'Profiles', description: 'Staff accounts — front desk and teachers.' },
  { name: 'Branches', description: 'Physical locations of a school.' },
  { name: 'Students', description: 'Students, their enrollments and guardians.' },
  { name: 'Guardians', description: 'Guardians and the students they belong to.' },
  {
    name: 'Attendance',
    description: 'Daily check-in per branch. Held in memory for now; not in production.',
  },
  {
    name: 'Payments',
    description:
      'Money students pay, as a ledger. Held in memory for now; not in production.',
  },
  {
    name: 'Fees',
    description:
      'The price list, charges and balances. Held in memory for now; not in production.',
  },
];
