# Spec: `student-fees` — what a student owes, and the price list

Module id: **`student-fees`**. Feature 4 of [roadmap.md](./roadmap.md).

Status: **built against the dev fake on 2026-11-06; manual browser check and
the user's review outstanding.** Approved the same day with the roadmap's
recommended answers, "for now". Suite: **701 passing**, up from a baseline of
625; production and development builds clean. Nothing committed. Designed
through the clickable prototype on
the payments canvas (<https://claude.ai/artifact/7ENxnD9SyZiYCmh5wG8Rp7>, the
"Student page · Balance and fees" and "Settings · Price list" artboards), where
D6–D10 were Tweaks.

This spec lives here rather than in `SPEC.md` because `SPEC.md` still holds
`student-roster`, which is not finished.

## Objective

Tono records money in, and nothing yet about what money is due. So nobody can
say what a student owes, and the Balances tab (feature 5) has nothing to list.
Build the other half of the ledger: what the school charges, charged to a
student, and the balance that falls out of the two.

- **User:** admins keep the price list. Admins *and* staff charge students and
  void a mistaken charge, staff at their own branches, as with payments (D5).
- **Success:** on `/students/:id`, a person charges a fee or a lesson package
  picked from the price list, the student's Balance shows what they owe per
  branch and in total, and a package shows how many lessons are left, counted
  from attendance.
- **Not in scope:** the Balances tab of every student (feature 5), invoices,
  due dates and reminders, discounts as a concept (a changed price at the sale
  covers them), refunds, a payment that pays a particular fee (D9), and lessons
  taken without a package to take them from (open question 1).

### Two parts, one module

| Part | Responsibility | Depends on |
|---|---|---|
| Price list | `/price-list`: admins add, edit, archive and restore fees and lesson packages; staff read it | — |
| Charges and balance | `/students/:id`: a Fees section to charge and void, and a Balance section of owed and lessons left | Price list; `payment-entry` (paid); `attendance-checkin` (lessons used) |

They ship together: a price list nobody charges from is a settings page with no
purpose, and a charge cannot be made without one (D6). Built in that order.

### Settled (roadmap, 2026-11-06)

- **D6:** charges come from a **price list admins keep**. The item's price,
  lessons and expiry are copied onto the charge, and the amount, lessons and
  expiry can still be changed for that one sale. A later price change never
  rewrites what anyone was charged.
- **D7:** a lesson is used by a **`present` mark** at the package's branch.
  `absent` and `excused` use nothing.
- **D8:** a package **may expire**. Lessons left after its expiry show as
  expired, not as owed, and are no longer counted as left.
- **D9:** a payment pays the **balance**, not a particular charge.
- **D10:** a balance is **computed per enrollment**, shown per branch and as
  the student's total.
- **Also for now:** whoever can record a payment can add and void a charge, at
  their own branches; only admins change the price list; one price list for the
  whole school; a lesson comes off the **oldest package** that still has one.

### The contract is proposed, not read

The same arrangement as `payment-entry`: no charges or price table exists, so
this spec proposes the routes, to the conventions the backend has, and the dev
fake answers them. The fake is the existing payments fake, extended: one
ledger holds payments and charges, so the balance it works out is the same
arithmetic the server will do. It reads the attendance fake's marks for lessons
used. When the backend ships, the fakes go and every fact below is re-read from
source.

### Proposed contract

**Price list.** Admin-only writes (`requireAdmin`); reads for everyone.

```
GET  /price-items                 ?page&limit&include_archived
POST /price-items                 add one
PATCH /price-items/:id            change one
POST /price-items/:id/archive     stop offering it
POST /price-items/:id/restore     offer it again
```

`PriceItem`:

```
id, organization_id,
kind            fee | package
name            trimmed, 1–80; unique among unarchived items, ignoring case
price           decimal string, the payment amount rules
currency        organizations.currency, copied at write
lessons|null    1–100 for a package; null for a fee
valid_for|null  1–99, package only: how long a sold package lasts (D8)
valid_unit|null weeks | months, with valid_for
charge_count    charges made from it, server-computed
archived_at|null, created_at, updated_at
```

- `GET` is the existing `paginationQuery` plus `include_archived` (default
  false), packages first, then fees, each by `name`. A staff account with no
  branch assignments is 403, as on every list.
- `POST` and `PATCH` bodies are `.strict()`: `kind`, `name`, `price`,
  `lessons`, `valid_for`, `valid_unit`. A fee carrying `lessons` or
  `valid_for` is 400 at that field; so is `valid_unit` without `valid_for`.
  `PATCH` is `.partial()` with at least one key.
- **409** for a name an unarchived item already has; for a `kind` change on an
  item with charges; and for restoring an item whose name is now taken.
- Archive and restore return **200** with the item, and are idempotent.

**Charges**, nested under the student like payments:

```
GET  /students/:id/charges                      history, paginated
POST /students/:id/charges                      charge one
POST /students/:id/charges/:chargeId/void       void one
```

`Charge`:

```
id, organization_id, enrollment_id, price_item_id,
kind, name               copied from the item at the sale
amount                   decimal string: the item's price unless changed at the sale
currency                 organizations.currency, copied at write
charged_on               YYYY-MM-DD
lessons|null             package: the item's unless changed at the sale
expires_on|null          package: charged_on + valid_for unless changed; null = never
note|null
charged_by, charged_by_name|null, created_at,
voided_at|null, voided_by|null, voided_by_name|null, void_reason|null,
lessons_used|null        package only: present marks this package took (D7)
lessons_left|null        package only: lessons − lessons_used
expired                  package only: expires_on is before today at the school, with lessons left
```

- `GET` is `paginationQuery`, `charged_on` desc then `created_at` desc,
  voided charges included, staff scoped through the enrollment's branch, as
  payments are.
- `POST` is `.strict()`:

  | Field | Rule |
  |---|---|
  | `enrollment_id` | uuid, one of this student's enrollments the caller can see |
  | `price_item_id` | uuid, an unarchived item |
  | `amount` | the payment amount rules |
  | `charged_on` | real `YYYY-MM-DD`, not after today in `organizations.timezone` |
  | `lessons` | package only, required, 1–100 |
  | `expires_on` | package only, required key: a date after `charged_on`, or `null` for never |
  | `note` | trimmed, ≤ 500, nullish |

  A fee sending `lessons` or `expires_on` is 400 at that field. `currency`,
  `kind`, `name`, `organization_id` and `charged_by` are absent and must stay
  absent; `.strict()` makes each a 400.
- **201** with `{ data: Charge }`. 403 from `assertBranchAccess`; 404 for a
  student or enrollment the caller cannot see, or an unknown `price_item_id`;
  409 for an archived one.
- Void: `{ reason }`, trimmed, 1–200, `.strict()`; **200** with the charge; 403
  as for charging; 404 not on this student; 409 already void. Voiding a package
  frees its marks for the next one (below).

**Lessons used (D7, oldest first).** Each `present` mark at an enrollment, in
date order, uses one lesson of the oldest non-void package at that enrollment
(by `charged_on`, then `created_at`) that was charged on or before the mark's
date, has not expired by it (`expires_on` null or on or after it), and has a
lesson left. A mark with no such package uses nothing. It is worked out on
every read, so voiding a package, or clearing a mark, moves the count with it.

**Balance:**

```
GET /students/:id/balance

currency
owes             decimal string, every enrollment in `enrollments` summed; negative is credit
enrollments[]    { enrollment_id, charged, paid, owes, lessons_left, next_expiry|null }
```

- `charged` is the enrollment's non-void charges; `paid` its non-void
  payments; `owes` the difference. Sums in `numeric`, strings out.
- `lessons_left` adds the enrollment's packages that are not void, not expired
  and have lessons left; `next_expiry` is the soonest `expires_on` among them.
- Every enrollment the caller can see is listed, with `"0.00"` where nothing was
  charged or paid. Staff see their own branches only, so their total is the sum
  of what they can see (D10).
- 404 for a student the caller cannot see; 403 for staff with no branches.

### Acceptance criteria

**Price list**

1. **Sidebar.** A **Price list** entry sits directly below Payments, for admin
   and staff alike, and opens `/price-list`. For an admin, Staff moves to
   directly below Price list.
2. `/price-list` is lazy, titled `Price list | Tono`, and issues one
   `GET /price-items?page=1&limit=100`. Show archived asks again with
   `include_archived=true`.
3. The table shows Item, Kind (Lesson package or Fee), Price (in the item's
   currency), Lessons, Valid for ("2 months", "No expiry", or — for a fee) and
   Charged ("41 times", "Not yet"). Archived items, when shown, carry an
   Archived badge.
4. **Admins** get Add item, and Edit and Archive on each item, Restore on an
   archived one. **Staff** see the list with none of them, and a note that only
   admins change it.
5. The item form has Kind (Lesson package or One-off fee), Name, Price, and for
   a package Lessons and Valid for (a number and weeks or months, optional). It
   refuses in-form a blank name, a bad price (the payment amount rules),
   lessons outside 1–100, and a validity outside 1–99.
6. Editing an item with charges says the change applies to charges made from
   now on, and the existing charges keep their price; its kind is locked.
7. The body carries only the documented keys; a fee sends no `lessons`,
   `valid_for` or `valid_unit`. A 409 for a taken name lands on Name.
8. Archive asks first, says the charges already made are not affected, and that
   it can be restored. Restore needs no confirmation.

**Charges and balance**

9. `/students/:id` gains a **Balance** section and a **Fees** section, in that
   order, between Branches and Guardians and Payments. Each issues its own one
   request once the student has loaded: `GET /students/:id/balance` and
   `GET /students/:id/charges?page=1&limit=10`.
10. **Balance** leads with what the student owes ("Owes ₱1,500.00"), what they
    have in credit ("In credit ₱500.00"), or "Paid up". Under it, a row per
    enrollment: Branch, Charged, Paid, Owes ("₱1,500.00", "₱500.00 credit" or
    "Paid up") and Lessons left ("7 left · next expiry Dec 31", or None). Every
    amount is the server's string; the client adds and subtracts nothing.
11. Balance reloads after a charge is added or voided and after a payment is
    recorded or voided on the same page, without a page reload.
12. **Fees** lists charges ten a page, newest first: Date charged, Item (name,
    and Lesson package or Fee under it), Branch, Amount, Lessons, Charged by,
    Void. A package's Lessons reads "7 of 8 left · expires Dec 31", "All 8
    used" or "Expired Oct 5 · 2 unused"; a fee's reads —.
13. **Add charge** shows for admin and staff whenever the student has an
    enrollment; with none, the section says to enroll the student first. The
    form has Branch (a select only with more than one enrollment), Item (the
    unarchived price list, packages then fees, each with its price), and once
    an item is picked: Amount, and for a package Lessons and Expires on, then
    Date charged and Note.
14. Picking an item fills in its price, its lessons, and an expiry of the date
    charged plus its validity (empty when it has none). All three can be
    changed; a changed amount says "Changed from the list price, ₱4,500.00, for
    this charge only." Changing the date moves an expiry the person has not
    touched.
15. The form refuses in-form: no branch (with a choice), no item, a bad amount,
    lessons outside 1–100, an expiry on or before the date charged, and a date
    after today at the school. With an empty price list it says so, and for an
    admin links to `/price-list`.
16. The `POST` body carries exactly the documented keys. A fee has no
    `lessons` or `expires_on`; a package always has both, `expires_on` `null`
    when cleared. A blank note is omitted. One request however often Add charge
    is pressed.
17. On 201 the modal closes, Fees reloads at page 1, Balance reloads, and the
    section says what was charged: "Charged ₱4,500.00 for 8-lesson piano
    package at Main Campus."
18. **Void** on every charge not already void, to admin and staff alike. The
    dialog names the charge, requires a reason of 1–200, and says it stays in
    the history, stops counting toward what the student owes, and cannot be
    undone; for a package with lessons used, that those marks stay in the
    attendance. On 200 the row updates in place and Balance reloads; on 409 the
    dialog says it was already voided and Fees reloads.
19. A 400 lands each issue on its control and raises the banner for any it
    cannot place, as `payment-entry` does. 403, 404 and 409 become banners that
    say what to do next.
20. **The fake.** With `fakePaymentsApi: true`, the price list, charges and
    balance answer from the same `localStorage` ledger as payments. Lessons
    used come from the attendance fake's marks, oldest package first. Failures
    arrive in the API's own envelope.

## Tech Stack

Angular 21 standalone + signals, reactive forms, Tailwind v4, Karma + Jasmine.
**No new dependencies.**

| Piece | What it gives us |
|---|---|
| `features/payment/payment-format.ts` | `amountError`, `formatMoney`, `isZeroAmount`; charges follow the payment amount rules |
| `features/payment/student-payments/` | The section, modal and void shapes the Fees section copies; it gains a `changed` output |
| `features/payment/dev/fake-payment-api.interceptor.ts` | The ledger, the error envelope, staff scope, the student lookup |
| `features/attendance/dev/fake-attendance-api.interceptor.ts` | The marks lessons are counted from; it gains one read-only export |
| `core/time/school-day.ts` | `todayIn` for the default date and the latest allowed |
| `features/student/student-detail/` | The host page; mounts two more sections |

## Commands

```
Dev (fake on):  npm start
Build:          npm run build
CI run:         npx ng test --watch=false --browsers=ChromeHeadless
Focused:        npx ng test --watch=false --browsers=ChromeHeadless --include='**/payment/**/*.spec.ts'
```

## Project Structure

```
src/app/features/payment/
  fee.types.ts                        PriceItem, Charge, StudentBalance, the bodies and queries
  fee-format.ts / .spec.ts            lessons, owed and expiry wording; the default expiry
  services/fee.service.ts / .spec.ts  price items, charges, balance
  price-list.routes.ts                PRICE_LIST_ROUTES: '' → PriceListPage, provides FeeService
  price-list/
    price-list.page.ts / .html / .spec.ts
    components/price-item-modal/      add and edit
  student-balance/                    the student page's Balance section
  student-fees/                       the student page's Fees section
    components/add-charge-modal/
    components/void-charge-modal/
  dev/
    fake-ledger.ts                    the stored ledger every fake route shares
    fake-kit.ts                       envelope, scope, lookups, validation helpers
    fake-fees.ts / .spec.ts           price items, charges, balance, the lesson rule
    fake-payment-api.interceptor.ts   the entry point; payments and the summary, as before
    student-fees.flow.spec.ts         charge, pay and see the balance, against the fake
```

Touched:

```
src/app/app.routes.ts                                     `price-list` lazy route
src/app/shared/layout/app-sidebar/*                       Price list entry and spec
src/app/features/student/student-detail/student-detail.page.*  two more sections, Balance reload wiring
src/app/features/payment/student-payments/*               a `changed` output after record and void
src/app/features/attendance/dev/fake-attendance-api.interceptor.ts  one read-only export of marks
.knowledge/features-payment.md, .spec/roadmap.md
```

**Fees live in `features/payment/`** with payments and the summary: one money
feature, one fake, one flag. The balance needs both ledgers, and a second fake
would have to reach into the first.

**Each section owns its state and requests,** like the Payments section. The
page only passes the student, the enrollments, and one wire: `(changed)` on
Fees and Payments calls `reload()` on Balance.

## Code Style

The wording is where a balance can mislead, so it lives in `fee-format.ts`
with its own spec:

```ts
/**
 * What a package has left, in the words the Fees list uses. The numbers are
 * the server's: it counted the present marks (D7) and knows today at the school.
 */
export function lessonsLabel(charge: Charge): string {
  if (charge.kind !== 'package' || charge.voided_at) return '—';
  const total = charge.lessons ?? 0;
  const left = charge.lessons_left ?? 0;
  if (left === 0) return `All ${total} used`;
  if (charge.expired) return `Expired ${dayMonth(charge.expires_on!)} · ${left} unused`;
  return `${left} of ${total} left` + (charge.expires_on ? ` · expires ${dayMonth(charge.expires_on)}` : '');
}

/** `"-500.00"` reads as credit. A sign is read off the string; nothing is subtracted. */
export function owesLabel(owes: string, currency: string, locale: string): string {
  if (isZeroAmount(owes.replace('-', ''))) return 'Paid up';
  return owes.startsWith('-')
    ? `${formatMoney(owes.slice(1), currency, locale)} credit`
    : formatMoney(owes, currency, locale);
}
```

Conventions, as in `payment-entry`: `snake_case` on the wire; amounts are
strings; dates are `YYYY-MM-DD` strings; the amount input is `type="text"`;
signals for state; comments explain the why.

## Testing Strategy

Karma + Jasmine beside each file; `TestBed` with stubbed services.

- **`fee-format.spec.ts`:** every `lessonsLabel` case; `owesLabel` for owed,
  credit and zero; default expiry in months (Jan 31 + 1 month is Feb 28) and in
  weeks.
- **`fee.service.spec.ts`:** URLs, query and bodies for all nine routes;
  `include_archived` only when asked.
- **`fake-fees.spec.ts`**, behind `apiInterceptor`: the item rules (admin only,
  unique names, fee without lessons, kind locked once charged); a charge copies
  name and kind from its item and keeps the amount sent; the balance is charged
  minus paid per enrollment, credit included; lessons come off the oldest
  package, skip an expired one, and move when a package is voided; staff
  scope; every failure an `ApiError`.
- **`price-list.page.spec.ts`:** one request; Show archived; admin and staff
  controls; the item form's refusals and body; a 409 on Name; the kind lock;
  archive and restore.
- **`student-balance.component.spec.ts`:** one request; headline for owed,
  credit and paid up; rows; `reload()`; failure and 403.
- **`student-fees.component.spec.ts`**, **`add-charge-modal`**,
  **`void-charge-modal`:** the cases in acceptance criteria 12–19, as their
  payment twins do.
- **`student-payments.component.spec.ts`** gains: `changed` after a record and
  after a void. **`student-detail.page.spec.ts`** gains: a change from Fees or
  Payments reloads Balance. **`app-sidebar.component.spec.ts`:** the new order.
- **`student-fees.flow.spec.ts`:** the real sections, service and interceptor
  against the fake: price an item, charge it, see the balance; record a
  payment and see it fall.

## Boundaries

**Always:** amounts as strings and dates as `YYYY-MM-DD` end to end; today at
the school; every total from the server; Void to everyone who can see the row.

**Ask first:** any backend change; changing this contract after approval;
touching `student-roster` or `attendance-checkin` files beyond what Touched
lists; a new dependency; Balances (feature 5).

**Never:** add, subtract or round an amount on the client, including the
balance; let a charge be typed in without an item (D6); edit or delete a
charge; import a fake from feature code, or enable it outside development.

## Success Criteria

Done when all twenty acceptance criteria hold and:

1. The suite passes, never fewer than the baseline of **625**.
2. `npm run build` is clean; production keeps `fakePaymentsApi: false`.
3. `npm start` as **admin**: add a package and a fee to the price list, charge
   both to a student, see the balance; record a payment and see it fall; check
   the student in on `/attendance` and see a lesson used on reload.
4. As **staff**: charge and void at their own branches; the price list is
   read-only.

## Retiring the fake

With the payments fake: delete `features/payment/dev/`, the flag, its line in
`app.config.ts`, and the read-only export in the attendance fake. Re-read this
contract from backend source and re-run success criteria 3–4.

## Decisions

- **D6–D10 as recommended, and the four rules under "Settled"** (2026-11-06,
  "for now").
- **A charge always names a price item.** Typing a one-off charge is the D6
  answer that was not taken; an admin adds the item first.
- **The client always sends `amount`,** the item's price unless changed, so
  what was agreed at the desk is what is stored.
- **A package always sends `expires_on`,** `null` for never, so "no expiry"
  is said, not assumed.
- **Lessons are worked out on read,** never stored, so a voided package or a
  cleared mark cannot leave a stale count.
- **Archive, never delete,** for price items: charges point at them.
- **`/price-list` is a page of its own** with a sidebar entry, as prototyped.

## Open Questions

For the backend slice:

1. **Lessons taken with no package left.** A present mark with no package to
   use is counted nowhere. A school may want "2 lessons owed". Not built.
2. **The lesson rule in SQL.** It walks marks in date order; a window over
   marks and packages, or a function. Worked out per read for now.
3. **D3 reaches further.** The currency lock should also cover charges and
   price items, and items store `currency` for that reason.
4. **`numeric` as text,** as for payments: every amount here is returned as a
   string.
5. **Unenrolling** a student with charges: restrict, as for payments.
