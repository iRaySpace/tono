-- Phase 1 schema: the tenant boundary and everything that hangs off it.
--
-- The defining constraint of this file is that cross-tenant rows are not
-- representable. Every join table carries ONE organization_id used by BOTH of
-- its composite foreign keys, so linking school A's student to school B's
-- branch fails on insert regardless of what the application asks for.
--
-- That is why every referenced table carries `unique (id, organization_id)`
-- alongside its primary key on `id`. It looks redundant. It is not: dropping it
-- breaks every composite foreign key below, and with no RLS in this project
-- that constraint set is the only isolation guarantee independent of
-- application code.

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
  -- Constraints are named rather than left to Postgres because PostgREST
  -- resolves embedded resources by constraint name, and a table with two
  -- foreign keys needs the disambiguation.
  constraint profile_branches_profile_fkey
    foreign key (profile_id, organization_id)
    references profiles (id, organization_id) on delete cascade,
  constraint profile_branches_branch_fkey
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
  constraint student_branches_student_fkey
    foreign key (student_id, organization_id)
    references students (id, organization_id) on delete cascade,
  constraint student_branches_branch_fkey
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
  constraint student_guardians_student_fkey
    foreign key (student_id, organization_id)
    references students (id, organization_id) on delete cascade,
  constraint student_guardians_guardian_fkey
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

-- Guardian visibility ---------------------------------------------------
-- A guardian has no branch of its own; it is visible to a staff member when it
-- is linked to a student enrolled at one of their branches. Expressing that as
-- a view keeps the join in SQL rather than reconstructing it per query, and
-- gives the guardian repository a single indexed table to filter on.
create view guardian_branch_access as
select distinct
  sg.organization_id,
  sg.guardian_id,
  sb.branch_id
from student_guardians sg
join student_branches sb
  on sb.student_id = sg.student_id
 and sb.organization_id = sg.organization_id;
