# features/onboarding — plan

What happens between "account created" and "inside the app". Nothing in here
exists yet; this is the design, written before the code so the decisions are
arguable while they're still cheap.

Sign-up ends at "check your inbox" ([features-sign-up.md](./features-sign-up.md)).
The backend's self-serve provisioning route
(`../../backend/.knowledge/modules-organization.md`) is live and waiting. The
missing middle is: confirm the address, land back in the app, create the school,
become its admin, enter the dashboard.

## The state machine

Every route decision in the app answers the same three questions, in order.
Writing them once as a single derived state is the whole design — guards, the
post-verification redirect, and the "resume an abandoned signup" case all fall
out of it instead of each inventing their own checks.

| Session | Email confirmed | `GET /me` | State | Where the user belongs |
| --- | --- | --- | --- | --- |
| none | — | — | `anonymous` | `/signin` |
| yes | no | — | `unverified` | `/verify-email` |
| yes | yes | 401 | `unprovisioned` | `/onboarding` |
| yes | yes | 200 | `ready` | the dashboard |
| yes | yes | 200, `profile.status = inactive` | `revoked` | `/signin` with a message |

`unprovisioned` is a **normal state**, not an error. A person who closes the tab
after confirming their email comes back to exactly this row and finishes. The
backend is built the same way on purpose: a confirmed user with no profile 401s
everywhere except `POST /organizations`.

### Reading "unprovisioned" off a 401

The backend returns `UNAUTHORIZED` / 401 for *both* "no profile yet" and "bad
token" — same code, different message. The frontend must not branch on that
message string.

The reliable read is contextual: **a 401 from `/me` while a live Supabase
session exists and the token was just attached** means the session is fine and
the profile is missing → `unprovisioned`. A 401 with no session means
`anonymous`. That works today with no backend change.

It is fragile in one direction only — an inactive profile also 401s from
`requireAuth`, and would be misread as `unprovisioned`, sending a deactivated
staff member to the org-creation screen where they'd get a 409. Ugly, not
dangerous.

**Ask the backend for distinct codes** (`NOT_PROVISIONED`, `ACCOUNT_INACTIVE`
alongside plain `UNAUTHORIZED`) and this stops being a heuristic. Build against
the heuristic; switch the moment the codes land. One `switch` in
`session.store.ts`, nowhere else.

## What has to exist in `core/` first

Onboarding is the first screen that talks to *our* API, so it pays for the
plumbing every later feature reuses. Build this before the screens.

```
src/app/core/
  auth/auth.service.ts        + signIn, signOut, session(), currentUser(), onAuthStateChange
  auth/session.store.ts       the state machine above, as signals
  http/api.interceptor.ts     Bearer token + apiUrl prefix + envelope/error unwrap
  http/api.types.ts           DataEnvelope<T>, ListEnvelope<T>, ApiError
  guards/auth.guard.ts        requires a session
  guards/onboarding.guard.ts  requires `unprovisioned` — bounces `ready` to the dashboard
  guards/app.guard.ts         requires `ready`   — bounces `unprovisioned` to /onboarding
  me/me.service.ts            GET /me
  me/me.types.ts              Me { profile, organization | null }
```

### `provideHttpClient` + the interceptor

`app.config.ts` gains `provideHttpClient(withInterceptors([apiInterceptor]))`.
The interceptor does three things, and nothing else:

1. Prefixes relative URLs with `environment.apiUrl` (already sitting unused in
   the environment files).
2. Attaches `Authorization: Bearer <access_token>` from
   `supabase.auth.getSession()`. Async, so the interceptor is
   `from(getSession()).pipe(switchMap(...))`. `getSession()` refreshes an
   expired token itself — do not cache the string, or the app starts sending
   dead tokens an hour into a session.
3. Maps a failed response's `{ error: { code, message, details, requestId } }`
   into a typed `ApiError` so components print `message` and branch on `code`.
   The backend guarantees that envelope on every error; unwrapping it in one
   place is the point of it existing.

A 401 does **not** auto-redirect from inside the interceptor. `/me` returning
401 is load-bearing signal for the state machine, and an interceptor that
redirects on it would make `unprovisioned` unreachable.

### `SessionStore`

Root-provided, signal-based, the single source of truth:

```ts
session()        // Supabase Session | null
me()             // Me | null
state()          // 'loading' | 'anonymous' | 'unverified' | 'unprovisioned' | 'ready' | 'revoked'
refreshMe()      // re-runs GET /me; called after org creation and after sign-in
```

Subscribes to `supabase.auth.onAuthStateChange` so a sign-out in another tab
propagates. `state()` starts at `loading`; guards must wait for it to settle
rather than treating `loading` as `anonymous` — otherwise a hard refresh on a
deep link bounces to `/signin` before Supabase has restored the session from
storage. Guards return an Observable/Promise that waits on the first
non-`loading` value.

`refreshMe()` after provisioning is not optional: the backend calls
`invalidateProfile(userId)` on its side, but the frontend's copy of `me()` is
still `null` until it re-asks.

## The screens

```
src/app/features/onboarding/
  onboarding.routes.ts                 lazy; provides OnboardingService
  verify-email/
    verify-email.page.ts / .html       the "confirm your address" holding screen
  create-organization/
    create-organization.page.ts/.html  route shell
    components/organization-form/      the form
  services/onboarding.service.ts       POST /organizations, then refreshMe()
  onboarding.types.ts                  CreateOrganizationInput, Organization
```

Routes, both lazy, both outside `AppLayoutComponent` (no sidebar for someone
with no school):

| Path | Guard | Screen |
| --- | --- | --- |
| `/verify-email` | `authGuard` | holding screen + resend |
| `/onboarding` | `authGuard` + `onboardingGuard` | create the school |

### `/verify-email`

Reached two ways: right after sign-up (redirect from the sign-up page's
`signedUp` handler, carrying the email), and by anyone whose state resolves to
`unverified`.

- Shows the address, a "resend" button
  (`supabase.auth.resend({ type: 'signup', email })`) with a client-side cooldown
  — Supabase rate-limits resends and a 429 here reads as a broken button.
- Polls nothing. `onAuthStateChange` fires when the confirmation link lands and
  `detectSessionInUrl` turns the fragment into a session; the store's `state()`
  flips to `unprovisioned` and the guard moves the user on.
- Handles the second-device case: link opened in a different browser than the
  one that signed up. That browser has a session but no memory of the flow —
  which is fine, the state machine doesn't depend on flow memory.

**Change in sign-up:** `emailRedirectTo` moves from `${origin}/signin` to
`${origin}/onboarding`. The confirmation link should land where the work is; if
the session didn't materialize, `authGuard` sends them to `/signin` anyway, and
if they somehow already have a school, `onboardingGuard` forwards to the
dashboard. Both bounces are free — the redirect target only has to be right in
the common case.

### `/onboarding` — create the school

One required field. Resist adding more: every extra field on this screen is a
person who doesn't finish, and every one of them is editable later under
`PATCH /organization`.

| Control | Validators | Maps to |
| --- | --- | --- |
| `name` | required, max 120 | `name` — the school |
| `first_name` | optional, max 80 | prefills the admin profile |
| `last_name` | optional, max 80 | prefills the admin profile |

`timezone` / `currency` / `locale` / `default_country` are **not on the form**.
The backend defaults them to `Asia/Manila` / `PHP` / `en-PH` / `Philippines`,
and the whole customer base is PH today. Put them behind a "Regional settings"
disclosure only when the first non-PH school shows up — and note that
`default_country` is a free-text country *name* matched against a dialing-code
map, so a free-text input there would quietly break phone normalization. If it
ever ships, it ships as a select over the known list.

No `slug` field and no `organization_id` field — both are server-side, and a
tenant id in a request body is the classic multi-tenant leak.

Reuses `shared/components/form/label` and `input-field` as-is; they already
implement `ControlValueAccessor`. The layout is `auth-page-layout` — same
pre-app furniture as sign-up, so the flow looks continuous.

### Error states this screen must actually render

Not a generic "something went wrong". Each of these is reachable and each wants
a different next action:

| Status / code | Cause | What the screen does |
| --- | --- | --- |
| 403 | email not confirmed | swap in "confirm your address first" + link to `/verify-email` |
| 403 | account has no email | dead end; support message |
| 409 `CONFLICT` | already belongs to an organization | not an error — `refreshMe()` and navigate to the dashboard |
| 409 | slug exhausted after 5 attempts | "that name is taken, try a variation" — tied to `name`, not a page banner |
| 429 `RATE_LIMITED` | `signupRateLimit` | "too many attempts, try again in a few minutes"; keep the form filled |
| 400 `VALIDATION_ERROR` | shouldn't happen | map `details` back onto controls; the client validators are the real guard |
| 5xx | — | retry affordance, form state preserved |

The 409-is-success case matters more than it looks: it's what a double-submit
and a stale tab both produce, and treating it as an error strands someone whose
school already exists.

On success: `created` returns the `Organization`; the service calls
`refreshMe()` and only then navigates. Navigating first races the guard — the
dashboard's `appGuard` would see `me() === null` and bounce back to
`/onboarding`.

## Guarding the rest of the app

`app.routes.ts` today is entirely open — the dashboard renders for anyone.
Onboarding is meaningless without closing that, because "the app" is where a
provisioned user goes and there's currently nothing keeping an unprovisioned one
out.

Minimum viable pass, deliberately not a rewrite of `app.routes.ts`:

- `AppLayoutComponent`'s route gets `canActivate: [authGuard, appGuard]`. One
  line, covers every child.
- `/signin` and `/signup` get a `guestGuard` that forwards an already-`ready`
  user to the dashboard.
- The TailAdmin demo pages keep their titles and their eagerness. Converting
  them is a separate pass and shouldn't block this one.

## Sequencing

Each step is independently shippable and each leaves the app working.

1. **Core plumbing** — `provideHttpClient`, `apiInterceptor`, `me.service`,
   `SessionStore`, `AuthService.signIn/signOut`. Verifiable with one console
   call; no UI yet.
2. **Guards** — `authGuard`, `appGuard`, `onboardingGuard`, `guestGuard`, wired
   into `app.routes.ts`. The app becomes closed.
3. **`/verify-email`** + repointing `emailRedirectTo`. Sign-up's `signedUp`
   handler stops being a `console.info`.
4. **`/onboarding`** — the form, `POST /organizations`, the error table above,
   `refreshMe()`, redirect to the dashboard.
5. **Sign-in conversion** — `pages/auth-pages/sign-in` is still the old
   template pattern with a dead submit handler. It has to do a real
   `signInWithPassword` before any of this is usable end to end. Arguably step
   0; it's listed here because onboarding can be built and tested against a
   session created in the sign-up flow.
6. **Suspension banner** — `me().organization.status === 'suspended'` renders a
   banner in `AppLayoutComponent`. Advisory only; no middleware enforces it, so
   the frontend is the entire feature.

Steps 1–2 are the ones with real design risk. 3–6 are mostly forms.

## Open questions

- **Does an unprovisioned user get a way out?** Right now the only escape from
  `/onboarding` is creating a school or signing out. Someone invited as staff
  who signs up by mistake lands here permanently. A "sign out" link in the
  corner is the cheap answer; it should be there from day one.
- **Invited staff never touch this flow.** They arrive through Supabase's invite
  email with a profile already provisioned, so they resolve straight to `ready`.
  That path needs a set-your-password screen, which is *not* onboarding —
  different feature folder, same `SessionStore`.
- **CORS.** The backend allows an origin list from env; `localhost:4200` has to
  be in it before step 1 shows anything but a network error.

## Related

- [features-sign-up.md](./features-sign-up.md) — the screen before this one
- `../../backend/.knowledge/modules-organization.md` — `POST /organizations`, slug derivation, the 409s
- `../../backend/.knowledge/modules-profile.md` — `GET /me`, the admin profile this creates, cache invalidation
