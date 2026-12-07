# deferred

Requirements that were raised, understood, and deliberately not built yet.
Each entry says what was asked, why it isn't in the code, and what building it
would touch — so picking one up later doesn't start from a blank page.

## Lock `Profile.email` once the address is verified

**Asked (2026-08-23).** An admin can currently change any staff member's
`email` through `PATCH /api/v1/profiles/:id`. That should stop being allowed
once the account has verified its address.

**Why it's deferred.** The rule needs verification state, and that lives in
`auth.users.email_confirmed_at` — not in `profiles`, and not in `AuthContext`.
Reading it means a Supabase Admin API call (`auth.admin.getUserById`) on the
update path, which brings its own decision: a lookup failure must not read as
"not confirmed", so it has to fail closed with a 502 rather than silently
allowing the change. Not worth wiring on the way past.

**Where it lands when picked up.**

- `profile.repository.ts` — an `isAuthEmailConfirmed(userId)` Admin API call.
- `profile.service.ts` → `updateProfile` — reject `input.email` when the
  address is confirmed *and* actually changing (an unchanged email is a no-op,
  not a violation). 409 fits: the shape is fine, the state forbids it.
- `profile.docs.ts` — the `PATCH /profiles/{id}` description still says the
  contact email is freely editable.
- `modules-profile.md` — the "`Profile.email` is a *contact* address … ours to
  change" gotcha becomes conditional.

**Note.** `PATCH /api/v1/me` is unaffected: `updateMeSchema` has no `email`
field at all, so self-service was never a path to changing it.

## Tables for attendance and money

**Asked (2026-11-08).** An API for attendance and payments, with no database yet:
in-memory data.

**Why it's deferred.** The API was wanted before the schema.
`attendance.repository.ts`, `payment.repository.ts` and `fee.repository.ts` keep
their records in `Map`s in the process, so every restart empties them, including
each `tsx watch` reload in development. For that reason `routes.ts` does not mount
these routes in production: there they are a plain 404.

**Where it lands when picked up.**

- The three repositories get queries. Their signatures are already those of a
  table-backed repository, so services, routes, schemas and docs stay as they are.
- `common/scope.ts` → `branchScope` goes; those queries use `applyScope`.
- `routes.ts` — remove the `isProduction` guard.
- One mark per enrollment per day, unique unarchived price-item names (a partial
  unique index) and the void-once check (`update … where voided_at is null`)
  become database guarantees. Sums move to `numeric`.
- `frontend` — delete `features/attendance/dev/`, `features/payment/dev/`, the
  `fake*` flags and their lines in `app.config.ts`, then re-read the `.spec`
  contracts against this source.

**Still open for then.**

- Unenrolling a student who has payments or charges. Nothing stops it today; the
  foreign key should restrict it, as a 409, with `status = 'inactive'` as the way
  to stop attending.
- `POST` payments and charges are not safe to retry. An `Idempotency-Key` would
  close that; the docs say so meanwhile.
- `numeric(12,2)` would truncate a three-decimal currency such as BHD.

## Related

- [modules-profile.md](./modules-profile.md)
