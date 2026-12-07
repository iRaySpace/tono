# Spec: `/account-settings` — the signed-in person's own account

## Objective

`/account-settings` is still TailAdmin demo furniture. It renders `Musharof Chowdhury`,
a Phoenix, Arizona address, an `AS4568384` tax ID and four Pimjo social links —
none of which come from anywhere, and none of which any Tono account has. Its
three Edit modals `console.log('Saving changes...')` and close.

Replace it with the signed-in person's real profile, and make the edit real.

- **User:** anyone signed in — admin, staff, or platform admin. This is the one
  screen every role reaches, because it is about *them*.
- **Success:** the page shows your name, contact details, role, organization and
  branch assignments from `GET /me`; the Edit modal saves through
  `PATCH /me` and the change is visible everywhere the app reads identity
  (the header dropdown included) without a reload.
- **Not in scope:** editing anyone *else's* profile (that is `/staff`, already
  built), organization settings, branch assignment, avatar upload, changing the
  login email or password.

### The write path exists now

`PATCH /api/v1/me` shipped in the backend at `36cdf2c` — `meRouter` sits outside
`profileRouter.use(requireAdmin)`, so it is the one write open to **every** role.
This spec therefore covers the frontend only; no backend change is needed.

What it accepts (`updateMeSchema`, `.partial().strict()` + at-least-one-key):

| Field | Rule |
|---|---|
| `first_name` | 1–80 chars when sent |
| `middle_name` | ≤80 chars, or `null` to clear |
| `last_name` | 1–80 chars when sent |
| `phone_no` | `^\+?[0-9][0-9\s\-().]{4,24}$`, or `null` to clear |

What it refuses outright: `role`, `status`, `email`, `branch_ids` — `.strict()`
makes any of them a **400**, not a silently dropped key. Self-promotion and
self-deactivation are what the admin gate exists to prevent, and the contact
email is an admin's to manage.

That is why **email is disabled on this form and never appears in the body.**
The requirement and the schema agree: there is no legal request that changes it
from here.

The response is the same `Me` payload as `GET /me`, built by one `toMe` helper
server-side — profile *and* organization, so the whole cached identity can be
swapped for it.

### Acceptance criteria

1. Nothing under `/account-settings` renders `Musharof`, `randomuser@pimjo.com`,
   `Phoenix, Arizona`, `AS4568384`, `/images/user/owner.jpg`, or a Pimjo social
   link. The `shared/components/user-profile/` tree is deleted, not edited.
2. The identity card shows a pravatar seeded by `profile.id`, the person's full
   name, their role, and their organization's name. If the image fails to load,
   initials take its place — never a broken-image icon.
3. The Personal Information card shows `first_name`, `middle_name`, `last_name`,
   `email` and `phone_no` from `me().profile`. A null column renders an em dash,
   not an empty gap or the string `null`.
4. The Organization card shows `me().organization` — name, slug, timezone,
   currency, locale — and a **Suspended** badge when `status === 'suspended'`.
   A platform admin (`organization === null`) gets a sentence saying so, not an
   empty card.
5. ~~The Branches card resolves `profile.branch_ids` to branch names for
   staff.~~ **Withdrawn after the fact.** The card was built, then removed by
   request. Branch assignments are the Branches screen's subject; this page is
   about the person. With it went the page's only HTTP read — `GET /branches` —
   and the route's `BranchService` provider.
6. Edit lives on the **identity card** and nowhere else — one button, one modal,
   even though the info card below displays the same name. It opens with the
   five fields, email **disabled** and hinted.
   Save is disabled until something actually changes, and sends only the changed
   keys.
7. Clearing Middle name or Phone sends an explicit `null`. Clearing First or
   Last name is refused in the form with a message, because the schema's
   `min(1)` would answer 400.
8. A successful save closes the modal and updates `SessionStore.me()`, so the
   header dropdown's name changes in the same tick — no reload, no second
   `GET /me`.
9. A 400 from the server puts each `error.details` issue on its own control;
   anything unmatched becomes a form-level banner.
10. `User Profile` is gone from the sidebar. `/account-settings` is reachable only
    through **Account Settings** in the header dropdown.

## Tech Stack

Angular 20 standalone + signals, reactive forms, Tailwind v4, Karma + Jasmine.
**No new dependencies.**

Existing pieces this builds on — all already in the repo:

| Piece | What it gives us |
|---|---|
| `core/auth/session.store.ts` | `me()`, `session()`, `role()`, `isAdmin` as signals |
| `core/me/me.types.ts` | `Me`, `Profile`, `MeOrganization`, `Role` |
| `core/me/me.service.ts` | `get()`; **gains `update()`** |
| `core/http/api.types.ts` | `ApiError`, `toIssues`, `DataEnvelope` |
| `features/branch/services/branch.service.ts` | `list()` — server-scoped, so staff get exactly their branches |
| `features/staff/.../staff-form-modal.component.ts` | The diff-PATCH + error-mapping pattern this modal copies |
| `shared/components/form/`, `ui/modal/`, `ui/badge/` | Input, label, modal, badge primitives |

## Commands

```
Dev:    npm start                  # ng serve → http://localhost:4200
Build:  npm run build              # ng build
Test:   npm test                   # ng test (Karma, watch)
CI run: npx ng test --watch=false --browsers=ChromeHeadless
API docs: http://localhost:8000/docs/#/Me/patch_api_v1_me
```

There is no lint script; formatting follows the surrounding file.

## Project Structure

`/account-settings` stops being a TailAdmin demo page and becomes a Tono
feature, which means it moves and goes lazy like `branches` and `staff` did.

```
src/app/features/account-settings/
  account-settings.routes.ts            ACCOUNT_SETTINGS_ROUTES — lazy, provides BranchService
  account-settings-page/
    account-settings.page.ts / .html / .spec.ts   Owns all state; does the branch fetch
    components/
      account-identity-card/            Avatar, name, role, org name, Edit button
      account-info-card/                The five contact fields, read-only
      account-org-card/                 me().organization, read-only
      account-form-modal/               PATCH /me, diff body
```

`UpdateMeInput` lives in `core/me/me.types.ts`, not here: `MeService` is core
and core must not import from a feature.

Deleted outright:

```
src/app/pages/profile/                  the demo page (only consumer)
src/app/shared/components/user-profile/ meta-card, info-card, address-card
```

Grep confirms those three components are imported by nothing but the demo page.

Touched:

```
src/app/app.routes.ts                   eager component → loadChildren, real title
src/app/core/me/me.service.ts           + update()
src/app/core/auth/session.store.ts      + applyMe()
src/app/shared/layout/app-sidebar/app-sidebar.component.ts
                                        remove the `profile` nav item
.knowledge/components-app-header.md     the "Account Settings still points at a
                                        demo page" note is no longer true
```

## Code Style

The modal is the load-bearing piece, and it is a **narrowing** of
`staff-form-modal.component.ts` rather than a new invention: same diff-then-send
shape, same `clearGuard`, same `applyIssues`, fewer fields and no authority
controls at all.

```ts
/**
 * A diff against `me().profile`, or `null` when nothing moved.
 *
 * Clearing Middle name or Phone sends an explicit `null` rather than omitting
 * the key: the server reads absence as "leave this column alone" and `null` as
 * "clear it".
 *
 * `email` is never here, in either direction. `updateMeSchema` has no such
 * field and is `.strict()`, so sending it — even unchanged — is a 400. The
 * disabled control is the visible half of that rule; this omission is the half
 * that matters.
 */
private patchFor(profile: Profile): UpdateMeInput | null {
  const value = this.trimmed();
  const body: UpdateMeInput = {};

  for (const field of NON_CLEARABLE) {
    // A blank is either "was already blank" or a clear the validators have
    // refused; either way there is nothing to send.
    if (!value[field]) continue;
    if (value[field] !== (profile[field] ?? '')) body[field] = value[field];
  }

  for (const field of CLEARABLE) {
    const next = value[field] === '' ? null : value[field];
    if (next !== profile[field]) body[field] = next;
  }

  return Object.keys(body).length === 0 ? null : body;
}

/** Sendable only with a value: the schema's `min(1)` rejects `""`. */
const NON_CLEARABLE = ['first_name', 'last_name'] as const;

/** Sendable as an explicit `null`, which is how the server clears a column. */
const CLEARABLE = ['middle_name', 'phone_no'] as const;
```

Conventions this follows, all already established in the repo:

- **`snake_case` on the wire, end to end.** No camelCase mapping layer; the
  field names *are* the contract.
- **Signals for state, `computed` for anything derived.** No `BehaviorSubject`
  in new code.
- **The page owns state and HTTP; the cards are presentational** — inputs in,
  events out, exactly as `branch-table` is to `branches.page`.
- **Comments explain the *why*, especially where the code looks over-careful.**
  Every guard above exists because a specific request would 400 without it.

### Avatar and initials

Copied from `user-dropdown.component.ts`: pravatar seeded by `profile.id` (not
the email — the id is stable across a change of address and keeps the address
out of a URL handed to a third party), with a one-way `avatarFailed` signal
feeding an initials fallback.

**The duplication is deliberate for now.** It is ~12 lines across two
components, and hoisting it into a shared helper means editing the header, which
this change has no other reason to touch. Extract it when a third consumer
appears — noted below under Open Questions.

## Testing Strategy

Karma + Jasmine, `.spec.ts` beside the file it covers, `TestBed` with a stubbed
service — the shape `staff-form-modal.component.spec.ts` already uses. No new
runner, no e2e layer.

What must be covered:

**`account-form-modal.component.spec.ts`** — the diff, and what it refuses:
- unchanged form → `canSave` false, and submitting fires no request
- one field changed → body contains that key **only**
- middle name emptied → `{ middle_name: null }`, not an omitted key
- first name emptied on a profile that has one → refused in-form, no request
- **`email` never appears in a body**, changed or not — the regression this
  whole rule exists to prevent
- 400 with `body.phone_no` in `details` → the message lands on the phone control
- 400 with an unmatched path → form-level banner
- 404 / 429 / transient → the right message, and `retryable` set only where a
  second attempt could work

**`account-settings.page.spec.ts`** — the role branches:
- staff → `GET /branches` called once, names rendered
- admin → **no** branch request at all, and the every-branch sentence shown
- staff 403 → "No branches assigned yet", rendered as a state and not an error
- `organization === null` → the platform-admin sentence, no empty card
- null `middle_name`/`phone_no` → em dash, never `null`
- save emits → `SessionStore.me()` holds the new payload

**`session.store.spec.ts`** — one added case: `applyMe()` replaces `me()` and
leaves `state()` alone.

No coverage threshold is enforced in this repo; the list above is the bar.

## Boundaries

**Always:**
- Send only changed keys, and an explicit `null` to clear a nullable column.
- Read identity from `SessionStore`, never by calling `MeService.get()` from a
  screen — the store owns the cached copy.
- Render a null profile column as an em dash.
- Treat a staff 403 from `GET /branches` as the "not assigned yet" state.
- Keep `me()` in step after a write, so the header and the page never disagree.

**Ask first:**
- Any backend change. `PATCH /me` covers this feature; if something here seems
  to need a new endpoint, that is a signal the scope moved.
- Adding a field to the form that `updateMeSchema` does not accept.
- Extracting the avatar helper (it means touching the header).
- Deleting anything else under `src/app/pages/` — this spec authorizes exactly
  one demo page and one component tree.

**Never:**
- Send `email`, `role`, `status` or `branch_ids` to `PATCH /me`. All four are
  400s, and two of them are the reason the endpoint is shaped this way.
- Add a client-side role check that decides what the *server* allows. Role reads
  here keep pointless buttons off the screen; they are not the boundary.
- Re-fetch `GET /me` after a successful `PATCH /me` — the response already is
  the new identity.
- Introduce a camelCase mapping layer for wire types.
- Leave a demo component behind "in case it's useful".

## Success Criteria

Done when all ten acceptance criteria hold and:

1. `npx ng test --watch=false --browsers=ChromeHeadless` passes, including the
   new specs above.
2. `npm run build` succeeds with no new warnings.
3. Signed in as **staff**: `/account-settings` shows your name, no Role or
   Status control anywhere, and Save works.
4. Signed in as **admin**: same. No `GET /branches` on the wire for any role —
   the page makes no read of its own at all.
5. Editing your first name updates the header dropdown immediately, with exactly
   **one** request on the wire (`PATCH /me`, no follow-up `GET /me`).
6. `grep -ri "musharof\|pimjo" src/app` returns nothing under `pages/profile` or
   `shared/components/user-profile` — because neither directory exists.
7. The sidebar has no `User Profile` entry, and Account Settings still reaches
   the page.

## Decisions

Settled before implementation, recorded so they are not re-litigated mid-build:

- **`applyMe()`, not `refreshMe()`.** `SessionStore` gains a small public
  `applyMe(me: Me)` so the `PATCH /me` response becomes the cached identity
  directly. `refreshMe()` would cost a second `GET /me` and re-run the whole
  resolve for a payload already in hand. `applyMe` is documented as being for
  the `PATCH /me` response only, and it must leave `state()` alone — nothing
  this endpoint writes can change `role` or `status`.
- **One Edit button, on the identity card.** The info card below is read-only,
  even though it shows the same name. Two entry points into one modal is two
  places to keep in step for no gain.

## Open Questions

1. **Branch pagination.** `GET /branches` defaults to `limit: 20`
   (`MAX_LIMIT` is 100). The plan is one request at `limit: 100` and a
   "+N more" line if `meta.total` exceeds what came back. A staff member with
   >100 branch assignments is not a real case, but the line costs nothing.
2. **Avatar extraction** — see Code Style. Deferred, not overlooked.
3. **`.knowledge/components-app-header.md:136`** says Account Settings points at
   a demo page and "do not delete the link to tidy up the inconsistency; the
   missing page is the thing to fix." That note is resolved by this work and
   should be rewritten in the same pass — confirm you want the doc updated here
   rather than in a follow-up.
