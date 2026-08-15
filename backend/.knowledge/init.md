# init

This will be an Express app with TypeScript. Inputs to the endpoints will be validated via Zod. Database we will be using is Supabase (PostgreSQL). Primarily the access will be service role. Client will be connecting to our database. Basically, we won't have RLS for this project.

## Architecture Ideas

I want to keep it simple. I came from Spring Boot (Java) background. So this is like how I approach it.

Student
-> `student.controller.ts` - Endpoints come here
-> `student.service.ts` - Business logic come here
-> `student.repository.ts` - Saving of data come here

## Tests

Preferrably smoke tests for now. We can do mock tests on service.

## Data Schema (Phase 1)

I have identified possible data schema

- `Organization` - the music school we sell to; everything belongs to one
- `Branch`
- `Student`
- `Guardian`
- `Profile` - staff account; front desk and teachers both. Admin covers the whole
  school, staff covers the branches they are assigned to (can be more than one)

`Student` will have the following:

- `first_name`
- `middle_name`
- `last_name`
- `phone_no`
- `birthdate`
- `school`

`Guardian` will have the following:

- `first_name`
- `middle_name`
- `last_name`
- `phone_no`
- `email`
- `line_1`
- `line_2`
- `city_town`
- `province`
- `zip_code`
- `country`

`Branch` will have the following:

- `branch_name`
- `phone_no`
- `email`
- `line_1`
- `line_2`
- `city_town`
- `province`
- `zip_code`
- `country`

## Relationships

A `Student` can be in different `Branch`. That means, it will have shared data across `Branch`.

A `Student` can have multiple `Guardian`.

An `Organization` has many `Branch`. Sharing above is always within one `Organization` — never across schools.

---

# Plan

Everything below expands the notes above into something implementable. Where a
decision wasn't in the original notes, it's called out as an **assumption** so
it's cheap to overrule.

## 1. Layering

The Spring Boot mental model maps onto Express almost one-to-one. Keep the
dependency direction strict — a layer only ever talks to the one below it.

| Spring Boot         | Here                          | Responsibility                                                                                              |
| ------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `@RestController`   | `*.controller.ts`             | Parse/validate request, call service, shape HTTP response. No business rules, no Supabase client.           |
| `@Service`          | `*.service.ts`                | Business rules, orchestration across repositories, transactions-ish flows. Knows nothing about `req`/`res`. |
| `@Repository`       | `*.repository.ts`             | The only place that touches the Supabase client. Returns domain objects, never raw PostgREST responses.     |
| `@Valid` + DTO      | `*.schema.ts`                 | Zod schemas for body/params/query, plus the inferred TS types.                                              |
| `WebMvcConfigurer`  | `*.routes.ts`                 | Wires paths → middleware → controller methods.                                                              |
| `@ControllerAdvice` | `middleware/error-handler.ts` | One place that turns thrown errors into HTTP responses.                                                     |

Two rules that keep this honest:

- **Controllers never import the Supabase client.** If a controller needs data,
  it goes through a service.
- **Repositories never throw HTTP errors.** They throw domain errors
  (`NotFoundError`, `ConflictError`); the error handler decides the status code.

Everything is plain functions and modules — no DI container, no decorators. If
a service needs a repository, it imports it. Testability comes from `vi.mock()`,
not from constructor injection.

## 2. Project layout

```
backend/
  src/
    app.ts                  # builds the Express app (no listen) — testable
    server.ts               # reads port, calls app.listen()
    config/
      env.ts                # process.env parsed through Zod, fail-fast on boot
    db/
      supabase.ts           # single service-role client, exported as `db`
    common/
      errors.ts             # AppError + NotFoundError/ConflictError/ValidationError
      async-handler.ts      # wraps async controllers (see note below)
      pagination.ts         # shared page/limit parsing + meta builder
      response.ts           # ok() / created() / noContent() helpers
      tenant.ts             # TenantContext type + fromAuth(req)
      scope.ts              # applyScope(query, ctx), assertBranchAccess(ctx, id)
    middleware/
      validate.ts           # validate({ body, params, query }) -> RequestHandler
      require-auth.ts       # verifies Supabase JWT, populates req.auth
      require-role.ts       # role gate, 403
      error-handler.ts      # last middleware, maps errors -> JSON
      not-found.ts          # 404 for unmatched routes
      request-logger.ts     # pino-http
    auth/
      jwt.ts                # JWKS fetch + cache, verifyAccessToken()
      auth.types.ts         # AuthContext { userId, email, role }
    types/
      express.d.ts          # declaration merge: Request.auth
    modules/
      student/
        student.controller.ts
        student.service.ts
        student.repository.ts
        student.schema.ts
        student.types.ts
        student.routes.ts
      guardian/
        ...same five files
      branch/
        ...same five files
      organization/
        ...tenant provisioning, platform_admin only
      profile/
        ...staff accounts: role lookup + invite via Supabase Admin API
    routes.ts               # mounts /api/v1/* module routers
  supabase/
    migrations/             # plain .sql files, applied via supabase CLI
    seed.sql
  tests/
    smoke/                  # supertest against app.ts
    unit/                   # service tests with mocked repositories
    isolation/              # cross-tenant tests against a local supabase
    helpers/auth.ts         # asPlatformAdmin() / asAdmin() / asStaff()
  .env.example
  package.json
  tsconfig.json
  vitest.config.ts
```

Splitting `app.ts` from `server.ts` is the one thing worth doing up front — it's
what lets supertest boot the app in-process without binding a port.

## 3. Stack

| Concern     | Pick                                    | Why                                                                                                                  |
| ----------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Runtime     | Node 22 LTS                             | Native `.env` support, stable fetch.                                                                                 |
| Framework   | Express 5                               | Async errors propagate to the error middleware automatically. On Express 4 you'd need `asyncHandler` on every route. |
| Language    | TypeScript, `strict: true`              |                                                                                                                      |
| Validation  | Zod                                     | Already decided.                                                                                                     |
| DB client   | `@supabase/supabase-js` (service role)  |                                                                                                                      |
| Auth        | Supabase Auth + `jose`                  | Client signs in with Supabase; we verify the JWT locally against the JWKS.                                           |
| Migrations  | Supabase CLI (`supabase migration new`) | Plain SQL files in git, no ORM.                                                                                      |
| Tests       | Vitest + Supertest                      | Vitest for the `vi.mock()` ergonomics.                                                                               |
| Logging     | pino + pino-http                        | Structured logs, request IDs.                                                                                        |
| Security    | helmet, cors                            | Baseline.                                                                                                            |
| Dev loop    | tsx watch                               | No build step while developing.                                                                                      |
| Lint/format | ESLint (flat config) + Prettier         |                                                                                                                      |

**`asyncHandler` note:** included in the layout above as a safety net, but on
Express 5 it's a no-op. Keep it if you'd rather not depend on that behavior;
drop it if you want less ceremony.

## 4. Database schema

Conventions applied across all tables:

- `uuid` primary keys via `gen_random_uuid()` — safe to generate client-side,
  no sequence contention, and doesn't leak row counts.
- Plural table names (`students`, `branches`) — Supabase/PostgREST convention,
  which makes the generated types read naturally. _(Assumption; singular works
  fine too, just pick one now.)_
- `created_at` / `updated_at` as `timestamptz`, `updated_at` maintained by
  trigger so no code path can forget it.
- Soft delete via `deleted_at` on `students` and `guardians` only. Student
  records are the ones you'll regret hard-deleting; branches are few and
  deliberate.
- Phone numbers stored as E.164 text (`+639171234567`). Normalize on write in
  the service layer so lookups are exact-match.
- **Every domain table carries `organization_id`**, and every table that can be
  referenced across tables also carries `unique (id, organization_id)`. That
  redundant-looking constraint is what lets child tables use composite foreign
  keys — see §5.

### DDL

```sql
-- migration: 20260815120000_init.sql
create extension if not exists pgcrypto;

create or replace function set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Organizations (music schools) -----------------------------------------
-- The tenant boundary. One row per customer we sell to.
create table organizations (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  slug             text not null unique,   -- url/subdomain-safe handle
  status           text not null default 'active'
                   check (status in ('active', 'suspended')),

  -- Billing: columns exist, nothing enforces them yet. Per-student pricing
  -- lands later; billing_exempt is how the first school stays free forever.
  plan             text not null default 'free',
  billing_exempt   boolean not null default false,

  -- Localization. Every school picks these once at signup.
  timezone         text not null default 'Asia/Manila',   -- IANA name
  currency         text not null default 'PHP',           -- ISO 4217
  locale           text not null default 'en-PH',         -- BCP 47
  default_country  text not null default 'Philippines',

  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Branches --------------------------------------------------------------
create table branches (
  id              uuid not null default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  branch_name     text not null,
  phone_no        text,
  email           text,
  line_1          text not null,
  line_2          text,
  city_town       text not null,
  province        text not null,
  zip_code        text,
  country         text not null,          -- service fills from org.default_country
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (id),
  unique (id, organization_id)           -- target for composite FKs
);

-- Branch names only need to be unique within their school.
create unique index branches_name_per_org
  on branches (organization_id, lower(branch_name));

-- Staff accounts --------------------------------------------------------
-- auth.users is Supabase-managed; this holds what we need on top of it.
-- Staff includes teachers: anyone who works at a branch and logs in.
-- Classes will reference profiles as their instructor, which is why rows here
-- are deactivated rather than deleted.
--
-- Name and contact fields mirror students/guardians so the whole schema reads
-- the same way; email is the contact address, which starts equal to the login
-- address in auth.users but is ours to display and change.
create table profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid references organizations(id) on delete cascade,
  first_name      text,
  middle_name     text,
  last_name       text,
  phone_no        text,
  email           text,
  role            text not null
                  check (role in ('platform_admin', 'admin', 'staff')),
  status          text not null default 'active'
                  check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  -- Only platform admins live outside an organization.
  constraint profiles_org_matches_role check (
    (role =  'platform_admin' and organization_id is null) or
    (role <> 'platform_admin' and organization_id is not null)
  ),

  -- Target for composite FKs from profile_branches and, in Phase 6, classes.
  unique (id, organization_id)
);

create index profiles_org_idx on profiles (organization_id, status);

-- Staff <-> Branch assignment -------------------------------------------
-- Which branches a staff member works at. Admins have no rows here; their
-- scope is the whole organization.
create table profile_branches (
  organization_id uuid not null,
  profile_id      uuid not null,
  branch_id       uuid not null,
  created_at      timestamptz not null default now(),
  primary key (profile_id, branch_id),
  foreign key (profile_id, organization_id)
    references profiles (id, organization_id) on delete cascade,
  foreign key (branch_id, organization_id)
    references branches (id, organization_id) on delete restrict
);

create index profile_branches_branch_idx on profile_branches (branch_id);

-- Students --------------------------------------------------------------
create table students (
  id              uuid not null default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  first_name      text not null,
  middle_name     text,
  last_name       text not null,
  phone_no        text,
  birthdate       date,
  school          text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  primary key (id),
  unique (id, organization_id)
);

create index students_org_last_name_idx
  on students (organization_id, lower(last_name));
create index students_org_active_idx
  on students (organization_id) where deleted_at is null;

-- Guardians -------------------------------------------------------------
create table guardians (
  id              uuid not null default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  first_name      text not null,
  middle_name     text,
  last_name       text not null,
  phone_no        text,
  email           text,
  line_1          text,
  line_2          text,
  city_town       text,
  province        text,
  zip_code        text,
  country         text,                   -- service fills from org.default_country
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  primary key (id),
  unique (id, organization_id),
  constraint guardians_contactable
    check (phone_no is not null or email is not null)
);

create index guardians_org_phone_idx on guardians (organization_id, phone_no);
create index guardians_org_email_idx on guardians (organization_id, lower(email));

-- Enrollment: Student <-> Branch ----------------------------------------
-- The single organization_id column is shared by both composite FKs, so a
-- student can only ever be enrolled in a branch of their own organization.
-- Cross-tenant rows are not representable, not merely rejected in code.
--
-- Has its own id because classes, attendance, and payments will all reference
-- "this student at this branch" as a single thing.
create table student_branches (
  id              uuid not null default gen_random_uuid(),
  organization_id uuid not null,
  student_id      uuid not null,
  branch_id       uuid not null,
  status          text not null default 'active'
                  check (status in ('active', 'inactive', 'transferred')),
  enrolled_at     date not null default current_date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (id),
  unique (student_id, branch_id),        -- still one enrollment per pair
  unique (id, organization_id),          -- target for Phase 6+ composite FKs
  foreign key (student_id, organization_id)
    references students (id, organization_id) on delete cascade,
  foreign key (branch_id, organization_id)
    references branches (id, organization_id) on delete restrict
);

create index student_branches_branch_idx
  on student_branches (branch_id, status);

-- Student <-> Guardian --------------------------------------------------
create table student_guardians (
  organization_id uuid not null,
  student_id      uuid not null,
  guardian_id     uuid not null,
  relationship    text not null default 'guardian'
                  check (relationship in ('mother','father','grandparent','sibling','guardian','other')),
  is_primary      boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (student_id, guardian_id),
  foreign key (student_id, organization_id)
    references students (id, organization_id) on delete cascade,
  foreign key (guardian_id, organization_id)
    references guardians (id, organization_id) on delete cascade
);

create unique index student_guardians_one_primary
  on student_guardians (student_id) where is_primary;

create index student_guardians_guardian_idx
  on student_guardians (guardian_id);

-- updated_at triggers ---------------------------------------------------
create trigger trg_organizations_updated_at before update on organizations
  for each row execute function set_updated_at();
-- profile_branches has no mutable columns, so it gets no updated_at trigger:
-- reassigning someone is a delete plus an insert.
create trigger trg_profiles_updated_at before update on profiles
  for each row execute function set_updated_at();
create trigger trg_branches_updated_at before update on branches
  for each row execute function set_updated_at();
create trigger trg_students_updated_at before update on students
  for each row execute function set_updated_at();
create trigger trg_guardians_updated_at before update on guardians
  for each row execute function set_updated_at();
create trigger trg_student_branches_updated_at before update on student_branches
  for each row execute function set_updated_at();
create trigger trg_student_guardians_updated_at before update on student_guardians
  for each row execute function set_updated_at();

-- No RLS by design: service-role only. Explicitly disabled so the Supabase
-- dashboard warning is a known state rather than an oversight. Note this means
-- an authenticated client hitting Supabase directly with the anon key sees
-- nothing -- all reads must go through this API.
alter table organizations      disable row level security;
alter table profiles           disable row level security;
alter table profile_branches   disable row level security;
alter table branches           disable row level security;
alter table students           disable row level security;
alter table guardians          disable row level security;
alter table student_branches   disable row level security;
alter table student_guardians  disable row level security;

-- Billable metric -------------------------------------------------------
-- Pricing will be per active student. Define "active student" once, here, so
-- the number on the dashboard and the number on the invoice can never disagree.
-- Nothing reads this yet; it costs nothing to have it right from day one.
create view organization_active_students as
select
  o.id as organization_id,
  count(distinct s.id) as active_students
from organizations o
left join student_branches sb
  on sb.organization_id = o.id and sb.status = 'active'
left join students s
  on s.id = sb.student_id and s.deleted_at is null
group by o.id;
```

### Notes on the relationships

**Student ↔ Branch is many-to-many, within one organization.** Your note says a
student can be in different branches with shared data — a join table gives
exactly that: one canonical student row, one enrollment row per branch.
Branch-specific state (status, enrollment date) lives on the join row, not on
the student. The composite FK bounds that sharing to a single school, which is
the behavior you want: one music school's branches share a student roster,
two different schools never do.

**`on delete restrict` on organization references** is deliberate. Cascading
from `organizations` would mean one `DELETE` silently erases a paying customer's
entire history. Suspension is `status = 'suspended'`; actual deletion should be
a deliberate, scripted export-then-purge, not a foreign key side effect.

**Student ↔ Guardian is also many-to-many**, not one-to-many. Your note only
says "a student can have multiple guardians," but siblings sharing a parent is
the normal case in a tutoring center. One-to-many would force a duplicate
guardian row per child, and then the phone number gets updated in one place and
not the other. The `is_primary` partial unique index enforces at most one
primary contact per student in the database rather than in application code.

**`location` is dropped** — it overlapped the structured address fields. Where
a UI needs a short label for a branch, derive it from `branch_name` or
`line_1`/`city_town` rather than storing a third variant that can drift.

**Guardian contact is "and/or", enforced.** Both `email` and `phone_no` are
nullable, but `guardians_contactable` requires at least one. A guardian with no
way to reach them is a data-entry mistake, and it's cheaper to reject it at
write time than to discover it when someone needs to be called. The address
fields are all optional — unlike a branch, a guardian's address is nice to have.

### What the next phase hangs off

Not designed here — that's the next conversation. Sketched only far enough to
confirm the Phase 1 schema won't need rework, since classes, attendance,
teachers, and payments are all coming.

```
Organization
  ├── Profile (staff)          front desk and teachers alike
  │     └── profile_branches   which branches they work at (one or many)
  └── Branch
        ├── Class              a course/section at a branch
        │     │                (teacher_id, branch_id) -> profile_branches
        │     └── ClassSession one scheduled occurrence (timestamptz + duration)
        │           └── Attendance   (class_session_id, enrollment_id, status)
        └── Enrollment (student_branches)
              ├── ClassEnrollment    which classes this student takes
              └── Payment            what this student owes/paid at this branch
```

Everything in that tree hangs off **`student_branches.id`**, which is why it now
has one. "Student 5 was absent" is meaningless across a multi-branch school;
"enrollment 5 was absent from session 12" is exact. Same for payments — a
student attending two branches has separate balances at each.

Three things this sketch settles early:

- **`timezone` on `organizations` matters more than it looks.** Class sessions
  are wall-clock events ("Tuesdays 4pm"), and the moment you store them you need
  a timezone to resolve them against. Store instants as `timestamptz`, render in
  `organizations.timezone`. Getting this column in now means no backfill later.
- **Teachers are `profiles` with `role = 'staff'`.** No separate `teachers`
  table. The cost: every teacher needs an email address and an `auth.users` row
  before they can be assigned a class — there's no way to record a teacher who
  doesn't log in.
- **`classes` can point at `profile_branches`, not at `profiles`.** Because
  `(profile_id, branch_id)` is that table's primary key, a composite FK on
  `(teacher_id, branch_id)` makes it impossible to schedule a teacher at a
  branch they don't work at. Same trick as the tenant boundary, one level down —
  and it only works because staff-to-branch is now a table rather than a column.
- **Profiles are deactivated, never deleted.** Once classes point here, deleting
  a departed teacher's row would take their class history with it (or fail on
  the FK, depending which way you point it). `status = 'inactive'` revokes
  access just as immediately while keeping "Miss Reyes taught this class in
  March" true forever.

## 5. Multi-tenancy

Tono is sold to music schools. Each school is an `organization` and is the
tenant boundary — the unit we bill, suspend, and isolate. Everything else hangs
underneath it.

```
Organization  (a music school — the tenant boundary)
  ├── Branch          (a physical location)
  ├── Student         ─┐ owned by the school, shared across its branches
  ├── Guardian        ─┘ via student_branches / student_guardians
  └── Profile         (staff account: org-wide for admin, branch-scoped
                       for staff via profile_branches)
```

Two different concerns get confused constantly in multi-tenant apps, so name
them separately up front:

- **Organization is ownership.** A row belongs to exactly one org, permanently.
  Enforced in the database — see below.
- **Branch is visibility.** Which subset of the org's data a given user may
  touch. Enforced in the application layer, because it's a permission question,
  not an ownership one.

### Roles

| Role             | Scope                | Can do                                                                                                                                                                                                 |
| ---------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `platform_admin` | no org               | Support and oversight across all tenants: list organizations, suspend/reactivate, set `plan` and `billing_exempt`. This is **us**, not a customer role. Schools create themselves — see §10.           |
| `admin`          | one organization     | Everything within their school, across all its branches. Create/edit/delete branches, invite and assign staff, full student/guardian access.                                                           |
| `staff`          | one or more branches | Students, guardians, and enrollments **at their assigned branches only**. Read those branch records. Cannot manage accounts or branches. Covers front desk _and_ teachers — same permissions for both. |

A staff member works at **one or more** branches, recorded in
`profile_branches`. A front-desk hire usually has one row; a music teacher
covering two locations has two. Reassignment is deleting and inserting rows, and
the composite FK keeps every assignment inside the person's own organization.

One guarantee is lost by making this a table: the old `branch_id` column could
be `not null` for staff, so "a staff member has a branch" was a database
invariant. A join table can't express "at least one row" as a constraint, so the
invite service enforces it instead. Worth noting _how_ it fails if that service
is ever wrong: a staff profile with zero branch rows matches zero students and
zero enrollments. It fails closed. An over-permissive failure would be the one
to worry about; this isn't that.

Since `staff` covers teachers too, a teacher can read and edit the whole student
roster at any branch they're assigned to, not just the students in their own
classes. That's a fine default for a small school where everyone knows everyone.
If a school ever wants teachers walled off from the rest of the roster, that's a
fourth role rather than a tweak to this one.

### Three layers of isolation

With no RLS, the API is the only thing standing between two schools' data. That
warrants defense in depth rather than a single `.eq()` everyone has to remember.

**1. Database — cross-tenant rows are unrepresentable.** Every join table
carries one `organization_id` used by _both_ of its composite foreign keys. To
link student X to branch Y, both must resolve against the same
`organization_id`, so a cross-school link fails on insert no matter what the
application asks for. This is the layer that holds when the code above it has a
bug.

**2. Repository — tenancy is a required parameter.** Every repository function
takes the tenant context first; there is no overload that omits it:

```ts
export type TenantContext = {
  organizationId: string;
  branchIds: string[] | null; // null = every branch in the org (admin)
  role: Role;
};

export function findStudentById(ctx: TenantContext, id: string) {
  return db
    .from('students')
    .select('*')
    .eq('organization_id', ctx.organizationId) // never optional
    .eq('id', id)
    .is('deleted_at', null)
    .single();
}
```

Because `ctx` is the first positional argument of every function, forgetting it
is a type error rather than a data leak. Controllers build it once from
`req.auth` and pass it down.

**3. Tests — an isolation suite.** Covered in §11.

### Branch scoping for staff

Org scoping is mechanical. Branch scoping needs a decision per resource:

| Resource    | `admin`               | `staff`                                     |
| ----------- | --------------------- | ------------------------------------------- |
| Branches    | all in org, full CRUD | read their assigned branches only           |
| Students    | all in org            | those enrolled at any of their branches     |
| Enrollments | any branch in org     | only rows for their assigned branches       |
| Guardians   | all in org            | only those linked to a student they can see |
| Profiles    | manage all in org     | read own profile only                       |

For staff, "students at my branch" is an inner join on `student_branches`, which
PostgREST expresses as an embedded filter:

```ts
db.from('students')
  .select('*, student_branches!inner(branch_id, status)')
  .eq('organization_id', ctx.organizationId)
  .in('student_branches.branch_id', ctx.branchIds);
```

A staff member assigned to two branches sees the union of both rosters, and a
student enrolled at both appears once — `!inner` with `.in()` can return
duplicate parent rows, so list queries need de-duplication by student id.

Rather than sprinkling `if (role === 'staff')` through the repositories, put one
`applyScope(query, ctx)` helper in `common/scope.ts` and call it in each list
query. One place to audit, one place to fix.

Writes get the mirror-image helper in the service layer:

```ts
assertBranchAccess(ctx, branchId); // ForbiddenError unless branchIds is null or includes branchId
```

Called before any enrollment change, so a staff member can't enroll a student
into a branch they don't work at.

One caution on the `branchIds: null` sentinel: `null` means _unrestricted_, so a
bug that leaves it null on a staff context silently widens their access to the
whole org. Build the context in exactly one place (`tenant.ts`, from
`req.auth`), never inline, and have `applyScope` assert that a `staff` context
has a non-empty array before it runs.

### The rule that prevents the classic bug

**Tenant and scope identifiers never come from the request.** Not
`organization_id`, not the caller's own branch assignments — not from the body,
not from a query param, not from a header. They come from `req.auth`,
which comes from the verified token and the `profiles` row. Accepting a tenant
id from the client is the single most common way multi-tenant apps leak data —
if a Zod schema ever gains an `organization_id` field, that's a bug.

The `?branch_id=` filter on list endpoints is not an exception: it narrows
_within_ what the caller can already see, and `applyScope` still applies. A
staff member passing a branch they aren't assigned to gets an empty list, not a
wider one.

Corollary: **a resource in another org returns `404`, not `403`.** A `403` would
confirm that some other school has a student with that id. Non-existent and
not-yours are indistinguishable from outside.

## 6. API surface

Base path `/api/v1`. JSON in, JSON out.

**Envelope** — single resource `{ "data": {...} }`, collection
`{ "data": [...], "meta": { "page": 1, "limit": 20, "total": 137 } }`,
error `{ "error": { "code": "NOT_FOUND", "message": "...", "details": [...] } }`.
A consistent envelope means the frontend writes one unwrap helper and one error
handler, forever.

Every route except `/health` requires a valid Supabase access token. Every route
is implicitly scoped to the caller's organization — there is no
`organization_id` parameter anywhere in this list, by design (§5).

```
GET    /health                            liveness + Supabase reachability (public)

GET    /api/v1/me                         caller's profile, role, org, branch

# Self-serve signup — the only route open to an unprovisioned user
POST   /api/v1/organizations              valid token, no profile yet -> creates
                                          org + admin profile for the caller

# Own organization (admin)
GET    /api/v1/organization               own org incl. settings + usage
PATCH  /api/v1/organization               name, timezone, currency, locale

# Platform (platform_admin only)
GET    /api/v1/platform/organizations     ?status=&q=
PATCH  /api/v1/platform/organizations/:id suspend/reactivate, plan, billing_exempt

# Staff accounts — front desk and teachers (admin only, within own org)
GET    /api/v1/profiles                   ?branch_id=&role=&status=
POST   /api/v1/profiles/invite            { email, first_name, last_name,
                                            phone_no?, role, branch_ids[] }
PATCH  /api/v1/profiles/:id               role, contact details, reactivate
PUT    /api/v1/profiles/:id/branches      { branch_ids[] } replaces the set
DELETE /api/v1/profiles/:id               deactivates (status='inactive'), never deletes

GET    /api/v1/branches                   admin: all in org; staff: own only
POST   /api/v1/branches                   admin only
GET    /api/v1/branches/:id
PATCH  /api/v1/branches/:id               admin only
DELETE /api/v1/branches/:id               admin only, 409 if still enrolled
GET    /api/v1/branches/:id/students      ?status=

GET    /api/v1/students                   ?q=&branch_id=&school=&page=&limit=
POST   /api/v1/students                   optionally accepts branch_ids[]
GET    /api/v1/students/:id               includes branches + guardians
PATCH  /api/v1/students/:id
DELETE /api/v1/students/:id               soft delete

GET    /api/v1/students/:id/branches
POST   /api/v1/students/:id/branches      { branch_id, enrolled_at?, status? }
PATCH  /api/v1/students/:id/branches/:branchId
DELETE /api/v1/students/:id/branches/:branchId

GET    /api/v1/students/:id/guardians
POST   /api/v1/students/:id/guardians     link existing OR create inline
PATCH  /api/v1/students/:id/guardians/:guardianId   { relationship, is_primary }
DELETE /api/v1/students/:id/guardians/:guardianId

GET    /api/v1/guardians                  ?q=&page=&limit=
POST   /api/v1/guardians
GET    /api/v1/guardians/:id              includes linked students
PATCH  /api/v1/guardians/:id
DELETE /api/v1/guardians/:id
```

`PATCH` rather than `PUT` — partial updates are what a UI actually sends, and it
avoids the "client blanked a field it never loaded" class of bug. The one `PUT`
is `/profiles/:id/branches`, where replacing the whole set _is_ the operation —
a checkbox list submits the complete selection, and diffing it server-side is
simpler and less racy than emitting add/remove calls.

Status codes: `200` read/update, `201` create (with `Location` header), `204`
delete, `400` validation, `401` missing/invalid/expired token, `403` valid token
but insufficient role, `404` not found, `409` conflict (duplicate link, branch
still in use), `422` semantic rejection, `500` unexpected.

`401` vs `403` matters to the frontend: `401` means refresh the session and
retry, `403` means don't bother.

`403` vs `404` matters for a different reason: `403` is for a resource in your
own org that your role can't touch (staff deleting a branch). Anything in
_another_ org is `404`, always — see §5.

A suspended organization gets no special treatment — every route behaves
normally. `GET /me` returns `organization.status`, and the frontend renders a
yellow banner off it.

## 7. Validation

One `validate` middleware, applied per route, mirroring `@Valid` on a controller
method:

```ts
router.post('/', validate({ body: createStudentSchema }), studentController.create);
```

It parses `body`/`params`/`query`, **replaces** `req.body` etc. with the parsed
output (so coercions and defaults are visible downstream), and throws a
`ValidationError` carrying the flattened Zod issues. The error handler renders
those as `error.details`.

Schema conventions:

- Shared primitives in `common/schema.ts`: `uuidParam`, `phoneNo` (E.164 regex),
  `paginationQuery` (`page`/`limit` with `coerce` + caps), `isoDate`.
- Create schemas use `.strict()` so unknown keys are a 400 rather than silently
  dropped — catches frontend typos immediately.
- Update schemas are `createSchema.partial().strict().refine(atLeastOneKey)`.
- Types come from the schema, never hand-written:
  `type CreateStudentInput = z.infer<typeof createStudentSchema>`.
- Business-rule validation (branch exists, guardian not already linked) belongs
  in the service, not in Zod. Zod validates _shape_; the service validates
  _meaning_.
- Rules that are also database constraints get expressed in both places — e.g.
  `createGuardianSchema.refine(g => g.phone_no || g.email)` mirrors
  `guardians_contactable`. Zod gives a clean field-level `400`; the constraint
  guarantees no path around it. Duplication is the point.
- Org settings validate against real registries, not free text: `timezone`
  against `Intl.supportedValuesOf('timeZone')`, `currency` against an ISO 4217
  list, `locale` via `Intl.getCanonicalLocales()`. A typo'd timezone surfaces as
  wrong class times weeks later, which is a miserable bug to trace.

## 8. Error handling

```ts
class AppError extends Error {
  constructor(readonly code: string, readonly status: number, message: string, readonly details?: unknown) {...}
}
class NotFoundError   extends AppError {}  // 404
class ConflictError   extends AppError {}  // 409
class ValidationError extends AppError {}  // 400
class UnprocessableError extends AppError {}  // 422
class UnauthorizedError extends AppError {}  // 401
class ForbiddenError  extends AppError {}  // 403
```

The repository layer translates PostgREST/Postgres failures into these before
they escape:

| Postgres / PostgREST                | Becomes                                        |
| ----------------------------------- | ---------------------------------------------- |
| `23505` unique violation            | `ConflictError`                                |
| `23503` FK violation                | `UnprocessableError` ("branch does not exist") |
| `23514` check violation             | `ValidationError`                              |
| `PGRST116` no rows from `.single()` | `NotFoundError`                                |
| anything else                       | rethrow → 500, logged with the request ID      |

The error handler logs the full error server-side and returns only
`{ code, message, details }` to the client — no PostgREST internals, no stack
traces past the boundary.

## 9. Supabase client

`src/db/supabase.ts` exports one service-role client created at boot:

```ts
export const db = createClient<Database>(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: { persistSession: false, autoRefreshToken: false },
  },
);
```

- `env.ts` parses `process.env` through Zod at import time so a missing key
  fails at boot, not on the first request.
- Generate DB types with `supabase gen types typescript` into
  `src/db/database.types.ts`, re-run after every migration. This is what gives
  the repositories real type safety instead of `any`.
- **No transactions across statements** — PostgREST doesn't offer them. For
  multi-statement operations (create student + attach branches + attach
  guardians in one request), write a Postgres function and call it via
  `db.rpc()`. Everything else stays single-statement and idempotent where
  possible.

  > **Amended 2026-08-15.** The `db.rpc()` half of this didn't survive contact:
  > logic in plpgsql cannot be stepped through, cannot be unit tested, and
  > surfaces in a stack trace as a constraint name. Multi-statement writes now
  > run as real transactions on a direct `pg` connection (`src/db/pool.ts`,
  > `withTransaction`), with the rules in TypeScript. PostgREST still handles
  > every single-statement call, and the database still enforces atomicity, the
  > composite FKs, and the constraints — only the procedure moved. See "Two
  > database clients" in the README;
  > `20260815120200_drop_rpc_functions.sql` dropped the functions. Every mention
  > of an RPC below reads as a transaction now.
- The service-role key never leaves the server. Since there's no RLS, _every_
  authorization decision lives in the middleware and service layer — worth
  stating explicitly because there's no database-level safety net behind it.

## 10. Auth (Supabase Auth)

**The flow.** The frontend owns the login: it uses `supabase-js` with the
**anon** key to `signInWithPassword`, and Supabase hands back an access token
(JWT) plus a refresh token. `supabase-js` handles refresh and storage — we don't
build any of that. Every call to this API then carries
`Authorization: Bearer <access_token>`. We verify the token and use the
**service-role** client for the actual database work.

```
frontend --(anon key)--> Supabase Auth       # login, refresh
frontend --(Bearer JWT)--> this API          # every request
this API --(service role)--> Postgres        # all data access
```

The frontend never queries Postgres directly — with RLS off, the anon key can't
read anything anyway. That's the intended shape, not a limitation.

**Verification.** Verify locally against Supabase's JWKS endpoint using `jose`'s
`createRemoteJWKSet`, which caches the key set and refetches on rotation. This
keeps auth to zero network round-trips on the hot path. The alternative —
calling `supabase.auth.getUser(token)` per request — adds a round-trip to every
single API call for no additional safety.

```ts
const JWKS = createRemoteJWKSet(
  new URL(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`),
);

export async function verifyAccessToken(token: string) {
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `${env.SUPABASE_URL}/auth/v1`,
  });
  return payload; // sub = auth.users.id, email, exp, ...
}
```

Confirm the project is issuing asymmetric (JWKS) tokens in the Supabase
dashboard. If it's still on the legacy shared HS256 secret, verify with that
secret instead — same local-verification story, different key material — and put
migrating to signing keys on the backlog.

**`requireAuth` middleware.** Extracts the bearer token, verifies it, looks up
the caller's `profiles` row, and attaches the result:

```ts
req.auth = {
  userId,
  email,
  role,
  organizationId, // null only for platform_admin
  branchIds, // from profile_branches; empty for admin, who isn't scoped
};
```

The lookup is one query joining `profiles` to `profile_branches`, so branch
assignments cost nothing extra per request.

**Tenancy comes from the `profiles` row, not from the JWT.** It's tempting to
stamp `organization_id` into `app_metadata` and read it off the token — one less
query. Don't: a role change or branch reassignment then wouldn't take effect
until the user's token refreshes, and a stale token would carry stale authority.
The token proves _identity_; our table decides _authority_.

Failure cases:

- Missing/malformed header, bad signature, expired token → `401`.
- Valid token, no `profiles` row → `401`. The account exists in `auth.users` but
  isn't provisioned. It's the state a half-finished signup sits in.
- Valid token, `profiles.status = 'inactive'` → `401`. This is how access is
  revoked; the row stays for referential integrity.
- `organizations.status = 'suspended'` → **nothing**. Suspension doesn't block
  requests; see below.

One exception: `POST /api/v1/organizations` uses `requireVerifiedUser` instead —
same token verification, but a _missing_ profile is the expected state rather
than a rejection. It's the only such route, and it should stay that way; if a
second one ever appears, that's a signal the provisioning model changed.

Cache the profile lookup (small TTL, keyed by user id) so it isn't a database
hit on every request. A role change taking a few seconds to propagate is fine —
but invalidate the entry on profile update **and on branch reassignment**, so
deactivating someone or pulling them off a branch is immediate rather than
eventually-consistent.

**Suspension is advisory, not enforced.** `organizations.status` exists and
`GET /me` returns it, but no middleware acts on it. A suspended school keeps
working; the frontend shows a yellow banner. Locking a paying customer out of
their own student records over a billing state is a support ticket waiting to
happen, and there's no billing to enforce yet anyway. The column and the
platform endpoint that sets it are here so that turning enforcement on later is
a middleware and a decision, not a migration.

**Authorization** is `requireRole('admin')` for the role gate, plus the
branch-scope helpers from §5 for the finer-grained checks. Mount `requireAuth`
once on the `/api/v1` router rather than per route, so a new route is
authenticated by default and opting _out_ is the deliberate act.

**Provisioning: self-serve at the top, invite-only below it.**

A school signs itself up; staff are always invited by their admin. Two different
flows, and the split matters — self-serve is the only place an unauthenticated
stranger touches the system.

_School signup:_

1. The frontend calls Supabase `signUp()` directly with the anon key. Supabase
   creates the `auth.users` row and sends the confirmation email — we write none
   of that.
2. The user confirms their email and gets a session.
3. The frontend calls `POST /api/v1/organizations` with that token and
   `{ name, timezone, currency, locale }`. We create the organization and the
   caller's `admin` profile.
4. The frontend walks them through creating their first branch, which is just
   the normal `POST /api/v1/branches`.

Letting Supabase own steps 1–2 avoids the ugly part of self-serve signup: if we
created the auth user ourselves and then failed to create the org, we'd own an
orphaned `auth.users` row and a compensating delete. Here, an abandoned signup
leaves a confirmed user with no profile, which is already a defined state — they
get `401` everywhere except `POST /organizations`, so they can finish later.

Guards on step 3, since it's the one route reachable without a profile:

- **Require a confirmed email** (`email_confirmed_at` present in the token) —
  otherwise anyone can spam organizations with addresses they don't own.
- **One org per user.** If the caller already has a profile → `409`. This is
  what stops a signup loop from creating a thousand tenants.
- **Rate limit by IP**, tighter than the global limit.
- **Generate the slug server-side** from the name (`"Melody Music School"` →
  `melody-music-school`), with a numeric suffix on collision and a reserved-word
  list (`api`, `www`, `admin`, `app`). Never accept a slug from the request —
  slugs are user-visible identifiers and squatting them is free otherwise.
- Do the org insert and the profile insert in **one Postgres function** via
  `db.rpc('provision_organization', ...)`. This is exactly the multi-statement
  case §9 warns about: an org with no admin is unrecoverable without support
  intervention, so it needs a real transaction.

_Staff invites (front desk and teachers alike):_ an `admin` invites via
`supabase.auth.admin.inviteUserByEmail()` (service role), and the same service
call inserts the `profiles` row plus one `profile_branches` row per assigned
branch. An admin can only invite into their own org, `organization_id` comes
from `req.auth` rather than the request body, and every id in `branch_ids` is
checked against that org before insert. A `staff` invite with an empty
`branch_ids` is rejected — that's the invariant the join table can't enforce
itself.

Profile and branch rows go in together through one RPC, for the same reason
signup does: a staff account that exists but is assigned nowhere can't see
anything and looks broken to whoever just got the invite email.

_On the two email addresses:_ `auth.users.email` is the login credential;
`profiles.email` is the contact address the app displays. They start identical
at invite time and can diverge — a teacher who logs in with a personal Gmail but
wants the school address on their profile. Only the login one can be changed
through Supabase; the contact one is ours. Keeping them separate avoids
round-tripping through the Admin API just to render a staff list.

_Offboarding_ sets `profiles.status = 'inactive'`. Access is revoked on the next
request (sooner if the cache entry is invalidated on write), the `auth.users`
row is left alone, and every class, session, and attendance record that
references them still resolves. `DELETE /api/v1/profiles/:id` performs this
deactivation rather than a row delete — same endpoint, non-destructive
semantics. Reactivating is flipping it back.

_Platform admins_ aren't self-serve and aren't invited through the app — insert
the row by hand. There will be one of them.

Note that `auth.users` is global across all tenants: one email address is one
Supabase user. If the same person ever works for two schools, they'd need two
profiles for one user id, which the current schema doesn't allow. Realistic
enough to ignore for now, worth knowing before it surprises you.

**Testing with auth.** Smoke tests mock `auth/jwt.ts` so `verifyAccessToken`
returns a fixed payload; `tests/helpers/auth.ts` exposes `asPlatformAdmin()`,
`asAdmin(orgId)` and `asStaff(orgId, branchIds)` header builders. Add one test
per role gate proving `403`, plus one proving a request with no token gets
`401` — those are exactly the checks that rot silently when routes get added
later.

## 11. Testing

**Smoke tests** (`tests/smoke/`) — supertest against the app from `app.ts`, with
the repository layer mocked. Proves routing, validation, and error mapping work
end to end without needing a database:

```
POST /api/v1/students with a valid body   -> 201 + Location header
POST /api/v1/students missing last_name   -> 400 + error.details names the field
POST /api/v1/students with no token       -> 401
GET  /api/v1/students/:id unknown id      -> 404 + code NOT_FOUND
DELETE /api/v1/branches/:id as staff      -> 403
POST /api/v1/guardians with no phone/email -> 400
GET  /api/v1/students as an inactive profile -> 401
GET  /health                              -> 200 without a token
```

**Service unit tests** (`tests/unit/`) — `vi.mock()` the repository module,
assert the business rules:

```
createStudent normalizes phone_no to E.164 before calling the repository
attachGuardian rejects a duplicate link with ConflictError
setPrimaryGuardian demotes the existing primary first
deleteBranch throws ConflictError when active enrollments exist
```

**Tenant isolation suite** (`tests/isolation/`) — the one suite that runs against
a real local database (`supabase start`), because the guarantees being tested
are database guarantees and a mock would happily return whatever it was told to.

Seed two organizations, each with two branches and a few students, then for
every read/write endpoint:

```
org B's admin GET /students/:id        with org A's student id  -> 404
org B's admin PATCH /students/:id      with org A's student id  -> 404
org B's admin DELETE /branches/:id     with org A's branch id   -> 404
org A's staff GET /students            -> only their assigned branches' students
org A's two-branch staff GET /students -> union of both, each student once
org A's staff POST /students/:id/branches  into an unassigned branch -> 403
PUT /profiles/:id/branches with org B's branch id              -> 404
org A's admin GET /students            -> all branches in org A, none from B
insert student_branches across orgs directly in SQL            -> FK violation
```

Signup gets its own set, because it's the only unauthenticated-ish surface:

```
POST /organizations with an unconfirmed email      -> 403
POST /organizations twice as the same user         -> 409 on the second
POST /organizations with a colliding school name   -> distinct slugs
POST /organizations with slug in the body          -> ignored, not honored
provision_organization RPC failing midway          -> no orphan org row
```

That last one is worth writing even though no application code path produces it.
It's the test that proves the composite-FK design actually works, and it will
fail loudly if someone later "simplifies" the schema by dropping the
`unique (id, organization_id)` constraints.

Repositories are deliberately _not_ unit tested — mocking the Supabase query
builder tests the mock, not the code. The isolation suite covers the query layer
where it matters.

Target: every endpoint has at least one happy-path test, one failure-path test,
and one cross-tenant test. That's the bar for "done" on a module.

## 12. Build order

Each phase is independently shippable and leaves the app running.

**Phase 0 — Scaffold.** `package.json`, tsconfig, ESLint/Prettier, `app.ts` +
`server.ts`, `env.ts`, Supabase client, error handler, `validate`, `/health`,
and one smoke test proving `/health` returns 200. No business code yet.

**Phase 1 — Tenancy + auth.** `organizations`, `branches`, `profiles`, and
`profile_branches` migrations together — `profile_branches` references the other
three, so they ship as one migration. JWKS verification, `requireAuth` +
`requireRole`, `TenantContext`, the scope helpers, `GET /me`, the
`provision_organization` RPC and self-serve signup, staff invites with branch
assignment, and the first isolation tests. Branch CRUD comes along for the ride
since the table is already there.

This is the phase worth over-investing in. Every module after it inherits the
tenancy primitives, and a scoping mistake made here gets copy-pasted into
everything downstream.

**Phase 2 — Student.** Migration + module + CRUD + list filtering/pagination +
staff branch-scoped listing. First module to exercise `applyScope` for real.

**Phase 3 — Guardian.** Migration + module + CRUD.

**Phase 4 — Relationships.** Join tables with their composite FKs, attach/detach
endpoints, the `is_primary` rule, `assertBranchAccess` on enrollment changes,
`409` on deleting a branch with active enrollments, and the composed
`GET /students/:id` that returns branches and guardians together.

**Phase 5 — Hardening.** Request IDs in logs, rate limiting (with a tighter
bucket on signup), `seed.sql` with two realistic organizations (so isolation
bugs are visible in local dev, not just in CI), CI running
`lint + typecheck + test + isolation`, and a README covering local setup.

**Phase 6+ — Teaching operations.** Teachers, classes, class sessions,
attendance, then payments. Sketched in §4, designed next conversation. All of it
hangs off `student_branches.id` and inherits the tenancy primitives from Phase 1
— which is the whole reason for front-loading those.

## 13. Decisions made

- **Tono is multi-tenant B2B.** Sold to music schools; `organization` is the
  tenant boundary. This supersedes the earlier "branch is the top of the
  hierarchy" note — good thing it came up before any migration ran.
- **Auth is Supabase Auth.** JWT verified in middleware against the JWKS; org,
  branch, and role come from the `profiles` row, not from token claims. §10.
- **Three roles**: `platform_admin` (us), `admin` (whole school),
  `staff` (their assigned branches). §5.
- **Teachers are `profiles` with `role = 'staff'`** — no separate table, no
  fourth role. Front desk and teachers share one permission set. Profiles carry
  their own name and contact fields (`phone_no`, `email`), separate from the
  `auth.users` login address. §4.
- **Staff can work at multiple branches**, via `profile_branches`. This replaces
  the single `branch_id` column; `TenantContext.branchIds` is an array. §5.
- **Profiles are deactivated, never deleted** (`status = 'inactive'`), because
  classes and attendance will reference them. §10.
- **Suspension is advisory** — no request blocking, just a status on `GET /me`
  for the frontend's yellow banner. §10.
- **Isolation is enforced in the database**, via `unique (id, organization_id)`
  plus composite foreign keys on every join table — not by application code
  alone. §5.
- **`location` removed** from `Branch` in favor of the structured address.
- **Guardians get `email` and an optional address**, with a check constraint
  requiring at least one of phone/email.
- **Enrollment (`student_branches`) gets a surrogate `id`**, because classes,
  attendance, and payments are all coming and each references one student at one
  branch. §4.
- **Signup is self-serve.** Supabase owns account creation; `POST /organizations`
  provisions the school. No sales step, no manual tenant creation. §10.
- **Billing is deferred but seamed in.** `plan` and `billing_exempt` columns
  exist and nothing reads them. Pricing will be per active student, defined once
  by the `organization_active_students` view — students with at least one active
  enrollment, soft-deleted excluded, counted once even across branches. Your own
  school gets `billing_exempt = true`.
- **Org-level settings**: `timezone`, `currency`, `locale`, `default_country` on
  `organizations`. Date formatting comes from `locale` (BCP 47) rather than a
  format string — `Intl.DateTimeFormat` then handles dates, numbers, and
  currency consistently, instead of us inventing a pattern DSL and hand-rolling
  the currency case separately.
- **No RLS, settled.** The backend does the heavy lifting; the database-level
  guarantee we rely on is the composite-FK design, not policies. The practical
  consequences: the service key never reaches a client, and the isolation suite
  in §11 is not optional — it's the regression test for the guarantee RLS would
  otherwise provide.

## 14. Open questions

**Phase 1 is fully specified. Nothing below blocks starting — build it.**

Deferred to the Phase 6 design conversation, recorded so they aren't
rediscovered late:

1. **Class scheduling model** — recurring ("every Tuesday 4pm") vs. individually
   scheduled sessions. Recurrence with per-session exceptions (holidays,
   makeups, a teacher out sick) is meaningfully harder than it first looks, and
   it's the biggest modelling question in that phase.
2. **Payments: ledger or balance column?** A `payments` table with a computed
   balance is auditable and reversible; a `balance` column is simpler and loses
   history. Worth settling before any money is recorded.
3. **Every teacher needs a real email address**, since assigning a class means
   inviting a profile. If schools employ part-timers who won't accept an invite,
   the workaround is placeholder addresses — the kind of thing that quietly
   rots. Surfaces when classes land, not before.

---

## 15. Where the build departed from this plan

Three places the implementation does something other than what's written above.
Each is a decision to confirm or overrule, not a detail — recorded here so
they're found on a re-read rather than in a diff.

**1. §4 is wrong about the anon key, and the fix is a fourth migration.**

> "an authenticated client hitting Supabase directly with the anon key sees
> nothing"

Not true by default. Supabase ships default privileges granting `anon` and
`authenticated` ALL on every new table in `public`; RLS is what normally makes
those grants harmless. Disabling RLS without revoking them leaves the anon key —
which is public, it ships in the frontend bundle — able to read and write every
table. `20260815120100_revoke_anon_access.sql` revokes them and alters default
privileges so future tables inherit the posture.

*Verify:* with Supabase running, query any table using the **anon** key. It must
fail, not return rows.

```bash
curl -s "$SUPABASE_URL/rest/v1/students?select=id" -H "apikey: $ANON_KEY" | head
```

**2. §7's `phoneNo` had to get looser.**

A strict E.164 regex at the edge rejects `0917 123 4567` before the service ever
sees it, which makes the "normalize on write" rule in §4 unreachable for real
input — the two rules as written contradict each other. Zod now validates phone
*shape*; `common/phone.ts` converts to E.164 and throws if it can't. `e164Phone`
is still exported for values that must already be canonical.

*Verify:* `tests/unit/phone.test.ts`, and POST a branch with
`"phone_no": "+63 (2) 8123 456"` — it should store `+6328123456`, not 400.

**3. Two query-shape deviations, both for robustness on paths I couldn't test
here.**

- §10 says the `requireAuth` lookup is "one query joining `profiles` to
  `profile_branches`". It's two. That embed traverses a *composite* foreign key,
  and this runs on the auth path where a resolution failure takes down every
  route at once rather than one endpoint. The profile cache amortizes the second
  round-trip. Collapse it once confirmed against a live PostgREST.
- §5's staff guardian rule ("only those linked to a student they can see") would
  need a three-level nested embed. It goes through a new
  `guardian_branch_access` view in `20260815120000_init.sql` instead.

*Verify:* both are covered by `tests/isolation/` — the staff-scoping and
`GET /me` cases. If the composite-FK embed does resolve cleanly against live
PostgREST, item 3's first half is a free simplification.

**4. `*.routes.ts` is gone; the router lives in `*.controller.ts`.**

§1 and §2 give every module six files, one of which wires five routes and does
nothing else. Merged: a controller now opens with its `Router` — the URL map is
the first thing you read — and the handlers follow under a `/* Handlers */`
banner. The handlers stopped being exported in the move, since the router beside
them is the only caller.

`health.routes.ts` became `health.controller.ts` for the same reason, so every
HTTP entry point in the tree is named the same way.

*Verify:* `tests/smoke/docs.test.ts` walks each router's stack and asserts it
against the OpenAPI document, so a route lost in the merge fails the suite.

**Also worth knowing:** the composite FK constraints are named explicitly in
`20260815120000_init.sql` (`student_branches_student_fkey` and friends).
PostgREST resolves embedded resources by constraint name, and auto-generated names are
brittle to depend on. Renaming one breaks the embeds that reference it.
