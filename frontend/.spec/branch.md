# SPEC — features/branch

Branch management for a signed-in school. An **admin** can list, search, add,
edit and delete branches; a **staff** member sees the same table narrowed to
their own assignments and no write controls at all.

Status: **built** (uncommitted). 89 tests passing, `ng build` clean. Manual
browser verification is still outstanding — the checklist lives at the bottom of
[`tasks/todo.md`](../tasks/todo.md).

Checked boxes below were verified by an automated test or by the build. Anything
that needs a signed-in browser is called out as such rather than checked. §12
records where the build departed from this document.

Backend is already shipped and unchanged by this work. Every contract detail
here was read from source, not from `/docs` — the Swagger page at
`localhost:8000/docs` serves the stock `swagger-initializer.js` still pointing
at petstore, so the rendered page is not this API. Sources of truth:

| Fact | Read from |
| --- | --- |
| Routes, gates | `backend/src/modules/branch/branch.controller.ts` |
| Request bodies | `backend/src/modules/branch/branch.schema.ts` |
| Row shape | `backend/src/modules/branch/branch.types.ts` |
| Create/update/delete rules | `backend/src/modules/branch/branch.service.ts` |
| Scoping, 403-vs-404 | `backend/.knowledge/modules-branch.md` |

---

## 1. Objective

Give an admin a place to manage the physical locations of their school without
leaving the app, and give staff a read-only view of the branches they are
assigned to.

Branches are not an address book. `profile_branches` makes a branch the
**scoping unit for staff**, so a row created here decides what other people can
see. That is why creation is admin-only on the backend and why deletion is a
hard delete refused while anyone is enrolled.

**Target users**

- **Admin** — the person who created the school during onboarding. Full CRUD.
- **Staff** — front desk and teachers. Read-only, scoped to assignments.

**Out of scope for this spec:** `GET /branches/:id/students` (the roster at a
branch), assigning staff to branches, and any branch detail page. The roster
endpoint exists and is deliberately left for the student module.

---

## 2. Capability map (build order)

Five modules, each independently testable, in dependency order. Later modules
depend only on earlier ones.

```
B1 role            SessionStore.role / isAdmin        (core/, no UI)
      │
      ├──────────────┐
      ▼              ▼
B2 read          B5 nav            list + service + page   |  sidebar entry + route
      │
      ▼
B3 create        modal + form + POST
      │
      ▼
B4 write         edit (PATCH) + delete (DELETE)
```

| id | Module | Depends on | Delivers |
| --- | --- | --- | --- |
| **B1** | `role` | — | `role` and `isAdmin` on `SessionStore` |
| **B2** | `read` | B1 | `BranchService.list`, table, search, pagination, empty/error states |
| **B3** | `create` | B2 | Add Branch modal, `POST /branches`, row appears |
| **B4** | `write` | B3 | Edit modal (`PATCH`), delete confirm (`DELETE`), 409 handling |
| **B5** | `nav` | B2 | Sidebar `Branch` item, `/branches` route under `AppLayoutComponent` |

B5 can land any time after B2; it is listed last because a menu entry pointing
at a half-built page is worse than no menu entry.

**Two corrections made during planning** (see `tasks/plan.md`):

- **B2 does not depend on B1.** Nothing in the read path branches on role — the
  table, columns, search and paging are identical for both, and `GET /branches`
  is scoped *server-side*. The only role-dependent element is the Add button,
  which belongs to B3. `role` was therefore built as task 4, immediately before
  the first thing that renders because of it, instead of sitting unused.
- **B5 was split.** The *route* landed first (task 1) so there was something to
  open; the *sidebar entry* landed last (task 8) so no menu item ever pointed at
  a half-built page. The original reasoning held for the menu, not the route.

---

## 3. API contract

Base URL comes from `environment.apiUrl` via `apiInterceptor`; service code uses
root-relative paths (`/branches`), never absolute.

### `GET /branches` — both roles, scoped per caller

Query (`branchQuerySchema`, `.strict()`):

| Param | Type | Default |
| --- | --- | --- |
| `page` | int ≥ 1 | 1 |
| `limit` | int ≥ 1, ≤ `MAX_LIMIT` | backend default |
| `q` | string 1–120, searches `branch_name` + `city_town` | — |

Returns `ListEnvelope<Branch>` → `unwrapList()` → `{ items, meta }`.

Admin sees every branch in the organization. Staff see only their assignments;
a staff account with **zero** assignments gets a `ForbiddenError` (403), not an
empty list. That is a real state the UI must render — see §6.

### `POST /branches` — `requireAdmin`

Body (`createBranchSchema`, `.strict()` — an unknown key is a **400**, so send
exactly these fields and no others):

| Field | Required | Rule |
| --- | --- | --- |
| `branch_name` | ✅ | trimmed, 1–120 |
| `line_1` | ✅ | trimmed, 1–200 |
| `city_town` | ✅ | trimmed, 1–120 |
| `province` | ✅ | trimmed, 1–120 |
| `phone_no` | — | `/^\+?[0-9][0-9\s\-().]{4,24}$/` — loose on purpose |
| `email` | — | valid email, ≤ 320, lowercased server-side |
| `line_2` | — | ≤ 200, `""` → `null` |
| `zip_code` | — | ≤ 20, `""` → `null` |
| `country` | — | **never sent by this UI** — see below |

201 → `DataEnvelope<Branch>`.

**`country` is deliberately omitted from the form.** The service falls back to
`organization.default_country`, and the frontend cannot know that value —
`GET /me` returns a *narrowed* organization with no `default_country`
(`core/me/me.types.ts`). A free-text country box here would let someone type
"PH" where the org holds "Philippines", and `dialingCode()` looks the country up
by lowercased full name against a 16-entry map. A miss returns `null`, which
makes `normalizePhone` reject an otherwise valid local number. Omitting the
field is strictly better than guessing at it.

**Phone is normalized server-side.** `0917 123 4567` is accepted and stored as
`+639171234567`. The client validates *shape* only and must not pre-format.

### `PATCH /branches/:id` — `requireAdmin`

Body is `createBranchSchema.partial().strict()` plus **at least one key** — an
empty body is a 400, not a no-op. Send only changed fields: the service
distinguishes "not sent" from "sent as null" with `!== undefined` checks.

A staff member hitting this gets **403, not 404** — the branch is in their own
organization and only their role is the problem.

### `DELETE /branches/:id` — `requireAdmin`

204 on success. **409** while any active enrollment remains, with a message
naming the count. Hard delete; there is no undo.

### `Branch` row

```ts
{ id, organization_id, branch_name, phone_no | null, email | null,
  line_1, line_2 | null, city_town, province, zip_code | null,
  country, created_at, updated_at }
```

---

## 4. Project structure

Mirrors `features/onboarding`: a lazy route file, a feature-scoped service
provided by the route (not root), types next to them, page + components.

```
src/app/features/branch/
├── branch.routes.ts               BRANCH_ROUTES, providers: [BranchService]
├── branch.types.ts                Branch, CreateBranchInput, UpdateBranchInput, BranchQuery
├── services/
│   └── branch.service.ts          list / create / update / remove
└── branches/
    ├── branches.page.ts           state: rows, meta, query, loading, error
    ├── branches.page.html
    └── components/
        ├── branch-table/          presentational; @Input rows, @Output edit/delete
        ├── branch-form-modal/     create + edit, one component, @Input branch | null
        └── delete-branch-modal/   confirm + the 409 message
```

**Touched outside the feature (kept minimal and listed exhaustively):**

| File | Change |
| --- | --- |
| `core/auth/session.store.ts` | add `role` + `isAdmin` computed signals (B1) |
| `app.routes.ts` | one lazy child under `AppLayoutComponent` (B5) |
| `shared/layout/app-sidebar/app-sidebar.component.ts` | one `NavItem` (B5) |
| `src/styles.css` | modal entrance keyframes (added later, §12) |
| `shared/components/common/table-dropdown/` | `strategy: 'fixed'` (added later, §12) |

The last two were not foreseen when this was written; both are recorded in §12.

**`basic-table-three` is copied, not imported.** The user named it as the
reference, and it is the right visual template — card shell, search box, badge
column, `⋯` row dropdown, pagination footer. But it is a TailAdmin demo with
hardcoded `transactionData` and client-side paging. `branch-table` reproduces
its markup and Tailwind classes against real inputs and server-side paging. The
demo component stays untouched: `/basic-tables` still renders it.

---

## 5. Behaviour and acceptance criteria

### B1 — `role`

- [x] `SessionStore.role` → `Role | null`, from `me()?.profile.role`.
- [x] `SessionStore.isAdmin` → `role === 'admin' || role === 'platform_admin'`,
      via the exported pure `isAdminRole()`.
- [x] Both are `computed`, consistent with `organization` / `isSuspended`.
- [x] Null while `me()` is null; no screen reads them before `ready`.

### B2 — `read`

- [x] `/branches` renders a table: **Name, Address, City / Province, Phone, Email**.
- [x] Address column shows `line_1`, with `line_2` beneath when present.
- [x] `phone_no` / `email` null → `—`, never a blank cell.
- [x] Search box filters via `q`, **debounced 300 ms**, resets to `page: 1`.
- [x] Pagination is **server-side**, driven by `meta.total` / `meta.limit` — not
      `slice()` on a local array as the demo does.
- [x] Loading state on first load; the table does not flash empty. *Split later
      into two states — skeleton on first load, dimmed rows plus a spinner on
      every load after it. See §12.*
- [x] Zero rows and no `q` → "No branches yet" + (admin only) an Add button.
- [x] Zero rows *with* a `q` → "No branches match …" + a clear-search action.
- [x] Request failure → inline error + Retry, preserving the current query.
- [x] *Added:* rows are cleared on failure, so a stale table never sits under an
      error banner looking like live data.
- [x] *Added:* concurrent requests go through one `switchMap`, so a slow early
      response cannot overwrite a newer one.

### B3 — `create` (admin only)

- [x] Add Branch button is rendered **only when `isAdmin()`**.
- [x] Opens the shared `ModalComponent`; Escape and backdrop close it.
- [x] Fields in order: Name*, Address line 1, Address line 2, City / Town*,
      Province*, ZIP, Phone, Email. No country field (§3).
- [x] Client validators mirror the Zod schema exactly, so a 400 means the two
      drifted — same rule as `organization-form`.
- [x] Submit disabled while in flight; no double-POST.
- [x] 201 → modal closes, list refetches at the current page, success message.
- [x] Optional fields left blank are **omitted from the body**, not sent as `""`
      (`.strict()` tolerates absence, and `""` would round-trip to `null`).
- [x] *Added:* the panel animates in — see §12.

### B4 — `write` (admin only)

- [x] Row `⋯` menu offers Edit and Delete, rendered only when `isAdmin()`.
- [x] Edit reuses `branch-form-modal` seeded with the row.
- [x] *Added:* clicking anywhere else on the row opens the same modal, with
      keyboard access and without hijacking the `⋯` menu.
- [x] PATCH body carries **only changed fields**; unchanged form → Save disabled.
- [x] Delete asks for confirmation naming the branch. Copy states it is permanent.
- [x] 409 on delete → the backend's own message ("still has N active
      enrollment(s)…") rendered in the modal; the modal stays open and the row
      stays in the table.
- [x] 204 → modal closes, list refetches.
- [x] *Added:* the demo dropdown's menu buttons carry no click binding at all —
      `branch-table` wires its own. See §12.
- [x] *Added:* deleting the last row of the last page steps back a page rather
      than stranding the viewer on one that no longer exists.

### B5 — `nav`

- [x] A `Branch` item in the sidebar's main `navItems`, above `Forms`.
- [x] `path: '/branches'`, no `subItems`, `routerLinkActive` highlights it.
- [x] Route is a child of `AppLayoutComponent`, inheriting `authGuard, appGuard`.
- [x] Lazy-loaded via `loadChildren` — emitted as its own `branch-routes` chunk.
- [x] `title: 'Branches | Tono'` — Tono naming, not the TailAdmin demo titles.

---

## 6. Error handling

Every failure arrives as an `ApiError` from `apiInterceptor`. Branch on
`status`, mirroring `organization-form.component.ts`.

| Status | Cause | UI |
| --- | --- | --- |
| 400 | Client/server schema drift | Map `toIssues(details)` onto controls by the **last** path segment (`body.branch_name` → `branch_name`); unmatched → banner |
| 401 | — | Not handled here. The interceptor deliberately does not redirect; `SessionStore` owns session state |
| 403 on `GET` | Staff with **zero** branch assignments | "No branches assigned to you yet / Ask an admin at your school to assign you to a branch." Not an error banner, and no Retry — retrying changes nothing |
| 403 on write | Staff reached a write path | Banner with the server's message. Should be unreachable: the controls are hidden |
| 404 | Branch gone or not visible to this caller | "That branch is no longer available." + refetch the list |
| 409 on create | Duplicate `branch_name` in the org, case-insensitive | Field-level on `branch_name`: "A branch with that name already exists." |
| 409 on delete | Active enrollments remain | The server's message verbatim — it names the count, which is the useful part |
| 429 | Rate limited | "Too many attempts. Please wait a few minutes." + retry |
| 0 / 5xx | `isTransient` | The message + a Retry action |

Two different 409s exist and they are told apart by **which call failed**, not by
matching on the message — the same discipline `onConflict` uses in
`organization-form`, for the same reason.

---

## 7. Code style

Follow what is already here; the codebase is consistent and the new feature
should be indistinguishable from `features/onboarding`.

- **Standalone components**, `imports: [...]` in the decorator. No NgModules.
- **`inject()`**, not constructor parameters, in anything new.
- **Signals** for component state; `computed` for anything derived.
- **Reactive forms** over the shared `ControlValueAccessor` inputs
  (`app-input-field`, `app-label`). Never a bare `<input>` in a form.
- **`unwrapData()` / `unwrapList()`** in the service. Never in a component,
  never in the interceptor.
- **`BranchService` is provided by the route**, not `providedIn: 'root'` — it is
  alive only while the feature is, exactly like `OnboardingService`.
- **Templates use `@if` / `@for`** with `track`, not `*ngIf` / `*ngFor`.
- **Tailwind classes copied verbatim** from `basic-table-three`, dark-mode
  variants included. No new CSS files, no `styles` blocks.
- **Comments explain *why*.** This codebase's comments carry real reasoning
  (see `api.interceptor.ts` on why it does not redirect on 401). Match that bar:
  document the non-obvious — the omitted `country`, the two 409s, the 403 that
  means "no assignments" — and leave the obvious alone.
- **Field names stay `snake_case`** end to end. They are the wire contract; a
  camelCase mapping layer would be a second source of truth for no gain.

---

## 8. Testing strategy

Karma + Jasmine, already configured (`npm test`). The existing suites
(`guards.spec.ts`, `destinations.spec.ts`, `session.store.spec.ts`) are the
model: they pin *decisions*, not rendering.

**89 tests pass**, up from a 29-test baseline. Where a test ended up differing
from the plan below, the actual home is noted — the body a request carries is a
property of the form, not of the one-line service method that posts it.

**Unit — `branch.service.spec.ts`** (`HttpTestingController`)

- [x] `list()` builds the query string from `{ page, limit, q }` and omits `q` when empty.
- [x] `list()` also omits a whitespace-only `q`, and trims the one it sends.
- [x] `list()` unwraps to `{ items, meta }`.
- [x] `create()` omits blank optional fields rather than sending `""`
      — *lives in `branch-form-modal.spec.ts`; the service posts what it is handed.*
- [x] `update()` sends only changed keys and never an empty body — *same, in the form spec.*
- [x] `remove()` treats 204 as success — *lives in `delete-branch-modal.spec.ts`.*

**Unit — `branch-form-modal.spec.ts`**

- [x] Validators reject over-length `branch_name` (121 chars) before any request fires.
- [x] A loosely formatted phone (`0917 123 4567`) is accepted and sent **unmodified**.
- [x] 409 lands on the `branch_name` control, not the banner.
- [x] 400 issues map by last path segment, with a banner fallback when nothing matches.
- [x] Edit mode with no change produces no request, and Save is disabled.
- [x] Clearing an optional field sends an explicit `null`, not an omission.
- [x] Neither `country` nor `organization_id` is ever in the body.
- [x] Reopening on a different branch does not leak the previous values.

**Unit — `branch-table.component.spec.ts`** *(not in the original plan)*

- [x] A row click opens the branch; the `⋯` cell stops the click so the menu stays usable.
- [x] Rows are inert, untabbable and unlabelled for someone who cannot edit.
- [x] Enter opens a row; Space opens it without scrolling the page.

**Unit — `delete-branch-modal.spec.ts`** *(not in the original plan)*

- [x] 409 renders the server's message verbatim and emits nothing.
- [x] 404 reads as "no longer available".
- [x] A previous refusal clears when the modal reopens.

**Unit — `branches.page.spec.ts`**

- [x] Search debounces and resets to page 1.
- [x] 403 on list renders the "no assignments" state, **not** the error banner —
      the distinction this feature is most likely to get wrong.
- [x] `isAdmin()` false hides Add and the row `⋯` menu; rows still render.
- [x] A stale response landing after a newer one is dropped.
- [x] Retry re-runs the query that failed rather than resetting to page 1.
- [x] Deleting the last row of a page steps back one page.

**Unit — `session.store.spec.ts`** (extended)

- [x] `isAdminRole(null)` is false — the store itself is not constructed, see §12.
- [x] `platform_admin` counts as admin; `staff` does not.

**Definition of done**

- [x] `npm test` green — 89 passing, no regressions in `guards.spec.ts`,
      `destinations.spec.ts`, `session.store.spec.ts`.
- [x] `npm run build` clean.
- [ ] **Outstanding:** the flow verified against the live backend at
      `localhost:8000` — create, edit, delete, and a delete refused by a 409.
      Needs a browser and a signed-in session; the database has no branches yet,
      so the first create is what unlocks the rest. Checklist in `tasks/todo.md`.

---

## 9. Boundaries

**Always**

- Read the contract from `backend/src/modules/branch/` before changing a
  request shape. `/docs` is not the API.
- Keep client validators in lockstep with `branch.schema.ts`.
- Hide write controls behind `isAdmin()` *and* let the backend be the real gate.
- Send `snake_case` exactly as the schema names it — `.strict()` is unforgiving.

**Ask first**

- Adding a `role` guard or any new guard to `core/guards/`. B1 adds two computed
  signals and no guard; a route-level admin gate is a different decision and
  would need a home in `destinations.ts`.
- Adding a `country` field, which needs `default_country` exposed on `GET /me` —
  a backend change.
- Touching `basic-table-three` or anything else under `shared/components/`.
  **One exception was granted:** `TableDropdownComponent` gained
  `strategy: 'fixed'` after the clipped row menu was reported. It is a one-option
  bug fix that also repairs six other tables; its sibling defect, the listener
  leak, was deliberately left alone rather than bundled in.
- Extracting a shared table/pagination abstraction. Not now: one caller.

**Never**

- Modify `apiInterceptor` to redirect on 401. A 401 from `/me` is load-bearing
  signal for `SessionStore`, and a bounce there makes `unprovisioned`
  unreachable.
- Send `organization_id` in a request body. It comes off the token; a tenant id
  in a body is the classic multi-tenant leak.
- Normalize or reformat a phone number client-side. The service owns that, and
  two normalizers means two answers.
- Delete a branch without confirmation. It is a hard delete with no undo.
- Retype the row shape. `Branch` mirrors `branch.types.ts` field for field.

---

## 10. Decisions taken

| Decision | Chosen | Why |
| --- | --- | --- |
| Scope | Full CRUD | User's call. Backend already exposes all four |
| Add UX | Modal | Shared `ModalComponent` exists; table stays in view; no extra route to guard |
| Staff | Read-only, no Add | Matches the backend exactly — no dead UI, no surprise 403 |
| Paging | Server-side | Backend paginates; the demo's `slice()` would lie past page 1 |
| `country` | Omitted | Frontend cannot read `default_country`; a wrong value breaks `dialingCode` |
| Table | Copy `basic-table-three` | Demo owns `/basic-tables`; forking avoids rewriting a shared component |

## 11. Open questions — resolved by default

All three went unanswered and were built at the proposed default. Each is a
one-line change if you want it different.

| Question | Built as | Change costs |
| --- | --- | --- |
| Column set | Name / Address / City-Province / Phone / Email. No badge column — `Branch` has no status field to badge | one template |
| Sidebar placement | Main `navItems`, above `Forms`. Once Students and Staff exist it probably heads a "School" group instead | one array entry |
| Page size | `PAGE_SIZE = 10` in `branches.page.ts` | one constant |

## 12. What changed during the build

Everything here is a departure from the document above, or something it did not
anticipate. The reasoning lives in `.knowledge/features-branch.md`.

**Corrections to this spec**

- **The capability map's B1 → B2 dependency was wrong**, and B5 needed splitting.
  See the note in §2.
- **The 403 copy changed** from "You have not been assigned to a branch yet" to
  "No branches assigned to you yet", with no Retry button. §6 updated.

**Found in the code being copied** — both pre-existing, both in `shared/`, which
§9 puts under *ask first*, so both are flagged rather than fixed:

- **The demo's row menu is inert.** `basic-table-three.component.html:74+` gives
  its "View More" and "Delete" buttons **no click binding**, and its
  `handleViewMore` / `handleDelete` methods are never called from the template.
  Copying that markup verbatim, as §4 directs, yields a menu that opens and does
  nothing. `branch-table` emits instead.
- **`TableDropdownComponent` leaks a document listener per instance.** It adds
  `this.close.bind(this)` on init and removes `this.close.bind(this)` on
  destroy — `.bind()` returns a new function each call, so nothing is ever
  removed. Already affects `/basic-tables`; with 10 rows and server-side paging
  it is 10 more listeners per page change. Three-line fix, **still not applied**.
- **`TableDropdownComponent`'s menu was clipped by its own table** — Popper's
  default `absolute` strategy makes the menu a descendant of the
  `overflow-x-auto` wrapper every table uses, so it opened inside the scroll box
  and was cut off. **Fixed on request** with `strategy: 'fixed'`; see §9.

**Decisions this spec did not cover**

- **`isAdminRole()` is a pure exported function**, tested directly. §8 implied a
  `TestBed` test of `SessionStore`, but `session.store.spec.ts` deliberately
  never constructs the store — it injects `SUPABASE` and starts listening to
  auth events, so testing two computed signals would have meant standing up a
  Supabase double. The existing file's convention won.
- **The search debounce runs off an explicit `Subject`**, not
  `toObservable(searchTerm)`. `toObservable` is backed by an effect, so the
  debounce only starts once change detection flushes it. The first version used
  it and the test failed with the request never firing — a real bug, not a test
  artefact.
- **All requests share one `switchMap`**, so a slow early response cannot
  overwrite a newer one.
- **Modal entrance animation** (added on request): the panel rises and scales
  over 180 ms, the backdrop fades. Keyframes live in `src/styles.css` and are
  applied by the two branch modals only — `ui/modal` is shared with the demo
  screens, so animating it there would have changed every modal in the app.
  The class goes on the modal's **container**, reached through `ui/modal`'s
  `className` input; animating an inner wrapper instead moved the content while
  the panel around it stayed still, which read as a glitch.
  `prefers-reduced-motion` collapses the duration to 1 ms.
- **The tall form was being clipped at the top.** `ui/modal`'s wrapper is
  `flex items-center` *and* `overflow-y-auto`, the combination where an
  over-tall flex child overflows above the scroll origin and cannot be scrolled
  back to. The eight-field form hits it on a laptop viewport. Fixed from the
  outside rather than in the shared component: the panel is capped at
  `max-h-[calc(100vh-4rem)]` with `my-8`, so it always fits and centring works
  as intended. The inner `overflow-y-auto` was removed at the same time — two
  nested scroll areas meant the wrong one moved.

**Added on request**

- **A second loading state.** §5 asked only that the table not flash empty on
  first load, which the original single `loading()` flag satisfied — but it also
  swapped the whole table out on every debounce pause while typing. Now
  `isInitialLoad` renders skeleton rows and `isRefreshing` keeps the current
  rows, dimmed and click-blocked, with a spinner by the heading.

- **Clicking a row opens the Edit modal.** Chosen over a `/branches/:id` detail
  page — §1 had put that out of scope, and its real justification is the student
  roster, which belongs to the student module. Admin-only, and the actions cell
  stops propagation so the `⋯` menu is still usable.

**Still unbuilt**

- Manual verification against the live backend (§8).
- The `TableDropdownComponent` fix, pending your call.

## Related

- `backend/.knowledge/modules-branch.md` — scoping, the 403-vs-404 rule
- `.knowledge/features-onboarding.md` — the `core/` plumbing this reuses
- `features/onboarding/create-organization/` — the form pattern being followed
