# Spec: `payment-summary` — gross payments by month on `/payments`

Module id: **`payment-summary`**. Feature 2 of [roadmap.md](./roadmap.md).

Status: **built against the dev fake on 2026-11-06; manual browser check and
the user's review outstanding.** Approved with the recommended defaults the
same day. Designed through the clickable prototype reviewed on 2026-11-04
(<https://claude.ai/artifact/7ENxnD9SyZiYCmh5wG8Rp7>, the Payments page
artboard, Collected tab). It adds up what [`payment-entry`](./payment-entry.md)
records. Suite: **625 passing**, up from a baseline of 566; production and
development builds clean. Nothing committed.

**Moved on 2026-11-06:** when [`student-balances`](./student-balances.md) added
the Balances tab, `/payments` became Balances and this page moved to
`/payments/collected`, under a Balances | Collected tab bar. Read "/payments"
below as "/payments/collected"; nothing else about it changed.

This spec lives here rather than in `SPEC.md` because `SPEC.md` still holds
`student-roster`, which is not finished.

## Objective

Today a payment shows in one place: the student it was recorded for. Nobody can
see how much the school took in last month, or whether a branch is slipping.
Build the page that adds them up: a bar chart of gross payments collected per
month over a chosen range, with a branch filter, and the same numbers in a
table underneath.

- **User:** admin *and* staff (roadmap D2, decided 2026-11-04). Staff see the
  same page narrowed to their own branches, which the server enforces.
- **Success:** on `/payments`, each bar is the sum of that month's non-void
  payments, the table shows the same numbers per branch with their totals, the
  branch filter narrows both, and a month with nothing collected shows ₱0.
- **Not in scope:** the Balances tab and anything about what a student owes
  (features 4 and 5), a list of individual payments across students (the
  school-wide ledger the roadmap leaves for later), net figures, refunds,
  payment counts, exports, and the demo dashboard at `/`.

### Gross, defined

The sum of `amount` over every payment whose `voided_at` is null and whose
`paid_on` falls in the month, in the school's currency (roadmap §2). Nothing is
netted out, because this roadmap has no refunds, discounts or fees to net.

- **Months bucket by `paid_on`.** It is already a calendar day at the school,
  so no timezone math is involved anywhere in the sum.
- **A payment counts at its enrollment's branch,** the branch it was recorded
  against, even if the student later moved.

### The contract is proposed, not read

The same arrangement as `payment-entry`. No payments backend exists, so this
spec proposes the endpoint, written to the conventions the backend already has:
`{ data }` envelopes, `.strict()` query schemas, `query.`-prefixed issue paths,
`applyScope` for staff. A dev-only fake answers it: the existing payment
interceptor, extended, adding up the same in-memory payments the student pages
record and void. When the backend ships, the fake goes and every fact below is
re-read from source.

### Proposed contract

One route:

```
GET /payments/summary?from=YYYY-MM&to=YYYY-MM[&branch_id=<uuid>]
```

The query is `.strict()`:

| Field | Rule |
|---|---|
| `from` | required, `YYYY-MM`, month `01`–`12` |
| `to` | required, `YYYY-MM`, not before `from`, and at most 36 months from `from` to `to`, counting both |
| `branch_id` | uuid, optional |

Not paginated: 36 months by a school's branches is small. Issues arrive at
`query.from`, `query.to` and `query.branch_id`; a backwards or over-long range
is an issue at `query.to`. An unknown parameter is one issue at `query`, as
`.strict()` reports it through `validate`.

**200** with `{ data: PaymentSummary }`:

```
currency      ISO 4217: organizations.currency, which every payment carries (D3)
from, to      echoed back, YYYY-MM
branches[]    the columns, by branch_name:
              { branch_id, branch_name, total }
months[]      every month from `from` to `to`, oldest first:
              { month: YYYY-MM, total, by_branch[]: { branch_id, amount } }
total         the whole range, every branch in `branches`
```

- **Every amount is a decimal string** at the currency's minor unit:
  `"1500.00"`, or `"1500"` in yen. Zero is `"0.00"`. The sums are taken in
  Postgres `numeric`.
- **Nothing is missing.** Every month in the range is present. Every month's
  `by_branch` lists every entry of `branches`, in the same order, with `"0.00"`
  where nothing was collected. An empty month is a zero, never an absent row.
- **Every total the page shows is in the response:** each month's `total`,
  each branch's `total`, and the range's `total`. The client adds nothing.
- **`branches`** is every branch the caller can see: all of the school's for an
  admin, the assigned ones for staff, narrowed to one by `branch_id`. A
  `branch_id` the caller cannot see, or one that does not exist, narrows to
  none (`branches: []`, every amount zero), the way `applyScope` treats a list
  filter. It is never a 403 or a 404, either of which would confirm that the
  branch exists.
- **Staff** are scoped through the payment's enrollment
  (`student_branches.branch_id`), the same path recording uses. A staff account
  with no branch assignments is **403**, `Account has no branch assignments`.
  There is no role gate (D2).
- **A month after the current one is allowed** and comes back zero. The page
  never asks for one, so the server needs no timezone to refuse it.

### Acceptance criteria

1. **Sidebar.** A **Payments** entry sits directly below Attendance, for admin
   and staff alike (no `adminOnly`), and opens `/payments`. For an admin, Staff
   moves to directly below Payments.
2. **Route.** `/payments` is lazy, a child of `AppLayoutComponent` (which
   already carries `authGuard` and `appGuard`), titled `Payments | Tono`. On
   load it issues exactly one request:
   `GET /payments/summary?from=<11 months back>&to=<this month>`. No
   `GET /branches`.
3. **This month is the school's**, worked out from
   `todayIn(organization.timezone)` each time a request is made, so a page left
   open past the end of a month asks for the new one.
4. **Range** offers Last 12 months (the default), Last 6 months, This year,
   Last year and Custom range. Every preset but Last year ends with the current
   month; Last year is January to December of the year before. Each change
   issues one request.
5. **Custom range** shows From and To month selects listing the 36 months that
   end with the current one, newest first. Switching to it keeps the range
   already on screen and sends nothing until a month changes. A From after To
   shows "The From month must be on or before the To month. The numbers below
   are for the last range that worked." and sends nothing.
6. **Branch** offers "All branches" to an admin and "All your branches" to
   staff, then each branch by name. The options are the `branches` of the
   latest response asked for without `branch_id`, so choosing one branch does
   not shrink the list. Choosing one sends its `branch_id`; All sends none.
7. **Chart.** Titled "Gross collected per month", with the subtitle
   `<range> · <branch> · in <currency>, the school's currency`. A range ending
   this month reads "Dec 2025 to Nov 6, 2026". One bar per month, oldest first,
   from `months[].total`. The current month is labelled "to date". A month with
   nothing collected shows ₱0 rather than a gap. Axis ticks are compact money
   (₱150K); the tooltip shows the month's exact total, formatted from the
   server's string.
8. **Table.** "Month by month", oldest first. One column per entry in
   `branches`, then Total when there is more than one; with none, Total alone.
   The footer row, Total, shows each `branches[].total` and the range `total`.
   Months read "December 2025", the current one "November 2026 (to date)".
9. **Money is never computed on the client.** Every amount on the page is a
   string from the response, formatted in the response's `currency` with the
   school's locale. Nothing adds, subtracts or rounds an amount. `Number()`
   appears only to give the chart its bar heights and inside `formatMoney`.
10. **Empty.** When the range `total` is zero, every month still shows, at ₱0,
    and the chart says "Nothing was collected in this range. Every month shows
    ₱0." With a branch chosen: "Nothing was collected at Makati in this
    range. Every month shows ₱0." Here and in AC 7, ₱0 is zero in the
    response's currency, written compact.
11. **Loading.** The first load shows a skeleton. Later loads keep the current
    numbers on screen, dimmed and `aria-busy`, until the new ones land. A newer
    request replaces one still in flight, so a slow answer never lands over a
    later choice. The filters stay usable throughout.
12. **Failure.** A failed load shows the message and a Try again. A 403 shows
    "No branches assigned to you yet" and "Ask an admin at your school to
    assign you to a branch.", with no Try again.
13. **Readable without the chart.** The chart is `role="img"` with a label
    naming the range and the branch; the table is the version a screen reader
    and a spreadsheet use, with a `<caption>` and `scope` on its headers. Every
    filter has a label.
14. **No role decides access.** The role changes words only ("All your
    branches", "at your branches"). What staff see is narrowed by the server.
15. **The fake.** With `fakePaymentsApi: true` (development only),
    `GET /payments/summary` answers from the same in-memory payments the
    student pages record and void. A payment recorded on `/students/:id` shows
    on `/payments` without a reload; a voided one drops out. Staff see only
    their branches. Failures arrive in the API's own envelope: 400 at
    `query.<field>`, 403 for staff with no branches. It sums in integer minor
    units, never in floats.

## Tech Stack

Angular 21 standalone + signals, reactive forms, Tailwind v4, Karma + Jasmine,
`ng-apexcharts` 2 over `apexcharts` 5 (already dependencies). **No new
dependencies.**

Existing pieces this builds on:

| Piece | What it gives us |
|---|---|
| `features/payment/payment.types.ts`, `payment-format.ts` | The payment types and `formatMoney`; the summary types and `compactMoney` go beside them |
| `features/payment/services/payment.service.ts` | Gains `summary()` |
| `features/payment/dev/fake-payment-api.interceptor.ts` | The in-memory payments the summary adds up |
| `features/payment/student-payments/` | The request shape: a `Subject` into `switchMap` with one result type, first-load and refreshing states, a 403 with no retry |
| `core/time/school-day.ts` | `todayIn`, `NOW` |
| `core/auth/session.store.ts` | `organization()` for timezone and locale; `isAdmin()` for wording only |
| `student-table` → `formatBirthdate` | Today as "Nov 6, 2026" in the subtitle |
| `shared/components/ecommerce/monthly-sales-chart/` | The ApexCharts bar config this chart follows. Dark mode needs nothing: the `.apexcharts-*` rules in `styles.css` already restyle axis text and tooltips |
| `shared/layout/app-sidebar/` | The nav entry and its spec |

## Commands

```
Dev (fake on):  npm start                                            # → localhost:4200, development config
Build:          npm run build                                        # production config, fake off
Test:           npm test                                             # Karma, watch
CI run:         npx ng test --watch=false --browsers=ChromeHeadless
Focused:        npx ng test --watch=false --browsers=ChromeHeadless --include='**/payment/**/*.spec.ts'
```

`--include` has to name spec files; a folder glob pulls the templates into the
test bundle and the build fails. `ng test` uses `environment.ts`, so the fake
is off in every spec unless a spec imports it. No lint script exists;
formatting follows the surrounding file.

## Project Structure

```
src/app/features/payment/
  payment.routes.ts                     PAYMENT_ROUTES: '' → PaymentsPage, provides PaymentService
  payment.types.ts                      + PaymentSummary, SummaryBranch, SummaryMonth, SummaryQuery
  payment-format.ts / .spec.ts          + compactMoney, for axis ticks
  month-range.ts / .spec.ts             YYYY-MM arithmetic, presets, month options, labels
  services/
    payment.service.ts / .spec.ts       + summary(query)
  payments/
    payments.page.ts / .html / .spec.ts /payments: range, branch, states; owns the request
    components/
      collected-chart/                  apx-chart; options from a pure function with its own spec
      collected-table/                  Month by month, footer totals
  dev/
    fake-payment-api.interceptor.ts / .spec.ts
                                        + GET /payments/summary over the same payments
    payment-summary.flow.spec.ts        The page driven against the fake; deleted with it
```

Touched:

```
src/app/app.routes.ts                                            `payments` lazy route
src/app/shared/layout/app-sidebar/app-sidebar.component.ts       Payments entry
src/app/shared/layout/app-sidebar/app-sidebar.component.spec.ts  its order and visibility
.knowledge/features-payment.md                                   the summary, in the same pass
.spec/roadmap.md                                                 status row
```

**The page owns its state and its one request.** `collected-chart` and
`collected-table` take the response and the labels as inputs and do no HTTP,
the way `student-table` sits under `students.page`. That keeps ApexCharts out
of the page's spec, which stubs the chart.

**Range and branch live in the page, not the URL,** as the student list keeps
its filters. A reload starts again at the last 12 months for all branches.

**`PaymentService` is provided by the route,** as `STUDENT_ROUTES` provides
`StudentService`. The student page's Payments section keeps providing its own
instance; the two never meet.

## Code Style

The month arithmetic carries the risk the date rules carried in
`payment-entry`, so it lives in one small file with its own spec. Months are
`YYYY-MM` strings, moved by integer arithmetic and never through `Date`:

```ts
/** A calendar month at the school, `YYYY-MM`. */
export type Month = string;

/** The month of today at the school: not the browser's, as with `todayIn`. */
export function currentMonth(timeZone: string, now: Date = new Date()): Month {
  return todayIn(timeZone, now).slice(0, 7);
}

/**
 * `addMonths('2026-01', -1)` is `2025-12`. Counting months from year zero keeps
 * the year boundary out of the arithmetic, which is where hand-rolled month
 * math goes wrong.
 */
export function addMonths(month: Month, offset: number): Month {
  const [year, m] = month.split('-').map(Number);
  const index = year * 12 + (m - 1) + offset;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Each preset as a range ending with `current`, except last year, which is whole. */
export function presetRange(preset: RangePreset, current: Month): MonthRange {
  const year = Number(current.slice(0, 4));
  switch (preset) {
    case 'last12':
      return { from: addMonths(current, -11), to: current };
    case 'last6':
      return { from: addMonths(current, -5), to: current };
    case 'thisYear':
      return { from: `${year}-01`, to: current };
    case 'lastYear':
      return { from: `${year - 1}-01`, to: `${year - 1}-12` };
  }
}
```

And the one place a number meets money, in the chart:

```ts
// Bar heights need numbers; nothing a person reads comes from them. The
// tooltip formats the server's own string for that month.
series: [{ name: 'Collected', data: months.map((m) => Number(m.total)) }],
tooltip: {
  y: { formatter: (_value, { dataPointIndex }) =>
    formatMoney(months[dataPointIndex].total, currency, locale) },
},
```

Conventions, all already established here:

- **`snake_case` on the wire, end to end.**
- **Signals for state, `computed` for anything derived.** The page's request
  stream follows `student-payments`: one `Subject`, one `switchMap`, one result
  type for success and failure.
- **Amounts stay strings; months stay `YYYY-MM`.** Labels are built by
  splitting the string, as `formatBirthdate` does for days.
- **Comments explain the *why*,** especially where the code looks over-careful.

## Testing Strategy

Karma + Jasmine, `.spec.ts` beside the file it covers, `TestBed` with stubbed
services. No new runner, no e2e layer.

**`month-range.spec.ts`**, the rules most likely to be wrong quietly:
- `currentMonth('Asia/Manila', 2026-11-30T16:30Z)` is `2026-12` while UTC is
  still `2026-11`
- `addMonths` across a year in both directions; `2026-01` minus 1 is `2025-12`
- presets in January (`last12` is `2025-02` to `2026-01`, `thisYear` one month)
  and in December
- the custom options are 36 months, newest first, ending with the current one
- month labels: `November 2025`, `Nov 2025`, and the current month's "to date"

**`payment-format.spec.ts`** gains `compactMoney`: `₱150K`, `₱1.6M` and `₱0`
in `en-PH`, not `₱150.0K` and `₱0.0`. Currency style forces a decimal into the
compact form unless `minimumFractionDigits` is 0.

**`payment.service.spec.ts`**: `summary` calls `/payments/summary` with
`from` and `to`, adds `branch_id` only when given, and unwraps `{ data }`.

**`collected-chart.component.spec.ts`**, on the options function, not on SVG:
- one category and one data point per month, oldest first
- the current month labelled "to date"; a year under the first month and each
  January
- the tooltip text is `formatMoney` of the month's string, so `"1500.10"`
  never reads `1,500.1`
- a zero month carries a ₱0 label

**`collected-table.component.spec.ts`**:
- several branches → a column each, then Total; one → that branch alone; none
  → Total alone
- the footer shows `branches[].total` and `total` from the response, untouched
- "November 2026 (to date)" for the current month

**`payments.page.spec.ts`**:
- one `summary` call on load, for the last 12 months ending this month at the
  school, and nothing else
- each preset and a custom range send the right `from` and `to`; a backwards
  custom range sends nothing and shows the message
- choosing a branch sends `branch_id`, and the options stay those of the
  all-branches response
- empty → the ₱0 sentence; failure → message and Try again; 403 → no Try again
- a second request while one is in flight: only the second lands
- staff wording: "All your branches"

**`fake-payment-api.interceptor.spec.ts`** gains, wired behind
`apiInterceptor` as before:
- recorded payments sum exactly by month and branch: `"0.10"` and `"0.20"`
  make `"0.30"`
- a voided payment is left out; empty months and branches are `"0.00"`
- staff see only their branches; `branch_id` narrows to one, or to none
- a backwards range → 400 at `query.to`; staff with no branches → 403; every
  failure an `ApiError`

**`payment-summary.flow.spec.ts`**: the real page, service and
`apiInterceptor` against the fake. A payment recorded through the chain shows
in the right bar and cell; voiding it takes it back out.

**`app-sidebar.component.spec.ts`**: Payments directly below Attendance, shown
to staff; Staff directly below Payments for an admin.

## Boundaries

**Always:**
- Keep amounts as strings and months as `YYYY-MM`, end to end.
- Work out this month from `organization.timezone`.
- Format every amount in the response's `currency`.
- Show an empty month as ₱0.

**Ask first:**
- Any backend change. The backend slice is its own piece of work and will be
  designed against this contract.
- Changing the proposed contract after this spec is approved.
- Adding the Balances tab, or anything from features 4 and 5.
- Touching `student-roster` or `attendance-checkin` files.
- Any new dependency.

**Never:**
- Add, subtract or round an amount on the client, including "just the footer"
  or "just the per-branch total".
- Fetch one summary per branch and combine them.
- Decide access by role in the client.
- Import the fake from feature code, or enable it outside the development
  environment.

## Success Criteria

Done when all fifteen acceptance criteria hold and:

1. `npx ng test --watch=false --browsers=ChromeHeadless` passes, including the
   new specs. Baseline: **566**, and never fewer.
2. `npm run build` succeeds with no new warnings, and the production
   environment still has `fakePaymentsApi: false`.
3. `npm start`, signed in as **admin**: record payments on two student pages,
   in two different months and at two branches, then open `/payments` without
   reloading. The bars and the table match what was recorded, the branch filter
   narrows both, voiding one takes it out of the totals, and Last year shows ₱0
   for every month.
4. Signed in as **staff**: only their own branches appear, in the filter and in
   the numbers.
5. With `fakePaymentsApi: false` for one load, the network panel shows the
   `GET /payments/summary` request with exactly `from` and `to` (the API
   answers 404 until it exists).
6. `.knowledge/features-payment.md` covers the summary, and the roadmap's
   status row for `payment-summary` is updated.

## Retiring the fake

The same steps as `payment-entry`, done once for both: delete
`features/payment/dev/`, the `fakePaymentsApi` flag in both environment files
and its line in `app.config.ts`; re-read this contract from backend source,
correct this spec where it differs, and re-run success criteria 3–5 against the
real API.

## Decisions

Settled here, recorded so they are not re-litigated mid-build:

- **UI first, against a proposed contract, with a dev-only fake,** as for
  `payment-entry` (roadmap, 2026-11-04).
- **One response carries the chart, the table and every total.** The page
  makes one request per view and adds nothing up. Summing in the browser is out
  twice over: list pages cap at 100 rows (`MAX_LIMIT`), and floats drift by
  cents (roadmap §2).
- **The response names its own columns,** and the branch filter's options come
  from the all-branches response. So the page makes no `GET /branches`, and has
  one failure state rather than two.
- **At most 36 months a request.** Every preset fits. Custom covers three years,
  enough until payments have been recorded for longer than that, and keeps the
  bars legible.
- **One series, the month's total.** The branch filter narrows the bars, and the
  table splits by branch. A stacked chart was not in the prototype.
- **No headline total and no payment counts** (prototype review, 2026-11-04).
  The table's footer carries the totals.
- **Staff see the page, narrowed** (D2, 2026-11-04). The sidebar entry has no
  `adminOnly`.
- **The currency cannot change once payments exist** (D3, 2026-11-04), so one
  chart is always one currency. That 409 belongs to `PATCH /organization`.
  Account settings shows the currency read-only today, so nothing here
  changes; whichever module first adds a currency field must put that 409 into
  words.

- **Collected alone, with no tab bar** (2026-11-06, the recommended default).
  The prototype opens `/payments` on Balances, but Balances needs fees
  (feature 4), which are not designed, and a tab that only says "coming later"
  is a dead end on the page people will open most. Feature 5 adds the tab bar,
  with Balances first.
- **The fake keeps its payments in `localStorage`, per organization**
  (2026-11-06, the recommended default). A monthly summary only means
  something with history, which takes a dozen payments to build up, and a
  reload used to wipe them. This changes `payment-entry`'s fake too: it is the
  same file.

## Open Questions

None block the UI. All are for the backend slice, recorded so they surface at
design time:

1. **Summing needs SQL the backend has not written yet.** PostgREST does not
   aggregate by default, so this is likely the first Postgres function. It
   cannot take `applyScope`, which works on query builders, so the service
   resolves the visible branch ids first and passes them in.
2. **`numeric` reaches the client as a JSON number** through PostgREST, which
   turns `1500.50` into `1500.5` and, past 2^53, loses digits. The function
   returns the sums as `text`. The same holds for `payments.amount` in
   `payment-entry`'s routes.
3. **More than one currency.** D3 prevents it. If it ever happens, the summary
   must fail loudly rather than add pesos to dollars: group by currency, and
   error when more than one group is non-empty.
4. **An index** on `payments (organization_id, paid_on)`, partial on
   `voided_at is null`, so a 36-month sum does not scan every payment the
   school has recorded.
