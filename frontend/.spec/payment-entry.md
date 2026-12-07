# Spec: `payment-entry` — recording a student's payments on `/students/:id`

Module id: **`payment-entry`**. Feature 1 of [roadmap.md](./roadmap.md).

Status: **built against the dev fake on 2026-11-04 and audited against this
spec on 2026-11-06; manual browser check outstanding.** Reviewed first through
a clickable prototype (<https://claude.ai/artifact/7ENxnD9SyZiYCmh5wG8Rp7>, the
student page), which changed one rule: anyone who can record a payment can void
it (roadmap D5). Suite: **566 passing**, up from a baseline of 498; production
and development builds clean. Nothing committed.

This spec lives here rather than in `SPEC.md` because `SPEC.md` still holds
`student-roster`, which is not finished (see Prerequisite below).

## Objective

The front desk takes money from a student and has nowhere to write it down.
Build the place: a Payments section on the student's own page where a person
records a payment against one of that student's enrollments, sees what has
been recorded, and voids a mistake.

- **User:** admin *and* staff record payments, and **anyone who can record can
  void** (roadmap D5, decided 2026-11-04). Staff do both only at their own
  branches, which the server enforces. A void hides nothing: who voided the
  payment, when and why stay on the row.
- **Success:** on `/students/:id`, a person records a payment, it appears at the
  top of that student's history without a reload, and a voided payment stays
  in the history, marked void, with its reason.
- **Not in scope:** what a student owes (fees and balances are roadmap features
  4 and 5), refunds, receipts, totals of any kind, and the gross summary graph,
  which is `payment-summary`, the next module.

### The contract is proposed, not read

Every earlier spec read its contract from backend source. This one cannot:
there is no `payments` table and no payments module (roadmap, "None of these
has a backend yet"). On 2026-11-02 the decision was to build the UI first:

1. This spec **proposes** the contract below. It is written to match the
   conventions the backend already has (envelopes, `.strict()` bodies,
   `body.`-prefixed issue paths, 404-not-403 for records the caller cannot
   see), so implementing it should mean no new patterns on the server.
2. A **dev-only fake** answers those endpoints from memory, so the UI can be
   clicked through now. It is an HTTP interceptor that sits *behind*
   `apiInterceptor`, so the real `PaymentService` and the real error mapping
   run in the browser. Only the server is fake.
3. When the backend slice ships, the fake is deleted and every contract fact
   here is re-checked against backend source, as in every other spec. Where the
   two disagree, source wins and this spec is corrected.

### Prerequisite: `/students/:id` is not routed yet

`student-detail.page.ts`, its template and its spec exist (written 2026-08-23,
as `student-roster` T9), but `STUDENT_ROUTES` has only the list route. The
payments section has no reachable home until that route exists. This module
adds the one route entry, because without it nothing here can be seen. The
rest of T9's verification and T10 stay on `student-roster`'s todo; this module
does not tick them.

### Proposed contract

Three routes, all nested under the student, like `/students/:id/branches`:

```
GET  /students/:id/payments                     history, paginated
POST /students/:id/payments                     record one
POST /students/:id/payments/:paymentId/void     void one
```

There is **no `PATCH` and no `DELETE`.** A payment is immutable once written,
and voiding is its only state change (roadmap D1: a ledger, not a balance).

**`Payment`**, the row every route returns:

```
id, organization_id, enrollment_id,
amount           decimal string, e.g. "1500.00"
currency         ISO 4217, copied from organizations.currency at write time
paid_on          YYYY-MM-DD
method           cash | bank_transfer | e_wallet | card | cheque | other
reference|null, note|null,
recorded_by, recorded_by_name|null, created_at,
voided_at|null, voided_by|null, voided_by_name|null, void_reason|null
```

A payment is void exactly when `voided_at` is not null.

The row carries `enrollment_id` and no branch. The student page already holds
the student's enrollments (`StudentDetail.branches`, each with `branch_name`),
so the branch is looked up there. A future school-wide ledger can ask for an
embedded branch then; adding a field later is not a breaking change.

**`GET /students/:id/payments`**: `page` (default 1) and `limit` (default 20,
max 100), the existing `paginationQuery`. Rows are ordered `paid_on` desc, then
`created_at` desc, and include voided payments. Response is
`{ data: Payment[], meta: { page, limit, total } }`.

- Staff see only payments on enrollments at their own branches, the same
  scoping `listEnrollments` already applies.
- Unlike `GET /students`, `meta.total` should be exact: a payment has one
  enrollment and an enrollment has one branch, so there is no `!inner` fan-out
  to overcount.
- A student the caller cannot see is **404**, as on `GET /students/:id`. A staff
  account with no branch assignments is **403**.

**`POST /students/:id/payments`**, `.strict()`:

| Field | Rule |
|---|---|
| `enrollment_id` | uuid, required; one of *this* student's enrollments that the caller can see |
| `amount` | string, required; `^\d{1,10}(\.\d+)?$`, more than zero, no more decimals than the currency's minor unit |
| `paid_on` | `YYYY-MM-DD`, a real calendar date, not after today in `organizations.timezone` |
| `method` | one of the six values above, required |
| `reference` | trimmed, ≤ 60, nullish |
| `note` | trimmed, ≤ 500, nullish |

Absent, and must stay absent: `currency` (the school's, copied server-side),
`organization_id` and `recorded_by` (both from the token). Under `.strict()`
each of them is a 400.

Returns **201** with `{ data: Payment }`. Errors: 400 with `error.details`
issues at `body.<field>`; 403 from `assertBranchAccess` on the enrollment's
branch; 404 for a student the caller cannot see, or an `enrollment_id` that is
not this student's.

**`POST /students/:id/payments/:paymentId/void`**: `{ reason }`, trimmed,
1–200, `.strict()`. No role gate: it is scoped like recording, so staff get
**403** from `assertBranchAccess` for a payment at a branch they are not
assigned to. Returns **200** with the voided `{ data: Payment }`. **404** for a
payment not on this student, **409** for one already voided.

### Acceptance criteria

1. `/students/:id` is routed, lazily, under the existing `/students` feature. Its
   Payments section renders below Branches and Guardians, and issues one
   `GET /students/:id/payments?page=1&limit=10` once the student has loaded.
2. Each row shows the date paid, the amount formatted in **the payment's own
   currency** with the school's locale, the method, the branch (looked up by
   `enrollment_id`, em dash if not found), the reference (em dash if null) and
   who recorded it. Server order is kept.
3. Ten rows a page with Previous and Next, hidden when everything fits on one
   page.
4. No payments: a sentence, not a blank area. A failed load: the message and a
   Try again, inside the section only; the rest of the page stays. A 403 shows
   the server's message with no Try again, because retrying changes nothing.
5. **Record payment** shows for admin and staff whenever the student has at
   least one enrollment. With none, the section says to enroll the student at a
   branch first and shows no button.
6. The form has Branch, Amount, Date paid, Method, Reference and Note. Branch is
   a required select only when the student has more than one enrollment, each
   option showing branch name and enrollment status. With exactly one, the
   branch is shown as text and its `enrollment_id` is sent.
7. Amount is a text input with `inputmode="decimal"`. It is refused in-form when
   empty, not digits with an optional decimal point, zero, or carrying more
   decimals than the currency allows (2 for PHP, 0 for JPY). A preview under
   the field shows the amount formatted, e.g. `₱1,500.00`.
8. Date paid defaults to **today in `organization.timezone`**, not the
   browser's, and a date after that is refused in-form.
9. Method has **no default**; Save without one is refused in-form.
10. The `POST` body carries exactly the documented keys: never `currency`,
    `organization_id` or `recorded_by`; a blank Reference or Note is omitted.
11. Submitting fires **one** request, however many times Save is pressed while
    it is in flight.
12. On 201 the modal closes, the history reloads at page 1, and the section
    shows a notice naming the amount, method and branch: "Payment recorded:
    ₱4,500.00, cash, at Main Campus."
13. A 400 puts each `error.details` issue on its control by its `body.` path;
    an unmatched path becomes a form-level banner. 403 and 404 become banners
    with copy that says what to do next.
14. **Void** shows on every row not already void, to admin and staff alike. No
    client-side role check: the server's branch scoping is the boundary.
15. The void dialog names the payment (amount, date, branch), requires a reason
    of 1–200 characters, and says the payment stays in the history, marked void,
    and that this cannot be undone. On 200 the row updates in place. On 409 the
    dialog says it was already voided and the history reloads. It cannot
    double-submit.
16. A voided row stays in the list with a **Void** badge, its amount struck
    through, and the reason and who voided it visible.
17. With `fakePaymentsApi: true` (development environment only), all three
    routes answer from memory with a short delay, failures arrive in the API's
    own error envelope, and every other request passes through untouched. The
    production environment sets the flag to `false`. Since `payment-summary`
    (2026-11-06) the fake also keeps its payments in `localStorage` per
    organization, so they survive a reload.

## Tech Stack

Angular 21 standalone + signals, reactive forms, Tailwind v4, Karma + Jasmine.
**No new dependencies.**

Existing pieces this builds on:

| Piece | What it gives us |
|---|---|
| `core/http/api.types.ts`, `unwrap.ts` | Envelopes, `ApiError`, `toIssues`, `unwrapList`, `unwrapData` |
| `core/http/api.interceptor.ts` | Base URL, token, envelope → `ApiError`. The fake sits behind it |
| `core/auth/session.store.ts` | `organization()` for timezone, locale and currency |
| `features/student/student-detail/` | The host page, and the enrollments it already loaded |
| `student-form-modal` | The modal shape, `applyIssues`, server-error-per-control |
| `delete-student-modal` | The confirm shape and its double-click guard |
| `student-table` → `formatBirthdate` | `YYYY-MM-DD` → `Mar 5, 2010` by splitting the string; the detail page already reuses it for `enrolled_at` |
| `shared/components/ui/modal/`, `form/input/`, `form/select/`, `form/label/` | Primitives |

## Commands

```
Dev (fake on):  npm start                                            # → localhost:4200, development config
Build:          npm run build                                        # production config, fake off
Test:           npm test                                             # Karma, watch
CI run:         npx ng test --watch=false --browsers=ChromeHeadless
Focused:        npx ng test --watch=false --browsers=ChromeHeadless --include='**/payment/**/*.spec.ts'
```

`npm start` serves the `development` configuration, whose `fileReplacements`
swap in `environment.development.ts`; that is where the flag is on. `ng test`
uses `environment.ts`, so the fake is off in every spec unless a spec imports
it directly. No lint script exists; formatting follows the surrounding file.

`--include` has to name spec files. `'**/payment/**'` also pulls the templates
into the test bundle, and the build fails with `No loader is configured for
".html" files`.

## Project Structure

```
src/app/features/payment/
  payment.types.ts                      The proposed wire contract
  payment-format.ts / .spec.ts          minorUnits, amountError, formatMoney
                                        (todayIn now lives in core/time/school-day.ts,
                                        built with attendance-checkin; reuse it)
  services/
    payment.service.ts / .spec.ts       list, record, void
  student-payments/
    student-payments.component.ts / .html / .spec.ts
                                        The section: owns rows, meta, page, loading,
                                        error, both modals. Inputs: studentId, enrollments
    components/
      record-payment-modal/             The form
      void-payment-modal/               Confirm with a reason
  dev/
    fake-payment-api.interceptor.ts / .spec.ts
                                        Dev-only fake. Deleted when the backend ships
    payment-entry.flow.spec.ts          The whole section driven against the fake;
                                        deleted with it
```

Touched:

```
src/app/features/student/student.routes.ts                    `:id` route; providers for both routes
src/app/features/student/student-detail/student-detail.page.ts one import
src/app/features/student/student-detail/student-detail.page.html one <app-student-payments>
src/app/app.config.ts                                          fake registered behind the flag
src/environments/environment.ts                                fakePaymentsApi: false
src/environments/environment.development.ts                    fakePaymentsApi: true
.knowledge/features-payment.md                                 new, written in the same pass
.spec/roadmap.md                                               status row
```

**The section owns its state and HTTP, like a page.** The detail page passes
`studentId` and `enrollments` and nothing else, which keeps this module's change
to `student-roster`'s files to one import and one element.

`features/payment/` rather than a folder under `features/student/`, because
`payment-summary` and any later ledger page are payment screens with no student
in them. `student-detail` importing the section across features has precedent:
`student` already imports `BranchService` from `features/branch/`.

## Code Style

The money and date rules carry the risk, so they live in one small file with
its own spec, not inside a component:

```ts
/**
 * Today's date at the school, as `YYYY-MM-DD`.
 *
 * Not the browser's today: a front-desk laptop left on UTC would date a 7 a.m.
 * Manila payment to the day before. Built from `formatToParts` rather than a
 * locale whose pattern happens to look like ISO, because locale patterns move
 * between ICU releases and parts do not.
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * Why an amount cannot be sent, or `null` when it can.
 *
 * The amount stays a string from the input to the wire. It is never added,
 * rounded or parsed for anything but display: money in a float drifts by
 * cents, and the server's `numeric` is the only place arithmetic happens.
 */
export function amountError(value: string, currency: string): string | null {
  const amount = value.trim();
  if (!amount) return 'Amount is required.';
  if (!AMOUNT.test(amount)) return 'Use digits and a decimal point only, with no commas.';
  if (/^0*(\.0*)?$/.test(amount)) return 'Amount must be more than zero.';

  const allowed = minorUnits(currency);
  const decimals = amount.split('.')[1]?.length ?? 0;
  if (decimals > allowed) {
    return allowed === 0
      ? `${currency} amounts have no decimals.`
      : `Use at most ${allowed} decimal places.`;
  }

  return null;
}

/** The server's pattern: digits, then optionally a point and more digits. */
const AMOUNT = /^\d{1,10}(\.\d+)?$/;
```

Conventions, all already established here:

- **`snake_case` on the wire, end to end.** The field names are the contract.
- **Signals for state, `computed` for anything derived.** Modals keep the
  plain-field shape `student-form-modal` uses, so the two read alike.
- **Every date is a `YYYY-MM-DD` string.** `paid_on` is never round-tripped
  through `Date`; display goes through `formatBirthdate`.
- **Amount is `type="text"`, never `type="number"`.** `InputFieldComponent`
  converts a number input with `+input.value`, which is exactly the float this
  module must not create.
- **`app-select` is not a form control.** Bind `[value]` from the control and
  write back in a `(valueChange)` handler, as `staff-form-modal` does for role.
- **Comments explain the *why*,** especially where the code looks over-careful.

## Testing Strategy

Karma + Jasmine, `.spec.ts` beside the file it covers, `TestBed` with stubbed
services, as `student-detail.page.spec.ts` does. No new runner, no e2e layer.

**`payment-format.spec.ts`**, the rules most likely to be wrong quietly:
- `todayIn('Asia/Manila', 2026-11-01T23:30Z)` is `2026-11-02`, and the same
  instant in `America/Los_Angeles` is `2026-11-01`
- `minorUnits`: PHP 2, JPY 0
- `amountError` accepts `1500`, `1500.5`, `1500.50`; refuses blank, `0`, `0.00`,
  `-1`, `1e3`, `1,500`, `1500.505` for PHP, `1500.5` for JPY
- `formatMoney` formats with the given locale and the payment's own currency

**`payment.service.spec.ts`**: URLs and query for all three routes; `list`
keeps `meta`; `record` and `void` unwrap `{data}`; bodies pass through untouched.

**`record-payment-modal.component.spec.ts`**:
- one enrollment → no branch select, its `enrollment_id` sent
- two enrollments → branch required, refused in-form when unpicked
- date defaults to `todayIn(organization.timezone)`; a later date refused
- no method → refused, no request
- blank reference and note → keys absent from the body
- body never contains `currency`, `organization_id` or `recorded_by`
- Save pressed twice while in flight → one request
- 400 with `body.amount` → message on the amount control; unmatched → banner

**`void-payment-modal.component.spec.ts`**: empty reason refused; 200 emits the
voided payment; 409 message; second click while in flight fires nothing.

**`student-payments.component.spec.ts`**:
- one `list` call with `page=1&limit=10` on init
- empty → sentence; failure → message and Try again; 403 → no Try again
- branch name looked up by `enrollment_id`; unknown → em dash
- Void present for admin and staff, absent on voided rows
- voided row → badge, struck amount, reason
- recorded → reload at page 1 and the notice; voided → row replaced in place
- no enrollments → no Record payment button

**`fake-payment-api.interceptor.spec.ts`**, wired as the app wires it, behind
`apiInterceptor`:
- a non-payment request passes through untouched
- record → list shows it first; void → `voided_at` set; second void → 409
- a bad amount → 400 whose `details` path is `body.amount`
- a key the body may not carry → one issue at `body` itself, which is how
  Zod 3's `.strict()` reaches the client through `validate`
- every failure reaches the caller as an `ApiError`, not an
  `HttpErrorResponse`, which proves the envelope matches what the interceptor
  expects

**`payment-entry.flow.spec.ts`**, in `dev/` because it runs against the fake:
the real section, modals, service and `apiInterceptor`, driven through the DOM,
with a tap where the network would be. It is success criteria 3–5 as far as a
test can take them, and it goes when the fake goes.

**`student-detail.page.spec.ts`** gains one case: the section is rendered with
the loaded student's id and enrollments.

## Boundaries

**Always:**
- Keep amounts as strings and dates as `YYYY-MM-DD` strings, end to end.
- Compute "today" in `organization.timezone`.
- Format each amount in the currency stored on that payment.
- Omit blank optional fields rather than sending `""`.
- Show Void to everyone who can see the row. The server's branch scoping is the
  boundary; there is no role check in this module.

**Ask first:**
- Any backend change. The backend slice is its own piece of work and will be
  designed against this contract.
- Changing the proposed contract after this spec is approved: the fake, the
  service and the backend design all follow it.
- Touching `student-roster` files beyond the route entry and the section mount.
- Any new dependency.

**Never:**
- Send `currency`, `organization_id` or `recorded_by`.
- Edit or delete a payment. No route for either exists, by design.
- Add, total or round amounts on the client.
- Import the fake from feature code, or enable it outside the development
  environment. Only `app.config.ts` knows it exists.
- Use `type="number"` for the amount.

## Success Criteria

Done when all seventeen acceptance criteria hold and:

1. `npx ng test --watch=false --browsers=ChromeHeadless` passes, including the
   new specs. Baseline: **455**, and never fewer.
2. `npm run build` succeeds with no new warnings, and the production
   environment has `fakePaymentsApi: false`.
3. `npm start`, signed in as **admin**: record a payment for a student with one
   enrollment and one with two; void one; it stays listed as void after paging
   away and back.
4. Signed in as **staff**: recording and voiding both work, at their own branches.
5. In the network panel, a record request's body carries exactly the documented
   keys. Checked, not inferred. While the fake is on it answers in-page, so
   this request never reaches the network panel. Until the backend ships, set
   `fakePaymentsApi: false` for this one check (the request goes out and the
   API answers 404, which does not matter for reading the body), or rely on
   `dev/payment-entry.flow.spec.ts`, which reads the serialized body at the
   same point.
6. `.knowledge/features-payment.md` exists. It records that the contract is
   proposed, where the fake lives, and how to retire it.
7. The roadmap's status row for `payment-entry` is updated.

## Retiring the fake

When the backend slice ships:

1. Delete `features/payment/dev/`, the flag in both environment files, and the
   conditional in `app.config.ts`.
2. Re-read every contract fact above from backend source and record where each
   came from, as `SPEC.md` does. Correct this spec where source disagrees.
3. Re-run success criteria 3–5 against the real API.

## Decisions

Settled here, recorded so they are not re-litigated mid-build:

- **UI first, against a proposed contract, with a dev-only fake** (2026-11-02).
  The fake is an HTTP interceptor behind `apiInterceptor` rather than a swapped
  service, so the code that ships is the code that runs in the browser.
- **Routes nest under the student**, matching `/students/:id/branches` and
  `/students/:id/guardians`.
- **Void is `POST …/void`, not `DELETE`.** The row survives and gains a reason;
  a `DELETE` would promise the opposite.
- **One list per student, not one group per enrollment.** One request and one
  pager; the branch is a column, and the form asks which branch only when there
  is a choice. This replaces the roadmap's "one group per enrollment" sketch.
- **The row carries `enrollment_id` only;** the branch comes from the
  enrollments the page already holds.
- **No default payment method.** A default makes a mis-recorded e-wallet payment
  look like cash, which breaks the cash drawer count. Picking is one click.
- **Amount is a decimal string on the wire,** in both directions, so nothing
  between the input and Postgres `numeric` can turn it into a float.
- **Payments may be recorded against any enrollment status.** A student who
  left can still settle what they owed; the branch option shows the status.
- **Ten rows a page.** A section within a page, not a screen of its own.
- **Anyone who can record can void** (roadmap D5, 2026-11-04), overruling the
  admin-only recommendation. The risk is known: the person holding the cash
  can also void its record. So a void keeps who, when and why on the row, and
  a voided payment never leaves the list.
- **Method is six buttons, not a select**, as prototyped on 2026-11-04: one
  press, and the choice shows at a glance. Still no default.

## Open Questions

None block the UI. All are for the backend slice, recorded so they surface at
design time rather than in production:

1. **Unenrolling a student who has payments.** `DELETE
   /students/:id/branches/:branchId` removes the enrollment row that payments
   reference. Recommended: the foreign key restricts and unenroll answers 409,
   with `status = 'inactive'` as the way to stop attending. Payment history
   must never cascade away.
2. **Retried requests.** A `POST` that succeeds after the client gave up, then
   is retried, records twice. An `Idempotency-Key` header would close that. v1
   relies on whoever spots the duplicate voiding it.
3. **Column scale.** `numeric(12,2)` would truncate a three-decimal currency
   (BHD, KWD). Either an unconstrained `numeric` validated per currency, or a
   scale of 3.
4. **"Not after today" on the server** has to use `organizations.timezone`, the
   same as the form, or a payment entered just after midnight is accepted by one
   and refused by the other.
5. **Does a payment pay a particular fee or package?** Roadmap D9, raised by
   `student-fees`. Recommended: no. A balance is charges minus payments per
   enrollment, so this contract stays as proposed. A yes later means one
   optional field, which breaks nothing here.
