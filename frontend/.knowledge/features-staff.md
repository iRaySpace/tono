# features/staff

Staff account management for a school. An admin lists the roster, invites
someone by email, edits their details, reassigns their branches, and deactivates
or reactivates them. **A staff member cannot reach this screen at all** —
`profileRouter.use(requireAdmin)` gates every route in the module, so they get a
403 on the very first read.

The backend was already shipped when this was built
(`../../backend/.knowledge/modules-profile.md`), so this is entirely frontend.
It is the second feature after `features/branch`, and most of it is that
feature's patterns one endpoint over. What is *not* a repeat is where the cost
went.

Five things here are not obvious from the code: the list is **unpaged**, one
invariant is enforced at **three layers and answers two different statuses**,
the two invite **409s must be rendered verbatim**, the UI is deliberately
**stricter than the server about your own row**, and making the nav entry
admin-only required **removing positional keys from the whole sidebar** first.

## A row is an authorization decision

`role` decides what someone may do and `branch_ids` decides what they may see,
both re-read server-side on that person's next request via `invalidateProfile`.
That is why the entire module is admin-only, why the invite is transactional,
and why "delete" is deactivation. Reading this screen as a user directory would
miss all three.

## The shape

```
features/staff/
├── staff.routes.ts     lazy; provides StaffService AND BranchService
├── staff.types.ts      re-exports Profile/Role/ProfileStatus; adds the inputs
├── services/staff.service.ts
└── staff-list/
    ├── staff-list.page.ts   owns rows, filters, search, loading, error, modals
    └── components/
        ├── staff-table/            presentational; rows in, four events out
        ├── invite-staff-modal/     POST /profiles/invite
        ├── staff-form-modal/       PATCH /profiles/:id, diff body
        ├── manage-branches-modal/  PUT /profiles/:id/branches
        └── deactivate-staff-modal/ DELETE /profiles/:id + the last-admin 409
```

Plus one lazy child in `app.routes.ts`, and in `app-sidebar.component.ts` a
`Staff` entry, a `NavItem.id`, an `adminOnly` flag and a `visibleNavItems`
getter. One change under `shared/`: `MultiSelectComponent` became a
`ControlValueAccessor` — see below.

`staff.types.ts` **re-exports** `Profile`, `Role` and `ProfileStatus` from
`core/me/me.types.ts` rather than redeclaring them. `GET /me` already returns
exactly this row shape; a second declaration would be a second thing to keep in
step with the server.

`BranchService` is provided again in `STAFF_ROUTES`. It is already
route-provided rather than root, so borrowing it costs one array entry instead
of a duplicated HTTP method — and it stays dead for anyone who opens neither
screen.

## The list is not paginated, and that decides the whole read screen

`GET /profiles` answers `{ data: [...] }` with **no `meta`** (`unpagedList` in
the backend's `docs/responses.ts`). Two consequences:

- **`unwrapList()` must not be used here.** It reads `envelope.meta` and would
  hand the page `undefined`. The failure would not surface as a type error; it
  would surface much later as a pager dividing by it and rendering `NaN` pages.
  `unwrapData<Profile[]>()` is already correct for `{ data: T }` where `T` is an
  array, so no new helper was needed.
- **Filters are server state; search is client state.** The three filter
  controls re-request; the search box filters `rows()` in memory through a
  `computed`.
  That split is forced by the API — there is no `q` — and it is also why there
  is **no debounce**. A debounce exists to avoid requests, and typing here makes
  none.

Order comes from the server (`last_name` ascending, nulls last, then
`created_at`) and is never re-sorted client-side. Re-sorting would make the
order change under a filter round-trip for no reason the viewer can see.

`profileQuerySchema` is `.strict()` and types each filter as a non-empty enum or
uuid, so an unset filter must produce **no parameter at all** — `role=` is a
400, not "any role". Same trap `BranchService` avoids with its empty `q`.

## Hiding the filters costs a badge and a set of chips

The three filters sit behind a `Filter` button (TailAdmin's support-tickets
pattern), added after the rest of the feature was working. Nothing about the
requests changed — same `setFilter`, same `switchMap`, same query params. What
changed is that **a filtered table can now look like the whole roster**, because
the panel that says otherwise is shut. That is the entire reason the button
carries a count badge and the active filters are named in removable chips above
the table; without them the move would be a straight downgrade in legibility.
Both count `query()` only: the search term has its own visible box, and
counting it there would claim a request that never happened.

Three decisions the panel forced:

- **Role and Status are radios, not selects.** `DropdownComponent` closes on a
  document `mousedown` outside its element, and a native select popup is browser
  UI whose interaction may or may not reach the document. Chrome does not fire
  one, so Branch — 100 options, unusable as radios — stays a select, but it is
  a bet, and it is the one item on the manual list worth actually checking.
- **No Apply button.** An Apply means draft filter state living beside
  `query()`, which is two sources of truth for three values and a "did that
  apply?" question on every close. Each pick applies immediately and the panel
  stays open, because filtering two ways in a row is the normal case.
- **The a11y is on the page, not in `ui/dropdown`.** Escape-to-close,
  `aria-expanded`, `aria-haspopup="dialog"` and focus-return live on this
  trigger. The shared dropdown's five other callers are menus and do not want a
  form panel's semantics. Escape is bound at the **page** host rather than on
  the panel: the panel can be opened without focus ever entering it, so a
  panel-bound handler would never fire. Focus returns to the trigger only for a
  keyboard dismissal — doing it after a click outside would yank focus off
  whatever was just clicked.

A chip whose branch id has no name reads "Unknown branch" rather than rendering
blank. That happens when the options request failed or the branch was deleted
since, and an unreadable chip is worse than a named one.

## A 403 from `GET /profiles` is not an error

It is the API working exactly as intended: this person is not an admin. The page
renders a full "This page is for admins." state **with no Retry**, because
retrying cannot change a role.

There is deliberately no route-level admin guard either. A guard would have to
invent a destination for someone who is signed in, provisioned, and simply not
allowed here — and that is a `destinations.ts` decision, not a detail.

`features/password` since added the first new row to that table in a while
(`needs_password` → `/set-password`) and is worth reading as the shape such a
change takes: a member on `SessionState`, one `case`, and the exhaustive switch
refusing to compile until every guard's answer is written down. The admin case
is harder than that one — `needs_password` has an obvious destination and "not
an admin" does not — but the mechanism is now demonstrated rather than
hypothetical.

## One invariant, three layers, two statuses

A staff member must be assigned at least one branch. The backend enforces it in
`inviteProfileSchema`'s `.refine()` (**400**, path `branch_ids`), again in the
service (**403**), and a third time in the repository. Three layers on purpose:
it is the one rule a join table cannot express as a constraint.

For this client that means **400 and 403 are the same cause and must render
identically** — a field error on the branch multi-select. Handling only the 400
leaves the 403 landing in a banner as though it were a permission problem, which
is the one thing it is not. Both are tested, in both modals.

The client blocks the empty selection before either can happen, which is why
neither status should be seen in normal use.

## Both invite 409s go on the email field, verbatim

| 409 cause | What it means to the person |
| --- | --- |
| the address already has a profile **here** | fixable — find them in the roster |
| the address belongs to an account in **another organization** | not fixable from this screen at all |

Same status, same field, completely different next actions — and the *only*
thing that distinguishes them is the server's own wording. Composing friendlier
copy here would collapse two situations into one and strand whoever hit the
second.

The same discipline as the branch feature's two 409s, arrived at from the
opposite direction: there they are told apart by which call failed, here they
cannot be told apart at all, so the message is passed straight through.

## `INVITE_FAILED` is a 502, whatever `/docs` says

`src/docs/paths/profile.docs.ts` declares `422`; `profile.repository.ts:215`
throws `new AppError('INVITE_FAILED', 502, …)`. **502 is what ships.** The
OpenAPI entry is stale and belongs to the backend to fix.

Nothing is special-cased for `422` either. Any invite failure that is not one of
the field-mapped statuses falls through to the banner path, so a `422` would
render correctly without a branch of its own. Hedging against both would encode
a backend documentation bug into two code paths.

It renders in the banner and **not** as a field error, with the form still
filled: Supabase would not send the email, which is nothing the person typed.

## Nothing in *this table* distinguishes "invited" from "signed in"

The row is `active` the moment it is written, and no endpoint reports whether
the invite was accepted. There is also no resend endpoint. So the toast says
"Invite sent to …" and nothing stronger — an "Invited" state would be a backend
change, not a frontend one.

Supabase owns the invite **email**. It no longer owns the password: an invited
`auth.users` row has no credential at all, so `/set-password` is where one gets
chosen — see `.knowledge/features-password.md`. Until that shipped, an invited
person reached the dashboard on a link-issued session and was locked out the
moment it expired.

**That feature does not hand this screen an "Invited" badge, and the trap is
worth naming.** `user_metadata.password_set` says whether an account has chosen
a password, which is very nearly the question this column would want to answer.
It is unreachable from here for two separate reasons, and only the second is
obvious:

- It lives in `auth.users`, not on `profiles`. `GET /profiles` selects
  `PROFILE_COLUMNS` and never joins auth, so the flag is simply not in the
  payload. Only `GET /me` sees it, and only for the person asking.
- Even reachable, it would be **the wrong answer**. The flag is
  client-writable and is stamped on any successful password sign-in, so it
  reads true for a long-standing colleague who never saw an invite and false
  for someone who has been signed in all week on a link-issued session. It
  answers "has a credential", not "accepted the invite".

Building the badge on it would mean a backend change *and* a different signal.
Both are still absent, so the sentence above stands unchanged.

## Editing sends a diff, and cannot clear a name

`updateProfileSchema` is `.partial().strict()` plus "at least one key", so an
empty body is a 400 rather than a no-op. `patchFor()` compares the form against
the loaded row and sends only what moved; `canSave` runs the same diff, so an
unchanged form cannot be submitted. A press that just closed the modal would
look exactly like a save that happened.

Absence and `null` are different: clearing Middle name or Phone sends an
explicit `null`, while an untouched field sends nothing.

The three "required" fields are guarded by **`clearGuard`, not
`Validators.required`**. Every name column on `profiles` is nullable —
`last_name` included, and the list sorts on it with `nullsFirst: false` — so
rows genuinely arrive with no surname. A hard `required` would block editing
that person's phone number until somebody invented one for them. `clearGuard`
refuses only to *blank out* a value that is currently there, which is exactly
what the schema's `min(1)` refuses.

`branch_ids` is never in a PATCH body. `.strict()` makes it a 400, and
assignments have their own endpoint precisely so that one dialog cannot
half-succeed.

## Four modals, not two

- **Invite and edit are separate components.** The branch feature runs create
  and edit from one component keyed by `branch | null`, and that was right there
  because the field lists were identical. Here they diverge: invite has `email`
  and `branch_ids` and no `status`; edit has `status`, may never send
  `branch_ids`, and sends a diff. One component would be two disjoint field sets
  behind `@if (isEdit)` with two submit paths.
- **Manage-branches is its own dialog on its own endpoint.** An edit modal
  firing `PATCH` and then `PUT` can half-succeed — the name saved, the branch
  change lost — and there is no honest way to report that in one dialog.

`PUT`, not `PATCH`, because **replacing the set *is* the operation**. The picker
submits the complete selection and the server diffs; emitting add/remove calls
from here would be racier for no gain. Sending `[]` for a staff member is a 403,
so the modal blocks it client-side and states the rule in the server's terms.

That modal ignores **order** when deciding whether anything changed: the picker
appends in click order while the server returns its own, so a straight array
comparison reports a change for a set nobody touched — and every save is a full
write plus a cache invalidation on someone else's session.

## `MultiSelectComponent` became a `ControlValueAccessor`

It seeded `selectedOptions` from `defaultSelected` in `ngOnInit` **and nowhere
else**, so a modal reopened for a different person kept the previous person's
selection. On a screen whose whole job is assigning authority, that is a wrong
answer written silently rather than a visible break.

Fixed at the source rather than worked around. The alternative — remounting the
modal so `ngOnInit` runs again — holds only until someone hides a modal with CSS
instead of `@if`, and then fails as a stale selection on somebody's branch
assignments.

Both paths are kept and both are tested: `/form-elements` still drives it with
`defaultSelected` and `(selectionChange)` and was not edited. One ordering
detail makes that possible — `FormControlDirective.ngOnChanges` calls
`writeValue` **before** this component's `ngOnInit` runs, so without the
`writtenByForm` flag the `defaultSelected` seeding would overwrite the control's
value with `[]` on every first render.

It also had **two Tailwind classes that were never defined**, found when a
branch already assigned to someone showed no sign of it in the open list. The
row carried `bg-primary/10` when selected and the list carried `max-h-select` —
there is no `primary` colour in `@theme` and no `max-h-select` utility, so
Tailwind emitted nothing for either. A selected option was pixel-identical to an
unselected one, and a list of 100 branches ran off the screen. Now: brand
tokens for the tint and the label, `max-h-60` so the existing `overflow-y-auto`
has something to scroll, and a tick per selected row — colour alone is not an
indicator, and this control's whole job is showing what is already chosen.

Worth reading as a class of bug, not one bug: this template came from TailAdmin
with colour names from a different config, and nothing fails loudly when a
Tailwind class does not exist. Grep for `primary` before trusting a copied
component's states.

## The self-protection is stricter than the server

The server refuses only the **last active admin**. With a second admin present,
deactivating or demoting *yourself* succeeds — and ends your access on your next
request, with no path back inside the app.

So the UI withholds what the server would allow:

- Deactivate and Reactivate are **absent** on your own row.
- Role and Status are **absent** in the edit modal on your own row.
- Edit itself is still offered — renaming yourself is harmless.

`currentProfileId` is `null` until `GET /me` lands, and every reader of it
*withholds* a control, so an unknown id errs towards showing one action too many
rather than hiding a row's worth. The one case that actually matters — the last
admin — the server catches regardless.

Where it does catch it, the 409 is rendered **verbatim**: the message names the
remedy ("Promote someone else before changing this account."), the modal stays
open, and the row stays in the table.

## Deactivation is not deletion, and the copy may not say otherwise

`DELETE /profiles/:id` sets `status = 'inactive'`. The row survives so that every
class, session and attendance record that will reference this person keeps
resolving. It is idempotent — already inactive still answers 204, because the
service returns early.

The confirm dialog therefore never uses the words "delete" or "remove". That is
asserted against the rendered text rather than left to review, because it is the
kind of copy that gets reintroduced by someone reaching for a familiar phrase.

Reactivate is `PATCH { status: 'active' }` — the same call the edit form makes,
which is why `StaffService` has no `reactivate` method. It needs no confirmation:
restoring access is undone by the same menu that granted it.

It is also the only action with **no dialog of its own**, so its failures had
nowhere to be reported. The page grew an `actionError` banner for exactly that
one case.

## Making one nav entry admin-only meant fixing the whole sidebar

`Staff` cannot use this screen at all, so a visible entry would be a link to a
403 — unlike Branches, which staff genuinely use. The entry is filtered out of
the array by `visibleNavItems` rather than hidden with an `@if` inside a
rendered `<li>`, which would leave an empty list item and a tab stop behind.

Filtering was **not safe before this feature**. Submenu state was keyed by
`$index` — `'main-4'` — built in two places that had to agree: the template's
`let i = $index`, and `setActiveMenuFromRoute`'s own `forEach` index. That holds
only while the list is constant. `isAdmin` flips **after first render**, when
`GET /me` lands, and `Staff` sits above Forms, Tables and Pages — so the list
genuinely grows underneath whatever submenu is already open. `openSubmenu` holds
a string that never re-derives, so the same key would then name the next item
along, with `subMenuHeights` sizing the wrong element.

The fix was mechanical but wide: `NavItem` gained a stable `id`, `$index`
disappeared from both nav loops (about 20 template spots), `track nav.id`
replaced `track $index`, and both `toggleSubmenu` and `setActiveMenuFromRoute`
now key off `nav.id`. `othersItems` got ids too, because it shares those
methods. Only then was `adminOnly` added.

The regression this protects against has its own test: open Forms *before*
`GET /me` resolves, let it land, and the same submenu must still be the open
one.

## What was copied from `basic-table-three`, and what wasn't

Same answer as `branch-table`: card shell, header and column styling lifted
class-for-class; the demo component untouched and still rendering
`/basic-tables`. Its paging and its **inert row menu** — buttons with no click
binding and methods never called — are deliberately not copied.

One thing this table does that the branch one does not: **every row is
clickable**. There is no read-only viewer to withhold it from, because anyone
who can see these rows is an admin. The `⋯` cell stops propagation, or opening
the menu also opens the edit modal underneath it.

An admin's empty `branch_ids` renders **"All branches"**, not an em dash. `[]`
means "not branch-scoped" by construction — admins have no `profile_branches`
rows — and a blank cell reads as "nobody has set them up yet", which is the
opposite of the truth. A branch id with no matching option is dropped rather
than printed raw; that is reachable whenever the picker was truncated.

## The branch picker truncates at 100

`MAX_LIMIT` is 100 server-side, and the options loader asks for
`{ page: 1, limit: 100 }`. A school with more branches gets a silently truncated
picker. Accepted rather than solved: paging a picker for a case no customer has
is speculative, and the Branches column already degrades safely for an id it
cannot name.

A failure of that request does **not** fail the screen. The roster is the point;
branch names are a convenience on top of it. The column degrades to `—`, the
branch filter is disabled, and a staff invite is blocked with an explanation —
an invite that cannot name a branch cannot succeed anyway.

## Open

- **Nothing here has been exercised against the live backend.** Both checkpoints
  in `tasks/todo.md` still have their manual browser passes unticked, including
  the three that need a second account: the staff-403 state, the last-admin 409,
  and a real invite email.
- **The Branch `<select>` inside the filter panel is unverified in a browser.**
  If opening it dismisses the panel, that control becomes a scrollable radio
  list; every other filter is already radios for exactly this reason.
- The invite email is the one action with no undo and no dry run. Manual testing
  needs a disposable or plus-addressed inbox, never a colleague's address.
- **`inviteUserByEmail` still sends no `redirectTo`** (`profile.repository.ts:201`),
  so the invite link lands wherever the Supabase project's single **Site URL**
  points. That value is now configured, and the invite therefore lands somewhere
  real — but it is *one* value, and it cannot serve a dev origin and production
  at the same time. Whichever one it names, invites for the other are broken,
  silently and with no signal inside the app. The fix is three lines of backend
  — an `APP_URL` env var and one options argument at the call site — and is
  deliberately not taken yet; see `SPEC.md` §2 and §11.
  Recovery mail is unaffected: `resetPasswordForEmail` carries its own
  `redirectTo`, so only the invite depends on this setting.
- The sidebar still has no "School" group. `Branch` and `Staff` are siblings in
  the main nav; grouping waits for Students, as `features-branch.md` predicted.
- `TableDropdownComponent` still leaks a document listener per instance —
  `.bind()` returns a new function each call, so nothing is ever removed. This
  feature adds a sixth table that hits it. Three-line fix, still unscheduled.
- `ui/modal` still clips tall content (`items-center` + `overflow-y-auto`). The
  invite and edit forms carry the same `max-h` + `my-8` workaround the branch
  form does. The real fix is `items-start` plus wrapper padding, and it would
  improve every modal in the app.
- No route-level admin guard, and no `destinations.ts` entry for "signed in but
  not allowed here".

## Related

- `backend/.knowledge/modules-profile.md` — invite ordering, cache invalidation,
  the last-admin rule
- `.spec/staff.md` — the contract this was built against; §12 records the
  departures
- `.knowledge/features-branch.md` — the table, modal and loading patterns this
  copies, and the two shared-component defects still open
- `.knowledge/features-password.md` — where the invited account gets a
  credential, and why the invite needs no landing route of its own
