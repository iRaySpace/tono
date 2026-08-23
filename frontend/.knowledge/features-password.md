# features/password

**Purpose:** Where an account gets a credential. `/set-password` (invited staff and recovery) and `/forgot-password`, plus the `needs_password` member on `SessionState` that routes people there. Exists because `inviteUserByEmail` writes an `auth.users` row with **no password**.

## Files
- `src/app/features/password/password.routes.ts` — two lazy routes
- `src/app/features/password/set-password/set-password.page.ts` / `.html` — the form, "Signed in as …", sign-out, success view
- `src/app/features/password/set-password/set-password.page.spec.ts`
- `src/app/features/password/forgot-password/forgot-password.page.ts` / `.html` — one email field, one confirmation
- `src/app/features/password/forgot-password/forgot-password.page.spec.ts`
- `src/app/core/auth/session.store.ts` — `needs_password`, `withPasswordState()`, `passwordSetOf()`, `needsPasswordOf()`
- `src/app/core/auth/auth.service.ts` — `updatePassword()`, `requestPasswordReset()`, the flag stamp in `signIn`
- `src/app/core/guards/destinations.ts` — the `needs_password` → `/set-password` row
- `src/app/core/guards/auth.guard.ts` — the only guard that changed (admit-list)

## Entry points
- `PASSWORD_ROUTES` — `/set-password` behind `authGuard`, `/forgot-password` open
- `withPasswordState(state, user)` — pure; overrides only `ready` and `unprovisioned`
- `needsPasswordOf(user)` — pure; leads on `user.invited_at`, then `user_metadata.password_set`
- `AuthService.updatePassword()` — `supabase.auth.updateUser`, then the flag write
- `AuthService.requestPasswordReset()` — `resetPasswordForEmail` with `?flow=recovery` in its own `redirectTo`

## Dependencies
- Internal: `core/auth/session.store.ts`, `core/guards/destinations.ts`, `shared/layout/auth-page-layout`, `shared/components/form/*`
- External: `supabase.auth.updateUser`, `resetPasswordForEmail`, `admin.inviteUserByEmail` (backend side)

## How it connects
- The gate is a **session state**, not a guard: `SessionState` gained `needs_password`, `destinationFor` gained one `case`, and `appGuard`/`guestGuard` forwarded correctly with no edit at all
- `/set-password` success → `refreshMe()` → success view → Continue navigates via `destinationFor(router, state())`
- `/forgot-password` is linked from the sign-in form and from the expired-link copy on `/set-password`
- There is **no `/accept-invite` route** — the invite link lands on the project's Site URL and the state does the forwarding

## Gotchas
- **Precedence:** `withPasswordState` overrides only `ready` and `unprovisioned`. `unverified` wins (owning the address comes first), `revoked` wins (offering a password screen promises what the backend will not honour), `unreachable` wins (we learned nothing; guessing is the documented mistake).
- **The question is "were you invited", not "do you have a password".** Supabase exposes no has-password field. The first version inferred it from the *absence* of `user_metadata.password_set`, which asked every pre-flag account **and asked accounts that had just signed in with the correct password** — `signIn` stamps the flag fire-and-forget, so `SIGNED_IN` fired before the write landed. `invited_at` is the positive signal; `password_set` only stops re-asking someone already through the screen.
- `user_metadata` is client-writable, so neither half is a security boundary — it decides which *screen* someone sees. Every authorization decision is still the backend's, on `role` and `branch_ids`.
- **`updateUser` fires an event that changes nothing.** `SessionStore.apply` short-circuits when `identityOf()` (`${user.id}:${email_confirmed_at}`) is unchanged, so without `refreshMe()` (which passes `force: true`) the person is bounced straight back to the form they just finished.
- The success path renders a view instead of navigating — the state flips underneath it, and an effect-driven redirect would race its own success message.
- Continue navigates via `destinationFor`, not `/` — an account with no organization is `unprovisioned` and belongs on `/onboarding`.
- **The flow comes from a query param, never the fragment.** `detectSessionInUrl: true` consumes and strips the fragment while the Supabase client is being *constructed*. Reading `type=invite` off `location.hash` works when the dev server is slow and fails when it is not. Recovery carries `?flow=recovery`; the invite (which cannot carry a param) is the parameterless default, and an unrecognised value reads as an invite.
- `weak_password` renders **verbatim** — Supabase's policy lives in the dashboard and can be stricter than the client's `minLength(8)` (which is just the sign-up rule reused). Rewording it would state a rule the server does not enforce.
- A 401 gets its own copy — "This link has expired. Request a new one." — plus a link to `/forgot-password`, since invite and recovery links are single-use and an invite that sat in an inbox for a week is the normal way there.
- **`/forgot-password` must answer identically for every address**, known or unknown, or it becomes an account-existence oracle. There is a test comparing the rendered text for two addresses. The cooldown runs for 60 s **after a failure too** — the likeliest failure is the rate limit.
- `/set-password` shows "Signed in as … / Not you? Log out" on **both** arrivals: an invite link signs you in as whoever the admin typed. Sign-out navigates to `/signin` on success *and* failure. The strip disappears once the password is set.
- No shared `password-form` component (departure from `SPEC.md`) — one screen takes an email, the other takes two passwords; nothing to share.
- Open: **nothing here has run against a live backend or a real invite email** — both checkpoints in `tasks/todo.md` are unticked, including every claim about what the invite link does.
- Open: testing an invite locally means repointing the Supabase Site URL and putting it back; nothing in the app detects it was left wrong.
- Open: Supabase's own password policy is unread — if the dashboard requires more than 8 characters, client and server disagree until someone checks (degrades to a second attempt, not a dead end).
- Open: `/set-password` is undiscoverable for someone who already has a password; a change-password entry point belongs on `/account-settings` and is unbuilt.
- Open: an invited person whose flag write fails is asked again next visit; `signIn` repairs it after one sign-in, nothing else does.

## Related
- [features-staff.md](./features-staff.md) — the invite that opened this hole
- [features-sign-in.md](./features-sign-in.md), [features-onboarding.md](./features-onboarding.md) — the session-state and redirect patterns this reuses
- `SPEC.md` — §2 records the Site URL decision, §11 the backend escape hatch
