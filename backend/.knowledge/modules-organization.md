# modules/organization

The tenant root. Every other row in the database hangs off an organization, so
this module owns the two moments that create and administer one: self-serve
signup, and platform support.

## Files

| File | Holds |
| --- | --- |
| `organization.controller.ts` | Three routers: `signupRouter`, `organizationRouter`, `platformRouter` |
| `organization.service.ts` | Provisioning, own-org reads/writes, platform overrides |
| `organization.repository.ts` | PostgREST reads; the signup transaction on the direct connection |
| `organization.schema.ts` | Zod input contracts |
| `organization.types.ts` | `Organization`, `OrganizationWithUsage`, `PlatformOrganizationFilters` |

## Routes

Unusually for a module, it exports **three** routers, because its routes sit at
three different points on the auth ladder. `routes.ts` mounts them in that
order deliberately.

| Method | Path | Gate | Handler |
| --- | --- | --- | --- |
| POST | `/api/v1/organizations` | `signupRateLimit` + `requireVerifiedUser` | `provisionOrganization` |
| GET | `/api/v1/organization` | `requireAuth` + `requireAdmin` | `getOwnOrganization` |
| PATCH | `/api/v1/organization` | `requireAuth` + `requireAdmin` | `updateOwnOrganization` |
| GET | `/api/v1/platform/organizations` | `requireAuth` + `requirePlatformAdmin` | `listAllOrganizations` |
| PATCH | `/api/v1/platform/organizations/:id` | `requireAuth` + `requirePlatformAdmin` | `platformUpdateOrganization` |

`POST /organizations` is the only route in the API that runs on
`requireVerifiedUser` rather than `requireAuth`: a caller with no profile is its
expected input, not a rejection. `platformRouter` mounts its own
`requireAuth` because it sits above the router-wide one in `routes.ts`.

None of the platform handlers build a `TenantContext` — a platform admin has no
organization, and `tenantFromAuthContext` throws `ForbiddenError` if one is
requested for that role.

## Signup

Supabase owns account creation and the confirmation email. By the time
`provisionOrganization` runs, the caller already has a confirmed session. That
split is the load-bearing decision: creating the auth user ourselves and then
failing on the organization insert would leave an orphaned `auth.users` row and
a compensating delete to write. An abandoned signup instead leaves a confirmed
user with no profile — an already-defined state that 401s everywhere except this
route, so the person can finish later.

The service checks, in order:

1. `user.emailConfirmed` — otherwise anyone can spam organizations with
   addresses they don't own → 403.
2. `user.email` present → 403.
3. `findAnyProfileById` — one organization per user → 409. This check only buys
   a clearer message; `profiles.id` being the primary key wins any race anyway.

Then `repository.provisionOrganization` writes the organization row **and** the
caller's admin profile in one transaction on the direct pg connection
(`db/pool.ts`), not through PostgREST. An organization with no admin is
unrecoverable without support intervention, so the two inserts land together or
neither does. Afterwards the service calls `invalidateProfile(userId)` — the
caller just went from "no profile" to "admin" and any cached 401 state has to
go.

### Slug derivation

The slug is never accepted from the request. `insertOrganization` loops up to
`SLUG_ATTEMPTS` (5):

- `takenSlugs` selects `slug = base or slug like base-%`. `slugBase` only emits
  `[a-z0-9-]`, so there is nothing in that `like` pattern to escape.
- `nextAvailableSlug` picks the first free candidate.
- Each attempt runs inside `savepoint organization_insert`, because a failed
  statement aborts the whole transaction otherwise and there'd be nothing left
  to retry into.
- Only the slug is unique on this table, so a `23505` here is always two schools
  registering the same name in the same instant. Anything else rethrows.

Exhausting all five attempts is a `ConflictError`.

## Own organization vs platform

Two update paths with deliberately different reach:

- `updateOrganizationSchema` — `name`, `timezone`, `currency`, `locale`,
  `default_country`. What a customer may change about themselves.
- `platformUpdateOrganizationSchema` — `status`, `plan`, `billing_exempt`. The
  levers support has, and nothing else.

Both go through the same `repository.updateOrganization`; the schemas are the
whole enforcement. A status change calls `invalidateAllProfiles()`, because the
cached `AuthContext` carries `organizationStatus` and `GET /me` reports it —
without the flush the suspension banner lags by a cache TTL.

Suspension is **advisory** as of Phase 1: no middleware acts on it. The
frontend renders a banner off `GET /me`.

## Usage

`GET /organization` returns `OrganizationWithUsage` — the row plus
`usage.active_students`, read from the `organization_active_students` view via
`countActiveStudents`. The view is the single definition of the billable metric
so the dashboard and a future invoice cannot disagree. Read in parallel with the
org row via `Promise.all`.

## What other modules take from here

`findOrganizationById` is the module's most-imported export. Every other module
calls it to read `default_country`, which feeds:

- phone normalization (`dialingCode(organization.default_country)`), and
- the fallback for an omitted `country` on branches and guardians.

That means most writes anywhere in the API cost one extra read of the
organization row. Uncached today; the obvious first cache if it ever matters.

## Gotchas

- `default_country` is a free-text country **name**, matched case-insensitively
  against `DIALING_CODES` in `branch.service.ts`. An unknown country doesn't
  error — it just means locally-formatted phone numbers are rejected rather
  than guessed at.
- `createOrganizationSchema` has defaults baked in (`Asia/Manila`, `PHP`,
  `en-PH`, `Philippines`). Selling outside PH means revisiting them, not just
  the dialing map.
- `findOrganizationById` is **not** tenant-scoped — it takes a bare id. Callers
  always pass `ctx.organizationId`; passing anything else crosses the tenant
  boundary.

## Related

- [modules-profile.md](./modules-profile.md) — the admin profile signup creates
- [modules-branch.md](./modules-branch.md) — `dialingCode`, `default_country` consumers
- [tables.md](./tables.md) — the ER picture
