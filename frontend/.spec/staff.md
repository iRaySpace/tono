# SPEC — features/staff

Staff account management for a signed-in school. An **admin** lists the roster,
invites a new person by email, edits their details, reassigns their branches,
and deactivates or reactivates them. **Staff cannot reach this screen at all** —
`profileRouter.use(requireAdmin)` gates every route in the module, so a staff
member gets a 403 on the very first read.

Status: **not built**. This document is the contract to build against.

Backend is already shipped and unchanged by this work. Every contract detail
here was read from source *and* cross-checked against the OpenAPI document.

| Fact | Read from |
| --- | --- |
| Routes, gates | `backend/src/modules/profile/profile.controller.ts` |
| Request bodies | `backend/src/modules/profile/profile.schema.ts` |
| Row shape | `backend/src/modules/profile/profile.types.ts` |
| Invite ordering, 409s, last-admin rule | `backend/src/modules/profile/profile.service.ts` |
| List ordering, `INVITE_FAILED` status | `backend/src/modules/profile/profile.repository.ts` |
| Response envelopes | `backend/src/common/response.ts`, `backend/src/docs/responses.ts` |
| Narrative | `backend/.knowledge/modules-profile.md` |

**`/docs` is now real.** The branch spec recorded that `localhost:8000/docs`
served the stock petstore initializer. That is fixed: `GET /docs/openapi.json`
returns a generated `Tono API` document built from the same Zod schemas
(`src/docs/paths/profile.docs.ts` → `registry`). It is therefore a legitimate
second source — but it is *generated from the schemas only*, so rules enforced
in the service (the staff-needs-a-branch 403, the last-admin 409) do not appear
in it, and one status is wrong there (§3, invite 502).

---

## 1. Objective

Give an admin the one screen where the people at their school are managed:
who works here, what they may do, and which branches they can see.

This is not a user directory. A row on this screen is an **authorization
decision** — `role` decides what someone may do and `branch_ids` decides what
they may see, both enforced server-side on the next request via
`invalidateProfile`. That is why the whole module is admin-only, why the invite
is transactional, and why "delete" is deactivation.

**Target users**

- **Admin** — full use of the screen.
- **Staff** — no access. They read themselves through `GET /me`, which is
  already how `SessionStore` works, and nothing else in this module.

**Out of scope:** editing your own profile from `/profile` (the TailAdmin demo
page still owns that route), resending an invite (no endpoint exists), and any
staff detail page.

---

## 2. Capability map (build order)

Six modules, each independently testable, in dependency order.

```
S1 read          service + table + filters + search + states + route
      │
      ├──────────────┬───────────────┬──────────────┐
      ▼              ▼               ▼              ▼
S2 invite       S3 edit         S5 status      S6 nav
      │                                       (sidebar entry)
      ▼
S4 branches     manage-branches modal (PUT), reuses S2's branch options
```

| id | Module | Depends on | Delivers |
| --- | --- | --- | --- |
| **S1** | `read` | — | `StaffService.list`, roster table, role/status/branch filters, client-side name search, loading/empty/error/forbidden states, `/staff` route |
| **S2** | `invite` | S1 | Invite modal, branch multi-select fed by `GET /branches`, `POST /profiles/invite` |
| **S3** | `edit` | S1 | Edit modal, `PATCH /profiles/:id` sending a diff |
| **S4** | `branches` | S2 | Manage-branches modal, `PUT /profiles/:id/branches` |
| **S5** | `status` | S1 | Deactivate confirm (`DELETE`), reactivate (`PATCH {status:'active'}`), the last-admin 409 |
| **S6** | `nav` | S1 | Sidebar `Staff` item |

S3, S5 and S6 are parallel with each other once S1 lands. S6 goes **last**
regardless — a menu entry pointing at a half-built page is worse than no entry.

S4 depends on S2 rather than S1 because the branch-options loader (fetch
`/branches`, map to `Option[]`, handle the failure) is built in S2 and reused
verbatim. Building S4 first would mean building that loader twice.

---

## 3. API contract

Base URL comes from `environment.apiUrl` via `apiInterceptor`; service code uses
root-relative paths (`/profiles`), never absolute. Every route below is
**`requireAdmin`** — there is no staff-scoped read anywhere in this module.

### `GET /profiles` — list the roster

Query (`profileQuerySchema`, `.strict()` — an unknown key is a 400):

| Param | Type | Notes |
| --- | --- | --- |
| `branch_id` | uuid | Who works at this branch. Admins have no `profile_branches` rows, so filtering by branch **excludes every admin** — that is correct, not a bug |
| `role` | `platform_admin` \| `admin` \| `staff` | Accepts a role you cannot *assign*; the invite/update schemas take only `admin` \| `staff` |
| `status` | `active` \| `inactive` | Omitted means both |

**Not paginated and no `q`.** The response is `{ data: ProfileWithBranches[] }`
with **no `meta`** (`unpagedList` in `src/docs/responses.ts`, `ok(res, profiles)`
in the controller). Two consequences the branch feature's shape does not cover:

- `unwrapList()` **must not be used** — it reads `envelope.meta` and would hand
  the page `meta: undefined`. Use `unwrapData<Profile[]>()`, which is already
  correct for `{ data: T }` where `T` is an array.
- There is nothing to paginate and no server-side search. §5 says what the
  screen does instead.

Ordering is `last_name` ascending (nulls last), then `created_at` ascending, and
the client **does not re-sort**. Re-sorting client-side means the order changes
when a filter round-trips, for no reason the viewer can see.

The list includes the **caller's own row**. That is load-bearing for §5's
self-protection rules.

### `POST /profiles/invite` — invite a staff member or a second admin

Body (`inviteProfileSchema`, `.strict()`):

| Field | Required | Rule |
| --- | --- | --- |
| `email` | ✅ | valid email, ≤ 320, trimmed and **lowercased server-side** |
| `first_name` | ✅ | trimmed, 1–80 |
| `last_name` | ✅ | trimmed, 1–80 |
| `middle_name` | — | ≤ 80, `""` → `null`, nullable |
| `phone_no` | — | `/^\+?[0-9][0-9\s\-().]{4,24}$/`, nullish |
| `role` | ✅ | `admin` \| `staff` — **never `platform_admin`** |
| `branch_ids` | — | uuid[], max 50, defaults to `[]` |

Plus a `.refine()`: **`role === 'staff'` requires at least one `branch_id`**,
reported on path `branch_ids`. The service re-checks it and answers **403**, and
the repository checks it a third time. Three layers on purpose — it is the one
invariant a join table cannot express as a constraint.

`branch_ids` for an **admin** must be sent as `[]` or omitted. Admins are never
branch-scoped; assigning them branches is meaningless, and `ProfileWithBranches.
branch_ids` being `[]` for an admin means "by design", not "none yet".

201 → `{ data: ProfileWithBranches }` with a `Location` header this client
ignores (the body already carries the row).

**Supabase owns the credential.** The invite email and the eventual password are
Supabase's; this app never handles either. There is no "resend invite" endpoint
and no way to see whether the invite was accepted — `status` is `active` from
the moment the row is written, so the roster cannot distinguish "invited" from
"signed in at least once". Say "Invite sent" and nothing stronger.

### `PATCH /profiles/:id` — edit, promote, demote, reactivate

Body is that object `.partial().strict()` plus **at least one key** — an empty
body is a 400, not a no-op. Fields: `first_name`, `middle_name`, `last_name`,
`phone_no`, `email`, `role`, `status`. `branch_ids` is **not** accepted here;
it has its own endpoint.

`email` is the **contact** address. Changing it does not change the login
credential, which lives in `auth.users` and only Supabase can change. The form
must say so, or someone will change it expecting the person's sign-in to move.

`{ "status": "active" }` is the way back from deactivation — the same call the
edit form makes, which is why S5's reactivate needs no new service method.

### `PUT /profiles/:id/branches` — replace the whole assignment set

Body `{ branch_ids: string[] }` (`.strict()`, max 50). **`PUT`, not `PATCH`:
replacing the set *is* the operation.** A checkbox list submits the complete
selection; server-side diffing is simpler and less racy than emitting add/remove
calls from here. Sending `[]` for a staff member is a **403**.

200 → the profile with its new assignments.

### `DELETE /profiles/:id` — deactivate, never delete

204. Sets `status = 'inactive'`; the row survives so that every class, session
and attendance record that will reference this person keeps resolving. Already
inactive → still 204 (the service returns early), so this is idempotent.

### `ProfileWithBranches` row

```ts
{ id, organization_id | null, first_name | null, middle_name | null,
  last_name | null, phone_no | null, email | null, role, status,
  created_at, updated_at, branch_ids: string[] }
```

**Do not retype this.** `core/me/me.types.ts` already declares exactly this
shape as `Profile` (it is what `/me` returns), along with `Role` and
`ProfileStatus`. `staff.types.ts` re-exports them and adds only the input types.
A second declaration is a second source of truth for the same wire contract.

Every name field is **nullable**, including `last_name` — the column allows it
and the list sorts on it with `nullsFirst: false`. A row rendered as
`` `${first} ${last}` `` prints "null null" for a profile created by some path
that did not set them. Render a fallback (§5).

### Branch options — `GET /branches`

S2 and S4 need a branch picker, which means a second endpoint from another
feature. **Reuse `BranchService`**, provided again in `STAFF_ROUTES`; it is
already route-provided rather than root, so a second provider is one array entry
and no duplicated HTTP code. Call `list({ page: 1, limit: 100 })`.

`limit` is capped at `MAX_LIMIT = 100` server-side. A school with more than 100
branches would silently get a truncated picker — recorded in §11 rather than
solved, because paging a picker for a case that does not exist yet is
speculative.

---

## 4. Project structure

Mirrors `features/branch` exactly: a lazy route file, feature-scoped services
provided by the route, types beside them, a page that owns all state, and
presentational children.

```
src/app/features/staff/
├── staff.routes.ts                STAFF_ROUTES, providers: [StaffService, BranchService]
├── staff.types.ts                 re-exports Profile/Role/ProfileStatus; adds
│                                  InviteStaffInput, UpdateStaffInput, StaffQuery
├── services/
│   └── staff.service.ts           list / invite / update / replaceBranches / deactivate
└── staff-list/
    ├── staff-list.page.ts         state: rows, filters, search, loading, error, modals
    ├── staff-list.page.html
    └── components/
        ├── staff-table/           presentational; @Input rows, @Output edit/branches/status
        ├── invite-staff-modal/    POST /profiles/invite
        ├── staff-form-modal/      PATCH /profiles/:id
        ├── manage-branches-modal/ PUT /profiles/:id/branches
        └── deactivate-staff-modal/ DELETE /profiles/:id + the last-admin 409
```

**Touched outside the feature, exhaustively:**

| File | Change |
| --- | --- |
| `app.routes.ts` | one lazy child under `AppLayoutComponent` |
| `shared/layout/app-sidebar/app-sidebar.component.ts` | one `NavItem`, `Staff`, directly below `Branch` |

Nothing else. No change to `shared/`, no change to `core/`, no new CSS — the
modal keyframes added by the branch feature already live in `src/styles.css`.

**Invite and edit are two components, not one.** The branch feature has a single
`branch-form-modal` keyed by `branch | null`, and that was right there because
create and update take the same eight fields. Here they diverge: invite has
`email` + `branch_ids` and no `status`; edit has `status`, cannot touch
`branch_ids`, and sends a diff. One component doing both would be a body of
`@if (isEdit)` with two disjoint field sets and two different submit paths.

**Manage-branches is its own modal**, on its own endpoint. An edit modal that
fired `PATCH` and then `PUT` could half-succeed — the name saved, the branch
change lost — and there is no honest way to report that in one dialog.

---

## 5. Behaviour and acceptance criteria

### S1 — `read`

- [ ] `/staff` renders a table: **Name, Email, Role, Branches, Status**.
- [ ] Name is `first_name middle_name last_name`, blanks skipped. When every
      name part is null, fall back to the email; when that is null too, `—`.
- [ ] `email` null → `—`. `phone_no` is not a column (it is in the edit modal).
- [ ] Role renders as a badge: `Admin` / `Staff` / `Platform admin`.
- [ ] Status renders as a badge: `Active` (success) / `Inactive` (grey).
- [ ] Branches renders the assigned branch **names**, resolved from the
      `GET /branches` options; an admin's empty `branch_ids` renders
      "All branches", not "—" or an empty cell. That is what `[]` means for an
      admin, and a blank cell reads as "not set up yet".
- [ ] A branch id with no matching branch in the options renders as `—` for that
      entry rather than throwing. Possible whenever the picker was truncated.
- [ ] Three filter controls — Role, Status, Branch — each re-requesting
      `GET /profiles` with the query params. Default: no filters, so both
      statuses show. They live behind a **`Filter` button** that opens a
      dropdown panel, not in a permanent row: Role and Status as radio rows,
      Branch as a select. Each pick applies immediately and leaves the panel
      open; there is no Apply button.
- [ ] Because a shut panel hides that a filter is on, the button carries a
      **count badge** of active filters, and the active filters are named in
      **removable chips** above the table. Both count server filters only —
      the search term has its own visible box.
- [ ] Clearing from inside the panel clears the filters **and** the search box,
      and its label says so.
- [ ] A search box filters the **loaded rows in memory** by name and email,
      case-insensitive. No debounce, no request — there is no `q` parameter.
- [ ] Rows are rendered in the order the server returned them.
- [ ] Skeleton rows on a load with nothing on screen; on a filter change with
      rows already showing, keep them dimmed and click-blocked with a spinner
      by the heading. Both patterns exist in `branches.page` — copy them.
- [ ] Zero rows, no filters → "No staff yet" + an Invite button.
- [ ] Zero rows *with* filters or a search term → "No staff match these
      filters" + a clear action.
- [ ] Request failure → inline error + Retry preserving the current filters;
      rows are cleared so a stale table never sits under an error banner.
- [ ] Filter requests go through **one `switchMap`**, so a slow early response
      cannot overwrite a newer one.

### S2 — `invite`

- [ ] Invite Staff button in the card header.
- [ ] Fields in order: First name*, Middle name, Last name*, Email*, Phone,
      Role* (select: Staff / Admin, default Staff), Branches (multi-select).
- [ ] Client validators mirror `inviteProfileSchema` exactly — 1–80 names, ≤ 320
      email, the loose phone regex, max 50 branches. A 400 means the two drifted.
- [ ] **Branches is required when Role is Staff** and disabled-with-explanation
      when Role is Admin. Switching Role from Staff to Admin clears the
      selection rather than silently sending it.
- [ ] The branch options load once when the modal opens. If that request fails,
      the modal shows the failure and disables submit for a staff invite — an
      invite that cannot name a branch cannot succeed.
- [ ] Blank optional fields are **omitted** from the body, not sent as `""`.
- [ ] `phone_no` is sent exactly as typed; the server normalizes to E.164.
- [ ] Submit disabled while in flight; no double-POST. A duplicated invite is
      not idempotent — it sends a second email.
- [ ] 201 → modal closes, list refetches with the current filters, success
      message reads "Invite sent to {email}".

### S3 — `edit`

- [ ] Row `⋯` menu → Edit. Clicking the row opens the same modal, with the
      actions cell stopping propagation (the branch table's pattern).
- [ ] Fields: First name, Middle name, Last name, Email, Phone, Role, Status.
- [ ] Helper text under Email: this is the contact address, not the sign-in.
- [ ] Body carries **only changed keys**; an unchanged form disables Save. An
      empty PATCH is a 400 and a press that silently closes the modal looks
      exactly like a save that happened.
- [ ] Clearing Middle name or Phone sends an explicit `null`, not an omission —
      the server reads absence as "leave it alone".
- [ ] `branch_ids` is never in a PATCH body.
- [ ] Reopening on a different person does not leak the previous values.

### S4 — `branches`

- [ ] Row `⋯` menu → Manage branches. Hidden for an admin row, whose branch set
      is meaningless.
- [ ] Multi-select seeded with the person's current `branch_ids`.
- [ ] Submitting an empty selection is blocked client-side with the server's own
      rule stated ("a staff member must be assigned at least one branch").
- [ ] Save disabled when the selection is unchanged — the whole set is sent
      every time, so an unchanged PUT is a pointless write and a cache
      invalidation.
- [ ] 200 → modal closes, list refetches. Copy notes the change takes effect on
      that person's next request.

### S5 — `status`

- [ ] Row `⋯` menu → Deactivate for an active person, Reactivate for an
      inactive one.
- [ ] Deactivate opens a confirm naming the person. Copy states what it does:
      they lose access on their next request, and their history is kept. It must
      **not** say "delete" — nothing is deleted.
- [ ] Reactivate is `PATCH { status: 'active' }` and needs no confirmation.
- [ ] 204 → modal closes, list refetches.
- [ ] **Neither action is offered on your own row**, and neither is Role in the
      edit modal. See §10 — this is the one place the UI is deliberately
      stricter than the server.

### S6 — `nav`

- [ ] A `Staff` item in the sidebar's main `navItems`, directly below `Branch`.
- [ ] `path: '/staff'`, no `subItems`, `routerLinkActive` highlights it.
- [ ] **Rendered only when `isAdmin()`.** Unlike Branches, staff cannot use this
      screen at all, so a visible entry is a link to a 403.
- [ ] Route is a child of `AppLayoutComponent`, inheriting `authGuard` and
      `appGuard`, with no `canActivate` of its own.
- [ ] Lazy via `loadChildren`, emitted as its own chunk.
- [ ] `title: 'Staff | Tono'`.

---

## 6. Error handling

Every failure arrives as an `ApiError` from `apiInterceptor`. Branch on
`status`, and tell same-status failures apart by **which call failed** — never
by matching on the message.

| Call | Status | Cause | UI |
| --- | --- | --- | --- |
| any | 400 | Client/server schema drift | Map `toIssues(details)` onto controls by the **last** path segment; unmatched → banner |
| `GET /profiles` | 403 | A staff member reached the screen | Full-page "This page is for admins." No Retry — retrying changes nothing. Should be unreachable once S6 hides the nav entry |
| `POST /invite` | 400 | Staff invite with no branches, path `branch_ids` | Field-level on the branch multi-select |
| `POST /invite` | 403 | Same rule, caught in the service | Same field-level message. **Two statuses, one cause** — handle both or the second one lands in a banner |
| `POST /invite` | 404 | A `branch_id` is not in this organization | "One of the selected branches is no longer available." + reload the options |
| `POST /invite` | 409 | Email already has a profile **here** | Field-level on `email`, using the server's message |
| `POST /invite` | 409 | Email belongs to an account in **another** organization | Field-level on `email`, server's message verbatim — it is the only text that explains a genuinely confusing situation |
| `POST /invite` | 502 | `INVITE_FAILED` — Supabase would not send | Banner + Retry. **Not** a field error; nothing the person typed is wrong |
| `PATCH /:id` | 409 | Demoting or deactivating the last active admin | The server's message verbatim: it names the remedy ("Promote someone else before changing this account.") |
| `PATCH` / `PUT` / `DELETE` | 404 | Gone, or not in this organization | "That account is no longer available." + refetch |
| `PUT /:id/branches` | 403 | Empty set for a staff member | Field-level on the multi-select |
| any | 429 | Rate limited | "Too many attempts. Please wait a few minutes." + retry |
| any | 0 / 5xx | `isTransient` | The message + a Retry action |

**Both invite 409s are field errors on `email`, and their messages differ.**
Render the server's, do not compose your own — "already has a profile here"
(fixable: find them in the roster) and "belongs to another organization"
(not fixable from here) lead to completely different next actions.

**The code is the contract, not the document.** `src/docs/paths/profile.docs.ts`
declares `422` for this path; `profile.repository.ts:215` throws
`new AppError('INVITE_FAILED', 502, …)`. **502 is what ships**, so that is what
this screen handles. The OpenAPI entry is stale and belongs to the backend to
fix — no client workaround. Nothing is special-cased for `422` either: any
invite failure that is not one of the field-mapped statuses above falls through
to the banner path, so a `422` would land there correctly without a branch of
its own.

---

## 7. Code style

Indistinguishable from `features/branch`. That is the bar.

- **Standalone components**, `imports: [...]` in the decorator. No NgModules.
- **`inject()`**, not constructor parameters.
- **Signals** for component state, `computed` for anything derived.
- **Reactive forms** over the shared inputs (`app-input-field`, `app-label`,
  `app-select`, `app-multi-select`). Never a bare `<input>` in a form.
- `MultiSelectComponent` **becomes** a `ControlValueAccessor` (T4 in
  `tasks/todo.md`) and is bound with `formControlName` like any other field.
  `SelectComponent` stays as it is — it takes `@Input() value` and emits
  `valueChange`, which a `setValue()` in the handler bridges fine, because a
  single string has no stale-seeding problem to solve. `/form-elements` renders
  both and is not edited.
- **`unwrapData()` in the service**, never in a component. `unwrapList()` is
  wrong for `/profiles` (§3).
- **Services provided by the route**, not `providedIn: 'root'`.
- **Templates use `@if` / `@for`** with `track`, not `*ngIf` / `*ngFor`.
- **Tailwind copied from `basic-table-three`**, dark-mode variants included.
  No new CSS files, no `styles` blocks.
- **Modals wrap `ui/modal`** and pass presentation through its `className`
  input. The entrance animation goes on the container, and the panel carries
  `max-h-[calc(100vh-4rem)] my-8` — the tall-modal clipping in the shared
  wrapper is still unfixed and the invite form is seven fields tall.
- **`snake_case` end to end.** It is the wire contract.
- **Comments explain why.** Document the non-obvious: the unpaged list, the
  two invite 409s, `branch_ids: []` meaning "all branches" for an admin, the
  self-protection rules. Leave the obvious alone.

---

## 8. Testing strategy

Karma + Jasmine, already configured (`npm test`). Existing suites pin
*decisions*, not rendering — match that.

**Unit — `staff.service.spec.ts`** (`HttpTestingController`)

- [ ] `list()` builds the query from `{ role, status, branch_id }` and omits
      every unset filter rather than sending an empty value.
- [ ] `list()` unwraps `{ data: [...] }` **with no `meta`** and returns the array.
- [ ] `deactivate()` treats 204 as success.
- [ ] `replaceBranches()` sends `PUT` — not `PATCH` — with the full set.

**Unit — `invite-staff-modal.spec.ts`**

- [ ] A staff invite with no branches never fires a request; the multi-select
      shows the error.
- [ ] Switching Role to Admin clears `branch_ids`, and the body carries `[]`.
- [ ] Blank optional fields are omitted, not sent as `""`.
- [ ] A loosely formatted phone (`0917 123 4567`) is sent **unmodified**.
- [ ] 409 lands on `email` with the server's message, for both 409 causes.
- [ ] 403 on invite is treated as the branch-required error, not a banner.
- [ ] 502 renders in the banner with a retry, leaving the form filled.

**Unit — `staff-form-modal.spec.ts`**

- [ ] Unchanged form → Save disabled and no request.
- [ ] Only changed keys are sent.
- [ ] Clearing Phone sends `phone_no: null`; an untouched Phone sends nothing.
- [ ] `branch_ids` is never in the body.
- [ ] 409 on the last admin renders the server's message verbatim.
- [ ] Role and Status controls are absent when editing your own row.

**Unit — `manage-branches-modal.spec.ts`**

- [ ] An empty selection is blocked before the request.
- [ ] An unchanged selection disables Save.
- [ ] The full set is sent, not a diff.

**Unit — `staff-table.component.spec.ts`**

- [ ] An admin row renders "All branches" for `branch_ids: []`.
- [ ] A staff row with an unknown branch id renders `—` for it and does not throw.
- [ ] A profile with all name parts null falls back to the email.
- [ ] Your own row offers neither Deactivate nor Reactivate.
- [ ] The `⋯` cell stops propagation so the menu survives the row click.

**Unit — `staff-list.page.spec.ts`**

- [ ] 403 on the list renders the admin-only state, not the error banner.
- [ ] The search box filters loaded rows and fires **no** request.
- [ ] A filter change does fire a request, and a stale response landing after a
      newer one is dropped.
- [ ] Retry re-runs the filters that failed.
- [ ] Server row order is preserved through a client-side search.

**Definition of done**

- [ ] `npm test` green, no regressions in the existing suites.
- [ ] `npm run build` clean.
- [ ] Verified against the live backend at `localhost:8000`: invite a staff
      member (real email — Supabase sends), the duplicate-email 409, reassign
      branches, demote-the-last-admin 409, deactivate and reactivate.

---

## 9. Boundaries

**Always**

- Read the contract from `backend/src/modules/profile/` before changing a
  request shape. `/docs` is generated from the schemas and misses every
  service-level rule.
- Keep client validators in lockstep with `profile.schema.ts`.
- Send `snake_case` exactly as the schema names it — `.strict()` is unforgiving.
- Reuse `Profile`, `Role` and `ProfileStatus` from `core/me/me.types.ts`.
- Treat the server as the authorization boundary. `isAdmin()` only keeps
  useless buttons off the screen.

**Ask first**

- Anything under `shared/` **beyond `MultiSelectComponent`**, which is granted:
  it is not a `ControlValueAccessor` and initialises from `defaultSelected` in
  `ngOnInit` only, and this feature fixes that at the source rather than
  remounting modals around it. Its existing `defaultSelected` / `selectionChange`
  inputs stay, so `/form-elements` is not edited. The other two known shared
  defects — `TableDropdownComponent`'s listener leak and `ui/modal`'s tall-content
  clipping — remain unscheduled.
- Adding a role guard to `core/guards/`. This screen is admin-only, which is a
  stronger case for one than Branches had, but it still needs a home in
  `destinations.ts`.
- Regrouping the sidebar into a "School" section. Deferred until Students lands.
- Extracting a shared table/filter abstraction. Two callers is not enough.

**Never**

- Send `organization_id` in a request body. It comes off the token.
- Send `platform_admin` as a `role`. The invite and update schemas reject it,
  and it is not a role a customer may assign.
- Send `branch_ids` in a `PATCH /profiles/:id` body. `.strict()` makes it a 400.
- Normalize or reformat a phone number client-side.
- Call this "delete" anywhere in the UI. It is deactivation, and the row stays.
- Assume a name field is non-null.
- Re-sort the roster client-side.

---

## 10. Decisions taken

| Decision | Chosen | Why |
| --- | --- | --- |
| Scope | Full module | User's call. The backend exposes all five operations |
| Search / paging | Client-side search, server-side filters, **no pagination** | The backend deliberately left this list unpaged — a school's staff list is small. Client-side paging would be furniture over an array we already hold entirely |
| Branch assignment | In the invite form; a separate modal for edit | One modal, one endpoint. `PATCH` + `PUT` in one dialog can half-succeed with no honest way to report it |
| Invite vs edit | Two components | Disjoint field sets and two submit paths. One component would be a body of `@if (isEdit)` |
| Sidebar | Standalone `Staff` item below `Branch`, admin-only | User's call. Grouping waits for Students |
| Self-protection | Hide Deactivate, Reactivate and Role on your own row | **Confirmed.** The server only stops you when you are the *last* admin. With a second admin present, deactivating or demoting yourself succeeds and locks you out on the next request, with no path back inside the app. Cheaper to not offer it than to explain it |
| Invite failure status | Handle **502**, follow the code | `profile.repository.ts:215` is what runs. The OpenAPI `422` is a stale annotation; a client that hedged against both would be encoding a backend documentation bug into two code paths |
| `MultiSelectComponent` | Made a `ControlValueAccessor` in `shared/` | Granted by the user. Working around it from outside means remounting every modal that uses it and trusting nobody ever swaps `@if` for CSS — the failure mode is a stale selection silently written to someone's branch assignments |
| Branch options | Reuse `BranchService`, provided again in `STAFF_ROUTES` | It is already route-provided; a second provider is one array entry versus a duplicated HTTP method |
| Admin `branch_ids: []` | Rendered "All branches" | `[]` means "not branch-scoped", and a blank cell reads as "not set up yet" |

---

## 11. Open questions

Each has a proposed default. Say nothing and it gets built that way.

| Question | Default | Change costs |
| --- | --- | --- |
| Does the roster show inactive staff by default? | Yes — no `status` filter is sent, so both show, with an Inactive badge. Hiding them makes reactivation undiscoverable | one filter default |
| Should the Branch filter appear at all, given it excludes every admin by construction? | Yes, with the label "Assigned to branch" and helper text saying admins are not listed | one control |
| More than 100 branches | Picker truncates silently. Not solved | a paging loop in the options loader |
| Avatar column | Not built. No avatar URL exists on `Profile`; `avatar-text` initials would be decoration on a five-column table | one cell |

## 12. What changed during the build

Built as nine tasks (`tasks/plan.md`). Everything in §5 shipped. The departures,
in the order they were decided — reasoning in `.knowledge/features-staff.md`.

**Build order**

- **The branch-options loader moved from S2 into the read screen.** §2 put it in
  `invite`, reasoning that S4 reuses what S2 builds. But §5 gave the read screen
  two uses of its own — the Branches column renders branch *names*, and the
  Branch filter is a dropdown of branches. Building the column against bare
  uuids and rewriting it in S2 would be two passes over one cell. The page owns
  the options; both modals consume what it already holds.
- **S1 `read` was built as three tasks**, not one: wiring, then the table and
  its states, then filters and search. §5 lists sixteen criteria for it.
- **One task belongs to no capability in §2** — `MultiSelectComponent` becoming
  a `ControlValueAccessor`. It is not part of this feature; it is a defect this
  feature is the first to hit.

**Behaviour**

- **"Toast" is an inline notice.** §5 says the invite success "reads
  'Invite sent to {email}'". There is no toast service in this app, so it
  renders in the card, the pattern `branches.page` established. Wording
  unchanged.
- **The invite 404 lands on the multi-select, not in a banner.** §6's table gives
  the copy but not the placement. It names branches, so it belongs on the field
  that holds them; the page reloads its options at the same time.
- **The edit form guards "required" conditionally.** §5 lists the seven editable
  fields but not their validators. `first_name`, `last_name` and `email` use a
  `clearGuard` that refuses only to *blank out* an existing value, rather than
  `Validators.required`. §3 says every name column is nullable — a hard
  `required` would block editing the phone number of anyone whose surname was
  never set, which is a row §3 says exists.
- **Role and Status are also withheld on a `platform_admin` row**, not just on
  your own. §5's rule covers `isSelf`; the extra case follows from §3, where
  both write schemas accept only `admin | staff`, so the select has no option to
  offer.
- **Reactivate failures get their own banner.** §5 gives reactivate no dialog,
  which left its failures nowhere to be reported. The page grew an `actionError`
  region for that one action.
- **The three filters moved behind a `Filter` dropdown after the build.**
  §5 originally said only that three controls exist. The human asked for
  TailAdmin's support-tickets pattern once the screen was working, so the
  permanent filter row became a button, a panel, a count badge and chips
  (`tasks/todo.md` T10). Nothing about the requests changed — same `setFilter`,
  same `switchMap`, same query params. Three decisions the panel forced:
  Role and Status are **radios, not selects**, because a native select popup
  inside a panel that closes on an outside `mousedown` is a browser-behaviour
  bet (Branch stays a select — it can hold 100 options); there is **no Apply
  button**, which would mean draft filter state beside `query()` and two
  sources of truth for three values; and Escape/`aria-expanded`/focus-return
  are wired **on this page**, not into the shared `ui/dropdown`, whose five
  other callers are menus and do not want a form panel's semantics.
- **The manage-branches "unchanged" check ignores order.** §5 says Save is
  disabled when the selection is unchanged; it does not say what unchanged
  means. The picker appends in click order and the server returns its own, so
  comparing arrays positionally would report a change for a set nobody touched.

**Outside the feature**

- **§4's "touched outside the feature, exhaustively" was wrong by one line.**
  It lists a single `NavItem` in `app-sidebar.component.ts`. Adding an
  admin-only entry safely first required removing positional submenu keys from
  the whole sidebar — a stable `NavItem.id`, no `$index` in either nav loop,
  and both `toggleSubmenu` and `setActiveMenuFromRoute` keyed off it. `isAdmin`
  flips after first render, so the nav list genuinely changes length underneath
  an open submenu. The sidebar also gained its first spec.

- **`MultiSelectComponent` had two undefined Tailwind classes.** Beyond §12's
  `ControlValueAccessor` entry: the selected-option row used `bg-primary/10`
  and the list used `max-h-select`, neither defined in `@theme`, so an
  already-assigned branch looked unselected and a long list did not scroll.
  Replaced with brand tokens, `max-h-60` and a tick. Affects `/form-elements`,
  the invite modal and the manage-branches modal alike.

**Not done**

- Every manual browser check. Nothing in this feature has run against the live
  backend — see `tasks/todo.md` and the Open section of
  `.knowledge/features-staff.md`.

## Related

- `backend/.knowledge/modules-profile.md` — the invite ordering, cache
  invalidation, the last-admin rule
- `.knowledge/features-branch.md` — the table, modal and loading patterns this
  copies, and the two shared-component defects still open
- `.spec/branch.md` — the spec this one is shaped after
