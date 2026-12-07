# features/payment

**Purpose:** Money students pay their school. Two screens so far:

- **The Payments section of `/students/:id`** (`payment-entry`): front desk and admins record money a student paid, against one of that student's enrollments, see the history across enrollments, and void a mistake. Spec: `.spec/payment-entry.md`.
- **`/payments`**, two tabs. **Balances** (`student-balances`, at `/payments`, where the sidebar lands): every student in scope with what they owe, lessons left and last payment, as of today; search, branch and "Only students who owe". Spec: `.spec/student-balances.md`. **Collected** (`payment-summary`, at `/payments/collected`): gross collected per month over a range, as a bar chart and a table, filterable by branch. Spec: `.spec/payment-summary.md`. Admin and staff on both, staff narrowed to their own branches by the server.
- **Fees** (`student-fees`): `/price-list`, where admins keep the fees and lesson packages the school sells, and on `/students/:id` a **Fees** section to charge from it and a **Balance** section of what the student owes and the lessons left. Spec: `.spec/student-fees.md`.

All were built **UI first, against a proposed contract**. The backend now answers it (`backend/src/modules/payment` and `fee`), from memory until tables exist; the dev-only fake is off (`fakePaymentsApi: false` in development) and stays until then.

## Files
- `src/app/features/payment/payment.types.ts` — the **proposed** wire contract (`Payment`, `RecordPaymentInput`, `VoidPaymentInput`, `PaymentSummary`, `SummaryQuery`), method labels and order
- `src/app/features/payment/payment-format.ts` — `minorUnits`, `amountError`, `formatMoney`, `compactMoney`, `isZeroAmount`, `currencySymbol`; the money rules, pinned by their own spec
- `src/app/features/payment/month-range.ts` — `YYYY-MM` arithmetic: `currentMonth`, `addMonths`, `presetRange`, `monthOptions`, `formatMonth`, and the 36-month cap
- `src/app/features/payment/services/payment.service.ts` — `list`, `record`, `void`, `summary` (all proposed)
- `src/app/features/payment/payment.routes.ts` — `PAYMENT_ROUTES`: `/payments`, providing `PaymentService`
- `src/app/features/payment/payments/balances.page.*` — `/payments`, Balances: search, branch, owing, sort, pager
- `src/app/features/payment/payments/payments.page.*` — `/payments/collected`, Collected: range, branch, states; owns its one request
- `src/app/features/payment/payments/components/payments-tabs/` — the Balances | Collected links; each page says which it is
- `src/app/features/payment/payments/components/collected-chart/` — `apx-chart`, its options from `collectedChartOptions`, a pure function
- `src/app/features/payment/payments/components/collected-table/` — "Month by month", from `collectedTable`, a pure function
- `src/app/features/payment/student-payments/student-payments.component.ts` / `.html` — the student page's section: owns rows, page, states, notice, both modals; provides `PaymentService` itself
- `src/app/features/payment/student-payments/components/record-payment-modal/` — branch, amount, date paid, method, reference, note; does its own write
- `src/app/features/payment/student-payments/components/void-payment-modal/` — reason, 409 handling; does its own write
- `src/app/features/payment/fee.types.ts`, `fee-format.ts` — the **proposed** fees contract (`PriceItem`, `Charge`, `StudentBalance`), and its wording: `lessonsLabel`, `owesLabel`, `balanceHeadline`, `defaultExpiry`, `sameAmount`
- `src/app/features/payment/services/fee.service.ts` — the price list, a student's charges, their balance (all proposed)
- `src/app/features/payment/price-list.routes.ts`, `price-list/` — `/price-list` and its item form
- `src/app/features/payment/student-balance/` — the student page's Balance section
- `src/app/features/payment/student-fees/` — the student page's Fees section, its add-charge and void-charge dialogs
- `src/app/features/payment/dev/fake-payment-api.interceptor.ts` — **dev only**; the entry point for every money route: payments and the summary itself, fees through `fake-fees.ts`
- `src/app/features/payment/dev/fake-ledger.ts`, `fake-kit.ts`, `fake-fees.ts` — what the fake keeps (per school, in `localStorage`), what its routes share, and the fees routes with the lesson rule
- `src/app/features/payment/dev/*.flow.spec.ts` — each screen driven against the fake through the real service and `apiInterceptor`; they go when the fake goes
- `src/app/features/student/student-detail/student-detail.page.*` — mounts `<app-student-payments>` below Branches and Guardians
- `src/app/features/student/student.routes.ts` — `/students/:id` routed here (it was built in `student-roster` but unreachable); `students.page` now opens a row on it
- `src/app/app.routes.ts` — `payments`, lazy; `src/app/shared/layout/app-sidebar/` — the Payments entry, below Attendance, no `adminOnly`
- `src/app/app.config.ts`, `src/environments/*` — `fakePaymentsApi` flag and registration

## Entry points
- `StudentPaymentsComponent` (`app-student-payments`) — inputs `studentId`, `studentName`, `enrollments` (signal inputs); output `changed` after a record or void
- `StudentFeesComponent` (`app-student-fees`) — the same inputs; output `changed` after a charge or void
- `StudentBalanceComponent` (`app-student-balance`) — the same inputs; `reload()`, which the detail page calls on either `changed`
- `BalancesPage` (`/payments`) and `PaymentsPage` (`/payments/collected`), both in `PAYMENT_ROUTES`; `PriceListPage` (`/price-list`, `PRICE_LIST_ROUTES`)
- `PaymentService`, `FeeService` — the seams. Each section and route provides its own instance. Never root
- `fakePaymentsApi` — registered only when `environment.fakePaymentsApi` is true

## Dependencies
- Internal: `core/http/*`, `core/auth/session.store.ts` (`organization()`: timezone, locale, currency; `isAdmin()` on `/payments` for wording only), `core/time/school-day.ts` (`todayIn`, `formatSchoolDay`, `NOW`), `features/student/student.types.ts`, `formatBirthdate` from `student-table`, `shared/components/ui/modal`, `ng-apexcharts`
- External, real: `GET /students/:id` (the page's, and the fake's lookup when recording); `GET /branches` (only the fake's, for the summary's branch names)
- External, proposed: `GET /students/:id/payments?page&limit`, `POST /students/:id/payments`, `POST /students/:id/payments/:paymentId/void`, `GET /payments/summary?from&to[&branch_id]`, `GET|POST /price-items`, `PATCH /price-items/:id`, `POST /price-items/:id/archive|restore`, `GET|POST /students/:id/charges`, `POST /students/:id/charges/:chargeId/void`, `GET /students/:id/balance`, `GET /balances?page&limit[&q][&branch_id][&owing][&sort]`
- Dev only: `fakeAttendanceMarks()` from the attendance fake, which lessons used are counted from

## How it connects
- The detail page loads `StudentDetail`, then renders the section with the student's enrollments; the section issues one `GET …/payments?page=1&limit=10`
- Record: modal posts → emits the `Payment` → section reloads page 1, tints the new row, and shows "Payment recorded: ₱4,500.00, cash, at Main Campus."
- Void: modal posts → emits the voided `Payment` → section replaces the row in place. A 409 makes the modal say someone got there first and the section reload its page
- The branch shown on each row is looked up by `enrollment_id` in the enrollments the page already holds; the payment row carries no branch
- `/payments` works out this month at the school, asks `GET /payments/summary` once for the range and branch, and hands the answer to the chart and the table. Its branch options are the `branches` of the latest answer asked for without `branch_id`
- The detail page shows Balance, Fees and Payments in that order. Fees and Payments each emit `changed` after a write, and the page answers with `balance.reload()`: the Balance never works anything out itself
- Add charge loads the unarchived price list, and picking an item copies its price, lessons and expiry (date charged plus its validity) into the form, all changeable for that sale. The charge is posted with the item's id; the server copies its name and kind
- In development the fake sits **behind** `apiInterceptor`, so base URL, token and error mapping are real; only the money server is fake. Payments, charges and the price list share one ledger, so a payment recorded on a student page shows on `/payments` and in the Balance

## Gotchas
- **The contracts are proposed.** When the backend ships: delete `features/payment/dev/`, the `fakePaymentsApi` flag in both environments and its line in `app.config.ts`; re-read every field from backend source and correct both specs where they differ.
- **Amounts are strings, end to end.** The amount input is `type="text"` with `inputmode="decimal"`, never `type="number"` (which, like `InputFieldComponent`, produces a float). `Number()` appears only inside `formatMoney`, for display, and in the chart's `series`, for bar heights. Nothing in the client adds amounts.
- **Every total on `/payments` is a field of the response**: each month's, each branch's, and the range's. The table's spec makes the server's totals disagree with its cells on purpose, so a table that added anything up would show it.
- **Each amount shows in the currency it came with:** a payment's own `currency`, a summary's `currency`. D3 blocks a currency change once payments exist, but the stored currency is the one to trust.
- **Today and this month are the school's.** `todayIn(organization.timezone)` gives the default date paid and the latest allowed, worked out when the modal opens and again on Save. `/payments` works out this month on every request, so a page left open past month end asks for the new one.
- **Months are `YYYY-MM` strings**, moved by counting from year zero (`addMonths`) and compared as strings. Never through `Date`.
- **`compactMoney` needs `minimumFractionDigits: 0`.** Currency style otherwise writes `₱150.0K` and `₱0.0`.
- **Dynamic `<select>`s bind `[selected]` on each option.** A `[value]` on the select is applied before `@for` has made the options, so a default that is not the first option would silently show the first one.
- **No role checks decide anything here.** Anyone who can record can void (roadmap D5); staff see `/payments` too (D2); the server's branch scoping is the boundary. The role only changes words on `/payments` ("All your branches").
- **No default method,** on purpose: a default makes a mistyped e-wallet payment look like cash and breaks the cash drawer count.
- **Blank reference or note is omitted**, never sent as `""`. The body is `.strict()`, so `currency`, `organization_id` and `recorded_by` are never sent either. Likewise `/payments` sends no `branch_id` at all for every branch.
- With exactly one enrollment, Branch is text, not a select, and a server issue on `body.enrollment_id` becomes a banner because there is no control to put it on.
- A 400 puts each issue on its control by path, and **any issue it cannot place raises the form banner too**, even when others were placed. `.strict()` refusals are such an issue: Zod 3 reports unknown keys once, on the object, so `validate` sends them at `body` (or `query`), not `body.<key>`. The fake does the same.
- **The fake keeps payments in `localStorage`**, under `tono.fakePayments.<organization id>`, so they survive a reload. Delete that key in devtools to start a school from nothing. Blocked or full storage falls back to memory. Specs call `resetFakePayments()`, which clears both.
- **While the fake is on, payment requests never reach the network panel**; it answers them in-page. To read one there before the backend ships, set `fakePaymentsApi: false` for the check: the request goes out and the API answers 404. Otherwise the flow specs read the serialized request at the same point.
- The fake looks the student up through the real `GET /students/:id`, which is already scoped for staff, so an enrollment at a branch they are not assigned to is a 404 there where the proposed route answers 403. Only a stale page can send one.
- The section's spec stubs `PaymentService` with `TestBed.overrideComponent(…, { set: { providers } })`, because the section provides it; the detail page's spec swaps the whole section for a stub so it needs no HTTP. `/payments` specs swap the chart for a stub; ApexCharts draws nothing they need, and the options are tested as a pure function.
- `void` is a method name on `PaymentService`. Legal in TypeScript, but it reads oddly; it matches the route.
- **Every charge comes from the price list** (D6). There is no typed one-off charge; an admin adds the item first. Staff read `/price-list` but get none of its buttons, and the server's `requireAdmin` refuses them anyway.
- **Lessons left are worked out on read**, never stored: each present mark at the enrollment, in date order, uses a lesson of the oldest live package that was bought by that day and had not expired (D7, D8). Voiding a package or clearing a mark moves the count. In the fake this is `lessonsUsed` in `fake-fees.ts`.
- **The attendance fake keeps its marks in memory only**, so after a reload the packages show no lessons used until students are checked in again. Charges and payments survive the reload; marks do not.
- **A credit is read off the sign of the string** (`owesLabel`, `balanceHeadline`); `sameAmount` compares two amounts by their digits. Nothing in the client makes a float out of money, even to compare.
- The fake's ledger is version 2 in `localStorage` (payments, charges, price items). A version 1 entry from before fees still loads, with an empty price list.
- **The fake's `GET /balances`** asks the real `GET /students` who is in scope (and for `q` and `branch_id`), works each balance out from the ledger, and asks the real `GET /students/:id` only for the page's students, for the Branch column. It sees at most 100 students: the real list's `MAX_LIMIT`.
- **Balances shows no total across students.** Its sentence counts students; adding their balances up would be client arithmetic on money, and a number nobody asked for.

## Related
- `.spec/payment-entry.md`, `.spec/payment-summary.md`, `.spec/student-fees.md` — the specs and the proposed contracts
- `.spec/roadmap.md` — feature 5 (`student-balances`) builds on all of this, and adds the Balances tab to `/payments`
- [features-attendance.md](./features-attendance.md) — the same UI-first pattern and fake arrangement
