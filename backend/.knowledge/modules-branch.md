# modules/branch

A physical location of a school. Branch is also the **scoping unit** for staff:
`profile_branches` decides what a staff member sees, so this module's rows are
half of the authorization model rather than just an address book.

## Files

| File | Holds |
| --- | --- |
| `branch.controller.ts` | `branchRouter`, mounted at `/api/v1/branches` |
| `branch.service.ts` | CRUD rules, `assertBranchesExist`, `dialingCode` |
| `branch.repository.ts` | Scoped PostgREST queries |
| `branch.schema.ts` | Zod input contracts |
| `branch.types.ts` | `Branch` |

## Routes

| Method | Path | Gate |
| --- | --- | --- |
| GET | `/branches` | authenticated; scoped per-caller |
| POST | `/branches` | `requireAdmin` |
| GET | `/branches/:id` | authenticated; scoped |
| PATCH | `/branches/:id` | `requireAdmin` |
| DELETE | `/branches/:id` | `requireAdmin` |
| GET | `/branches/:id/students` | authenticated; scoped |

Reads are open to both roles and narrowed in the repository. Writes are
admin-only, and a staff member hitting them gets **403, not 404** — the branch
is in their own organization and only their role is the problem. That's the
opposite of the cross-tenant case, which is always 404.

`GET /branches/:id/students` lives on this router but delegates to
`studentService.listStudentsAtBranch`. The controller imports the student
service directly; the resource is a branch, the logic is enrollment.

## Scoping

`branches` is the one table where the branch column *is* the primary key, so
every scoped query passes `branchColumn: 'id'`:

```ts
applyScope(query, ctx, { branchColumn: 'id' })
```

Consequences worth stating plainly:

- Admin (`branchIds === null`) sees every branch in the organization.
- Staff see exactly their assignments. A branch in their own school they aren't
  assigned to returns `null` from `findBranchById` → **404**. For them it isn't
  there.
- A staff account with zero assignments makes `applyScope` throw
  `ForbiddenError` rather than fall through to org-wide results. Fail closed.

## Writes

**Create** reads the organization first for `default_country`, then:

- `phone_no` is normalized in the service, not in Zod, so a locally-formatted
  number is accepted and stored in one canonical form — lookups stay
  exact-match.
- `country` falls back to `organization.default_country` when omitted.
- A duplicate `branch_name` within the org is translated to a friendly 409.

**Update** builds an explicit patch field-by-field. The `!== undefined` checks
are what distinguish "not sent" from "sent as null" — a `.partial()` schema
can't do that for you.

Note `updateBranch` in the repository is only **org**-scoped (`.eq('organization_id')`),
not branch-scoped. That is safe today only because `requireAdmin` gates the
route. Opening PATCH to staff would need `findBranchById` first, the way
`student.service.updateStudent` does it.

**Delete** is a hard delete, and deliberately rare. `deleteBranch`:

1. `findBranchById` (scoped) → 404 if unseen.
2. `countActiveEnrollments` → 409 while anyone is still enrolled. Refusing beats
   orphaning enrollment history or cascading it away.
3. The actual delete. The FK from `student_branches` is `on delete restrict`, so
   the database is the backstop behind the service check.
4. `invalidateAllProfiles()` — staff assigned here just lost a branch from their
   scope, and cached `AuthContext`s still carry the old id.

## Exports other modules depend on

Two functions in `branch.service.ts` are used far more than the CRUD:

- **`assertBranchesExist(ctx, branchIds)`** — validates a set of ids against the
  caller's organization in one round-trip and throws `NotFoundError` with a
  `missing` array. Called by `profile.service` (invite, replace branches) and
  `student.service` (create, enroll) *before* any write, so a cross-tenant id
  becomes a clean 404 instead of a foreign key error surfacing later.
- **`dialingCode(country)`** — a small country-name → dialing-code map used by
  every module that normalizes a phone number. Lives here, not in `common/`,
  because branches were the first thing to need it. Unknown country → `null`,
  which means local formats are rejected rather than guessed at.

`assertBranchesExist` answers *does this branch exist in my org*.
`assertBranchAccess` (in `common/scope.ts`) answers *am I allowed to write to
it*. Write paths that name a branch generally need both.

## Gotchas

- `countProfilesAtBranch` exists in `profile.repository.ts` but `deleteBranch`
  does not call it — only active *enrollments* block deletion. Staff assigned to
  a deleted branch are handled by the FK plus the cache flush, not by a refusal.
- The `q` filter searches `branch_name` and `city_town` only, through
  `escapeLikePattern`.
- `DIALING_CODES` is APAC-plus-anglosphere. Growing the market means growing
  that map.

## Related

- [modules-profile.md](./modules-profile.md) — `profile_branches`, the assignment side
- [modules-student.md](./modules-student.md) — `student_branches`, enrollment
- [tables.md](./tables.md)
