-- Multi-statement operations that need a real transaction.
--
-- PostgREST gives us no way to span statements, so anything where a partial
-- result is unrecoverable lives here and is called through db.rpc(). Everything
-- else stays single-statement in the repositories -- see §9.

-- Slugs -----------------------------------------------------------------
-- Slugs are user-visible identifiers, so they are always derived server-side
-- from the school's name. Accepting one from the request would make squatting
-- them free.

create or replace function slugify(p_text text)
returns text
language sql
immutable
as $$
  select trim(both '-' from
    regexp_replace(
      regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]+', '-', 'g'),
      '-{2,}', '-', 'g'
    )
  );
$$;

-- Handles that would collide with our own routes or subdomains.
create or replace function is_reserved_slug(p_slug text)
returns boolean
language sql
immutable
as $$
  select p_slug = any (array[
    'api', 'www', 'admin', 'app', 'auth', 'dashboard', 'help', 'internal',
    'login', 'mail', 'platform', 'signup', 'static', 'status', 'support'
  ]);
$$;

/**
 * A free slug for p_name: the slugified name, or that name with a numeric
 * suffix. Advisory only -- the unique index on organizations.slug is what
 * actually settles a race, which is why the caller retries on conflict.
 */
create or replace function next_available_slug(p_name text)
returns text
language plpgsql
stable
as $$
declare
  v_base    text := slugify(p_name);
  v_slug    text;
  v_attempt int  := 1;
begin
  -- A name of nothing but punctuation slugifies to an empty string.
  if v_base = '' then
    v_base := 'school';
  end if;

  v_slug := v_base;

  while is_reserved_slug(v_slug)
     or exists (select 1 from organizations where slug = v_slug) loop
    v_attempt := v_attempt + 1;
    v_slug := v_base || '-' || v_attempt;
  end loop;

  return v_slug;
end;
$$;

-- Self-serve signup -----------------------------------------------------
/**
 * Creates the organization and its first admin profile together.
 *
 * This is the case §9 warns about: an organization with no admin is
 * unrecoverable without support intervention, so the two inserts must be one
 * transaction. If the profile insert fails -- most often because the caller
 * already has one -- the organization insert rolls back with it and no orphan
 * row survives.
 *
 * The caller's identity comes from the verified token, never from the request
 * body, and the slug is generated here rather than accepted.
 */
create or replace function provision_organization(
  p_user_id         uuid,
  p_email           text,
  p_name            text,
  p_timezone        text,
  p_currency        text,
  p_locale          text,
  p_default_country text,
  p_first_name      text default null,
  p_last_name       text default null
)
returns organizations
language plpgsql
as $$
declare
  v_org     organizations;
  v_slug    text;
  v_attempt int := 0;
begin
  -- Retry only the slug: two schools registering the same name in the same
  -- instant both compute the same candidate, and the unique index rejects one.
  loop
    v_attempt := v_attempt + 1;
    v_slug := next_available_slug(p_name);

    begin
      insert into organizations (
        name, slug, timezone, currency, locale, default_country
      )
      values (
        p_name, v_slug, p_timezone, p_currency, p_locale, p_default_country
      )
      returning * into v_org;

      exit;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise;
      end if;
    end;
  end loop;

  -- profiles.id is the auth user id and is the primary key, so a second signup
  -- by the same user raises unique_violation here and takes the org with it.
  insert into profiles (
    id, organization_id, first_name, last_name, email, role, status
  )
  values (
    p_user_id, v_org.id, p_first_name, p_last_name, p_email, 'admin', 'active'
  );

  return v_org;
end;
$$;

-- Staff invites ---------------------------------------------------------
/**
 * Creates a staff or admin profile together with its branch assignments.
 *
 * Same reasoning as signup: a staff account that exists but is assigned
 * nowhere matches zero students and looks broken to whoever just accepted the
 * invite email. Both inserts land or neither does.
 *
 * A `staff` invite with no branches is rejected here as well as in the service.
 * That is the invariant a join table cannot express as a constraint, so it gets
 * enforced at both layers rather than trusted to one.
 */
create or replace function provision_staff_profile(
  p_user_id         uuid,
  p_organization_id uuid,
  p_email           text,
  p_role            text,
  p_first_name      text default null,
  p_middle_name     text default null,
  p_last_name       text default null,
  p_phone_no        text default null,
  p_branch_ids      uuid[] default '{}'
)
returns profiles
language plpgsql
as $$
declare
  v_profile profiles;
begin
  if p_role not in ('admin', 'staff') then
    raise exception 'Cannot invite role %', p_role
      using errcode = 'check_violation';
  end if;

  if p_role = 'staff' and coalesce(array_length(p_branch_ids, 1), 0) = 0 then
    raise exception 'A staff member must be assigned at least one branch'
      using errcode = 'check_violation';
  end if;

  insert into profiles (
    id, organization_id, first_name, middle_name, last_name,
    phone_no, email, role, status
  )
  values (
    p_user_id, p_organization_id, p_first_name, p_middle_name, p_last_name,
    p_phone_no, p_email, p_role, 'active'
  )
  returning * into v_profile;

  -- The composite FK on (branch_id, organization_id) rejects any branch from
  -- another organization, whatever the service layer believed.
  insert into profile_branches (organization_id, profile_id, branch_id)
  select p_organization_id, p_user_id, unnest(p_branch_ids)
  on conflict do nothing;

  return v_profile;
end;
$$;

-- Branch reassignment ---------------------------------------------------
/**
 * Replaces a profile's branch set wholesale -- the operation behind
 * `PUT /profiles/:id/branches`. A checkbox list submits the complete selection,
 * so diffing it here is simpler and less racy than having the client emit
 * add/remove calls.
 */
create or replace function replace_profile_branches(
  p_organization_id uuid,
  p_profile_id      uuid,
  p_branch_ids      uuid[]
)
returns void
language plpgsql
as $$
declare
  v_role text;
begin
  select role into v_role
  from profiles
  where id = p_profile_id and organization_id = p_organization_id;

  if v_role is null then
    raise exception 'Profile not found in this organization'
      using errcode = 'no_data_found';
  end if;

  if v_role = 'staff' and coalesce(array_length(p_branch_ids, 1), 0) = 0 then
    raise exception 'A staff member must be assigned at least one branch'
      using errcode = 'check_violation';
  end if;

  delete from profile_branches
  where profile_id = p_profile_id
    and organization_id = p_organization_id;

  insert into profile_branches (organization_id, profile_id, branch_id)
  select p_organization_id, p_profile_id, unnest(p_branch_ids)
  on conflict do nothing;
end;
$$;

-- Guardian linking ------------------------------------------------------
/**
 * Links a guardian to a student, promoting them to primary if asked.
 *
 * `student_guardians_one_primary` is a partial unique index, so setting a new
 * primary while the old one is still flagged fails. Demoting and promoting in
 * one transaction is the only way to swap them without a window where the
 * student has two primaries or none.
 */
create or replace function link_student_guardian(
  p_organization_id uuid,
  p_student_id      uuid,
  p_guardian_id     uuid,
  p_relationship    text,
  p_is_primary      boolean
)
returns student_guardians
language plpgsql
as $$
declare
  v_link student_guardians;
begin
  if p_is_primary then
    update student_guardians
    set is_primary = false
    where student_id = p_student_id
      and organization_id = p_organization_id
      and is_primary
      and guardian_id <> p_guardian_id;
  end if;

  insert into student_guardians (
    organization_id, student_id, guardian_id, relationship, is_primary
  )
  values (
    p_organization_id, p_student_id, p_guardian_id, p_relationship, p_is_primary
  )
  on conflict (student_id, guardian_id) do update
    set relationship = excluded.relationship,
        is_primary   = excluded.is_primary
  returning * into v_link;

  return v_link;
end;
$$;
