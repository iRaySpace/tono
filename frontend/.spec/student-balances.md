# Spec: `student-balances` — every student's balance, on `/payments`

Module id: **`student-balances`**. Feature 5 of [roadmap.md](./roadmap.md).

Status: **asked for on 2026-11-06 as "just mock UI": built against the dev
fake, no backend; manual browser check and review outstanding.** Suite: **716
passing**, up from 701; production and development builds clean. Nothing
committed. Designed in the prototype on the payments canvas
(<https://claude.ai/artifact/7ENxnD9SyZiYCmh5wG8Rp7>, the Payments page
artboard, Balances tab), reviewed 2026-11-04. Builds on
[`student-fees`](./student-fees.md), whose per-student balance it lists for
everyone.

## Objective

The front desk wants to know who still owes before a student walks in, not
after opening each student's page. Build the list: every student with what
they owe, their lessons left and their last payment, as of today.

- **User:** admin and staff, staff narrowed to their own branches, as on every
  money screen.
- **Success:** `/payments` opens on **Balances**, listing the students who owe,
  largest balance first. A search, a branch filter and "Only students who owe"
  narrow it; each row opens the student.
- **Not in scope:** chasing a balance (reminders, invoices, due dates), exports,
  and a total owed across students (nothing on this page adds money).

### Proposed contract

```
GET /balances?page&limit[&q][&branch_id][&owing=true][&sort=owed|name]
```

`.strict()`: `paginationQuery`; `q` trimmed 1–120 (first, middle and last
name, as `GET /students` matches); `branch_id` uuid; `owing` boolean, `true`
for students who owe more than nothing; `sort` `owed` (default: most owed
first, then by name) or `name` (last name, then first). A list envelope of
`BalanceRow`:

```
student_id, first_name, middle_name|null, last_name,
branches[]          { branch_id, branch_name|null }: the student's enrollments in scope
currency            organizations.currency
owes                decimal string over those enrollments; negative is credit
lessons_left        live packages' lessons left (D7, D8)
next_expiry|null    the soonest expiry among them
lessons_expired     lessons unused on packages that expired
packages            non-void packages
last_payment|null   { paid_on, amount }: the newest non-void payment in scope
```

- **Every number is the server's,** worked out as `GET /students/:id/balance`
  works it out (`student-fees`), as of today at the school. The client sums
  nothing, and shows no total.
- Students are those with an enrollment in scope, whatever its status: a
  student who left can still owe. Staff see their own branches; `branch_id`
  narrows further, to nothing for a branch the caller cannot see.
- 403 for staff with no branch assignments.

### Acceptance criteria

1. `/payments` shows a tab bar, **Balances** then **Collected**, as links:
   Balances is `/payments`, Collected moves to `/payments/collected`. The
   sidebar's Payments opens Balances.
2. Balances issues one `GET /balances?page=1&limit=10&owing=true&sort=owed`,
   and one `GET /branches` for the filter's options.
3. The intro reads "Who still owes: fees and package prices minus payments, per
   student, as of today. Lessons left count attended lessons." Staff read "Who
   still owes at your branches: …".
4. **Filters:** a search box (300 ms debounce, sent as `q`), a branch select
   ("All branches" or "All your branches", then each branch) and "Only students
   who owe", checked. Unchecked sends no `owing`. Each change goes back to page
   one.
5. **Sorting** by the Student and Owed column headers, with `aria-sort`: Owed
   is most owed first, Student A to Z by last name.
6. Title and sentence: "Who still owes" and "12 students owe money at all
   branches, as of Nov 6, 2026. Largest balance first." Unchecked: "All
   students" and "40 students at all branches, as of Nov 6, 2026. A to Z by last
   name." Nobody: "Nobody owes anything at Makati."
7. **Rows:** Student (a link to `/students/:id`, last name and first), Branch
   (the enrollments in scope), Owed ("₱1,500.00", "₱500.00 credit", "Paid
   up"), Lessons left ("7 left · next expiry Dec 31", "Expired · 2 unused",
   "None left" or —) and Last payment (its date, its amount under it, or "None
   yet").
8. Ten a page with Previous and Next, hidden when everything fits.
9. **Empty:** "No student at all branches matches “pena”." with a search;
   "Everyone at all branches is paid up." owing; "No students at all branches
   yet." otherwise.
10. Loading, failure and 403 as on the other money pages: a skeleton first,
    dimmed rows after, Try again on failure, none on 403.
11. **The fake** answers `GET /balances` from its ledger, the real
    `GET /students` (for who is in scope, `q` and `branch_id`) and the page's
    students' real `GET /students/:id` (for their enrollments).

## Project Structure

```
src/app/features/payment/
  fee.types.ts                   + BalanceRow, BalanceQuery
  fee-format.ts / .spec.ts       + balanceLessonsLabel
  services/fee.service.ts        + balances(query)
  payments/
    components/payments-tabs/    the Balances | Collected links
    balances.page.ts / .html / .spec.ts
  payment.routes.ts              '' → BalancesPage, 'collected' → PaymentsPage
  dev/fake-fees.ts / .spec.ts    + GET /balances
```

Touched: `payments.page.html` and its specs gain the tab bar (`/payments` →
`/payments/collected` for Collected); the knowledge doc and the roadmap.

## Boundaries

As `student-fees`: amounts are strings; every number is the server's; no role
decides access. **Ask first:** a backend change; a total across students.

## Success Criteria

All eleven hold; the suite passes, never fewer than **701**; the build is
clean.

## Open Questions

For the backend slice:

1. **Accent-insensitive search.** The prototype matched `pena` to `Peña`;
   `ilike` does not. `unaccent` would.
2. **Cost.** A balance per student over every student is the lesson rule and
   two sums, per student; a view or a cached balance may be needed at size.
