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

## Related

- [modules-profile.md](./modules-profile.md)
