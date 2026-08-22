# features/branch

Managing the physical locations of a school. An admin lists, searches, adds,
edits and deletes branches; a staff member sees the same table narrowed to their
own assignments, with no write controls at all.

The backend was already shipped when this was built
(`../../backend/.knowledge/modules-branch.md`), so this is entirely a frontend
feature. It is the first screen inside `AppLayoutComponent` that is *ours* — the
TailAdmin demo pages around it are still the template's.

Three things here are not obvious from the code, and each cost a decision:
the create form has **no country field**, a **403 from the list is a normal
state** rather than an error, and the two **409s mean unrelated things**.

## Why a branch is not an address book entry

`profile_branches` makes a branch the scoping unit for staff. A row created on
this screen decides what other people can see, which is why every write is
`requireAdmin` on the server and why deletion is a hard delete refused while
anyone is enrolled. Treating this as CRUD over addresses would miss that.

## The shape

```
features/branch/
├── branch.routes.ts        lazy, provides BranchService at route level
├── branch.types.ts         mirrors backend/src/modules/branch/ field for field
├── services/branch.service.ts
└── branches/
    ├── branches.page.ts    owns rows, meta, query, loading, error, modals
    └── components/
        ├── branch-table/        presentational; rows in, edit/remove out
        ├── branch-form-modal/   create AND edit, keyed by `branch`
        └── delete-branch-modal/ confirm + the enrollment refusal
```

Plus one line each in `app.routes.ts` and `app-sidebar.component.ts`, two
computed signals in `core/auth/session.store.ts`, and the modal keyframes in
`src/styles.css`. One change under `shared/`: `TableDropdownComponent` gained
`strategy: 'fixed'` — see "The row menu was clipped by its own table".

`BranchService` is provided by `BRANCH_ROUTES`, not root — the same call
`ONBOARDING_ROUTES` makes, for the same reason: it holds nothing worth
outliving the screen.

The page owns every piece of state; the table is presentational. That is what
lets the table be tested without HTTP and reused for a roster later.

## The absent country field

`createBranchSchema` accepts an optional `country`, and this form never sends
it. The server falls back to `organization.default_country` — a value this app
**cannot read**, because `GET /me` returns a narrowed organization without it
(`core/me/me.types.ts`).

A free-text box would be worse than nothing. `dialingCode()` matches a
*lowercased full country name* against a 16-entry map, so someone typing "PH"
where the org holds "Philippines" gets a miss, `null` comes back, and
`normalizePhone` then rejects a perfectly valid local phone number. The failure
would surface on the *phone* field, one the person did nothing wrong in.

Adding the field properly means exposing `default_country` on `/me` and
rendering a select, never free text. Same conclusion `create-organization.page`
reached about its own regional settings.

## A 403 from `GET /branches` is not an error

`branches` is the one table where the branch column *is* the primary key, so
every scoped read passes `branchColumn: 'id'`. A staff account with **zero**
assignments makes `applyScope` throw `ForbiddenError` rather than fall through
to org-wide results — failing closed, which is right.

The consequence for this screen is that "an admin has not finished setting you
up" and "you are not allowed here" arrive as the same status. Only one of them
is worth alarming someone about. `branches.page` forks on `status === 403` into
a `notAssigned` state with its own copy and no Retry button, because retrying
changes nothing.

This is the single easiest thing to get wrong here, so it has its own test.

## Two 409s that mean different things

| Call | 409 means |
| --- | --- |
| `POST` / `PATCH /branches` | the branch name is taken in this organization |
| `DELETE /branches/:id` | students are still enrolled there |

They are told apart by **which call failed**, never by matching on the message —
the same discipline `organization-form` uses for its own pair of conflicts, and
for the same reason: message matching breaks silently when the server rewords.

The delete refusal is rendered **verbatim** because the server's message names
the enrollment count, which is the only genuinely useful part. The modal stays
open and the row stays in the table: the person has to go move those
enrollments before this can succeed.

## Editing sends a diff

`updateBranchSchema` is `create.partial().strict()` plus "at least one key", so
an empty body is a 400 rather than a no-op. `patchFor()` compares the form
against the loaded row and sends only what moved; with nothing changed there is
no request at all.

Absence and `null` are different on purpose. The server's `!== undefined` checks
read an omitted key as "leave this column alone" and an explicit `null` as
"clear it", so clearing the ZIP field sends `zip_code: null` while an untouched
ZIP field sends nothing.

`canSave` runs the same diff to decide whether the button is enabled, so an
unchanged edit cannot be submitted at all. The first version let the press
through and simply closed the modal, which looks exactly like a save that
happened — the disabled button is the honest version of "there is nothing to
save here".

## Phone numbers are not normalized here

The client validates *shape* against the same loose regex the server uses
(`PHONE_INPUT_REGEX`) and sends the number exactly as typed. `0917 123 4567`
goes up unchanged and comes back `+639171234567`. A second normalizer in the
frontend would be a second answer to the same question.

## What was copied from `basic-table-three`, and what wasn't

The card shell, header, column styling and pagination furniture are lifted
class-for-class. The demo component itself is untouched and still renders
`/basic-tables`.

Two things were deliberately not copied:

- **Its paging.** It slices a hardcoded array. Against a server that paginates,
  that reports one page and hides everything after it. `totalPages` here comes
  from `meta.total / meta.limit`.
- **Its row menu.** The demo's "View More" and "Delete" buttons carry **no click
  binding at all**, and its `handleViewMore` / `handleDelete` methods are never
  called from the template. Copying the markup as-is yields a menu that opens
  and does nothing. `branch-table` emits instead.

## How the modals are presented

Both branch modals wrap the shared `ui/modal`, and everything they change about
its presentation is passed through its `className` input rather than edited into
the component. That component also renders `/basic-tables` and the UI-element
demo screens, so a change inside it is a change to every modal in the app.

**The panel animates, not its contents.** `modal-panel-in` (keyframes in
`src/styles.css`) rises the panel 12px and scales it from 0.97 over 180 ms,
while the backdrop fades. The class goes on the container `ui/modal` renders —
the element `className` lands on. An earlier version put it on the inner content
wrapper instead, which animated the content *within* a panel that was already
sitting still: it reads as a glitch rather than as an entrance. The movement is
what ties the modal to the button that opened it.

`prefers-reduced-motion: reduce` collapses the duration to 1 ms, so the modal
still appears but does not travel.

**The tall form used to be clipped at the top.** `ui/modal`'s wrapper is

```html
<div class="fixed inset-0 flex items-center justify-center overflow-y-auto modal ...">
```

`items-center` together with `overflow-y-auto` is the classic trap: a flex child
taller than the viewport overflows *above* the scroll origin, and no amount of
scrolling reaches it. The eight-field branch form hits it on a laptop viewport;
the delete modal is short enough that it never did.

Fixed from the outside rather than in the shared component — the panel carries
`max-h-[calc(100vh-4rem)]` with `my-8`. The 4rem subtracted is exactly the 2rem
of margin top and bottom, so the panel always fits, centring behaves, and there
is deliberate space at both edges.

The form body's own `overflow-y-auto` was removed at the same time. With the
panel scrolling, two nested scroll areas meant a wheel gesture moved whichever
one the pointer happened to be over.

A proper fix belongs in `ui/modal` — `items-start` with vertical padding on the
wrapper would solve it for every modal at once. That is a change to shared code
and a wider decision than this feature.

## Two loading states, not one

The screen distinguishes a load with nothing on screen from a load with rows
already showing, because one indicator cannot serve both.

- **`isInitialLoad`** — `loading()` and no rows. Skeleton rows in the shape of
  the table, so nothing jumps when the real ones arrive. This also covers a
  retry after a failure, since a failure clears the table.
- **`isRefreshing`** — `loading()` with rows already there: a search, a page
  change, a refetch after saving. The rows stay, dimmed and click-blocked, with
  a small spinner next to the heading.

The first version had only `loading()`, and it made the table flash away and
back **on every debounce pause while typing** — a whole-table swap every 300 ms
of search. Keeping the previous page's rows while the next is on the wire is the
fix; dimming them is what stops them looking authoritative, and
`pointer-events-none` stops someone clicking a row that is about to be replaced
by a different one.

Header and rows in the skeleton share one width per column
(`skeletonColumns`), so it reads as a table standing in for a table rather than
as a stack of unrelated grey bars.

## Clicking a row opens it

The whole row is a shortcut to Edit, which is why `branch-table` emits `edit`
from two places — the row and the `⋯` menu item — rather than the menu owning
it alone.

Three things this needs that a bare `(click)` on the `<tr>` does not give you:

- **The actions cell stops propagation.** The `⋯` menu is inside the row, so
  without `$event.stopPropagation()` on its cell, opening the menu also fires
  the row handler and the edit modal lands on top of the menu you were trying
  to use.
- **Only admins get the affordance.** `role`, `tabindex`, the pointer cursor
  and the hover tint are all bound to `canWrite`. A row that invites a click and
  answers with a 403 is worse than a row that never invited it, and a read-only
  row should not take a tab stop or announce itself as a control.
- **Space has to be swallowed.** Enter and Space both activate a
  `role="button"`, but Space's default action is to scroll the page, so it needs
  `preventDefault()` before the handler runs.

The hover tint is also why the table's horizontal gutter lives on the **cells**
rather than on the scroll wrapper. `basic-table-three` puts `px-5 sm:px-6` on
the wrapper, which insets the whole table — fine for a table nobody points at,
but it makes a row highlight stop short of the card edges with a strip of
background either side. Moving the same padding to the first and last cells
(`pl-5 sm:pl-6`, `pr-5 sm:pr-6`) keeps the text on exactly the same grid as the
card header above it while letting the row background run the full width.

The last cell is whichever one is last: Email for staff, the actions cell for an
admin. Both carry the outer gutter conditionally, which is the one place this
table needs `ngClass`.

A branch *detail page* was considered and rejected for now — it is the natural
home for the student roster (`GET /branches/:id/students`, still unused), but
the roster belongs to the student module and a route whose only job is to show
eight fields does not earn itself yet.

## The row menu was clipped by its own table

`TableDropdownComponent` positioned its menu with Popper's default `absolute`
strategy. Every table using it — this one and six others — wraps itself in
`overflow-x-auto` so wide tables scroll on narrow screens, and any `overflow`
other than `visible` clips descendants. The menu was a descendant, so it opened
*inside* the scroll box and was cut off at its edge.

The fix is one option, `strategy: 'fixed'`, which positions the menu against the
viewport instead — overflow does not clip fixed elements. It is the one change
this feature made to `shared/`, and it fixes the same bug on `/basic-tables`,
the invoice list, the product list and the transaction list.

What would break it again: an ancestor with `transform`, `filter` or
`will-change`, since those create a containing block for fixed descendants.
Worth remembering before wrapping a table in an animation — the modal
animation on this same screen does exactly that, which is fine only because it
is nowhere near the table.

## Known defect in a shared component

The other half of `TableDropdownComponent` is still broken. It leaks a
`document` click listener per instance:

```ts
ngAfterViewInit() { document.addEventListener('click', this.close.bind(this)); }
ngOnDestroy()     { document.removeEventListener('click', this.close.bind(this)); }
```

`.bind()` returns a new function object each call, so the handler removed is
never the handler added. Every dropdown ever rendered leaves a live listener
behind, each holding a reference to a destroyed component. With 10 rows and
server-side paging that is 10 more per page change.

Pre-existing, and it already affects `/basic-tables` — this feature only makes
it easier to hit. Left alone even while the clipping bug above was fixed in the
same file, because it is a separate defect that nobody has asked for and it
carries its own small risk: the listener is what closes an open menu on an
outside click. The fix is to store the bound handler in a field, or to use
`@HostListener('document:click')`.

## Requests go through one `switchMap`

Search is debounced 300 ms and every request — search, paging, retry — is
pushed through a single `switchMap`. Without the cancellation, typing quickly
lets a slow early response land *after* a quick later one and overwrite the
right rows with the wrong ones. There is a test for exactly that ordering.

The debounce runs off an explicit `Subject`, not `toObservable(searchTerm)`.
`toObservable` is backed by an effect, so the debounce would only start once
change detection flushed it — a scheduling dependency this screen has no reason
to carry, and it made the first version of the test fail with the request never
firing at all.

## `isAdmin` is not a security boundary

`SessionStore.isAdmin` decides whether write controls render. It does **not**
decide whether writes succeed — `requireAdmin` on the server does, and answers
403 no matter what the client believes. Its only job is keeping buttons off the
screen that would fail every time.

`isAdminRole()` is exported as a pure function and tested directly, because
constructing `SessionStore` injects `SUPABASE` and starts listening to auth
events; standing up a Supabase double for two computed signals would cost more
than it proves. `platform_admin` counts as admin — they belong to no
organization, so a check spelled `role === 'admin'` would lock out the one
account meant to see everything.

## Route and guards

`/branches` is a lazy child of `AppLayoutComponent` and carries **no
`canActivate` of its own**: the layout already has `authGuard` and `appGuard`,
and a second opinion about who may be here is how two guards start disagreeing.

There is deliberately no route-level *admin* guard. Staff are meant to reach
this screen — they just see less of it. A role gate would also need a home in
`destinations.ts`, which is a design decision rather than a detail.

## Open

- The sidebar entry sits in the main nav above `Forms`. `Staff` now exists as a
  sibling directly below it (`.knowledge/features-staff.md`); once Students
  lands too, the three probably head a "School" group instead. Regrouping is
  safe now in a way it was not when this was written — submenu state is keyed by
  a stable `NavItem.id` rather than by `$index`, which the staff feature had to
  fix before it could hide one entry from non-admins.
- `GET /branches/:id/students` is unused here. The roster belongs to the student
  module, on a branch detail screen that does not exist yet.
- Page size is fixed at 10, with no control to change it.
- Two fixes are still waiting on a decision about shared code: the
  `TableDropdownComponent` listener leak above, and `ui/modal`'s
  `items-center` + `overflow-y-auto` clipping. The modal one is worked around
  from this feature rather than solved at the source, so the next screen with a
  tall modal will meet it again.
- The modal keyframes live in `src/styles.css` because Tailwind v4's core has no
  entrance animations. If a second feature needs them they should move behind a
  named utility rather than being copied.

## Related

- [`../../backend/.knowledge/modules-branch.md`](../../backend/.knowledge/modules-branch.md) — scoping, the 403-vs-404 rule, `assertBranchesExist`
- [features-onboarding.md](./features-onboarding.md) — the `core/` plumbing this reuses
- `.spec/branch.md`, `tasks/plan.md` — the spec and the build order
