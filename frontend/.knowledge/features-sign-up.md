# features/sign-up

**Purpose:** `/signup` — email + password registration against Supabase. First screen moved off the TailAdmin page layout onto the feature-folder architecture; ends at "check your inbox" and hands the address to `/verify-email`.

## Files
- `src/app/features/sign-up/sign-up.routes.ts` — lazy route (~22 kB chunk), title, feature-scoped `SignUpService`
- `src/app/features/sign-up/sign-up.page.ts` / `.html` — route shell: layout + form, no state
- `src/app/features/sign-up/components/signup-form/signup-form.component.ts` / `.html` — the whole left column; owns the form
- `src/app/features/sign-up/services/sign-up.service.ts` — one-line delegate to `AuthService`
- `src/app/core/auth/auth.service.ts` — `signUp()`, `resendConfirmation()`, `toFailure()` mapper
- `src/app/core/auth/auth.types.ts` — `Credentials`, `SignUpResult`, `AuthFailure` (shared with sign-in; no `sign-up.types.ts`)
- `src/app/core/supabase/supabase.client.ts` — `SUPABASE` token + `provideSupabase()`
- `src/environments/environment.ts` / `environment.development.ts` — `supabase.url`, `publishableKey`, `apiUrl`

## Entry points
- `SIGN_UP_ROUTES` — lazy-loaded from `app.routes.ts` behind `guestGuard`
- `SignupFormComponent` — emits `signedUp: SignUpResult`
- `SignUpPage.onSignedUp()` — navigates to `/verify-email` with the address in navigation state
- `AuthService.signUp()` — returns `SignUpResult { email, needsEmailVerification }`

## Dependencies
- Internal: `shared/layout/auth-page-layout`, `shared/components/form/label`, `shared/components/form/input/input-field`
- External: `supabase.auth.signUp()`; `provideSupabase()` throws on injection if url/key are empty

## How it connects
- `app.routes.ts` → `SIGN_UP_ROUTES` (lazy) behind `guestGuard`
- Form emits `signedUp` → page decides the destination (`/verify-email`, or `/onboarding` if confirmation is off)
- `emailRedirectTo` is `${origin}/onboarding`; `detectSessionInUrl` turns the link fragment into a session on landing
- Org creation happens later, on `/onboarding` — not here

## Gotchas
- With confirmation on, an **already-registered address returns success**, not an error (Supabase empties `identities`). The banner is intentionally identical either way — the form must not be an account-existence oracle.
- Two controls only. Names, school name, terms checkbox and OAuth buttons were deliberately dropped; names live on `/onboarding` as optional fields.
- `password` uses `minLength 8` (Supabase's default). Sign-up owns the password policy; sign-in deliberately has no length rule.
- `guestGuard` does **not** bounce someone who just registered — with confirmation on, `signUp` returns no session, so they are still `anonymous`.
- `SignUpService` is provided by the route, not root, so it dies with the feature.
- `InputFieldComponent` and `CheckboxComponent` became `ControlValueAccessor`s in this pass — that is what makes `formControlName` work on them. `CheckboxComponent` has no consumer today.
- `sb_publishable_…` is public by design and safe to commit; `sb_secret_…` never belongs in this app.
- Both environment files ship with **empty** Supabase config — fill from Supabase → Project Settings → API Keys.
- Fixed in the move: one-way `[value]` bindings that never updated the model, a typeless submit button causing a native page reload, "Sign Up" linking to `/signup` from `/signup`, `class="form-input"` landing on the host element, labels with no `for`.

## Related
- [features-sign-in.md](./features-sign-in.md) — the same pattern, converted next
- [features-onboarding.md](./features-onboarding.md) — where `signedUp` leads
- `../../backend/.knowledge/modules-organization.md` — the org-creation route
