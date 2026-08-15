# modules/student

The biggest module, because a student is really three things: the person, their
enrollments (`student_branches`), and their guardians (`student_guardians`).
All three live here — enrollment and guardian *links* belong to the student's
routes, while the guardian record itself belongs to
[modules/guardian](./modules-guardian.md).

## Files

| File | Holds |
| --- | --- |
| `student.controller.ts` | `studentRouter`, three route groups |
| `student.service.ts` | Student CRUD, enrollment, guardian links |
| `student.repository.ts` | Scoped PostgREST queries; the guardian-link transaction |
| `student.schema.ts` | Zod contracts, incl. the attach-guardian union |
| `student.types.ts` | `Student`, `Enrollment`, `LinkedGuardian`, `StudentDetail` |

## Routes

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/students` | paginated; `q`, `branch_id`, `school` |
| POST | `/students` | optional `branch_ids` enrolls on create |
| GET | `/students/:id` | returns `StudentDetail` — branches + guardians |
| PATCH | `/students/:id` | |
| DELETE | `/students/:id` | soft delete |
| GET | `/students/:id/branches` | enrollments |
| POST | `/students/:id/branches` | enroll |
| PATCH | `/students/:id/branches/:branchId` | status / `enrolled_at` |
| DELETE | `/students/:id/branches/:branchId` | unenroll |
| GET | `/students/:id/guardians` | |
| POST | `/students/:id/guardians` | link existing **or** create inline |
| PATCH | `/students/:id/guardians/:guardianId` | relationship / primary |
| DELETE | `/students/:id/guardians/:guardianId` | unlink |

**No role gate anywhere on this router.** Both admin and staff work with
students; the difference is *which* students, which `applyScope` already
enforces in the repository. A `requireRole` here would be redundant at best and
misleading at worst.

## Scoping

Students have no branch column of their own — the branch dimension is on
`student_branches`. So scoping goes through an embed:

```ts
const ENROLLMENT_EMBED =
  'student_branches!student_branches_student_fkey!inner(branch_id, status)';
```

The constraint name is explicit because `student_branches` has two foreign keys
and PostgREST has to be told which to traverse. The embed is added **only when
needed** — `isBranchScoped(ctx) || Boolean(filters.branchId)` — so an admin's
unfiltered list stays a plain single-table query.

Because `!inner` + `.in()` returns one parent row per matching child, a student
enrolled at two of a staff member's branches would appear twice. Hence
`dedupeById`, and `stripEmbeds` to drop the embedded array before the student
reaches the API.

Consequences:

- Another organization's student → `null` → 404. The id space never confirms
  another school's records.
- A student enrolled only at branches a staff member isn't assigned to → also
  404, same code path.
- A student with **no** enrollments is invisible to staff entirely (the join is
  inner). Admins still see them. Creating a student without `branch_ids` is
  allowed, so this state is reachable.
- `?branch_id=` only ever narrows what the caller can already see. A staff
  member naming a branch they aren't assigned to gets an empty list, never a
  wider one.

The `count` returned by PostgREST is the pre-dedupe row count, so `total` can
overstate slightly for a multi-branch staff query.

## Write-side scoping

Reads go through `applyScope`; writes go through **`assertBranchAccess`** — its
mirror in `common/scope.ts`. Every path that names a branch calls both
`assertBranchesExist` (does it exist in my org → 404) and `assertBranchAccess`
(may I write to it → 403).

`updateStudent` and `deleteStudent` call `getStudent` first, because the
underlying repository update is org-scoped only. Without that read a staff
member could patch a student they can't see.

## Student CRUD

**Create** validates branches *before* inserting anything — a student who exists
but failed to enroll is a worse outcome than a rejected request. Phone is
normalized with `dialingCode(organization.default_country)` so two spellings of
the same number are one string in the database.

Enrollments are then inserted in a loop, **not** in a transaction. A failure
partway leaves the student created and partly enrolled. Acceptable because the
ids were already validated, so the realistic failures are infrastructural.

**Delete** is a soft delete (`deleted_at`). Student records are the ones you
regret hard-deleting, and Phase 6 hangs attendance and payments off their
enrollments. Every read filters `.is('deleted_at', null)`.

## Enrollment

`student_branches` carries a **surrogate `id`** rather than relying on the
`(student_id, branch_id)` pair. That id is what Phase 6 hangs off: "enrollment 5
missed session 12" is exact where "student 5 was absent" is ambiguous in a
multi-branch school, and a student attending two branches keeps separate
balances at each.

Branch-specific state (`status`, `enrolled_at`) lives on the enrollment, not the
student, because the student row is shared across the school's branches.

`listEnrollments` is itself scoped with `branchColumn: 'branch_id'`, so a staff
member sees this student's enrollments at *their own* branches only — even
though the student row is shared.

Duplicate enrollment is caught twice: `findEnrollment` in the service (clean
409) and the unique constraint in the repository's error translation. The
composite FK is what makes a cross-tenant enrollment impossible rather than
merely rejected; reaching that message means the service check was bypassed.

## Guardian links

`attachGuardianSchema` is a **union**: either `{ guardian_id }` to link an
existing guardian, or `{ guardian: {...} }` to create one inline. Exactly one,
so a request can't half-specify both. A sibling usually already has the parent
on file; a first child does not — and linking the existing row keeps one phone
number that can't drift out of sync between children.

`linkGuardian` handles both insert and update, in one transaction, because
promoting a new primary means demoting the old one first.
`student_guardians_one_primary` is a *partial unique index*, so there is no
ordering of two separate statements that avoids either a failure or a window
with two primaries. It's an `on conflict (student_id, guardian_id) do
update`, which is why `updateGuardianLink` can reuse it — merging the incoming
patch over `existing` before calling.

`listGuardiansForStudent` filters out soft-deleted guardians: the link row stays
for history, but the person is no longer a contact.

The inline-create path writes the guardian through
`guardianRepository.insertGuardian` directly rather than through the guardian
*service*, so `buildGuardianInsert` here duplicates the org-default and
phone-normalization logic from `guardian.service.createGuardian`. Worth
collapsing if a third caller appears.

## Gotchas

- `createStudentSchema` has no `organization_id` — if it ever gains one, that's
  the bug this schema is designed to prevent.
- `updateStudentSchema` omits `branch_ids`; enrollment changes go through the
  `/branches` sub-routes only.
- `attachGuardian` and `updateGuardianLink` both re-read the whole guardian list
  afterwards to return the linked row. Simple, and an extra round-trip.
- `listStudentsAtBranch` queries from `student_branches`, so it is org-scoped
  and branch-filtered but not `applyScope`d — the caller's access is established
  by `getBranch(ctx, branchId)` in the service first.
- `relationship` defaults to `'guardian'` and `is_primary` to `false` on attach.

## Related

- [modules-guardian.md](./modules-guardian.md) — the guardian record itself
- [modules-branch.md](./modules-branch.md) — `assertBranchesExist`, `GET /branches/:id/students`
- [tables.md](./tables.md)
