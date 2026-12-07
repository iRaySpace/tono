# features/dashboard

**Purpose:** The home screen at `/`: how the school's day is going, with links to the screens that deal with it. Admin and staff, staff narrowed to their branches. Writes nothing. **Runs on fixed mock data: no API exists, and it makes no HTTP request.** Spec: `.spec/dashboard.md`.

## Files
- `src/app/features/dashboard/dashboard.routes.ts` — lazy; provides `DashboardDataService`
- `src/app/features/dashboard/dashboard.types.ts` — `DashboardOverview`, `DashboardBalances`; not a contract
- `src/app/features/dashboard/services/dashboard-data.service.ts` — the seam: `overview`, `balances`
- `src/app/features/dashboard/dev/dashboard.fixture.ts` — every number, as of Nov 10, 2026
- `src/app/features/dashboard/dashboard.page.ts` / `.html` — owns branch, both results, all page states
- `src/app/features/dashboard/components/` — `stat-tile`, `today-marks`, `top-owing`, `packages-running-out`, `by-branch-table`; presentational
- `src/app/features/payment/payments/components/collected-chart/` — reused; gained optional `currentFill` and `fit` (no 650 px minimum, so six bars fit a phone)

## Entry points
- `DASHBOARD_ROUTES` — the `''` child of `AppLayoutComponent`, `pathMatch: 'full'`
- `DashboardPage` — the only stateful piece
- `DashboardDataService` — swap this and delete `dev/` when an API exists

## How it connects
- Branch select → overview and balances reload, each behind its own `switchMap`, so one can fail alone and Try again re-asks only that one
- Reuses the Balances wording (`owesLabel`, `balanceLessonsLabel`), attendance names (`fullName`, `initials`, `STATUS_LABELS`), `clockTimeIn`, `formatSchoolDay`

## Gotchas
- **Unmarked is not absent.** No attendance rate or "expected" count; a spec asserts it.
- **No money is added up.** Fixture totals are written out, as a response would carry them. A student at two branches counts once in the school figure and once per branch, so branch rows can exceed the total.
- **No total owed.** `student-balances` ruled it out; the tile counts students.
- The service plays the server: it narrows staff to two fixture branches and answers 403 when a staff profile has no `branch_ids`.
- **Names link to `/students/sample-*`, which do not exist,** so those links land on the student page's not-found state until real data arrives.
- The new-school state needs `branches: []`, which the fixture never returns; only specs reach it.
- `currentFill` turns on Apex's `distributed`, which colours per data point. Legend is already off; turning it on would list one entry per month.
- Specs swap the chart for a stub, as `/payments` specs do.

## Related
- `.spec/dashboard.md` — where each figure would come from, and open questions
- [features-payment.md](./features-payment.md), [features-attendance.md](./features-attendance.md)
