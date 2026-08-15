-- Local development data.
--
-- Two organizations on purpose. A single-tenant seed makes cross-tenant bugs
-- invisible in local dev — every query looks correct when there is only one
-- school's data to return — and they then surface in CI, or worse, later.
--
-- Applied by `supabase db reset`.

-- Melody Music School ---------------------------------------------------
insert into organizations (id, name, slug, timezone, currency, locale, default_country, billing_exempt)
values (
  '11111111-1111-1111-1111-111111111111',
  'Melody Music School',
  'melody-music-school',
  'Asia/Manila', 'PHP', 'en-PH', 'Philippines',
  true   -- our own school: free forever
);

insert into branches (id, organization_id, branch_name, phone_no, email, line_1, city_town, province, zip_code, country)
values
  ('a1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111',
   'Makati', '+6328123456', 'makati@melody.test',
   '12 Ayala Avenue', 'Makati', 'Metro Manila', '1226', 'Philippines'),
  ('a2222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111',
   'Ortigas', '+6328654321', 'ortigas@melody.test',
   '1 Emerald Avenue', 'Pasig', 'Metro Manila', '1605', 'Philippines');

insert into students (id, organization_id, first_name, middle_name, last_name, phone_no, birthdate, school)
values
  ('c1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111',
   'Ana', 'Cruz', 'Reyes', '+639171000001', '2012-05-04', 'Sacred Heart'),
  ('c2222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111',
   'Ben', null, 'Santos', '+639171000002', '2010-11-20', 'Xavier School'),
  -- Attends both branches: the case that catches de-duplication bugs in
  -- branch-scoped list queries.
  ('c3333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111',
   'Cara', 'Lim', 'Tan', '+639171000003', '2013-02-14', 'Poveda');

insert into student_branches (organization_id, student_id, branch_id, status, enrolled_at)
values
  ('11111111-1111-1111-1111-111111111111', 'c1111111-1111-1111-1111-111111111111', 'a1111111-1111-1111-1111-111111111111', 'active', '2026-01-08'),
  ('11111111-1111-1111-1111-111111111111', 'c2222222-2222-2222-2222-222222222222', 'a2222222-2222-2222-2222-222222222222', 'active', '2026-01-09'),
  ('11111111-1111-1111-1111-111111111111', 'c3333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'active', '2026-01-10'),
  ('11111111-1111-1111-1111-111111111111', 'c3333333-3333-3333-3333-333333333333', 'a2222222-2222-2222-2222-222222222222', 'active', '2026-02-01');

insert into guardians (id, organization_id, first_name, last_name, phone_no, email, line_1, city_town, province, country)
values
  -- Shared by Ana and Cara: siblings sharing a parent is the case that makes
  -- student <-> guardian many-to-many rather than one-to-many.
  ('d1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111',
   'Maria', 'Reyes', '+639179000001', 'maria.reyes@example.test',
   '8 Kalayaan Ave', 'Makati', 'Metro Manila', 'Philippines'),
  ('d2222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111',
   'Jose', 'Santos', null, 'jose.santos@example.test',
   null, null, null, 'Philippines');

insert into student_guardians (organization_id, student_id, guardian_id, relationship, is_primary)
values
  ('11111111-1111-1111-1111-111111111111', 'c1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111', 'mother', true),
  ('11111111-1111-1111-1111-111111111111', 'c3333333-3333-3333-3333-333333333333', 'd1111111-1111-1111-1111-111111111111', 'mother', true),
  ('11111111-1111-1111-1111-111111111111', 'c2222222-2222-2222-2222-222222222222', 'd2222222-2222-2222-2222-222222222222', 'father', true);

-- Rivera Conservatory ---------------------------------------------------
-- The other tenant. Nothing here should ever appear in a Melody query.
insert into organizations (id, name, slug, timezone, currency, locale, default_country)
values (
  '22222222-2222-2222-2222-222222222222',
  'Rivera Conservatory',
  'rivera-conservatory',
  'Asia/Manila', 'PHP', 'en-PH', 'Philippines'
);

insert into branches (id, organization_id, branch_name, line_1, city_town, province, zip_code, country)
values
  ('b1111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222',
   'Cebu', '5 Osmeña Blvd', 'Cebu City', 'Cebu', '6000', 'Philippines');

insert into students (id, organization_id, first_name, last_name, birthdate)
values
  ('e1111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222',
   'Diego', 'Rivera', '2011-07-19');

insert into student_branches (organization_id, student_id, branch_id)
values
  ('22222222-2222-2222-2222-222222222222', 'e1111111-1111-1111-1111-111111111111', 'b1111111-1111-1111-1111-111111111111');

insert into guardians (id, organization_id, first_name, last_name, phone_no)
values
  ('f1111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222',
   'Elena', 'Rivera', '+639179000002');

insert into student_guardians (organization_id, student_id, guardian_id, relationship, is_primary)
values
  ('22222222-2222-2222-2222-222222222222', 'e1111111-1111-1111-1111-111111111111', 'f1111111-1111-1111-1111-111111111111', 'mother', true);

-- Attaching yourself to seeded data -------------------------------------
-- No profiles are seeded, because a profile needs a matching auth.users row and
-- hand-writing those means reproducing Supabase's internal password and
-- identity format, which changes between versions and breaks silently.
--
-- Instead: sign up through Supabase normally (the app's own flow, or the Studio
-- at http://127.0.0.1:54323), then run
--
--   select seed_attach_admin('you@example.com', 'melody-music-school');
--
-- to become that school's admin. Pass a staff role and branch names to land in
-- the branch-scoped case, which is the one worth exercising by hand:
--
--   select seed_attach_admin('staff@example.com', 'melody-music-school',
--                            'staff', array['Makati']);
create or replace function seed_attach_admin(
  p_email        text,
  p_org_slug     text,
  p_role         text default 'admin',
  p_branch_names text[] default '{}'
)
returns profiles
language plpgsql
as $$
declare
  v_user_id uuid;
  v_org_id  uuid;
  v_profile profiles;
begin
  select id into v_user_id from auth.users where email = p_email;
  if v_user_id is null then
    raise exception 'No auth user with email %. Sign up first.', p_email;
  end if;

  select id into v_org_id from organizations where slug = p_org_slug;
  if v_org_id is null then
    raise exception 'No organization with slug %', p_org_slug;
  end if;

  insert into profiles (id, organization_id, email, role, status)
  values (v_user_id, v_org_id, p_email, p_role, 'active')
  on conflict (id) do update
    set organization_id = excluded.organization_id,
        role            = excluded.role,
        status          = 'active'
  returning * into v_profile;

  delete from profile_branches where profile_id = v_user_id;

  insert into profile_branches (organization_id, profile_id, branch_id)
  select v_org_id, v_user_id, b.id
  from branches b
  where b.organization_id = v_org_id
    and b.branch_name = any (p_branch_names);

  return v_profile;
end;
$$;
