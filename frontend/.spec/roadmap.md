# Roadmap — Tono frontend

The next features after the students work: the order they are built in, and
what each one waits on. Each still gets a full spec in `SPEC.md` when it
starts, and moves to `.spec/` when it ships, the way `branch.md`, `staff.md` and
`account-settings.md` did. This file holds the order and the reasons. The specs
hold the contracts.

Last updated: 2026-11-10.

## Status

| # | Module id | Feature | Backend | Frontend |
|---|---|---|---|---|
| 1 | `payment-entry` | Record a payment from a student | not designed | built against a dev fake, browser check pending ([payment-entry.md](./payment-entry.md)) |
| 2 | `payment-summary` | Graph of gross payments | not designed | built against a dev fake 2026-11-06, the Collected tab at `/payments/collected`; browser check and review pending ([payment-summary.md](./payment-summary.md)) |
| 3 | `attendance-log` | Log attendance (front-desk check-in) | not designed | `attendance-checkin` built against a dev fake, browser check pending ([attendance-checkin.md](./attendance-checkin.md)) |
| 4 | `student-fees` | What a student owes: one-off fees and lesson packages | not designed | built against a dev fake 2026-11-06 (`/price-list`, the student page's Balance and Fees), browser check and review pending ([student-fees.md](./student-fees.md)) |
| 5 | `student-balances` | Every student with what they owe and lessons left | not designed | built against a dev fake 2026-11-06 as asked, "just mock UI": the Balances tab at `/payments`; browser check and review pending ([student-balances.md](./student-balances.md)) |
| 6 | `dashboard` | The home screen at `/` | no API designed | built 2026-11-10 on fixed mock data, no HTTP, marked "Sample data" ([dashboard.md](./dashboard.md)) |

Prototype for 1 and 2, reviewed 2026-11-04:
<https://claude.ai/artifact/7ENxnD9SyZiYCmh5wG8Rp7>. The same canvas gained
feature 4 on 2026-11-06, in a row of its own below the first two.

Built before these: sign-up, sign-in, onboarding, password, branches, staff,
account settings. In progress: `student-roster` (`SPEC.md`). Queued behind it:
`student-enrollment` and `student-guardians`, from the capability map in
`SPEC.md`.

## None of these has a backend yet

Every frontend spec so far could say the backend was shipped and unchanged by
the work. None of these can.

- No `payments` or `attendance` table exists in `backend/supabase/migrations/`.
- No module exists for either. `backend/src/modules/` holds `branch`,
  `guardian`, `organization`, `profile` and `student`.
- Both appear only in the Phase 6 sketch in `backend/.knowledge/tables.md`
  ("planned, not built") and in `init.md` §12, which says they will be
  "designed next conversation".

So each feature is a backend slice followed by a frontend slice, and its
frontend spec waits for the backend half. Contract facts in these specs are read
from backend source, never guessed (see "Where every contract fact came from" in
`SPEC.md`), and for now there is no source to read.

**Changed for `payment-entry` (2026-11-02), `attendance-log` (2026-11-03) and
`payment-summary` (2026-11-04):**
the UI goes first, against a contract its own spec proposes and a dev-only fake
API. The backend slice then implements that contract, and the spec is
re-checked against the source.

Phase 1 did leave the hooks all three need:

| Already there | What it gives these features |
|---|---|
| `student_branches.id` | The enrollment key that payments and attendance both hang off. It got a surrogate id for exactly this (`backend/supabase/migrations/20260815120000_init.sql:183`), and `GET /students/:id` already returns it as `branches[].id` |
| `applyScope`, `assertBranchAccess` (`backend/src/common/scope.ts`) | Staff scoping for reads and writes. A payment or an attendance mark reaches its branch through its enrollment |
| `timezone`, `currency`, `locale` on `GET /me` | `MeOrganization` in `core/me/me.types.ts`. Dates default to the school's zone, and money formats through `Intl`, which `init.md` §13 already chose |
| `apexcharts`, `ng-apexcharts` | Already dependencies, used by `shared/components/ecommerce/monthly-sales-chart/` and `shared/components/charts/bar/bar-chart-one/`. The graph needs no new package |

## Build order

```
student-roster                       (in progress)
  │  /students/:id, and the enrollment ids it returns
  │
  ├── 1. payment-entry               backend: payments table + module      D1, D5
  │        │
  │        ├── 2. payment-summary    backend: aggregate endpoint           D2, D3
  │        │
  │        └── 4. student-fees       backend: charges + packages           D6–D9
  │                 │
  │                 └── 5. student-balances   backend: balance read    D10, reads 3
  │
  └── 3. attendance-log              backend: attendance table + module    D4
```

D1–D10 are the decisions further down. Each has to be settled before the backend
design of the feature it is listed against.

- **`student-enrollment` and `student-guardians` are not prerequisites.**
  `POST /students` already enrolls through `branch_ids`, so there are
  enrollments to pay against as soon as the roster ships, and these features only
  read them.
- **`payment-summary` needs `payment-entry`.** It charts what entry records.
- **`student-fees` needs `payment-entry`; `student-balances` needs fees and
  attendance.** Owed is charges minus payments. Lessons left is a package's
  lessons minus the ones attendance marks as used. Asked for on 2026-11-04 as a
  table of every student's balance, with fees built before any such table.
- **`attendance-log` needs neither payment feature.** It sits last because it was
  asked for last and because it carries the largest open question (D4). It can
  move up, or run alongside them, without changing anything above.
- **This is not the backend plan's order.** `init.md` §12 lists "teachers,
  classes, class sessions, attendance, then payments". Attendance needed classes
  there because the sketch hangs it off a class session. Payments never needed
  them: the sketch keys a payment to the enrollment alone, so money can come
  first.

## 1. `payment-entry`

Front desk records money a student has paid, against one of that student's
enrollments, and can see what has been recorded. Admin and staff both, staff at
their own branches only.

**Where.** A Payments section on `/students/:id`: one list across the student's
enrollments, and one Record payment control that asks which branch only when
there is more than one. `SPEC.md` already makes that page the landing place for
later student modules.

That page also settles staff scoping without any client-side check. The
enrollments in `StudentDetail` come from `listEnrollments`, which is scoped to
the caller's branches (`backend/src/modules/student/student.service.ts`), so
every enrollment a staff member can see is one they are allowed to pay against.
The server still enforces it through `assertBranchAccess`.

**Backend it needs.** A `payments` table on `student_branches.id`, with the same
composite `(enrollment_id, organization_id)` foreign key that keeps every other
join inside its tenant. Routes for a student's payment history, recording a
payment, and voiding one (D1). Likely fields: amount, date paid, method, an
optional reference and note, who recorded it. The backend design settles the
list.

What will shape the spec:

- **The date paid is a `YYYY-MM-DD` string**, never round-tripped through `Date`
  (the `birthdate` rule in `SPEC.md`). It defaults to today in
  `organization.timezone`, not the browser's zone: a laptop left on UTC would
  date a 7 a.m. Manila payment to the day before.
- **Amounts are checked against the currency's minor unit** before they are
  sent. `Intl.NumberFormat(locale, { style: 'currency', currency })` resolves it:
  2 decimals for PHP, 0 for JPY. The client never adds amounts together; totals
  come from the server (feature 2).
- **Currency is not an input.** It is the school's, copied onto each payment when
  it is written, and every amount displays in the currency stored with it.
- **A void is not a delete.** A voided payment stays in the history, marked, with
  its reason (D1).

Done when a payment recorded on `/students/:id` appears in that student's
history without a reload, a staff member cannot record one at a branch they are
not assigned to, and a voided payment stays visible as voided.

## 2. `payment-summary`

A bar chart of gross payments collected, one bar per month over a chosen range,
with a branch filter and the same numbers in a table underneath.

**Where.** A page of its own with its own sidebar entry, not the home route. `/`
still renders TailAdmin's demo `EcommerceComponent`, which `app.routes.ts` leaves
to "a separate pass", and `/` is where staff land too (D2).

**Settled from the prototype (2026-11-04).** Staff see the page too, narrowed
to their own branches (D2). Under the chart, the table has one column per
branch plus their total when the branch filter is on all branches. The range is
a preset (last 12 or 6 months, this year, last year) or a custom from–to month.
There is no range-total headline above the chart; the table's footer row
carries the totals. Payment counts were dropped with the headline. The page's
first tab is **Balances** (feature 5); this chart and its table sit under
**Collected**.

**Gross, defined.** The sum of every non-voided payment whose date paid falls in
the month, in the school's currency. Nothing is netted out, because there is
nothing to net: this roadmap has no refunds, discounts or fees. If refunds come
later, gross keeps this meaning and a net figure appears beside it.

**Backend it needs.** An aggregate endpoint: a date range and an optional branch
in, one total per month out, summed in SQL. Summing on the client does not work:

- List endpoints cap `limit` at 100 (`MAX_LIMIT` in
  `backend/src/common/pagination.ts`), so a client-side total means paging
  through every payment the school has ever recorded, on every view.
- JavaScript numbers are floats, and money summed in floats drifts by cents.
  Postgres `numeric` does not.

What will shape the spec:

- **Months bucket by the date paid.** That is already a calendar date at the
  school, so no timezone math is involved. If the backend stores a `timestamptz`
  instead, month boundaries have to be computed in `organizations.timezone`: a
  UTC boundary puts a payment made before 8 a.m. Manila time on the 1st into the
  previous month.
- **One currency per chart** (D3). `PATCH /api/v1/organization` accepts
  `currency` today (`updateOrganizationSchema`), so without a rule a school could
  switch currency partway through its payments and one bar would add pesos to
  dollars.
- **An empty month renders as 0.** A missing bar looks like missing data. A zero
  says nothing was collected.
- **The numbers also render as a table.** A screen reader cannot read the chart,
  and the table is what someone copies into a spreadsheet.
- **Chart config follows `monthly-sales-chart`** for theme and dark mode. Axis and
  tooltip values go through `Intl.NumberFormat`.

Done when each bar matches a SQL sum over seeded payments, voided payments are
left out, the branch filter narrows the totals, and an empty month shows 0.

## 3. `attendance-log`

Record who came on a given day at a branch, and see a student's attendance over
time. Admin and staff, staff at their own branches only.

**D4 comes first.** The backend sketch keys attendance to a class session:
`attendance(class_session_id, enrollment_id, status)` in `tables.md`. Built that
way, attendance waits for classes, class sessions, class rosters and teacher
assignment, which is the whole teaching-operations phase, including the
scheduling model `init.md` §14 calls "the biggest modelling question in that
phase".

| | A: daily log | B: per class session |
|---|---|---|
| One row is | an enrollment, a date, a status | an enrollment, a session, a status |
| Needs first | nothing new | classes, sessions, rosters, teacher assignment, a recurrence model |
| Answers | did the student come that day | which lesson did they come to |
| Size | one table, one module, one page | a phase |

Recommended: **A**, keeping the sketch's status values (`present`, `absent`,
`excused`) and designed so a nullable `class_session_id` can be added later
without rewriting existing rows. The cost: two lessons on the same day at the
same branch get one mark, not two. Choose B only if classes and scheduling are
wanted anyway, and then attendance comes after them.

The rest of this section assumes A.

**Where.** An `/attendance` register: pick a branch and a date, mark each
student, save once. A read-only Attendance section on `/students/:id` shows the
history.

**Backend it needs.** An `attendance` table on `student_branches.id`, unique on
enrollment and date. A register read for one branch and one day, returning its
active enrollments plus any marks already saved. A bulk save that upserts on that
unique key. A history read per student. `GET /branches/:id/students` already
lists a branch's students and can filter by enrollment status, but it returns
plain `Student` rows without the enrollment id a mark needs, so it cannot serve
as the register read.

What will shape the spec:

- **Saving a register twice must not duplicate it.** The bulk save replaces that
  day's marks. That is why the unique key and the upsert belong in the backend
  design, not in client-side care.
- **Unmarked is not absent.** A register saved with someone untouched leaves them
  unrecorded. Defaulting them to absent writes a false mark into their history.
- **The register lists `active` enrollments only.** `student_branches.status` is
  `active | inactive | transferred`, and a student who transferred out does not
  belong on today's list. Their past marks stay on their own page.
- **The date follows the payment rule**: a `YYYY-MM-DD` string, defaulting to
  today in the school's zone.

Done when saving the same branch and day twice leaves one mark per student,
untouched students stay unrecorded, a student's page shows their history, and a
staff member cannot open another branch's register.

## 4. `student-fees`

What a student owes. Asked for on 2026-11-04, because a table of balances
needs it first.

**What the school charges** (answered 2026-11-04): one-off fees, such as
registration, recital or materials, and lesson packages, a number of lessons
sold for a price. No monthly tuition and no per-lesson billing.

So "balance" has two meanings, and both are kept:

- **Owed**, in money: non-void charges minus non-void payments. A one-off fee is
  one charge. A package's price is one charge.
- **Lessons left**: a package's lessons minus the lessons used. What counts as
  used is D7, which ties this feature to `attendance-log`. Under D4's daily log,
  two lessons on one day at one branch are one mark.

**Backend it needs.** A `charges` ledger on `student_branches.id`, shaped like
`payments`: amount as `numeric`, currency copied at write time, voided with a
reason, never edited or deleted. Packages add a lesson count and an optional
expiry (D8), on the charge or in a table of their own; the backend design
decides. A price list too, if D6 says so.

**Where.** Not settled. Likely a Fees section on `/students/:id` beside
Payments, plus a price list in settings if D6 wants one. Prototype first.

## 5. `student-balances`

A table of every student with what they owe and their lessons left, filterable
by branch, each row opening the student. Staff see their own branches, the same
scoping as everything else.

**Where** (decided 2026-11-04): on `/payments`, as the page's first tab,
**Balances**, beside **Collected**, which holds feature 2's chart. Seeing who
still owes is what the page is for. Balances are as of today, so the range
filter belongs to Collected alone; the branch filter applies to both. As
prototyped: only students who owe by default, largest balance first, search by
name, sort by name, a credit shown as a credit, and the last payment beside
each balance.

Done when owed matches charges minus payments summed in SQL over seeded data,
voided rows on either side are left out, and lessons left matches each package
minus the lessons D7 counts as used.

## Decisions

Each must be settled before the backend design of the feature it blocks.
Recommendations are defaults; overrule any of them.

| id | Question | Blocks | Recommended | Why |
|---|---|---|---|---|
| D1 | Payments: ledger or balance column? (`init.md` §14 asks this too) | 1 | Ledger. Append-only rows; a mistake is voided with a reason, never edited or deleted | Feature 2 charts payments by date, and a balance column keeps no dates to chart. Wanting the graph settles this one |
| D2 | Who sees the gross summary? | 2 | **Decided 2026-11-04:** admins and staff, staff narrowed to their own branches through `applyScope`. No `adminOnly` on the sidebar entry | Recommended was admin only; overruled. `applyScope` already narrows staff, so nothing new is needed. A staff account with no branches gets the usual 403 state |
| D3 | What does the summary do if the school changes currency? | 2 | **Decided 2026-11-04:** refuse a currency change once any payment exists (409), and still store currency on each payment | Pesos plus dollars has no right answer without exchange rates. Switching currency partway through the payments is a migration, not a settings change. Account settings has to show that 409 in words |
| D4 | Attendance: daily log or per class session? | 3 | **Decided 2026-11-03:** daily log (A above), with front-desk check-in as the main screen | Ships without pulling in classes and scheduling |
| D5 | Who may void a payment? | 1 | **Decided 2026-11-04:** anyone who can record one, so staff at their own branches | Recommended was admin only; overruled. The risk stands: the person holding the cash can void its record. The void keeps who, when and why on the row, so it shows in the history instead of vanishing |
| D6 | Fees and packages: picked from a price list, or typed per student? | 4 | **Decided 2026-11-06:** a price list admins keep. The price is copied onto each charge and can be changed at the sale | A price change must not rewrite what students already owe |
| D7 | What uses up a package lesson? | 4, 5 | **Decided 2026-11-06:** a `present` mark at the package's branch. `absent` and `excused` do not | Attendance already records this. Schools that count no-shows can ask for it later |
| D8 | Do packages expire? | 4 | **Decided 2026-11-06:** an optional expiry date. Lessons left after it show as expired, not as owed | Some schools sell "8 lessons within 2 months", some do not |
| D9 | Does a payment pay a particular fee or package? | 4, and 1's backend | **Decided 2026-11-06:** no. Owed = non-void charges minus non-void payments, per enrollment | Keeps the `payment-entry` contract as proposed. Paying a specific charge can come later as one optional field |
| D10 | Is a balance per enrollment or per student? | 5 | **Decided 2026-11-06:** computed per enrollment, shown per student as the sum, and per branch when filtered | Payments and charges both hang off `student_branches.id` |

D6–D10 took the recommended option, "for now" (2026-11-06), after the fees
prototype on the canvas above. The same review confirmed four smaller rules,
also for now:

- Anyone who can record a payment can add and void a charge, at their own
  branches, as with D5.
- Only admins change the price list. Staff read it, and pick from it when
  charging.
- One price list for the whole school, the same at every branch.
- A lesson comes off the oldest package that still has one, at that branch.

## Not in this roadmap

- **Invoices, due dates and reminders.** Features 4 and 5 record what a student
  owes and show it. Nothing here bills a student or chases a balance.
- **Refunds.** A void covers a mistake. Money handed back has no representation
  yet.
- Online payment gateways, and printed or emailed receipts.
- Classes, scheduling and teacher assignment, unless D4 goes to B.
- **Tono billing schools.** `plan`, `billing_exempt` and the
  `organization_active_students` view are about schools paying Tono. Payments in
  this file are students paying their school.
- A school-wide `/payments` list across students. It is the natural next step
  after feature 2, not part of it.

## How a feature moves

1. Settle its decisions above.
2. Backend: design, migration, module, and the `init.md` §11 bar of a happy-path,
   a failure-path and a cross-tenant test per endpoint. Recorded in
   `backend/.knowledge/`.
3. Frontend spec in `SPEC.md`, its contract read from the new backend source.
4. `tasks/plan.md` and `tasks/todo.md`, then the build.
5. The spec moves to `.spec/`, the plan and todo to `tasks/archive/`, and a
   `.knowledge/features-*.md` is written.
6. The status table at the top of this file is updated.

## Related

- `SPEC.md` — `student-roster`, the module these build on
- `backend/.knowledge/init.md` — §4 and §12 for the Phase 6 sketch, §14 for its open questions
- `backend/.knowledge/tables.md` — the Phase 6 entity sketch
- `backend/.knowledge/modules-student.md` — enrollment scoping
