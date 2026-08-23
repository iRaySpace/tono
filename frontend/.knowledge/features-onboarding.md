# features/onboarding

**Purpose:** Everything between "account created" and "inside the app": confirm the address, land back, create the school, become its admin. Also the home of the `core/` plumbing — session state machine, HTTP interceptor, guards — that every later screen reuses.

## Files
- `src/app/core/auth/session.store.ts` — the state machine as signals; `stateFromMeFailure()` exported for its spec
- `src/app/core/auth/session.store.spec.ts` — every failure shape of `GET /me`
- `src/app/core/http/api.interceptor.ts` — `apiUrl` prefix + bearer token + typed `ApiError`
- `src/app/core/http/api.types.ts` — `DataEnvelope<T>`, `ListEnvelope<T>`, `ApiError`, `ApiIssue`
- `src/app/core/http/unwrap.ts` — `unwrapData()` / `unwrapList()` rxjs operators
- `src/app/core/guards/destinations.ts` — state → `UrlTree`; the single routing table
- `src/app/core/guards/auth.guard.ts` / `app.guard.ts` / `onboarding.guard.ts` / `guest.guard.ts`
- `src/app/core/guards/guards.spec.ts` — all four guards × every state
- `src/app/core/me/me.service.ts` / `me.types.ts` — `GET /me`, `Me { profile, organization | null }`
- `src/app/features/onboarding/onboarding.routes.ts` — two route arrays, two top-level paths
- `src/app/features/onboarding/verify-email/verify-email.page.ts` / `.html` — holding screen + resend
- `src/app/features/onboarding/create-organization/create-organization.page.ts` / `.html` — route shell
- `src/app/features/onboarding/create-organization/components/organization-form/organization-form.component.ts` — the form and the whole error table
- `src/app/features/onboarding/services/onboarding.service.ts` — `POST /organizations`, then `refreshMe()`
- `src/app/features/unavailable/unavailable.page.ts` / `.html` — "we can't reach the server" + retry

## Entry points
- `SessionStore` — root-provided: `session()`, `me()`, `state()`, `organization()`, `isSuspended()`, `settled()`, `refreshMe()`
- `destinationFor(router, state)` — the one answer to "where does this person belong"
- `stateFromMeFailure(error)` — the whole routing decision for a failed `/me`
- `OnboardingService.createOrganization()` — POSTs, refreshes, then emits

## Dependencies
- Internal: `core/supabase/supabase.client.ts`, `core/auth/auth.service.ts`, `shared/layout/auth-page-layout`, `shared/components/form/*`
- External: `supabase.auth.onAuthStateChange`, `POST /api/v1/organizations`, `GET /me`

## How it connects
State machine — every route decision is a function of this one derived value:

| Session | Email confirmed | `GET /me` | State | Destination |
| --- | --- | --- | --- | --- |
| none | — | — | `anonymous` | `/signin` |
| yes | no | — | `unverified` | `/verify-email` |
| yes | yes | 401 | `unprovisioned` | `/onboarding` |
| yes | yes | no answer / 5xx / other | `unreachable` | `/unavailable` |
| yes | yes | 200 | `ready` | the dashboard |
| yes | yes | 200 + `status = inactive` | `revoked` | `/signin?reason=revoked` |

Routes and guards:

| Path | Guard | Screen |
| --- | --- | --- |
| `/verify-email` | none | holding screen + resend |
| `/onboarding` | `authGuard` + `onboardingGuard` | create the school |
| `/unavailable` | none | wait out an unreachable backend |
| `AppLayoutComponent` | `authGuard` + `appGuard` | everything inside the app |
| `/signin`, `/signup` | `guestGuard` | forwards anyone mid-flow |

## Gotchas
- **`settled()` must read the signal, not the stream.** `toObservable` is backed by an `effect` and republishes on the next change-detection pass. Provisioning finishes inside one microtask chain, so the first version handed `appGuard` the pre-`refreshMe()` value: a 201 in the network tab, `ready` in the store, and the form still on screen. It now reads `_state()` synchronously inside a `defer`, falling back to the stream only while `loading`. Rule: **anything that routes off session state reads the signal; `state$` exists only to wait out `loading`.**
- **Only a 401 means `unprovisioned`.** The first version read every `/me` failure that way, so a down backend told every signed-in person they had no school and parked them on a form that could not be submitted. 0, 5xx, 403, 404 and anything unparseable are all `unreachable`.
- The backend returns 401 for both "no profile yet" and "account inactive". `stateFromMeFailure` does not branch on the message string — rewording an error must not change routing. Distinct codes (`NOT_PROVISIONED`, `ACCOUNT_INACTIVE`) would fix it; the `switch` already has both cases as dead branches.
- `SessionStore` **never calls `getSession()` at startup** — supabase-js processes the URL fragment during its own init and then emits `INITIAL_SESSION`. A store that listens sees the post-confirmation session; one that asks might race it.
- Re-resolve is keyed on `${user.id}:${email_confirmed_at}`, not the session object — token refresh fires hourly with the same person. Confirmation is in the key because that transition must force a re-resolve.
- In-flight resolves are deduped by reusing a pending promise, but `refreshMe()` sets `force` and deliberately does **not** join one — after creating a school it must not be handed the answer to a `/me` already on the wire.
- `state()` starts at `loading`; guards wait on `settled()`, or a hard refresh on a deep link bounces a signed-in person to `/signin`.
- The interceptor does **not** unwrap success envelopes — that would make `HttpClient.get<T>()` lie about its type. Unwrapping is an operator services apply themselves.
- The interceptor does **not** auto-redirect on 401 — `/me` returning 401 is load-bearing signal, and redirecting would make `unprovisioned` unreachable.
- The bearer token is never cached; `getSession()` refreshes an expired one itself.
- `/verify-email` has **no guard** — the plan was wrong. Someone arriving from sign-up has no session, so `authGuard` would bounce them to `/signin` and strand the flow. The page redirects itself off `state()`.
- `/unavailable` is unguarded for a structural reason: `destinationFor()` sends `unreachable` here, so a guard would be told "here" — a loop. It polls nothing; the button is the retry, and `stillDown` exists because a repeat failure changes no signal.
- The sign-out button on `/unavailable` is not decoration — `guestGuard` forwards `unreachable` off `/signin` back here, so without it there is no way out.
- The two 409s from `POST /organizations` share status **and** code. They are told apart by re-asking `GET /me`: only "you already have a school" comes back `ready`. A third answer, `unreachable`, renders a retryable banner rather than blaming the `name` field.
- 409-is-success matters more than it looks — it is what a double-submit and a stale tab both produce.
- `authGuard` lists what it **admits** (`unverified`, `unprovisioned`, `ready`). Written as a negative list it silently admitted `unreachable` the moment that state existed; the suite caught it, not review.
- Component hosts are `display: inline`: the column classes belong on `<app-organization-form class="flex flex-col justify-center flex-1 w-full">`, not inside the template. Put them inside and the form renders top-aligned with no error anywhere.
- `/onboarding` has **one required field** on purpose — everything else is editable later via `PATCH /organization`. `timezone` / `currency` / `locale` / `default_country` default server-side to `Asia/Manila` / `PHP` / `en-PH` / `Philippines`; if `default_country` ever ships it must be a select, since free text breaks phone normalization.
- No `slug`, no `organization_id` in the body — a tenant id in a request body is the classic multi-tenant leak.
- The resend cooldown starts on **failure** too: the likeliest failure is Supabase's own rate limit.
- Open: `revoked`, both 409 branches, the 400 mapping and the suspension banner are verified by construction only. The suspension banner is advisory — no middleware enforces it.
- Open: the backend's `CORS_ORIGINS` defaults to `*`; the moment it is set explicitly, this origin must be in it or every call fails as `NETWORK_ERROR` with no server-side trace.

## Related
- [features-sign-up.md](./features-sign-up.md) — the screen before this one
- [features-sign-in.md](./features-sign-in.md) — the other way in
- [features-password.md](./features-password.md) — the invited-staff path that never touches this flow
- `../../backend/.knowledge/modules-organization.md`, `../../backend/.knowledge/modules-profile.md`
