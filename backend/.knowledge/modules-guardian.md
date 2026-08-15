# modules/guardian

The person who pays and gets called. Many-to-many with students, because
siblings sharing a parent is the normal case in a music school.

The interesting problem here is visibility: a guardian has **no branch of its
own**. It is reachable by a staff member only through a student enrolled at one
of their branches — a two-hop relationship the other modules don't have.

## Files

| File | Holds |
| --- | --- |
| `guardian.controller.ts` | `guardianRouter`, mounted at `/api/v1/guardians` |
| `guardian.service.ts` | CRUD plus the merged-row contactable check |
| `guardian.repository.ts` | Scoped reads via `guardian_branch_access` |
| `guardian.schema.ts` | Zod contracts; `createGuardianSchema` is reused by the student module |
| `guardian.types.ts` | `Guardian`, `LinkedStudent`, `GuardianDetail` |

## Routes

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/guardians` | paginated; `q` over name, email, phone |
| POST | `/guardians` | |
| GET | `/guardians/:id` | returns `GuardianDetail` — includes linked students |
| PATCH | `/guardians/:id` | |
| DELETE | `/guardians/:id` | soft delete |

No role gate, same reasoning as students: admin and staff both work with
guardians, and the repository decides which ones.

Linking a guardian to a student is **not** here — that lives on the student's
routes (`POST /students/:id/guardians`). See
[modules-student.md](./modules-student.md).

## Visibility

`applyScope` is not used in this module. Guardians have no branch column, and
the two-hop path is resolved by the `guardian_branch_access` view instead:

```ts
async function visibleGuardianIds(ctx) // guardian_branch_access
                                       // → guardian_id where branch_id in ctx.branchIds
```

`listGuardians` and `findGuardianById` both:

1. Always filter `organization_id` and `deleted_at is null`.
2. If `isBranchScoped(ctx)`, resolve the visible id set and add `.in('id', …)`.
3. Empty set → empty result / `null` → 404.

Resolving ids first, then filtering, avoids nesting two embeds three levels
deep. The cost is one extra round-trip for staff and an `in` list whose size
tracks the branch's guardian count. Fine at music-school scale; the fix when it
isn't is to move the whole query onto the direct connection (`db/pool.ts`).

Admins skip all of this — `branchIds === null` means unrestricted within the
organization.

## The contactable rule

A guardian needs at least a phone number **or** an email. Both are individually
nullable; both null is not allowed. This is expressed twice on purpose:

- Zod `.refine()` on `createGuardianSchema` → a clean field-level 400.
- The `guardians_contactable` check constraint → guarantees no path around it.

PATCH can't reuse the refine: a request that only sets `line_1` doesn't carry the
contact fields, so `updateGuardian` re-reads the row and validates the **merged**
result before writing. The constraint would reject it anyway; checking in the
service turns a constraint violation into a field-level 400.

`updateGuardianSchema` is built from the same field shape rather than from
`createGuardianSchema`, because `.refine()` returns a `ZodEffects` and that has
no `.partial()`.

## Address

Unlike a branch, every address field is optional — a guardian's address is nice
to have, not required. `country` falls back to `organization.default_country`,
and `phone_no` is normalized through `dialingCode(organization.default_country)`
the same way it is everywhere else.

## Soft delete

`DELETE` sets `deleted_at`. The `student_guardians` link rows stay, so a
student's history still resolves — but `listGuardiansForStudent` in the student
repository filters soft-deleted guardians out, so they stop appearing as a
contact. Same in reverse: `listStudentsForGuardian` here drops soft-deleted
students.

## Shared with the student module

- `createGuardianSchema` is imported by `student.schema.ts` as one arm of the
  attach-guardian union, so an inline-created guardian validates identically to
  one created through `POST /guardians`.
- `guardian.repository.insertGuardian` and `findGuardianById` are imported
  directly by `student.service.ts` for the attach path — bypassing this
  module's service, which is why the org-default and phone-normalization logic
  is duplicated in `student.service.buildGuardianInsert`.

## Gotchas

- `listStudentsForGuardian` is **org-scoped only**. A branch-scoped staff member
  who can see a guardian at all will see every student linked to that guardian,
  including ones at branches they aren't assigned to (name and relationship
  only — no contact details or enrollment). Whether that's intended narrowing or
  a leak is worth deciding explicitly.
- There is no uniqueness on a guardian's phone or email, so the same person
  entered twice is two rows. The union in the student module exists to make
  linking the easier path.
- `dedupeById` on `listGuardians` is vestigial — the query no longer joins, so
  duplicates can't arise. Harmless.

## Related

- [modules-student.md](./modules-student.md) — the link table and its primary rule
- [modules-branch.md](./modules-branch.md) — `dialingCode`
- [tables.md](./tables.md)
