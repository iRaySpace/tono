# modules/profile

Staff accounts. Front desk and teachers are both `staff`; there is no separate
teachers table. A profile's `id` **is** its `auth.users` id, which is what ties
a Supabase session to a tenant.

This module is also the source of `AuthContext`: `middleware/require-auth.ts`
calls `findAuthContext` here on every request (through the cache), so a mistake
in this file is a mistake on every route at once.

## Files

| File | Holds |
| --- | --- |
| `profile.controller.ts` | `meRouter` and `profileRouter` |
| `profile.service.ts` | `getMe`, invite, update, branch replacement, deactivate |
| `profile.repository.ts` | `findAuthContext`, PostgREST reads, two transactions, Supabase Admin API |
| `profile.schema.ts` | Zod input contracts |
| `profile.types.ts` | `Profile`, `ProfileWithBranches`, `ProfileListFilters` |

## Routes

| Method | Path | Gate |
| --- | --- | --- |
| GET | `/api/v1/me` | any authenticated role, **including `platform_admin`** |
| PATCH | `/api/v1/me` | any authenticated role, **including `platform_admin`** |
| GET | `/api/v1/profiles` | `requireAdmin` |
| POST | `/api/v1/profiles/invite` | `requireAdmin` |
| PATCH | `/api/v1/profiles/:id` | `requireAdmin` |
| PUT | `/api/v1/profiles/:id/branches` | `requireAdmin` |
| DELETE | `/api/v1/profiles/:id` | `requireAdmin` |

`meRouter` is separate precisely so `/me` escapes the `profileRouter.use(requireAdmin)`
gate. Both its routes take `req.auth` directly instead of `fromAuth(req)` — a
platform admin has no `TenantContext`, and `fromAuth` would throw for them.

Staff can read themselves through `/me`, edit their own contact details through
`PATCH /me`, and do nothing else here.

## PATCH /me

The only write open to every role, so what it *omits* is the design:

- `updateMeSchema` is a separate schema, not a subset of `updateProfileSchema`.
  It has no `role` and no `status` — self-promotion and self-deactivation are
  exactly what the admin gate exists to prevent — and no `email`, because the
  contact address is an admin's to manage.
- `repository.updateOwnProfile` is scoped by **id alone**, not by organization:
  a platform admin has no organization to scope by. What makes that safe is
  `OwnProfilePatch`, which doesn't contain the authority columns, so no future
  caller can widen an id-only update into an unscoped role change.
- The id is never a path parameter. It comes from the verified token, so
  "someone else's row" isn't a request this route can express.
- **No cache invalidation**, deliberately: nothing this route writes appears in
  `AuthContext`, so there is no stale authority to drop.

`GET /me` and `PATCH /me` return the same `Me` payload, built by one `toMe`
helper, so the frontend can swap its whole cached identity for either response.

A platform admin's phone number has to be written in E.164: `normalizePhone`
expands a local number using the organization's `default_country`, and they have
no organization.

## The auth path

`findAuthContext(userId)` is deliberately **two queries**, not one embed:

1. `profiles` + `organizations(status)`.
2. `profile_branches` — *only* when `role === 'staff'`. Admins aren't
   branch-scoped and platform admins have no organization, so neither needs it.

The plan sketched this as a single query embedding `profile_branches`, but that
embed traverses a composite foreign key, and this runs on the authentication
path where a resolution failure takes down every route rather than one endpoint.
The result is cached in `auth/profile-cache.ts`, so the second round-trip
amortizes to near zero. Collapse it only once the embed is confirmed against a
live PostgREST.

### Cache invalidation

Anything that changes authority must drop the cache, or the old authority
survives for a TTL:

| Event | Call |
| --- | --- |
| Profile role/status update | `invalidateProfile(id)` |
| Branch reassignment | `invalidateProfile(id)` |
| Deactivation | `invalidateProfile(id)` |
| Signup (no profile → admin) | `invalidateProfile(userId)` |
| Org status change, branch deleted | `invalidateAllProfiles()` |

Deactivation in particular has to bite on the *next* request, not the next TTL.

## Invite

`inviteProfile` is the module's most involved path, and its ordering matters:

1. De-dupe `branch_ids`, then `assertBranchesExist` — cross-tenant ids fail as
   404 before anything is written.
2. `role === 'staff'` requires at least one branch → 403.
3. `findProfileByEmail` within the org → 409.
4. `inviteAuthUser(email)` — Supabase sends the email and owns the eventual
   password. We never handle credentials.
5. `findAnyProfileById(userId)` → 409 if this person already has a profile
   **anywhere**. `auth.users` is global across tenants: one email is one Supabase
   user, and the schema has nowhere to put a second profile. Someone moving
   between two customer schools is rare enough to reject clearly rather than
   model around.
6. `provisionStaffProfile` — profile row + `profile_branches` in one transaction.

`inviteAuthUser` treats Supabase's 422-for-existing-address as recoverable: it
falls back to `findAuthUserByEmail`, which pages `auth.admin.listUsers`
(200/page, up to 20 pages) because `auth.users` isn't exposed through PostgREST
and `listUsers` has no email predicate. Only a genuine failure raises
`INVITE_FAILED` (502).

### "staff need ≥ 1 branch"

The one invariant a join table can't express as a constraint, so it's enforced
in three places on purpose: the Zod `.refine()`, `profile.service`, and
`provisionStaffProfile` / `replaceProfileBranches` in the repository. The
repository copy is the one a future caller can't skip.

## Branch replacement

`PUT /profiles/:id/branches`, not PATCH: replacing the whole set *is* the
operation. A checkbox list submits the complete selection, and diffing it
server-side is simpler and less racy than having the client emit add/remove
calls.

`replaceProfileBranches` runs `select … for update` on the profile row first,
then deletes and re-inserts inside the same transaction. Between those two
statements the profile is assigned nowhere; the lock keeps two concurrent
replacements from interleaving their halves, and the transaction keeps a
mid-flight failure from leaving it that way.

`insertProfileBranches` writes `organization_id` explicitly rather than looking
it up from the branch, so the composite FK on `(branch_id, organization_id)`
rejects any branch from another organization whatever the service believed.

## Update and deactivate

`DELETE /profiles/:id` **deactivates**, never deletes. Classes, sessions and
attendance will all reference profiles, and "Miss Reyes taught this class in
March" has to stay true after she leaves. Access is revoked on the next request
either way.

`assertNotLastAdmin` guards both demotion and deactivation: leaving a school
with no active admin means nobody can invite, manage branches, or change
settings — a state only support could undo. It counts active admins via
`listProfiles` and throws 409 at one.

## Listing

`listProfiles` filters by `role`, `status`, and optionally `branch_id`. The
branch filter is a **separate lookup** (`findProfileIdsForBranch`) rather than an
embedded inner join, because admins legitimately have no `profile_branches` rows
and an inner join would drop them silently.

`attachBranchIds` then resolves branch ids for the whole page in one round-trip
rather than one query per profile.

Note this list is org-scoped only, which is fine because the route is
admin-only.

## Gotchas

- `getProfile` is exported from the service but there is **no `GET /profiles/:id`
  route** — it's used internally by update/replace/deactivate as the scoped read
  that turns another org's id into a 404.
- `Profile.email` is a *contact* address. It starts equal to the login address
  but is ours to change; the login credential lives in `auth.users`. Locking it
  once the address is verified is [deferred](./deferred.md).
- Nothing stops an admin from editing **their own** row through
  `PATCH /profiles/:id` — the route is admin-gated, not other-gated. With a
  second admin present, `assertNotLastAdmin` lets them demote themselves to
  `staff`, and `updateProfile` doesn't check branches, so the result is a staff
  profile assigned nowhere. Self-deactivation via `DELETE /profiles/:id` is
  reachable the same way.
- `Profile.organization_id` is nullable, and null only for `platform_admin`.
- `profileQuerySchema` accepts `ALL_ROLES` (including `platform_admin`) as a
  filter, while `inviteProfileSchema` / `updateProfileSchema` accept only
  `TENANT_ROLES`. Reading a role you can't assign is intentional.
- `ProfileWithBranches.branch_ids` is `[]` for admins by design, not "none
  assigned yet".

## Related

- [modules-organization.md](./modules-organization.md) — signup writes the first admin
- [modules-branch.md](./modules-branch.md) — `assertBranchesExist`
- [tables.md](./tables.md)
- [deferred.md](./deferred.md) — the email-lock rule this module doesn't enforce
