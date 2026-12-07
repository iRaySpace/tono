# Spec: `dashboard` — the home screen at `/`

Module id: **`dashboard`**.

Status: **built on 2026-11-10 against fixed mock data, no API, no HTTP.** Suite:
**744 passing**, up from 727; production and development builds clean. Nothing
committed. Designed on the canvas
<https://claude.ai/artifact/RH9dxEWak4PwJZGXtoFyzQ>, seven artboards: admin,
staff, phone, new school, one card failed, first load, staff with no branches.

Supersedes the roadmap's "Not in this roadmap: replacing the TailAdmin demo
dashboard at `/`". The TailAdmin demo files stay on disk, unrouted.

## Objective

`/` still renders TailAdmin's `EcommerceComponent`: invented orders, invented
revenue. Everyone lands there after sign-in. Replace it with one page that says
how the school's day is going and sends people to the screen that deals with it.

- **User:** admin and staff, on the same page. Staff see only their own
  branches, as on every other screen.
- **Success:** someone at the front desk or an owner opens `/` and, without
  clicking, knows how many students were marked today, what was collected this
  month, who owes the most, and whose packages are running out.
- **Not in scope:** any HTTP call, any backend change, any new write. The
  dashboard writes nothing; every action happens on the screen it links to.

## The page

Top to bottom, under the usual header and sidebar:

| Block | Shows | Links to |
|---|---|---|
| Title row | "Dashboard", the school's date and scope, Branch select, **Check in students** | `/attendance` |
| Tile: Checked in today | Present count; "4 absent · 2 excused" under it | `/attendance` |
| Tile: Collected this month | Gross so far; last month's gross under it | `/payments/collected` |
| Tile: Students who owe | A count of students; "As of today" | `/payments` |
| Tile: Active students | Count; "At 3 branches" or "At Makati" | `/students` |
| Collected | Last 6 months, one bar a month, the current month lighter and labelled "so far". Hover or focus a bar to read its amount | `/payments/collected` |
| Today at the desk | The latest 6 marks: student, branch, time, Present / Absent / Excused | `/attendance`, each name to `/students/:id` |
| Who owes the most | Top 5: student, branch, owed, last payment | `/payments`, each name to `/students/:id` |
| Packages running out | Up to 5, most urgent first, using the Balances wording ("1 left · next expiry Nov 14", "Expired · 2 unused", "None left") | each name to `/students/:id` |
| By branch | One row a branch: active, checked in today, collected this month, students who owe. Only on "All branches", and only with two or more branches | |

## Rules carried over from `.knowledge`

- **Unmarked is not absent.** There are no lesson schedules, so nothing knows who
  was expected. No attendance rate, no "of 48", no "hasn't arrived" list.
- **The day and the month are the school's.** In this mock they are the
  fixture's fixed `as_of` (Nov 10, 2026), so the page agrees with its own
  numbers. With an API: `todayIn(organization.timezone)`, worked out again on
  each load, so a page left open past midnight moves on.
- **The client adds no money.** Every figure is a field of the fixture, as it
  will be a field of a response. Amounts stay decimal strings; `Number()` only
  for bar heights and inside `formatMoney`.
- **No total owed across students.** `student-balances` ruled it out and lists
  it under "Ask first". The tile counts students. See Open Questions.
- **A month in progress is not compared to a finished one.** October's figure sits
  under November's as a plain number, with no percentage or arrow.
- **Collected is gross,** as defined in the roadmap: non-void payments by date paid.
- **No role decides access.** The role only changes words ("All your branches").
  Staff do not see the Staff sidebar entry, which is already `adminOnly`.
- **A staff account with no branches is not an error.** Same state and copy as
  `/payments`: "No branches assigned to you yet", no Try again.
- **Each amount shows in the currency it came with,** through `formatMoney`.

## Acceptance criteria (mock)

1. `/` renders `DashboardPage`, lazy, in place of `EcommerceComponent`. The demo
   component and its route import go; the files under `pages/dashboard` and
   `shared/components/ecommerce` stay until someone asks to delete them.
2. `DashboardPage` makes **no HTTP request**. All numbers come from one fixture
   file behind `DashboardDataService`, whose `overview` and `balances` return
   `Observable`s, so the backend slice changes one class. They are two calls so
   one can fail alone (criterion 8). A **Sample data** badge sits by the title
   until the fixture goes.
3. The Branch select lists "All branches" (admin) or "All your branches" (staff),
   then each branch. Changing it updates every block, and hides By branch.
4. Tiles and rows link as in the table above, by `routerLink`, and open real
   screens.
5. Chart reuses `CollectedChartComponent`'s look: `#465fff`, Outfit, the same
   `compactMoney` axis, tooltip from the fixture's string. The current month is
   visibly lighter, and an empty month reads ₱0.
6. Text alternative for the chart: the same six amounts available to a screen
   reader, as on `/payments/collected`.
7. **New school** (no branches): tiles at zero and a four-step setup list (branch,
   students, price list, staff) in place of everything below them.
8. **First load:** skeleton tiles and cards, `aria-busy`. **One block failing**
   leaves the others: that block says "We could not load the balances." with Try
   again, and any tile fed by it shows "—" and "Could not load".
9. **Staff with no branches:** the title row without controls, and the
   "No branches assigned" card.
10. Works from 375 px up: tiles stack, wide tables scroll inside their cards, no
    horizontal page scroll. Dark mode follows the `dark:` classes of `/payments`.

## Where the figures would come from

Not a contract. A record for when the API question comes up.

| Figure | Today |
|---|---|
| Collected this month, 6-month bars, last month | `GET /payments/summary?from&to[&branch_id]`, already has it |
| Students who owe (count), Who owes the most | `GET /balances?owing=true&sort=owed&limit=5`: `meta.total` and its rows |
| Active students | `GET /students` `meta.total`, but its query has no status filter, so it counts everyone enrolled, active or not |
| Today's counts and latest marks | `GET /branches/:branchId/attendance?date=`: one call per branch, and "All branches" needs them all |
| Packages running out | Nothing. `GET /balances` has the fields but no filter for it |
| By branch | Nothing that returns it in one call |

Likely outcome: one aggregate `GET /dashboard?branch_id`, summed in SQL, plus a
packages filter. Decide when the API is on the table.

## Project Structure

```
src/app/features/dashboard/
  dashboard.routes.ts
  dashboard.types.ts
  services/dashboard-data.service.ts   the seam; fixture today
  dev/dashboard.fixture.ts             goes when the API ships
  dashboard.page.ts / .html / .spec.ts
  components/
    stat-tile/
    today-marks/
    top-owing/
    packages-running-out/
    by-branch-table/
```

Touched: `app.routes.ts` (the `''` route), `collected-chart` (optional
`currentFill` and `fit`; `/payments/collected` sets neither),
`.knowledge/features-dashboard.md`, `.spec/roadmap.md`.

## Boundaries

- **Always:** fixture amounts as decimal strings; link to existing screens rather
  than duplicating their actions.
- **Ask first:** any backend change; a total owed across students; deleting the
  TailAdmin demo files.
- **Never:** an attendance rate or "expected" count; client-side sums of money; a
  role check that hides data the server would narrow anyway.

## Success Criteria

All ten hold; the suite passes with no fewer tests than before; production and
development builds are clean; a browser check at desktop and phone width.

## Open Questions

1. **Total owed across the school.** Left out, per `student-balances`. An owner
   will probably want it here. Adding it is one tile, and needs a server total.
2. **What counts as "running out".** The mock uses 2 lessons or fewer, or expiring
   within 14 days, and also lists packages already expired or used up. Fixed, or a
   school setting?
3. **Should staff see money on the dashboard?** D2 lets staff see collected
   figures on `/payments`, so the mock shows them. The home screen is more exposed
   than a page someone chooses to open.
4. **Is the setup list worth keeping** once a school has branches but no students?
   The mock shows it only with no branches at all.
