# features/onboarding

What happens between "account created" and "inside the app": confirm the
address, land back in the app, create the school, become its admin, enter the
dashboard.

This was written as a plan before the code and has been rewritten as built.
Two things in the plan turned out to be wrong, and both are called out where
they bite — the guard on `/verify-email` and the way the two 409s are told
apart. Two more were wrong in the *code* and only showed up against a live
backend:

- `settled()` read the state through `toObservable`, a change detection pass
  behind the signal. See "`settled()` reads the signal, not the stream" — the
  bug that made a successful 201 land back on the form.
- Every failed `GET /me` resolved to `unprovisioned`, so a **down backend sent
  everyone to `/onboarding`**. See "What a *failed* `/me` means", which used to
  argue for that behaviour and now explains why the argument was wrong.

Sign-up ends at "check your inbox" ([features-sign-up.md](./features-sign-up.md)),
sign-in is live ([features-sign-in.md](./features-sign-in.md)), and the
backend's self-serve provisioning route
(`../../backend/.knowledge/modules-organization.md`) was already waiting. This
feature is the middle, plus the `core/` plumbing every later screen reuses.

## The state machine

Every route decision in the app is a function of one derived value. Writing it
once is the whole design — guards, the post-verification redirect, and the
"resume an abandoned signup" case all fall out of it instead of each inventing
their own checks.

| Session | Email confirmed | `GET /me` | State | Where the user belongs |
| --- | --- | --- | --- | --- |
| none | — | — | `anonymous` | `/signin` |
| yes | no | — | `unverified` | `/verify-email` |
| yes | yes | 401 | `unprovisioned` | `/onboarding` |
| yes | yes | no answer / 5xx / anything else | `unreachable` | `/unavailable` |
| yes | yes | 200 | `ready` | the dashboard |
| yes | yes | 200, `profile.status = inactive` | `revoked` | `/signin?reason=revoked` |

`unprovisioned` is a **normal state**, not an error. A person who closes the tab
after confirming their email comes back to exactly this row and finishes. The
backend is built the same way on purpose: a confirmed user with no profile 401s
everywhere except `POST /organizations`.

The `revoked` row is **defensive, not reachable today**. `requireAuth` rejects
an inactive profile with a 401 before `getMe` runs, so `/me` never answers 200
with `status = 'inactive'`. The code stays because the check is one comparison
and the alternative is a silent misroute if the backend ever softens that gate.
The reachable path to `revoked` is the `ACCOUNT_INACTIVE` code below, which does
not exist yet.

`destinationFor()` in `core/guards/destinations.ts` is that last column as
code — one table, so two guards can disagree about *what they require* but never
about where a given person should have been sent instead.

### Reading "unprovisioned" off a 401

**Only a 401 means `unprovisioned`.** It is the one answer that says something
specific: a live Supabase session, a token that was just attached, and a 401
from `/me` means the session is fine and the profile is missing. Every other
failure is `unreachable` — see the next section for why that inversion matters.

The backend returns `UNAUTHORIZED` / 401 for *both* "no profile yet" and
"account is inactive" — same code, different message. `stateFromMeFailure()`
does not branch on that message string, and shouldn't: rewording an error
message is not supposed to change routing.

It is wrong in one direction only — a deactivated staff member is read as
`unprovisioned` and sent to the org-creation screen, where they get a 409.
Ugly, not dangerous, and the 409 handling below lands them somewhere sane
anyway.

**Ask the backend for distinct codes** (`NOT_PROVISIONED`, `ACCOUNT_INACTIVE`
alongside plain `UNAUTHORIZED`) and this stops being a heuristic. The `switch`
in `session.store.ts` already has both cases; they are dead branches until the
codes land, and nothing else in the app changes when they do.

### What a *failed* `/me` means

Not every failure is a 401. The store retries twice on anything transient
(`status === 0` or `>= 500`) and then settles on **`unreachable`** — a session
that is fine and a profile we know nothing about.

**This is the part of the original design that was wrong, and it is worth
keeping the reasoning visible.** The first version answered `unprovisioned` for
every failure, on the grounds that it was the least-bad wrong answer: someone
who *does* have a school submits the org form, gets a 409, and the 409 path
re-asks `/me` and forwards them to the dashboard. Self-correcting, so the wrong
guess costs one form submission.

The hole is exactly where the guess was needed. That recovery runs through
`POST /organizations` — and when the API is unreachable, *that* call fails too.
A down backend therefore took every signed-in person, told them they had no
school, and parked them on a form that could not be submitted. The failure was
invisible from the inside: no error, no wrong-looking state, two guards agreeing
with each other about a value neither had any business trusting. The same shape
as the `settled()` bug below.

So the read is inverted. A 401 (or an explicit `NOT_PROVISIONED`) is the *only*
thing that means "no school"; 0, 5xx, 403, 404 and anything unparseable all mean
`unreachable`, and `/unavailable` says so. 403 changing sides is deliberate — a
rejected token was never evidence of a missing profile either.

`stateFromMeFailure` is exported for its spec: it is the whole routing decision
for a failed `/me`, and it is worth testing without a Supabase client in the
way. See `core/auth/session.store.spec.ts`.

## `core/`

Onboarding is the first screen that talks to *our* API, so it paid for the
plumbing:

```
src/app/core/
  auth/auth.service.ts        + resendConfirmation()
  auth/session.store.ts       the state machine, as signals
  http/api.interceptor.ts     apiUrl prefix + bearer token + typed errors
  http/api.types.ts           DataEnvelope<T>, ListEnvelope<T>, ApiError, ApiIssue
  http/unwrap.ts              unwrapData() / unwrapList() operators
  guards/destinations.ts      state -> UrlTree; the last column of the table above
  guards/auth.guard.ts        requires a session that resolved
  guards/app.guard.ts         requires `ready`
  guards/onboarding.guard.ts  requires `unprovisioned`
  guards/guest.guard.ts       /signin + /signup; forwards anyone mid-flow
  me/me.service.ts            GET /me
  me/me.types.ts              Me { profile, organization | null }
```

### `provideHttpClient` + the interceptor

`app.config.ts` gained `provideHttpClient(withInterceptors([apiInterceptor]))`.
The interceptor does three things:

1. Prefixes relative URLs with `environment.apiUrl`. Absolute URLs pass through
   untouched — and Supabase's own client uses `fetch` directly, so it never
   reaches the interceptor at all.
2. Attaches `Authorization: Bearer <access_token>` from
   `supabase.auth.getSession()`. Async, so the interceptor is
   `from(getSession()).pipe(switchMap(...))`. `getSession()` refreshes an
   expired token itself — the token is never cached, or the app starts sending
   dead ones an hour into a session.
3. Maps a failed response's `{ error: { code, message, details, requestId } }`
   into a typed `ApiError` so components print `message` and branch on `code`.

`ApiError.status === 0` with code `NETWORK_ERROR` is the request never landing:
offline, DNS, or a CORS rejection. `isTransient` folds that in with 5xx for
retry decisions.

**Success envelopes are not unwrapped here**, which the plan had sketched
otherwise. An interceptor that rewrites response bodies makes
`HttpClient.get<T>()` lie about its type — every call site would declare `T` and
receive `{ data: T }`. The unwrap is an rxjs operator in `http/unwrap.ts` that
services apply themselves, which keeps the generic honest.

A 401 does **not** auto-redirect from inside the interceptor. `/me` returning
401 is load-bearing signal for the state machine, and an interceptor that
redirected on it would make `unprovisioned` unreachable.

### `SessionStore`

Root-provided, signal-based, the single source of truth:

```ts
session()        // Supabase Session | null
me()             // Me | null
state()          // 'loading' | 'anonymous' | 'unverified' | 'unprovisioned' | 'ready' | 'revoked' | 'unreachable'
organization()   // me()?.organization ?? null
isSuspended()    // organization()?.status === 'suspended'
settled()        // Observable<SessionState>, first non-'loading' value (sync read first)
refreshMe()      // Promise<SessionState>; forces a re-resolve
```

It subscribes to `supabase.auth.onAuthStateChange` and **never calls
`getSession()` at startup**. That is load-bearing for the confirmation link:
supabase-js processes the URL fragment during its own initialization and only
then emits `INITIAL_SESSION`, so a store that listens is guaranteed to see the
post-confirmation session, while a store that asks might race it.

`state()` starts at `loading`; guards wait on `settled()` rather than treating
`loading` as `anonymous` — otherwise a hard refresh on a deep link bounces a
signed-in person to `/signin` before Supabase has read storage.

Two pieces of bookkeeping that aren't obvious:

- **Identity key.** Re-resolving is keyed on `${user.id}:${email_confirmed_at}`,
  not on the session object. Token refresh fires an auth event roughly hourly
  with a new access token and the same person; keying on the token would spend a
  `/me` an hour to learn nothing. Confirmation is *in* the key because opening
  the link is exactly the transition that must force a re-resolve.
- **In-flight dedupe.** Supabase can fire several events in one tick on a cold
  start (`INITIAL_SESSION` then `TOKEN_REFRESHED`), and the identity check
  doesn't cover them because the state is still `loading` for all of them. A
  pending promise is reused instead. `refreshMe()` sets `force` and deliberately
  **does not** join an in-flight resolve — after creating a school it must not
  be handed the answer to a `/me` that was already on the wire before the school
  existed.

`refreshMe()` after provisioning is not optional: the backend calls
`invalidateProfile(userId)` on its side, but this store's copy of `me()` is
still `null` until it re-asks.

#### `settled()` reads the signal, not the stream

This one cost a debugging session and is the most transferable thing in this
document: **`toObservable` is not a synchronous view of a signal.** It is
backed by an `effect`, so it republishes on the next effect flush — which under
`provideZoneChangeDetection` means the next change detection pass, not the next
microtask.

Provisioning finishes entirely inside one microtask chain:

```
POST /organizations 201 -> refreshMe() -> state() === 'ready'
  -> created.emit() -> navigateByUrl('/') -> appGuard -> settled()
```

Nothing in that chain yields to change detection. The first version of
`settled()` piped `state$` alone, so the guard subscribed while the
`ReplaySubject` still held the **pre-`refreshMe()`** value, `take(1)` locked it
in, and `destinationFor('unprovisioned')` sent the brand-new admin straight back
to `/onboarding` — where `onboardingGuard` read the same stale value and let
them in. A 201 in the network tab, a `ready` session in the store, and the form
still on screen with no error anywhere. The two guards agreed perfectly; they
were just both reading yesterday's value.

`settled()` now reads `_state()` synchronously inside a `defer` and only falls
back to the stream while the state is genuinely `loading`:

```ts
settled(): Observable<SessionState> {
  return defer(() => {
    const current = this._state();
    if (current !== 'loading') return of(current);
    return this.state$.pipe(filter((s) => s !== 'loading'), take(1));
  });
}
```

`defer` rather than a plain `of(...)` so the read happens per subscription — a
guard that built its observable early would otherwise re-freeze the same
staleness one level up.

The rule this leaves behind: **anything that routes off session state reads the
signal; `state$` exists only to wait out `loading`.** The same race was latent
on the sign-in path (`sign-in.page.ts` routes on `refreshMe()`'s result and then
`appGuard` re-reads on arrival) and is fixed by the same change — it was
invisible there only because sign-in's state transition usually crosses a
change-detection boundary first.

## The screens

```
src/app/features/onboarding/
  onboarding.routes.ts                 two lazy entry points
  verify-email/
    verify-email.page.ts / .html       the "confirm your address" holding screen
  create-organization/
    create-organization.page.ts/.html  route shell
    components/organization-form/      the form
  services/onboarding.service.ts       POST /organizations, then refreshMe()
  onboarding.types.ts                  CreateOrganizationInput, Organization

src/app/features/unavailable/
  unavailable.routes.ts                one lazy entry point
  unavailable.page.ts / .html          "we can't reach the server" + retry
```

Both lazy, both outside `AppLayoutComponent` — a sidebar full of links to a
school that doesn't exist yet is worse than no sidebar. `onboarding.routes.ts`
exports **two** route arrays rather than one, because the screens sit at two
top-level paths and only one of them wants `OnboardingService` provided.

| Path | Guard | Screen |
| --- | --- | --- |
| `/verify-email` | none | holding screen + resend |
| `/onboarding` | `authGuard` + `onboardingGuard` | create the school |
| `/unavailable` | none | wait out a backend we can't reach |

### `/verify-email` has no guard — the plan was wrong

The plan put `authGuard` on it. That would have broken the primary path into
the screen: with email confirmation on, `supabase.auth.signUp()` returns a user
and **no session**, so the person arriving straight from sign-up is `anonymous`,
and `authGuard` would have bounced them to `/signin` — stranding the flow at
precisely the step this feature exists to fix.

The route is open. It is safe open: it displays an address the visitor just
typed and re-sends a mail to it. The page redirects *itself* off `state()`
instead — `unverified` stays, anything else goes to `destinationFor()`, and
`anonymous` with no address to show falls back to `/signin`.

Otherwise as designed:

- Shows the address and a "resend" button
  (`supabase.auth.resend({ type: 'signup', email })`) behind a 60-second
  client-side cooldown. The cooldown also starts on *failure*, because the most
  likely failure is Supabase's own rate limit and letting someone hammer the
  button only deepens it.
- The address comes from navigation state (sign-up hands it over, since there is
  no session to read it from), falling back to `history.state` so a reload keeps
  it, and is overwritten by the session's own address once one exists.
- Polls nothing. Opening the link gives Supabase a session — in this tab via
  `detectSessionInUrl`, in any tab via `onAuthStateChange` — the store flips to
  `unprovisioned`, and the page's effect moves the user on.
- The second-device case needs no code. A link opened in a different browser has
  a session and no memory of the flow, and the state machine never asked for
  one.
- "Sign out and start over" when there's a session; a link to `/signup` when
  there isn't.

**Changed in sign-up:** `emailRedirectTo` moved from `${origin}/signin` to
`${origin}/onboarding`, and `signedUp` stopped being a `console.info` — it now
navigates to `/verify-email` carrying the email (or straight to `/onboarding` if
confirmation is ever turned off and a session already exists).

### `/onboarding` — create the school

One required field. Resist adding more: every extra field here is a person who
doesn't finish, and every one of them is editable later under
`PATCH /organization`.

| Control | Validators | Maps to |
| --- | --- | --- |
| `name` | required, max 120 | `name` — the school |
| `first_name` | optional, max 80 | prefills the admin profile |
| `last_name` | optional, max 80 | prefills the admin profile |

Limits mirror the backend's Zod schema, so a 400 from this screen means the two
drifted. Empty optional fields are omitted from the payload rather than sent as
`""`.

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
pre-app furniture as sign-up, so the flow looks continuous. A "sign out" link
sits under the form: it is the only escape for someone invited as staff who
signed up by mistake, and it was there from day one on purpose.

#### Where the column classes go

`auth-page-layout` projects its content into a flex row and expects the
projected child to be the left column — so the column classes belong on the
**host element**, `<app-organization-form class="flex flex-col justify-center
flex-1 w-full">`, not on the component's own root `<div>`.

This shipped wrong the first time and is worth stating plainly: an Angular
component's host element is `display: inline` unless something says otherwise.
Putting `flex-1 justify-center` inside the template gives them no flex parent to
resolve against, and the form renders top-aligned instead of centered, with no
error anywhere. `signup-form` already did it the right way — the classes are on
`<app-signup-form>` in `sign-up.page.html` — which is why the bug was visible
only by comparing the two screens side by side.

`/verify-email` is immune to this by accident: its column is plain `<div>`s in
the page template, with no component host in the chain.

One consequence left standing: the sign-out footer is a **sibling** of the form,
so `justify-center` centers the form in the space above that line rather than in
the viewport. If that reads as sitting high, the fix is to move the footer
inside the centered block — which means the page passing the sign-out action
into the form rather than rendering it alongside, since the action is page
state.

### Error states this screen actually renders

Not a generic "something went wrong". Each of these is reachable and each wants
a different next action:

| Status / code | Cause | What the screen does |
| --- | --- | --- |
| 403 | email not confirmed | the server's message + a link to `/verify-email` |
| 403 | account has no email | dead end; the server's message, no link |
| 409 `CONFLICT` | already belongs to an organization | not an error — navigate to the dashboard |
| 409 `CONFLICT` | slug exhausted after 5 attempts | "that name is taken, try a variation", tied to `name` |
| 429 `RATE_LIMITED` | `signupRateLimit` | "wait a few minutes"; form keeps its values |
| 400 `VALIDATION_ERROR` | shouldn't happen | `details` mapped back onto controls |
| 5xx / network | — | retry affordance, form state preserved |

The two 403s share a status and differ only in message, and there is no
alternative signal — so this one *does* test the message (`/confirm/i`), and
only to decide whether to render a link. Getting it wrong costs a missing link,
not a wrong route.

The two 409s share a status **and** a code, and the plan had no answer for
telling them apart. Matching on their messages would have been the obvious one
and a bad one. Instead the form re-asks `GET /me`: only "you already have a
school" leaves the account `ready`. Same signal the backend actually changed,
no string matching, and it self-corrects if the 401 heuristic above sent a
provisioned person here by mistake.

The recheck has a third answer. If it comes back `unreachable` it told us
nothing, and the form says so — a retryable banner, not "that name is taken" on
the one field the person cannot fix by changing it.

The 409-is-success case matters more than it looks: it's what a double-submit
and a stale tab both produce, and treating it as an error strands someone whose
school already exists.

400 `details` arrive as flattened Zod issues — `[{ path: 'body.name', message,
code }]`, dotted and prefixed with the request part. `toIssues()` narrows the
`unknown`, and the last path segment is the control name. Server-side field
errors clear as soon as the person edits that field.

On success: `OnboardingService.createOrganization()` calls `refreshMe()` *as
part of the call* and only then emits. Navigating first races the guard — the
dashboard's `appGuard` would see `me() === null` and bounce back to
`/onboarding`.

Ordering the refresh correctly is necessary and was not sufficient: the guard
also has to *read* the refreshed value, which is the `settled()` fix above. If
this screen ever appears to swallow a successful 201 again, check what the guard
observed before suspecting the POST.

### `/unavailable` — the backend is down

Unguarded for a structural reason, not a convenience one: `destinationFor()`
sends an `unreachable` session *here*, so a guard on this route would consult
the same table and be told "here" — a loop. The page reads `state()` itself and
forwards through `destinationFor()` the moment it is anything else. Same shape
as `/verify-email`, different reason.

**It polls nothing.** A timer means firing requests at a host that is already
failing, on behalf of someone who may have walked away. The button is the retry,
and `refreshMe()` behind it re-runs the store's own two retries. On success the
effect does the navigating, so there is never a second opinion about where the
person goes.

A retry that comes back `unreachable` again needs its own flag (`stillDown`):
the state signal did not change, so nothing else on the page would show that the
click did anything.

The **sign-out button is not decoration**. `guestGuard` forwards an
`unreachable` session off `/signin` and back to this screen, so without it there
is no way off. Supabase's sign-out never touches our API, so it works while our
API does not. Any future "let them out" requirement belongs on this button, not
in a guard exception — the guards are a table, and carving a hole in one for a
screen is how the table stops being one.

The copy is "we can't reach the server", not "maintenance": we do not know the
outage is planned, and most of the time it is not.

## Guarding the rest of the app

`app.routes.ts` was entirely open — the dashboard rendered for anyone.
Onboarding is meaningless without closing that. A minimum-viable pass,
deliberately not a rewrite:

- `AppLayoutComponent`'s route got `canActivate: [authGuard, appGuard]`. One
  line, covers every child.
- `authGuard` lists what it **admits** (`unverified`, `unprovisioned`, `ready`)
  rather than what it turns away. It used to read "anything that isn't
  `anonymous` or `revoked`", which silently admitted `unreachable` the moment
  that state existed — a session that cannot be resolved is still a session.
  The other three guards were already written as positive lists and needed no
  change; `guards.spec.ts` pins all four against every state.
- `/signin` and `/signup` got `guestGuard`, which forwards anyone mid-flow to
  where they left off. `revoked` is allowed through: `/signin` is where the
  "this account has been deactivated" message renders, so bouncing it away would
  hide the explanation.
- The TailAdmin demo pages keep their titles and their eagerness. Converting
  them is a separate pass.

`sign-in.page.ts` stopped assuming the dashboard: it calls `refreshMe()` and
routes on the state it comes back with. `returnUrl` is honoured only for a
`ready` account — for anyone else the deep link they wanted is behind the very
step they still owe. The `?reason=revoked` query param feeds a `notice` input on
`signin-form`.

Signing in with an unconfirmed address is the same `unverified` row arriving
through a failed password grant rather than through a session: Supabase answers
`email_not_confirmed` and issues nothing. The form emits `needsVerification`
with the address and the page navigates to `/verify-email` carrying it — which
is also the second reason that screen cannot require a session.

## What shipped

All of it, in the plan's order, except step 5 (sign-in conversion) which was
already done before this pass started:

1. Core plumbing — interceptor, `me.service`, `SessionStore`.
2. Guards, wired into `app.routes.ts`. The app is now closed.
3. `/verify-email` + repointing `emailRedirectTo`.
4. `/onboarding` — the form, `POST /organizations`, the error table.
5. *(already done)* Sign-in against Supabase; this pass gave it a destination.
6. Suspension banner — `isSuspended()` renders it in `AppLayoutComponent`.
   Advisory only; no middleware enforces it, so the frontend is the entire
   feature.

`ng build` passes and both screens render — the centering bug above was found
by looking at `/onboarding`, not by reading it.

The happy path has since been exercised against a running backend, which is what
surfaced the `settled()` staleness: `POST /organizations` answered 201 and the
app stayed on the form.

## The `unreachable` pass

Added after a real outage routed a signed-in person to `/onboarding`:

1. `unreachable` joined `SessionState`; `stateFromMeFailure()` inverted so only
   a 401 reads as `unprovisioned`.
2. `destinationFor()` gained the row; `/unavailable` gained the screen.
3. `authGuard` rewritten as a positive list — the only guard that leaked.
4. The 409 recheck in `organization-form` grew its third branch.

It also brought the **first specs in the repo** (karma and jasmine were
configured and had never run):

```
core/auth/session.store.spec.ts        stateFromMeFailure, every failure shape
core/guards/destinations.spec.ts       every state -> its URL
core/guards/guards.spec.ts             all four guards x every state
features/.../organization-form.spec.ts the 409 fork, including the third answer
```

`npx ng test --watch=false --browsers=ChromeHeadless`, with `CHROME_BIN` pointed
at a local Chrome. The `authGuard` leak was found by that suite, not by reading.

Verified against a live backend by hand: down backend lands on `/unavailable`,
retry after restart reaches the dashboard. Still verified by construction only:
both 409 branches, the 400 mapping, `revoked`, and the suspension banner.

## Open questions

- **Invited staff never touch this flow.** They arrive through Supabase's invite
  email with a profile already provisioned, so they resolve straight to `ready`.
  That path needs a set-your-password screen, which is *not* onboarding —
  different feature folder, same `SessionStore`.
- **The distinct 401 codes.** `NOT_PROVISIONED` / `ACCOUNT_INACTIVE` would turn
  two heuristics into two lookups and make the `revoked` state reachable. The
  `switch` is already there.
- **CORS.** The backend's `CORS_ORIGINS` defaults to `*`, so `localhost:4200`
  works out of the box — but the moment that env var is set to an explicit list
  in any environment, this app's origin has to be in it or every call fails as
  `NETWORK_ERROR` with no server-side trace.

## Related

- [features-sign-up.md](./features-sign-up.md) — the screen before this one
- [features-sign-in.md](./features-sign-in.md) — the other way in
- `../../backend/.knowledge/modules-organization.md` — `POST /organizations`, slug derivation, the 409s
- `../../backend/.knowledge/modules-profile.md` — `GET /me`, the admin profile this creates, cache invalidation
