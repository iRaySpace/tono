# features/sign-up

`/signup` — the first screen moved off the TailAdmin page layout and onto the
feature-folder architecture. Everything sign-up-specific lives under
`src/app/features/sign-up/`; only genuinely reusable pieces stay in `shared/`.

Registration is live against Supabase, and the screen now has somewhere to send
people: creating the organization happens after email verification, in
[features-onboarding.md](./features-onboarding.md).

## Layout

```
src/app/features/sign-up/
  sign-up.routes.ts                        lazy route + feature-scoped providers
  sign-up.page.ts / .html                  route shell: layout + form, no state
  components/
    signup-form/                           the whole left column; owns the form
  services/
    sign-up.service.ts                     side effects, provided by the route
```

There is no `sign-up.types.ts`. `Credentials`, `SignUpResult` and `AuthFailure`
live in `core/auth/auth.types.ts` — sign-in needs the same three, and a
feature-local copy would have been the first thing to drift.

Shared, used as-is: `shared/layout/auth-page-layout`,
`shared/components/form/label`, `shared/components/form/input/input-field`.

`core/` was created by this pass, holding what outlives any one feature. It has
grown since — see [features-onboarding.md](./features-onboarding.md) for the
HTTP layer, the session store and the guards — but sign-up itself still touches
only:

```
src/app/core/
  supabase/supabase.client.ts    SUPABASE token + provideSupabase()
  auth/auth.service.ts           signUp(); root-provided
  auth/auth.types.ts             Credentials, SignUpResult, AuthFailure
src/environments/
  environment.ts                 production; swapped by fileReplacements
  environment.development.ts     development
```

## Route

```ts
{
  path: 'signup',
  canActivate: [guestGuard],
  loadChildren: () => import('./features/sign-up/sign-up.routes').then(m => m.SIGN_UP_ROUTES),
}
```

Lazy, so the feature is its own chunk (~22 kB). Title and `SignUpService` are
declared in `sign-up.routes.ts` — the provider is on the route, not `root`, so
the service lives exactly as long as the feature does.

`guestGuard` arrived with onboarding: anyone already mid-flow is forwarded to
where they left off rather than being offered a second account. It does **not**
bounce someone who just registered — with email confirmation on, `signUp`
returns no session, so they are still `anonymous` here.

The rest of `app.routes.ts` is still eager and still carries TailAdmin titles;
converting those pages is a separate pass.

## The form

Two controls, because Supabase registration takes two. Reactive forms,
`fb.nonNullable.group`:

| Control | Validators |
| --- | --- |
| `email` | required, email |
| `password` | required, minLength 8 — Supabase's default minimum |

Deliberately **not** here: first/last name, school name, terms checkbox, OAuth
buttons. Names and school name belong to the organization step after email
verification — and they landed there, as three optional fields on
`/onboarding`. The terms checkbox was dropped with the OAuth row; if the product
needs recorded consent, it comes back as a real decision, not as template
leftovers.

Errors stay hidden until a control is touched or a submit is attempted
(`attempted` flag), so the form doesn't turn red before it is used.
`showError()` decides visibility, `errorFor()` produces the message and feeds
`app-input-field`'s existing `hint` + `error` inputs — no separate error markup
per field.

Submit state: `submitting` disables the button and swaps its label; a failed
call sets `errorMessage`; success stores the `SignUpResult` in `result`, which
both renders the "check your inbox" banner and is emitted as `signedUp` so the
**page**, not the form, decides where to go.

`SignUpPage.onSignedUp()` navigates to `/verify-email`, carrying the address in
navigation state. With confirmation on there is no session yet, so navigation
state is the only place the address can travel — which is also why
`/verify-email` cannot require a session. If confirmation is ever switched off,
`needsEmailVerification` is false and a session already exists, so the handler
goes straight to `/onboarding` instead.

The banner is therefore short-lived in practice; it still exists for the
confirmation-off path, where the page stays put long enough to read it.

The only navigation out is the "Already have an account? Sign In" line at the
bottom. The template's "Back to dashboard" link is gone — it pointed at the
dashboard from a pre-auth screen.

## Shared components changed

Both now implement `ControlValueAccessor`, which is what makes
`formControlName` work on them:

- `InputFieldComponent` — `writeValue` and the `value` input both write one
  internal `model`, so one-way `[value]` usage still behaves. Also gained real
  `required` and `autocomplete` inputs and a `blur` that marks the control
  touched. Every form built since — sign-in, and `/onboarding`'s
  organization-form — uses it through `formControlName`.
- `CheckboxComponent` — same treatment. Nothing consumes it today: sign-up
  dropped the terms checkbox and sign-in's "keep me logged in" was cut as
  unhonourable. The work stands for whatever needs it next.

## Fixed in the move

Everything the old page got wrong (see git history of this file): one-way value
bindings that never updated the model, an unreachable `onSignIn()` behind a
typeless submit button that triggered a native page reload, "Don't have an
account? Sign Up" linking to `/signup` from `/signup`, `class="form-input"` and
`required` landing on the host element, labels with no `for`, and a decorative
terms checkbox. The inert Google/X buttons are deleted rather than wired.

## How registration works

`provideSupabase()` in `app.config.ts` registers one `SupabaseClient` behind the
`SUPABASE` injection token. It throws on injection if `environment.supabase.url`
or `publishableKey` is empty, so a missing config fails loudly instead of at the
first request. `sb_publishable_…` is the client-side key that replaced the
legacy `anon` JWT — public by design, safe to ship and to commit. The
`sb_secret_…` key never belongs in this app.

`AuthService.signUp()` wraps `supabase.auth.signUp()` and returns
`SignUpResult { email, needsEmailVerification }`, where the flag is simply
"Supabase issued no session". Errors become `AuthFailure`, with Supabase's
`code` mapped to a sentence the form can print directly
(`user_already_exists`, `weak_password`, rate limits, `signup_disabled`).

Two behaviours worth knowing:

- With email confirmation on, **an already-registered address returns success**,
  not an error — Supabase hides it (empty `identities`) so the form can't be
  used to probe for accounts. The banner is intentionally the same either way.
- `emailRedirectTo` is `${origin}/onboarding`: the confirmation link should land
  where the work is. `detectSessionInUrl` is on, so the tokens in the link's
  fragment become a session on landing. Both ways of being wrong are free — no
  session and `authGuard` diverts to `/signin`, an existing school and
  `onboardingGuard` forwards to the dashboard.

`AuthService` also owns `resendConfirmation()`, added for `/verify-email`'s
resend button. It reuses the same `emailRedirectTo` and the same `toFailure()`
mapper, so a rate-limited resend prints the same sentence a rate-limited
sign-up does.

The feature's `SignUpService` is a one-line delegate to `AuthService`. It stays
for symmetry with `SignInService` and `OnboardingService`; the org-creation call
it was being kept for went to `OnboardingService` instead, which is the right
home — that work belongs to the screen that does it.

## Configuration

`src/environments/environment.ts` (production) and `environment.development.ts`,
with `fileReplacements` on the `development` build config in `angular.json`.
Both ship with **empty** `supabase.url` / `publishableKey`; fill them from
Supabase → Project Settings → API Keys (Project URL + the `sb_publishable_…`
key).

`apiUrl` is no longer decorative: `core/http/api.interceptor.ts` prefixes every
relative request URL with it.

## What this pass left for later, and where it went

Each of these was a real constraint on how onboarding had to be built, so
they're worth keeping next to their resolution:

- **The verify-email and organization-setup screens** — both in
  [features-onboarding.md](./features-onboarding.md). Org creation is
  `POST /api/v1/organizations` with a school `name` (required) plus optional
  `first_name` / `last_name`; `timezone` / `currency` / `locale` /
  `default_country` default to `Asia/Manila` / `PHP` / `en-PH` / `Philippines`.
  No `slug`, no `organization_id` — both server-side.
- **`requireVerifiedUser`** — that route is the only one in the API not on
  `requireAuth`, because the caller has no profile until it creates one. That
  asymmetry is the whole reason `unprovisioned` is a state and not an error.
- **`signupRateLimit`** — the screen needed a 429 state and has one, keeping the
  form filled.
- **No `HttpClient` provider, no token interceptor** — now
  `provideHttpClient(withInterceptors([apiInterceptor]))` in `app.config.ts`.
- **No route guards anywhere** — the app is closed: `authGuard` + `appGuard` on
  the layout route, `guestGuard` on this one.

## Related

- [features-sign-in.md](./features-sign-in.md) — the same pattern, converted next
- [features-onboarding.md](./features-onboarding.md) — where `signedUp` leads
- `../../backend/.knowledge/modules-organization.md` — the org-creation route
- `../../backend/.knowledge/modules-profile.md` — the admin profile it creates
