# features/branch

**Purpose:** Manage a school's physical locations. Admins list, search, add, edit and delete branches; staff see the same table narrowed to their own assignments with no write controls. A branch is the scoping unit for staff, not an address book entry.

## Files
- `src/app/features/branch/branch.routes.ts` — lazy; provides `BranchService` at route level
- `src/app/features/branch/branch.types.ts` — mirrors `../../backend/src/modules/branch/` field for field
- `src/app/features/branch/services/branch.service.ts` — the five calls
- `src/app/features/branch/branches/branches.page.ts` / `.html` — owns rows, meta, query, loading, error, modals
- `src/app/features/branch/branches/components/branch-table/branch-table.component.ts` — presentational; rows in, `edit`/`remove` out
- `src/app/features/branch/branches/components/branch-form-modal/branch-form-modal.component.ts` — create **and** edit, keyed by `branch`
- `src/app/features/branch/branches/components/delete-branch-modal/delete-branch-modal.component.ts` — confirm + the enrollment refusal
- `src/app/shared/components/common/table-dropdown/table-dropdown.component.ts` — gained `strategy: 'fixed'` in this pass
- `src/styles.css` — `modal-panel-in` keyframes
- `src/app/core/auth/session.store.ts` — two computed signals (`isAdmin`, `isAdminRole()`)

## Entry points
- `BRANCH_ROUTES` — lazy child of `AppLayoutComponent`; no `canActivate` of its own
- `BranchesPage` — the only stateful piece; table and modals are presentational
- `BranchService` — `list`, `create`, `update`, `remove`
- `isAdminRole(role)` — exported pure function, tested directly

## Dependencies
- Internal: `core/http/*` (interceptor, `unwrapList`), `core/auth/session.store.ts`, `shared/components/ui/modal`, `shared/components/common/table-dropdown`
- External: `GET/POST/PATCH/DELETE /branches`

## How it connects
- `app.routes.ts` and `app-sidebar.component.ts` each gained one line
- Page owns state → table renders rows and emits → page opens modals → service calls the API → page refetches
- Search (debounced 300 ms), paging and retry all go through **one `switchMap`**
- `authGuard` + `appGuard` on the layout route cover this screen

## Gotchas
- **A 403 from `GET /branches` is not an error.** `branches` is the one table where the branch column is the primary key, so a staff account with zero assignments makes `applyScope` throw `ForbiddenError`. The page forks on `status === 403` into a `notAssigned` state with no Retry — retrying changes nothing. Has its own test.
- **Two 409s mean unrelated things:** `POST`/`PATCH` = name taken in this org; `DELETE` = students still enrolled. Told apart by **which call failed**, never by matching the message. The delete refusal renders verbatim because the server's message names the enrollment count.
- **No country field.** The server falls back to `organization.default_country`, which this app cannot read (`/me` returns a narrowed organization). Free text would break phone normalization on a field the person filled in correctly — `dialingCode()` matches a lowercased full country *name* against a 16-entry map.
- Absence vs `null`: an omitted key means "leave the column alone", explicit `null` means "clear it". `patchFor()` sends only what moved; `canSave` runs the same diff so an unchanged edit cannot be submitted (a press that just closes the modal looks exactly like a save).
- Phone is validated against the server's own `PHONE_INPUT_REGEX` and sent **exactly as typed** — a second normalizer would be a second answer to the same question.
- **Two loading states.** `isInitialLoad` (skeleton rows) vs `isRefreshing` (rows stay, dimmed, `pointer-events-none`). One indicator made the table flash away every 300 ms while typing.
- The debounce runs off an explicit `Subject`, not `toObservable(searchTerm)` — the latter is effect-backed, so the debounce would only start after change detection flushed.
- Row click opens Edit, so: the actions cell must `stopPropagation()`, the affordance (`role`, `tabindex`, cursor, hover tint) is bound to `canWrite`, and Space needs `preventDefault()` or it scrolls the page.
- The horizontal gutter lives on the first/last **cells**, not the scroll wrapper — on the wrapper, the row hover tint stops short of the card edges. The last cell differs by role, the one place this table needs `ngClass`.
- **`TableDropdownComponent` was clipped by its own table** — Popper's default `absolute` strategy inside `overflow-x-auto`. Fixed with `strategy: 'fixed'`, which also fixes six other tables. It breaks again under any ancestor with `transform`, `filter` or `will-change`.
- **Known open defect in that same shared component:** `document.addEventListener('click', this.close.bind(this))` in `ngAfterViewInit` and a `.bind()` in `ngOnDestroy` — a new function object each call, so the listener is never removed. Pre-existing; left alone deliberately (it is what closes an open menu). Fix: store the bound handler, or `@HostListener('document:click')`.
- **`ui/modal` clips tall content** (`items-center` + `overflow-y-auto` puts an over-tall child above the scroll origin). Worked around from outside with `max-h-[calc(100vh-4rem)]` + `my-8`; the form body's own `overflow-y-auto` was removed to avoid nested scroll areas. The real fix is `items-start` + wrapper padding in the shared component.
- The animation class goes on the **panel** container `className` lands on, not the inner content wrapper — animating the content inside a still panel reads as a glitch. `prefers-reduced-motion` collapses it to 1 ms.
- `isAdmin` is **not** a security boundary — it only keeps buttons off the screen that would 403 anyway. `platform_admin` counts as admin, so a check spelled `role === 'admin'` would lock out the account meant to see everything.
- Not copied from `basic-table-three`: its paging (slices a hardcoded array) and its row menu (buttons with **no click binding**, methods never called from the template).
- Open: page size is fixed at 10; `GET /branches/:id/students` is unused (the roster belongs to a branch detail screen that does not exist); the modal keyframes should move behind a named utility if a second feature needs them.

## Related
- [features-staff.md](./features-staff.md) — copies these table, modal and loading patterns
- [features-onboarding.md](./features-onboarding.md) — the `core/` plumbing this reuses
- `../../backend/.knowledge/modules-branch.md` — scoping, the 403-vs-404 rule
- `.spec/branch.md`, `tasks/plan.md` — the spec and the build order
