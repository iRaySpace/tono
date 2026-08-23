# features/staff

**Purpose:** Staff account management for a school — list the roster, invite by email, edit details, reassign branches, deactivate/reactivate. Admin-only: `profileRouter.use(requireAdmin)` gates every route, so a staff member 403s on the first read. A row is an authorization decision, not a directory entry.

## Files
- `src/app/features/staff/staff.routes.ts` — lazy; provides `StaffService` **and** `BranchService`
- `src/app/features/staff/staff.types.ts` — re-exports `Profile`/`Role`/`ProfileStatus` from `core/me/me.types.ts`; adds the inputs
- `src/app/features/staff/services/staff.service.ts` — list, invite, update, assign branches, deactivate
- `src/app/features/staff/staff-list/staff-list.page.ts` / `.html` — owns rows, filters, search, loading, error, modals, `actionError`
- `src/app/features/staff/staff-list/components/staff-table/staff-table.component.ts` — presentational; four events out
- `src/app/features/staff/staff-list/components/invite-staff-modal/invite-staff-modal.component.ts` — `POST /profiles/invite`
- `src/app/features/staff/staff-list/components/staff-form-modal/staff-form-modal.component.ts` — `PATCH /profiles/:id`, diff body
- `src/app/features/staff/staff-list/components/manage-branches-modal/manage-branches-modal.component.ts` — `PUT /profiles/:id/branches`
- `src/app/features/staff/staff-list/components/deactivate-staff-modal/deactivate-staff-modal.component.ts` — `DELETE /profiles/:id` + last-admin 409
- `src/app/shared/components/form/multi-select/multi-select.component.ts` — became a `ControlValueAccessor` in this pass
- `src/app/shared/layout/app-sidebar/app-sidebar.component.ts` — `NavItem.id`, `adminOnly`, `visibleNavItems`

## Entry points
- `STAFF_ROUTES` — lazy child of `AppLayoutComponent`; no `canActivate` of its own
- `StaffListPage` — all state; the table and four modals are presentational
- `StaffService` — `list`, `invite`, `update`, `setBranches`, `deactivate`
- `visibleNavItems` — filters `Staff` out of the sidebar for non-admins

## Dependencies
- Internal: `core/me/me.types.ts`, `core/http/unwrap.ts` (`unwrapData`), `core/auth/session.store.ts`, `features/branch/services/branch.service.ts`, `shared/components/ui/modal`, `shared/components/form/multi-select`
- External: `GET/POST/PATCH/PUT/DELETE /profiles*`, `GET /branches` (picker options)

## How it connects
- Page → `StaffService` → API; every write refetches the roster
- Branch options come from `BranchService.list({ page: 1, limit: 100 })`, borrowed via the route's providers
- `role` and `branch_ids` are re-read server-side on that person's next request via `invalidateProfile`
- An invited account gets its credential on `/set-password`, not here

## Gotchas
- **The list is unpaged.** `GET /profiles` answers `{ data: [...] }` with **no `meta`**, so `unwrapList()` must not be used — it would hand the page `undefined` and surface much later as a pager rendering `NaN`. Use `unwrapData<Profile[]>()`.
- Filters are server state, search is client state (`computed` over `rows()`), because the API has no `q`. That is also why there is **no debounce** — typing makes no requests.
- `profileQuerySchema` is `.strict()` with non-empty enums, so an unset filter must send **no parameter at all**: `role=` is a 400, not "any role".
- Order comes from the server (`last_name` asc, nulls last) and is never re-sorted client-side.
- **A 403 from `GET /profiles` is not an error** — it is "you are not an admin". Full explanatory state, no Retry. There is deliberately no route-level admin guard: it would need a `destinations.ts` entry for "signed in but not allowed here", which does not exist.
- **One invariant, three layers, two statuses.** "At least one branch" is enforced in the schema (**400**, path `branch_ids`), the service (**403**) and the repository. 400 and 403 are the same cause here and must render identically as a field error on the multi-select. Both tested, in both modals.
- **Both invite 409s render verbatim on the email field.** "Already has a profile here" (fixable) and "belongs to another organization" (not fixable from this screen) share a status and differ *only* in the server's wording — friendlier copy would collapse them.
- `INVITE_FAILED` is a **502** (`../../backend/src/modules/profile/profile.repository.ts:215`) whatever `../../backend/src/docs/paths/profile.docs.ts` says (`422`). Nothing is special-cased for 422; unmapped statuses fall through to the banner, which is correct either way.
- Nothing in this table distinguishes "invited" from "signed in" — no endpoint reports acceptance and there is no resend. `user_metadata.password_set` cannot fill the gap: it is not in `PROFILE_COLUMNS`, and it answers "has a credential", not "accepted the invite".
- The three "required" name fields use **`clearGuard`, not `Validators.required`** — every name column is nullable and invited rows arrive without them. `clearGuard` refuses only to blank out a value that is currently there, matching the schema's `min(1)`.
- `branch_ids` is never in a PATCH body — `.strict()` makes it a 400, and assignments have their own endpoint so one dialog cannot half-succeed.
- Four modals, not two: invite and edit have disjoint field sets; manage-branches is `PUT` (replacing the set *is* the operation) and ignores **order** when diffing, since the picker appends in click order while the server returns its own.
- **The UI is stricter than the server about your own row.** The server refuses only the last active admin, so self-demotion otherwise succeeds and ends your access. Deactivate/Reactivate and the Role/Status controls are absent on your own row; Edit stays. `currentProfileId` is `null` until `/me` lands, and every reader *withholds* a control, so an unknown id errs toward showing one action too many.
- The last-admin 409 renders **verbatim** — the message names the remedy; the modal stays open and the row stays.
- Deactivation is not deletion (`status = 'inactive'`, idempotent 204). The confirm dialog must never say "delete" or "remove" — asserted against rendered text, because that phrasing gets reintroduced by reflex.
- Reactivate is `PATCH { status: 'active' }` — no `reactivate` method, and the only action with no dialog, which is why the page has an `actionError` banner.
- **`MultiSelectComponent` seeded from `defaultSelected` in `ngOnInit` and nowhere else**, so a reopened modal kept the previous person's selection. Fixed at the source; the `writtenByForm` flag exists because `FormControlDirective.ngOnChanges` calls `writeValue` *before* `ngOnInit`.
- That same component carried **two Tailwind classes that never existed** (`bg-primary/10`, `max-h-select`) — no `primary` colour in `@theme`, so a selected option was pixel-identical to an unselected one. Grep for `primary` before trusting a copied TailAdmin component's states.
- **Making one nav entry admin-only required removing `$index` keys from the whole sidebar first.** `isAdmin` flips after first render, so the list grows under an open submenu and `openSubmenu`'s stale string names the next item along. `NavItem.id` + `track nav.id` fixed it; there is a test for the regression.
- Filters live behind a `Filter` button, so a filtered table can look like the whole roster — hence the count badge and removable chips (both counting `query()` only). Role/Status are radios because a native select popup may not fire the document `mousedown` that closes `ui/dropdown`; Branch stays a select (100 options) and is **the one item worth checking in a browser**.
- Open: nothing exercised against the live backend — the staff-403 state, the last-admin 409 and a real invite email all need a second account. Use a disposable inbox; the invite has no undo and no dry run.
- Open: `inviteUserByEmail` still sends no `redirectTo` (`../../backend/src/modules/profile/profile.repository.ts:201`), so invites land at the project's single Site URL — it cannot serve dev and prod at once, and the breakage is silent. Recovery mail is unaffected.
- Open: the branch picker truncates at `MAX_LIMIT` 100, accepted rather than solved. A failed options request does not fail the screen — the column degrades to `—`, the filter disables, and invites are blocked with an explanation.
- An admin's empty `branch_ids` renders **"All branches"**, not an em dash — `[]` means "not branch-scoped" by construction.

## Related
- [features-branch.md](./features-branch.md) — the table, modal and loading patterns this copies
- [features-password.md](./features-password.md) — where the invited account gets a credential
- [features-account-settings.md](./features-account-settings.md) — the self-service narrowing of this form
- `../../backend/.knowledge/modules-profile.md`, `.spec/staff.md`
