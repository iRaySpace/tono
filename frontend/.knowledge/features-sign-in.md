# features/sign-in

`/signin` — the second screen off the TailAdmin page layout and onto the
feature-folder architecture, following the pattern
[features-sign-up.md](./features-sign-up.md) set. Password sign-in is live
against Supabase.

This screen was built before the session state machine existed, so it navigated
to the dashboard and hoped. [features-onboarding.md](./features-onboarding.md)
gave it a real answer; the destination logic below is that answer.

## Layout

```
src/app/features/sign-in/
  sign-in.routes.ts                        lazy route + feature-scoped providers
  sign-in.page.ts / .html                  route shell: layout, redirect decision
  components/signin-form/                  the whole left column; owns the form
  services/sign-in.service.ts              side effects, provided by the route
```

Deleted in the move: `pages/auth-pages/` and `shared/components/auth/signin-form/`.
The shell was sitting with the TailAdmin demo screens, and the form was in
`shared/` despite having exactly one consumer — nothing else will ever render a
sign-in form. `app.routes.ts` lost its eager `SignInComponent` import and now
lazy-loads `SIGN_IN_ROUTES` (~23 kB chunk) behind `guestGuard`.

## Core

`AuthService` grew past `signUp()`:

| Method | Returns |
| --- | --- |
| `signIn({ email, password })` | `Observable<Session>` |
| `signOut()` | `Observable<void>` |

(`resendConfirmation()` joined them later, for `/verify-email`.)

`signIn` deliberately does **not** destructure the Supabase response.
`signInWithPassword` returns a discriminated union, and pulling `data` out of it
before the error check loses the narrowing that makes `session` non-null on the
success branch — destructured, the return type degrades to `Session | null` and
the screen starts null-checking something that can't be null.

Nothing stores the session. `provideSupabase()` sets `persistSession: true`, so
survival across reloads is already handled — and `SessionStore` later took over
*observing* it, via `onAuthStateChange`, without this file changing.

### Error mapping

Three codes joined the existing `toFailure()` rather than getting a second
mapper:

| Code | Message |
| --- | --- |
| `invalid_credentials` | "Incorrect email or password." |
| `email_not_confirmed` | "Confirm your email address before signing in." |
| `user_banned` | "This account has been disabled." |

`invalid_credentials` is vague on purpose. Saying *which* half was wrong turns
the form into an account-existence oracle — the same reason sign-up shows one
banner for a new address and an already-registered one. The rate-limit and
generic branches were already there and cover 429 unchanged.

`email_not_confirmed` is the one message that is no longer printed: see below.

## The form

Reactive, `fb.nonNullable.group`, mirroring `signup-form` down to
`showError()` / `errorFor()` / the `attempted` flag.

| Control | Validators |
| --- | --- |
| `email` | required, email |
| `password` | required |

**No `minLength` on the password.** A length rule on sign-in leaks the password
policy and rejects a valid legacy password locally instead of letting the server
answer. Sign-up owns the policy.

Failure keeps the field values — a rate limit or a typo in one field shouldn't
cost the other one.

Three things cross the component boundary, because where a person goes next is
the page's decision and not the form's:

| | Direction | Meaning |
| --- | --- | --- |
| `notice` | in | A message from whatever sent them here |
| `signedIn` | out | Credentials accepted; a session exists |
| `needsVerification` | out | `email_not_confirmed`, carrying the address |

## Where a successful sign-in goes

A session proves the person exists, not that they have a school.
`SignInPage.onSignedIn()` calls `SessionStore.refreshMe()` and routes on the
state it comes back with:

- `ready` → `returnUrl`, else `/`.
- anything else → `destinationFor()`, i.e. `/verify-email` or `/onboarding`.

`returnUrl` is honoured **only** for `ready`. For anyone else the deep link they
asked for is behind the very step they still owe, so sending them there would
just make a guard bounce them a second time.

`refreshMe()` rather than reading `state()`: the auth event and the resolved
state land asynchronously after `signInWithPassword` resolves, and `refreshMe()`
returns the settled state as a promise. It costs one extra `/me` on sign-in —
`onAuthStateChange` triggers its own resolve — which is the price of a
deterministic redirect.

`returnUrl` arrives from the query string, which means from anything that can
craft a link to `/signin` — an unchecked value there is an open redirect, and
this is the one screen in the app where a crafted link is plausible. Accepted
only when it is root-relative and neither `//…` nor `/\…`; a leading slash alone
is not a sufficient test, because both of those are protocol-relative URLs that
browsers happily send off-site. Anything else falls back to `/`. `authGuard` and
`appGuard` are what append it.

### The unconfirmed address

An unconfirmed address is the `unverified` row of the state machine arriving
through a **failed password grant** instead of through a session: Supabase
answers `email_not_confirmed` and issues nothing, so there is no session for
`SessionStore` to resolve and no `state()` to read.

The form emits `needsVerification` with the address the person typed, and the
page navigates to `/verify-email` carrying it in navigation state — the same
mechanism sign-up uses, for the same reason. This is also the second independent
reason `/verify-email` cannot sit behind a session guard.

### The deactivated account

`destinationFor()` sends `revoked` back here with `?reason=revoked`, and
`guestGuard` lets that state through precisely so the explanation renders rather
than being bounced away. The page turns the param into the `notice` banner above
the form.

Reachability caveat: `revoked` is not currently reachable — the backend 401s an
inactive profile before `GET /me` can report it. This is wired ahead of the
`ACCOUNT_INACTIVE` code that would make it live; see
[features-onboarding.md](./features-onboarding.md).

## What was cut from the template

| Removed | Why |
| --- | --- |
| Google / X buttons + divider | Inert; no provider configured. Adding one is a product decision. Sign-up deleted them for the same reason — leaving them here would have the two screens disagreeing about what the app supports. |
| "Keep me logged in" | Unhonourable as written: `persistSession: true` is set unconditionally in `provideSupabase()`, so the checkbox promised a choice the client doesn't offer. supabase-js has no per-call persistence flag; doing it honestly means a custom `storage` adapter chosen before `createClient` runs. `CheckboxComponent` stays — it was made a `ControlValueAccessor` during the sign-up pass — but nothing consumes it today. |
| "Back to dashboard" | A link into the app from a pre-auth screen. |

## Fixed in the move

The old form collected nothing and submitted nothing:

- `[value]="email"` was a **one-way** input. `FormsModule` was imported but no
  `ngModel` existed anywhere, so `email` and `password` never left `''` and
  `onSignIn()` logged two empty strings.
- `app-button` renders `type="button"` internally and only emits `btnClick`, so
  the `<form>`'s `(ngSubmit)` never fired. Replaced with a native
  `<button type="submit">`, same as sign-up.
- Enter didn't submit either: implicit submission is suppressed once a form has
  more than one field and no submit button.
- `class="form-input"` landed on the host element, not the `<input>` —
  `InputFieldComponent` takes `className` for that.
- Labels had no `for` and inputs no `id`, so clicking a label did nothing.
- The password toggle gained the `aria-label` sign-up added.

## Still missing

- **`/forgot-password` 404s.** The link points there and no such route exists,
  so it falls through to the `**` NotFound page — exactly as it did before, when
  it pointed at `/reset-password`. Kept rather than deleted: a login form with
  no recovery path is a support queue. The two screens
  (`resetPasswordForEmail`, then `updateUser` against the session
  `detectSessionInUrl` builds from the emailed link) are their own feature
  folder, and that same set-a-password flow is what an **invited staff member**
  needs — they arrive already provisioned and resolve straight to `ready`, so
  they never touch onboarding. It earns its keep twice.
- **No sign-out UI inside the app.** `AuthService.signOut()` is called from
  `/verify-email` and `/onboarding`, which need an escape hatch, but no
  signed-in screen offers it. `AppHeaderComponent` is the obvious home.

## Related

- [features-sign-up.md](./features-sign-up.md) — the pattern this copies
- [features-onboarding.md](./features-onboarding.md) — `SessionStore`, guards, the state this redirect consults
- `../../backend/.knowledge/modules-profile.md` — `GET /me`, and the invite path that needs `/reset-password`
