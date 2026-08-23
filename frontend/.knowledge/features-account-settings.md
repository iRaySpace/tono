# features/account-settings

**Purpose:** `/account-settings` — the signed-in person's own account. Three read-only cards over the identity already in `SessionStore`, plus one modal that writes four columns through `PATCH /me`. Every role reaches it. Replaces the deleted TailAdmin `pages/profile/` demo.

## Files
- `src/app/features/account-settings/account-settings.routes.ts` — lazy; no guards, no providers
- `src/app/features/account-settings/account-settings-page/account-settings.page.ts` / `.html` — three computeds over `SessionStore`; owns `editing`
- `src/app/features/account-settings/account-settings-page/components/account-identity-card/` — avatar, name, role, org, Edit button
- `src/app/features/account-settings/account-settings-page/components/account-info-card/` — the five contact fields, read-only
- `src/app/features/account-settings/account-settings-page/components/account-org-card/` — which school; null for a platform admin
- `src/app/features/account-settings/account-settings-page/components/account-form-modal/` — `PATCH /me`, sends a diff
- `src/app/core/me/me.service.ts` / `me.service.spec.ts` — `get()` and `update()`
- `src/app/core/auth/session.store.ts` — `applyMe()`, added for this feature only

## Entry points
- `ACCOUNT_SETTINGS_ROUTES` — lazy child of `AppLayoutComponent`
- `AccountSettingsPage` — `profile`, `organization`, `loginEmail` computeds; `onSaved(me)`
- `MeService.update(input)` — returns the same `Me` payload `get()` does
- `SessionStore.applyMe(me)` — touches `_me` only

## Dependencies
- Internal: `core/me/me.service.ts`, `core/auth/session.store.ts`, `shared/components/ui/modal`, `shared/components/form/*`
- External: `PATCH /me`; `i.pravatar.cc` for the placeholder avatar

## How it connects
- Reached **only** from `Account Settings` in `user-dropdown` — the sidebar's `User Profile` entry was deleted with the demo page
- The page issues **no request on load**; everything reads from `SessionStore`'s cache
- Save path: `modal → saved.emit(me) → page.onSaved(me) → SessionStore.applyMe(me)`, and **no `GET /me` follows**
- The header dropdown's name updates the moment the modal closes

## Gotchas
- **No `canActivate` of its own** — the layout already carries `authGuard` + `appGuard`, and a second opinion is how two guards start disagreeing. No *role* guard ever: `PATCH /me` is the one write open to every role (`meRouter` is separate precisely so `/me` escapes `profileRouter.use(requireAdmin)`).
- **`email` is refused twice, and only one refusal matters.** `form.controls.email.disable()` is the visible half; the half that matters is that `email` is in neither `NON_CLEARABLE` nor `CLEARABLE`, so `patchFor` has no branch that can emit the key. `updateMeSchema` is `.strict()` with no `email` field — sending it *even unchanged* is a 400. A test writes to the disabled control and asserts the key still never reaches the wire.
- `profile.email` is a nullable **contact** address an admin types; the sign-in credential lives in Supabase auth and neither this screen nor `PATCH /me` can move it. The identity card takes `loginEmail` from `session()?.user.email` because `me()` can be `null` while a session is not.
- `role`, `status` and `branch_ids` are absent from `UpdateMeInput` — self-promotion and self-deactivation are what the admin gate on `/profiles` exists to prevent.
- **No follow-up `GET /me` after a save** — the server builds both payloads with one `toMe` helper, so the response is the new identity. This is the page spec's load-bearing assertion, and it is a negative one.
- `applyMe` deliberately leaves `_state`, `resolvedFrom` and `pending` alone: nothing `updateMeSchema` can write moves the resolved state. Anything that could change authority still goes through `refreshMe()`.
- `me()` is legitimately `null` in `unreachable` and `unprovisioned`, and `AppLayoutComponent` renders in both — every card must survive a null profile.
- **`first_name` / `last_name` are not `Validators.required`.** Every name column is nullable and invited accounts arrive with none set; a hard `required` would block editing your own phone number until you invented a surname. `clearGuard` refuses only to blank out a value that is there, matching the schema's `min(1)`.
- Absence vs `null`: clearing Middle name or Phone sends explicit `null`; an untouched field sends nothing. `canSave` runs the same diff, so an unchanged form cannot be submitted — an empty body is a 400, and a Save that silently closes looks like a save that happened.
- Phone is validated against the server's own `PHONE_INPUT_REGEX` and sent **exactly as typed** — a second normalizer would be a second answer to the same question.
- **`host: { class: 'block' }` on each card is load-bearing.** A component host is `display: inline`, and `margin-top` on an inline box is ignored — the wrapper's `space-y-8` produced no gap at all. The symptom is "a Tailwind spacing utility does nothing" and the cause is nowhere near the class that appears broken.
- Three nulls are **states, not failures**: a nullable contact column renders `—`; `organization === null` renders a sentence about platform admins; both names null falls back to the login email's local part, then `Account`. `show()` treats whitespace-only as nothing recorded (tested).
- The **Suspended** badge is advisory — no middleware enforces suspension.
- Avatar is seeded by `profile.id`, not either email, with a one-way `avatarFailed` latch. The ~12 lines are **copied from `user-dropdown.component.ts`, not shared** — hoisting means editing the header, which this feature has no reason to touch. Extract at a third consumer.
- `ROLE_LABELS` spells the roles out rather than title-casing — `platform_admin` would render as "Platform_admin".
- A Branches card was built (`GET /branches` at `limit: 100`, forking three ways on role) and **removed by request** — branch assignments are the Branches screen's subject. That removal took the route's `providers: [BranchService]` with it.
- `app-sidebar.component.spec.ts` survived the nav removal untouched because it asserts *relative* position and a *delta* in item count, never an absolute length.
- Open: every manual browser check is outstanding, including the one that matters most — that a staff account can really save through `PATCH /me`. Suite is 364 passing and `ng build` is clean.
- Open: the modal is the **third** feature to copy branch's `max-h-[calc(100vh-4rem)] my-8` workaround for `ui/modal`'s `items-center` + `overflow-y-auto` clipping. It belongs in `ui/modal`.

## Related
- [components-app-header.md](./components-app-header.md) — the dropdown that is the only entry point, and the avatar logic this copies
- [features-staff.md](./features-staff.md) — the admin-side write this form narrows
- [features-branch.md](./features-branch.md) — the diff-then-send pattern and the `ui/modal` workaround
- `../../backend/.knowledge/modules-profile.md` — why `meRouter` is separate, `toMe`, what `updateMeSchema` accepts
