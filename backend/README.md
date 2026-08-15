# Tono — backend

Express 5 + TypeScript + Supabase (PostgreSQL). Multi-tenant B2B: sold to music
schools, where an `organization` is the tenant boundary.

The design and the reasoning behind it live in [`.knowledge/init.md`](.knowledge/init.md);
the schema diagram is in [`.knowledge/tables.md`](.knowledge/tables.md). This
file is just how to run it.

## Layering

The Spring Boot mental model, one-to-one:

| Spring Boot         | Here                                                                |
| ------------------- | ------------------------------------------------------------------- |
| `@RestController`   | `*.controller.ts` — the module's router, then one handler per route |
| `@Service`          | `*.service.ts` — business rules; knows nothing about `req`/`res`    |
| `@Repository`       | `*.repository.ts` — the only place that touches a database client   |
| `@Valid` + DTO      | `*.schema.ts` — Zod schemas and the types inferred from them        |
| `@ControllerAdvice` | `middleware/error-handler.ts`                                       |

Two rules that keep it honest, both enforced rather than documented:

- **Controllers never import a database client.** ESLint's
  `no-restricted-imports` fails the build if one does; only `*.repository.ts`
  is exempt (plus `server.ts`, which closes the pool on shutdown).
- **Repositories never throw HTTP errors.** They throw domain errors from
  `common/errors.ts`, and `middleware/error-handler.ts` decides the status code.

## Local setup

Requires Node 22 (there's a `.tool-versions` for asdf) and the
[Supabase CLI](https://supabase.com/docs/guides/cli) with Docker running.

```bash
npm install

supabase start            # applies supabase/migrations
supabase status           # prints the URL and keys

cp .env.example .env      # fill in SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
                          # and DATABASE_URL (`supabase status` prints DB URL)

npm run dev               # tsx watch, no build step
curl localhost:8000/health
```

`npm run db:types` regenerates `src/db/database.types.ts` from the live schema.
**Re-run it after every migration** — that file is what gives the repositories
real types instead of `any`, and it is currently hand-maintained to match the
SQL.

### Seeding a platform admin

A platform admin is us: support and oversight across tenants, belonging to no
organization (`profiles_org_matches_role` enforces the null `organization_id`).

```bash
npm run seed:platform-admin -- --email you@example.com
npm run seed:platform-admin -- --email you@example.com --password 'something-long'
```

Reads `.env`, so it targets whatever project `SUPABASE_URL` points at — local or
hosted. With no `--password` it invents one and prints it once. Also accepts
`PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD`, and `--first-name` /
`--last-name`.

Re-running against the same email is safe: it reuses the `auth.users` row, resets
the password only when one is given, and moves an existing profile to
`platform_admin` (clearing its organization in the same statement, which the
check constraint requires).

It is a script rather than SQL because a `profiles` row needs a matching
`auth.users` row, and writing one by hand means reproducing Supabase's internal
password format. Tenant accounts still come from the signup flow.

## API docs

Swagger UI at [localhost:8000/docs](http://localhost:8000/docs), the spec itself
at `/docs/openapi.json` (OpenAPI 3.1). Both sit above the rate limiter, so
reading the docs never spends a client's request budget.

The spec is **generated from the Zod schemas the routes already validate with**
— `src/docs/paths/*.docs.ts` imports `createStudentSchema` and hands it to the
registry, so a documented request body cannot drift from the enforced one. Only
response shapes are declared by hand in `src/docs/schemas.ts`, because those are
TypeScript types and a type erases at runtime.

What that leaves is one gap: a route added without a `*.docs.ts` entry. The
coverage assertion in `tests/smoke/docs.test.ts` compares the documented
operations against the ones the routers actually mount and fails on either
direction, so adding an endpoint means adding its docs in the same commit.

Authorizing in the UI: paste a Supabase access token into **Authorize** (see the
section above for getting one). It persists across reloads.

Served only when `NODE_ENV=development`, with no flag to loosen that. The spec
holds no secrets, but a public listing of every route is free reconnaissance,
and that argument applies to a staging box as much as to production — anywhere
else, `/docs` is a 404.

## Tests

```bash
npm test              # unit + smoke — no database needed
npm run test:isolation # needs `supabase start`
```

Three suites, because they answer different questions:

- **`tests/unit/`** — services with `vi.mock()`ed repositories. Business rules:
  phone normalization, duplicate links, the last-admin guard, the scope helpers.
- **`tests/smoke/`** — supertest against `app.ts` with repositories mocked.
  Proves routing, validation, role gates, and error mapping work end to end.
- **`tests/isolation/`** — the only suite that runs against a real database, and
  the one that is not optional. With no RLS, the composite-FK design is the only
  isolation guarantee that doesn't depend on application code being correct, and
  a mocked query builder would happily return whatever it was told to.

To run the isolation suite:

```bash
supabase start
export SUPABASE_URL="$(supabase status -o json | jq -r '.API_URL')"
export SUPABASE_SERVICE_ROLE_KEY="$(supabase status -o json | jq -r '.SERVICE_ROLE_KEY')"
export DATABASE_URL="$(supabase status -o json | jq -r '.DB_URL')"
npm run test:isolation
```

Repositories are deliberately not unit tested: mocking the Supabase query
builder tests the mock, not the code. The isolation suite covers the query layer
where it matters.

## Auth

The frontend signs in with Supabase directly using the **anon** key and sends
`Authorization: Bearer <access_token>` on every call. We verify that token
locally against the project's JWKS (`jose`'s `createRemoteJWKSet`, which caches
the key set) — zero network round-trips on the hot path — and then do all data
access with the **service-role** key, which never leaves the server.

```
frontend --(anon key)------> Supabase Auth    # login, refresh
frontend --(Bearer JWT)----> this API         # every request
this API --(service role)--> Postgres         # all data access
```

If the Supabase project still signs with the legacy shared HS256 secret rather
than asymmetric keys, set `SUPABASE_JWT_SECRET` and verification switches to it.
Migrating to signing keys is a backlog item.

**Identity comes from the token; authority comes from the `profiles` row.** Role,
organization, and branch assignments are looked up per request (cached briefly,
invalidated on any write that changes them) rather than read from token claims —
otherwise a role change or an offboarding wouldn't take effect until the user's
token refreshed.

## Tenancy

- **Organization is ownership** — enforced in the database.
- **Branch is visibility** — enforced in the application layer.

Tenant and scope identifiers _never_ come from the request. Not from the body,
not from a query param, not from a header. If a Zod schema ever gains an
`organization_id` field, that's a bug.

Three layers, so no single mistake leaks data:

1. **Database.** Every join table carries one `organization_id` used by _both_
   of its composite foreign keys, so a cross-school link fails on insert no
   matter what the application asks for. This is what the
   `unique (id, organization_id)` constraints exist for — they look redundant
   next to the primary key, and dropping them breaks every composite FK.
2. **Repository.** `TenantContext` is the first positional argument of every
   repository function, so forgetting it is a type error rather than a data leak.
   `common/scope.ts` is the one place branch scoping is expressed.
3. **Tests.** `tests/isolation/`.

A resource in another organization returns **404, not 403** — a 403 would
confirm that some other school has a record with that id.

## A note on `disable row level security`

Migration `20260815120100_revoke_anon_access.sql` exists because "no RLS" is
not safe on its own. Supabase ships default privileges granting `anon` and
`authenticated` full access to every new table in `public`, and RLS is normally
what makes those grants harmless. Disabling RLS without touching them would leave the anon key —
which is public and ships in the frontend bundle — able to read and write
everything. That migration revokes those grants and alters default privileges so
future tables inherit the same posture. `service_role` keeps full access.

## Two database clients

Most repository functions go through PostgREST (`src/db/supabase.ts`): one
statement, generated types, nothing to hand-write. But PostgREST cannot open a
transaction — every call is its own — and some writes must not half-apply. An
organization with no admin, or a staff account assigned to no branch, is not a
recoverable state.

Those writes hold a real transaction on a direct connection instead
(`src/db/pool.ts`, `withTransaction`), and there are four of them:

| Operation                | Why it needs one                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `provisionOrganization`  | organization + its first admin profile                                                                          |
| `provisionStaffProfile`  | profile + its branch assignments                                                                                |
| `replaceProfileBranches` | delete-then-insert; in between, the profile is assigned nowhere                                                 |
| `linkGuardian`           | demote the old primary before promoting the new one — `student_guardians_one_primary` is a partial unique index |

These used to be plpgsql functions called with `db.rpc()`. They are TypeScript
now because a rule that lives in a migration is a rule you cannot step through,
cannot unit test, and only see in a stack trace as a constraint name.
`20260815120200_drop_rpc_functions.sql` removed them.

What did **not** move is what the database is actually better at: atomicity, the
composite foreign keys, the check constraints, and the partial unique index all
still hold. The procedure moved; the guarantees stayed.

`DATABASE_URL` is what this needs. Locally it is what `supabase status` prints
as `DB URL`; hosted, use the direct connection or the **session** pooler string
with `?sslmode=require` — this pool holds clients across requests, which is
what session pooling is for.

Errors from both clients land on the same table in `src/db/errors.ts` —
`translateDbError` for PostgREST, `translatePgError` for the driver — so a
service cannot tell which one produced a failure.

## Conventions

- `PATCH`, not `PUT`, for updates — partial updates are what a UI sends. The one
  exception is `PUT /profiles/:id/branches`, where replacing the whole set _is_
  the operation.
- Envelopes: `{ data }` for a single resource, `{ data, meta }` for a collection,
  `{ error: { code, message, details } }` for failures. One unwrap helper on the
  frontend, forever.
- Phone numbers are stored as E.164. Zod accepts human formatting; the service
  normalizes. Zod validates shape, the service validates meaning.
- Soft delete (`deleted_at`) on students and guardians only. Profiles are
  deactivated, never deleted, because classes and attendance will reference them.
- Multi-statement writes run as real transactions on a direct connection — see
  the section below.

## Scripts

|                                   |                                          |
| --------------------------------- | ---------------------------------------- |
| `npm run dev`                     | tsx watch, no build step                 |
| `npm run build` / `start`         | compile to `dist/`, run it               |
| `npm run typecheck`               | `tsc --noEmit`                           |
| `npm run lint` / `lint:fix`       | ESLint flat config                       |
| `npm run format` / `format:check` | Prettier                                 |
| `npm test`                        | unit + smoke                             |
| `npm run test:isolation`          | isolation suite (needs Supabase running) |
| `npm run db:types`                | regenerate `src/db/database.types.ts`    |
| `npm run db:reset`                | re-apply migrations                      |
| `npm run seed:platform-admin`     | create/repair a platform admin account   |
