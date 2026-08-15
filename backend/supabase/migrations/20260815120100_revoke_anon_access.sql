-- Makes "no RLS" actually safe.
--
-- The plan (§4) states that with RLS off, a client hitting Supabase directly
-- with the anon key sees nothing. That is NOT true by default: Supabase ships
-- default privileges that grant ALL on every new table in `public` to `anon`
-- and `authenticated`, and RLS is normally the thing that makes those grants
-- harmless. Disable RLS without touching the grants and the anon key -- which
-- is public, it ships in the frontend bundle -- can read and write every table
-- in the database.
--
-- So the guarantee has to come from privileges instead. `service_role` keeps
-- full access; it is the only role this API ever connects as.
--
-- Runs last so it covers every table, view, and function created above. Any
-- future migration that adds an object gets the same treatment automatically
-- via the altered default privileges at the bottom.

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;

-- Without USAGE on the schema, PostgREST can't even resolve a table name for
-- these roles, so probing returns "relation does not exist" rather than a
-- permission error that confirms the table is there.
revoke usage on schema public from anon, authenticated;

-- Everything added by later migrations inherits the same posture, so this
-- doesn't have to be remembered per table.
alter default privileges in schema public
  revoke all on tables from anon, authenticated;
alter default privileges in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges in schema public
  revoke all on functions from anon, authenticated;

grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

alter default privileges in schema public
  grant all on tables to service_role;
alter default privileges in schema public
  grant all on sequences to service_role;
alter default privileges in schema public
  grant all on functions to service_role;
