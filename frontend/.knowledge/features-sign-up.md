# features/sign-up

`/signup` — the first screen moved off the TailAdmin page layout and onto the
feature-folder architecture. Everything sign-up-specific lives under
`src/app/features/sign-up/`; only genuinely reusable pieces stay in `shared/`.

Registration is live against Supabase. Creating the **organization** is not —
that is the screen after email verification, and it doesn't exist yet.

## Layout

```
src/app/features/sign-up/
  sign-up.routes.ts                        lazy route + feature-scoped providers
  sign-up.page.ts / .html                  route shell: layout + form, no state
  sign-up.types.ts                         SignUpInput
  components/
    signup-form/                           the whole left column; owns the form
  services/
    sign-up.service.ts                     side effects, provided by the route
```

Shared, used as-is: `shared/layout/auth-page-layout`,
`shared/components/form/label`, `shared/components/form/input/input-field`.

`core/` now exists, holding what outlives any one feature:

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
{ path: 'signup', loadChildren: () => import('./features/sign-up/sign-up.routes').then(m => m.SIGN_UP_ROUTES) }
```

Lazy, so the feature is its own chunk (~20 kB). Title and `SignUpService` are
declared in `sign-up.routes.ts` — the provider is on the route, not `root`, so
the service lives exactly as long as the feature does. The rest of
`app.routes.ts` is still eager and still carries TailAdmin titles; converting
them is a separate pass.

Still no guards anywhere in the app — `/signup` and the dashboard are both open.

## The form

Two controls, because Supabase registration takes two. Reactive forms,
`fb.nonNullable.group`:

| Control | Validators |
| --- | --- |
| `email` | required, email |
| `password` | required, minLength 8 — Supabase's default minimum |

Deliberately **not** here: first/last name, school name, terms checkbox, OAuth
buttons. Names and school name belong to the organization step after email
verification. The terms checkbox was dropped with the OAuth row — if the product
needs recorded consent, it comes back as a real decision, not as template
leftovers.

Errors stay hidden until a control is touched or a submit is attempted
(`attempted` flag), so the form doesn't turn red before it is used.
`showError()` decides visibility, `errorFor()` produces the message and feeds
`app-input-field`'s existing `hint` + `error` inputs — no separate error markup
per field.

Submit state: `submitting` disables the button and swaps its label; a failed
call sets `errorMessage`; success flips `succeeded`, which shows the "check your
inbox" banner and emits `signedUp` so the **page**, not the form, decides where
to go next. That handler is a `console.info` until a verify-email screen exists.

The only navigation out is the "Already have an account? Sign In" line at the
bottom. The template's "Back to dashboard" link is gone — it pointed at the
dashboard from a pre-auth screen.

## Shared components changed

Both now implement `ControlValueAccessor`, which is what makes
`formControlName` work on them:

- `InputFieldComponent` — `writeValue` and the `value` input both write one
  internal `model`, so the old one-way `[value]` usage in `signin-form` still
  behaves. Also gained real `required` and `autocomplete` inputs and a `blur`
  that marks the control touched.
- `CheckboxComponent` — same treatment. Sign-up no longer uses it; the work
  stands for `signin-form`'s "remember me" and whatever needs it next.

Because `required` became a typed `boolean` input, the bare `required`
attributes in `signin-form.component.html` stopped compiling and are now
`[required]="true"`. That is the only edit made to sign-in.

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
- `emailRedirectTo` is `${origin}/signin` today. Repoint it at the verify-email
  screen when that exists; `detectSessionInUrl` is on, so the tokens in the
  link's fragment become a session on landing.

The feature's `SignUpService` is a one-line delegate to `AuthService`. It stays
because the next step — creating the organization — belongs to this screen's
flow and not to core.

## Configuration

`src/environments/environment.ts` (production) and `environment.development.ts`,
with `fileReplacements` on the `development` build config in `angular.json`.
Both ship with **empty** `supabase.url` / `publishableKey`; fill them from
Supabase → Project Settings → API Keys (Project URL + the `sb_publishable_…`
key).
`apiUrl` is there for the org-creation step and is unused so far.

## Still missing

- The verify-email screen and the organization-setup screen. The latter is
  `POST /api/v1/organizations` with a school `name` (required) plus optional
  `first_name` / `last_name`; `timezone` / `currency` / `locale` /
  `default_country` default to `Asia/Manila` / `PHP` / `en-PH` / `Philippines`.
  No `slug`, no `organization_id` — both server-side.
- It is the only backend route on `requireVerifiedUser` rather than
  `requireAuth`, because the caller has no profile until it creates one.
- `signupRateLimit` guards that route → the screen needs a 429 state.
- No `HttpClient` provider and no interceptor attaching the Supabase token yet.
- No route guards anywhere; sign-in still uses the old template pattern.

## Related

- `shared/components/auth/signin-form` — still the old pattern; next to convert
- `../../backend/.knowledge/modules-organization.md` — the org-creation route
- `../../backend/.knowledge/modules-profile.md` — the admin profile it creates
