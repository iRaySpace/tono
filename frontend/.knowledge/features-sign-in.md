# features/sign-in

`/signin` — the second screen off the TailAdmin page layout and onto the
feature-folder architecture, following the pattern
[features-sign-up.md](./features-sign-up.md) set. Password sign-in is live
against Supabase.

What it does **not** do yet is decide where you belong afterwards: it navigates
to the dashboard (or a `returnUrl`), because the session state machine in
[features-onboarding.md](./features-onboarding.md) doesn't exist yet. Guards are
deliberately out of scope for this pass — the dashboard is still open.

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
lazy-loads `SIGN_IN_ROUTES` (~21 kB chunk).

## Core

`AuthService` grew past `signUp()`:

| Method | Returns |
| --- | --- |
| `signIn({ email, password })` | `Observable<Session>` |
| `signOut()` | `Observable<void>` |

`signIn` deliberately does **not** destructure the Supabase response.
`signInWithPassword` returns a discriminated union, and pulling `data` out of it
before the error check loses the narrowing that makes `session` non-null on the
success branch — destructured, the return type degrades to `Session | null` and
the screen starts null-checking something that can't be null.

Nothing stores the session. `provideSupabase()` sets `persistSession: true`, so
survival across reloads is already handled.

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
cost the other one. Success emits `signedIn` and lets the page decide where to
go.

## Where a successful sign-in goes

`SignInPage.onSignedIn()` navigates to `returnUrl` if the query string carries a
usable one, else `/`.

`returnUrl` arrives from the query string, which means from anything that can
craft a link to `/signin` — an unchecked value there is an open redirect, and
this is the one screen in the app where a crafted link is plausible. Accepted
only when it is root-relative and neither `//…` nor `/\…`; a leading slash alone
is not a sufficient test, because both of those are protocol-relative URLs that
browsers happily send off-site. Anything else falls back to `/`.

Nothing appends `returnUrl` yet — `authGuard` will, when guards land.

The dashboard destination is a placeholder marked `TODO` in the page. A session
proves the person exists, not that they have an organization; once `GET /me` and
`SessionStore` exist this becomes a switch on the resolved state
(`ready` → `returnUrl`, `unprovisioned` → `/onboarding`, `unverified` →
`/verify-email`).

## What was cut from the template

| Removed | Why |
| --- | --- |
| Google / X buttons + divider | Inert; no provider configured. Adding one is a product decision. Sign-up deleted them for the same reason — leaving them here would have the two screens disagreeing about what the app supports. |
| "Keep me logged in" | Unhonourable as written: `persistSession: true` is set unconditionally in `provideSupabase()`, so the checkbox promised a choice the client doesn't offer. supabase-js has no per-call persistence flag; doing it honestly means a custom `storage` adapter chosen before `createClient` runs. `CheckboxComponent` stays — it was made a `ControlValueAccessor` during the sign-up pass. |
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
  folder, and `/reset-password` is also what an **invited staff member** needs,
  so it earns its keep twice.
- **No guards.** `/signin` doesn't bounce an already-signed-in user, and the
  dashboard doesn't bounce anyone at all.
- **No sign-out UI.** `AuthService.signOut()` exists with nothing calling it.
- **`email_not_confirmed` prints instead of redirecting.** It should send the
  person to `/verify-email`; that screen doesn't exist yet.

## Related

- [features-sign-up.md](./features-sign-up.md) — the pattern this copies
- [features-onboarding.md](./features-onboarding.md) — `SessionStore`, guards, the state this redirect will consult
- `../../backend/.knowledge/modules-profile.md` — `GET /me`, and the invite path that needs `/reset-password`
