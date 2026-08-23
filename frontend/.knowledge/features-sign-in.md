# features/sign-in

**Purpose:** `/signin` — password sign-in against Supabase, plus the decision about where a successful sign-in goes. Routes on the session state machine rather than assuming the dashboard.

## Files
- `src/app/features/sign-in/sign-in.routes.ts` — lazy route (~23 kB chunk) + feature-scoped `SignInService`
- `src/app/features/sign-in/sign-in.page.ts` / `.html` — route shell; owns the redirect decision and the `?reason=revoked` notice
- `src/app/features/sign-in/components/signin-form/signin-form.component.ts` / `.html` — the whole left column; owns the form
- `src/app/features/sign-in/services/sign-in.service.ts` — side effects, provided by the route
- `src/app/core/auth/auth.service.ts` — `signIn()`, `signOut()`, shared `toFailure()` mapper

## Entry points
- `SIGN_IN_ROUTES` — lazy-loaded from `app.routes.ts` behind `guestGuard`
- `SigninFormComponent` — in: `notice`; out: `signedIn`, `needsVerification` (carrying the address)
- `SignInPage.onSignedIn()` — calls `SessionStore.refreshMe()` and routes on the settled state
- `AuthService.signIn({ email, password })` — `Observable<Session>`

## Dependencies
- Internal: `core/auth/session.store.ts`, `core/guards/destinations.ts`, `shared/layout/auth-page-layout`, `shared/components/form/*`
- External: `supabase.auth.signInWithPassword()`

## How it connects
- `ready` → `returnUrl`, else `/`; any other state → `destinationFor()` (`/verify-email`, `/onboarding`, `/unavailable`)
- `email_not_confirmed` → form emits `needsVerification` → page navigates to `/verify-email` with the address in navigation state
- `authGuard` and `appGuard` are what append `returnUrl`; `guestGuard` lets `revoked` through so the notice renders

## Gotchas
- **`returnUrl` is an open-redirect surface.** Accepted only when root-relative and neither `//…` nor `/\…` — a leading slash alone is not a sufficient test, since both are protocol-relative URLs. Anything else falls back to `/`.
- `returnUrl` is honoured **only** for `ready`; for anyone else the deep link sits behind the step they still owe.
- `onSignedIn()` uses `refreshMe()`, not `state()` — the auth event lands asynchronously after `signInWithPassword` resolves. Costs one extra `/me` for a deterministic redirect.
- `signIn` deliberately does **not** destructure the Supabase response — destructuring loses the discriminated union's narrowing and degrades the return to `Session | null`.
- **No `minLength` on password.** A length rule here leaks the policy and rejects valid legacy passwords locally.
- `invalid_credentials` is vague on purpose ("Incorrect email or password.") — naming which half was wrong makes the form an account-existence oracle.
- `email_not_confirmed` never renders as a message; it becomes a navigation instead.
- An unconfirmed address arrives through a **failed password grant**, so there is no session and no `state()` to read — the second independent reason `/verify-email` cannot sit behind a session guard.
- `revoked` is wired but not currently reachable: the backend 401s an inactive profile before `GET /me` can report it.
- Nothing stores the session — `persistSession: true` in `provideSupabase()` handles survival across reloads.
- Cut from the template: Google/X buttons (no provider configured), "Keep me logged in" (`persistSession` is unconditional, so the checkbox promised a choice the client cannot offer), "Back to dashboard".
- Fixed in the move: one-way `[value]` with no `ngModel` (the form submitted two empty strings), `app-button` swallowing `(ngSubmit)`, Enter not submitting, labels with no `for`.

## Related
- [features-sign-up.md](./features-sign-up.md) — the pattern this copies
- [features-onboarding.md](./features-onboarding.md) — `SessionStore`, guards, the state this redirect consults
- [features-password.md](./features-password.md) — `/forgot-password`, which this form links to
