# Spec: `attendance-checkin` — front-desk check-in on `/attendance`

Module id: **`attendance-checkin`**. First module of roadmap feature 3,
`attendance-log`, which the capability map below splits in three.

Status: **built against the dev fake; manual browser check outstanding.** The
design was approved as a clickable prototype on 2026-11-03
(<https://claude.ai/artifact/SnnAyeiMt61nFRqUDtzyPh>). Suite: **498 passing**,
up from a baseline of 455; production and development builds clean. Nothing
committed.

## Objective

The front desk checks students in **one at a time, as they arrive**. That was
the answer to "how does your school take attendance?", and it decides the
screen: not a register to fill in, but a name box and one button.

- **User:** admin *and* staff. The front desk is staff. Staff check students in
  only at their own branches, which the server enforces.
- **Success:** type part of a name, press **Check in**, and the student is
  marked present with the time. A mistake is one **Undo** away. When a parent
  calls, the student is marked absent or excused with a reason. Everything
  marked today at the branch is listed on the same screen.
- **Not in scope:** the student page's history and backdating
  (`attendance-student`), a whole branch on one page for any day
  (`attendance-daily-list`), check-out, reports, and anything that needs a
  lesson schedule.

### Capability map: attendance

| Module id | Responsibility | Depends on |
|---|---|---|
| `attendance-checkin` | `/attendance`: search the branch's students, check in, mark absent or excused, today's log with change, remove and undo | — |
| `attendance-student` | `/students/:id` Attendance section: history, and logging a mark for any past day | `attendance-checkin` |
| `attendance-daily-list` | A whole branch on one page for any day, saved in one request; for corrections | `attendance-checkin` |

Build order: `attendance-checkin` → `attendance-student`, `attendance-daily-list`.

The later two reuse this module's contract, service and fake, which is why it
goes first. The prototype shows all three.

### Settled by the prototype

- **One mark per student, per branch, per day** (roadmap D4, option A). No
  class sessions.
- **Unmarked is not absent.** There are no lesson schedules, so Tono cannot
  know who is expected on a given day. Nobody is marked absent by default, and
  there is no "hasn't arrived" list.
- **Every action saves at once.** There is no Save button on this screen; the
  confirmation carries an Undo instead.

### The contract is proposed, not read

The same arrangement as `payment-entry`: no attendance table or module exists,
so this spec proposes the contract and a dev-only fake answers it. The fake is
an HTTP interceptor behind `apiInterceptor`, so the real service and error
mapping run in the browser.

**One difference: the roster is real.** `GET /branches/:id/students?status=active`
already exists (`branch.controller.ts`, `branchStudentsQuerySchema`), so the
students on this screen come from the real API. Only the three attendance
routes are faked.

### Proposed contract

```
GET    /branches/:branchId/attendance?date=YYYY-MM-DD             the day's marks at a branch
PUT    /branches/:branchId/attendance/:date/students/:studentId   set one student's mark
DELETE /branches/:branchId/attendance/:date/students/:studentId   clear it
```

Keyed by student and branch, not by enrollment id. The existing enrollment
routes already work that way (`/students/:id/branches/:branchId`), and the
roster this screen searches returns plain `Student` rows with no enrollment id.
The server resolves the enrollment.

**`AttendanceMark`**, the row every route returns:

```
id, organization_id, enrollment_id, student_id, branch_id,
date                 YYYY-MM-DD
status               present | absent | excused
note|null            ≤ 200
marked_at            when the current status was set: "checked in at" for present
marked_by, marked_by_name|null,
student_first_name, student_last_name      resolved server-side, like branch_name on enrollments
created_at, updated_at
```

`marked_at` changes **only when the status changes**. Editing the reason on a
present mark must not move the student's check-in time.

**`GET /branches/:branchId/attendance?date=`**: `date` required. Response is
`{ data: AttendanceMark[] }`, newest `marked_at` first, **unpaginated**: a
day's marks are bounded by the branch's roster. A branch the caller cannot see
is **404**, as on `GET /branches/:id`; a staff account with no assignments is
**403**.

**`PUT …/students/:studentId`**, `.strict()`, replaces the whole mark:

| Field | Rule |
|---|---|
| `status` | `present`, `absent` or `excused`, required |
| `note` | trimmed, ≤ 200, nullish; absent means `null` |

The `:date` segment is a real calendar date, not after today in
`organizations.timezone`. Returns **200** with `{ data: AttendanceMark }`,
created or replaced alike. Being idempotent is the point: a double-pressed
Check in records one mark, whatever the client does.

Errors: 400 with `error.details` at `body.<field>`; 403 from
`assertBranchAccess`; 404 when the student has no enrollment at this branch;
409 when that enrollment is not `active`.

**`DELETE …/students/:studentId`**: **204**, also when there was no mark, so an
Undo that races another clear does not fail.

### Acceptance criteria

1. `/attendance` is routed, lazily, with an **Attendance** sidebar entry
   directly after Students and **no** `adminOnly` flag.
2. Branches come from `GET /branches`, already scoped. With one branch it is
   shown as text, with several it is a select. A 403 renders "No branches
   assigned to you yet" with **no** Retry, as everywhere else.
3. Choosing a branch loads its roster (every page of
   `GET /branches/:id/students?status=active&limit=100`) and today's marks, in
   parallel, behind one `switchMap`: switching branches quickly can never show
   one branch's marks against another's students.
4. The day is **today in `organization.timezone`**, shown as `Today, Tue, Nov 3,
   2026`, and never the browser's day.
5. Search runs **in the browser over the loaded roster**, with no request per
   keystroke. It matches any part of the full name, ignoring case and accents
   (`pena` finds `Peña`). An empty box shows a helper line; no match names the
   branch. At most six results, with a line saying how many more match.
6. Each result shows today's state: not checked in yet, checked in at a time,
   or marked absent or excused with the reason.
7. **Check in** sends one `PUT` with `status: present`. On 200 the student shows
   as checked in, the Today list gains them at the top, the search box clears
   and keeps focus for the next student, and the confirmation reads
   `Ana Reyes checked in at 3:44 PM.` with an **Undo**.
8. Check in cannot fire twice for one student while a request is in flight.
9. **Absent or excused…** (not yet checked in) and **Change** (already marked)
   open one dialog: a required status, prefilled with the current mark; a
   reason field for absent and excused; **Remove mark** when a mark exists.
   Saving and removing get the same confirmation and Undo.
10. **Undo** puts back what was there before the last action: the previous mark
    with a `PUT`, or nothing with a `DELETE`. Only the latest action is undoable.
11. **Today at {branch}** lists the day's marks newest first: name, status
    badge, `Checked in at 3:44 PM` or `Marked at 1:15 PM · reason`, and
    **Change**. A count line sits above it; an empty day says so in a sentence.
12. Times are `marked_at` in the school's timezone and locale, never the
    browser's.
13. A failed write leaves the screen as it was and says why: 403 that you are
    not assigned to this branch, 404 that the student is not enrolled here, 409
    that their enrollment is not active, anything else in the server's words.
14. **Before every write, today is worked out again.** If the day has rolled
    over since the screen loaded, nothing is written; the new day loads and the
    screen says so. A front desk left open overnight must not check the morning's
    students in to yesterday.
15. With `fakeAttendanceApi: true` (development only), the three routes answer
    from memory with a short delay. A `PUT` looks the student up through the
    real `GET /students/:id`, so names and enrollment ids are real and a student
    not enrolled at the branch is a real 404. Failures arrive in the API's
    envelope; every other request passes through untouched.

## Tech Stack

Angular 21 standalone + signals, reactive forms, Tailwind v4, Karma + Jasmine.
**No new dependencies.**

| Piece | What it gives us |
|---|---|
| `core/http/api.types.ts`, `unwrap.ts`, `api.interceptor.ts` | Envelopes, `ApiError`, base URL, token, error mapping |
| `core/auth/session.store.ts` | `organization()` for timezone and locale |
| `features/branch/services/branch.service.ts` | `list()` for the branch picker, already scoped |
| `features/student/student.types.ts` | `Student`, the roster row |
| `features/branch/branches/branches.page.ts` | The one-`switchMap` load and the 403 fork this page copies |
| `shared/components/ui/modal/` | The dialog shell |

## Commands

```
Dev (fake on):  npm start
Build:          npm run build
Test:           npx ng test --watch=false --browsers=ChromeHeadless
Focused:        npx ng test --watch=false --browsers=ChromeHeadless --include='**/attendance/**'
```

## Project Structure

```
src/app/core/time/
  school-day.ts / .spec.ts              todayIn, clockTimeIn, formatSchoolDay
src/app/features/attendance/
  attendance.types.ts                   The proposed wire contract
  attendance.routes.ts                  ATTENDANCE_ROUTES; provides AttendanceService + BranchService
  services/
    attendance.service.ts / .spec.ts    roster, day, mark, clear
  check-in/
    check-in.page.ts / .html / .spec.ts Owns branches, roster, marks, search, toast, dialog
    components/
      mark-dialog/                      Status, reason, remove
  dev/
    fake-attendance-api.interceptor.ts / .spec.ts
                                        Dev-only. Deleted when the backend ships
```

Touched:

```
src/app/app.routes.ts                                      one lazy child, `attendance`
src/app/app.config.ts                                      the fake, behind the flag
src/app/shared/layout/app-sidebar/app-sidebar.component.ts one NavItem after `students`
src/environments/environment.ts                            fakeAttendanceApi: false
src/environments/environment.development.ts                fakeAttendanceApi: true
.knowledge/features-attendance.md                          new
.spec/roadmap.md                                           status
```

`core/time/` rather than a feature folder: "today at the school" is needed by
attendance now and by `payment-entry` next, and a core file importing nothing
from `features/` keeps the dependency direction the rest of the app keeps.

Student names on this screen are plain text in this module. They become links
when `/students/:id` is routed, which is `student-roster`'s unfinished T9.

## Code Style

```ts
/**
 * What a search compares: lower case, accents stripped, spaces collapsed.
 *
 * Filipino names carry accents that people do not type at a front desk, so
 * `pena` has to find `Peña`. `NFD` splits each accented letter into the letter
 * plus a combining mark, and the marks are what the range removes.
 */
export function searchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
```

Conventions, all already established here:

- **`snake_case` on the wire, end to end.**
- **Signals for state, `computed` for anything derived;** one `switchMap` for
  the day's load, with failures mapped into the stream rather than thrown
  through it.
- **Dates are `YYYY-MM-DD` strings,** never round-tripped through `Date`.
  Instants (`marked_at`) are formatted in the school's timezone.
- **The page owns state and HTTP;** the dialog does its own write and emits the
  result, as `student-form-modal` does.
- **Comments explain the *why*.**

## Testing Strategy

Karma + Jasmine beside each file, `TestBed` with stubbed services.

- **`school-day.spec.ts`**: `todayIn` across the Manila midnight boundary;
  `clockTimeIn` in the school's zone, not the runner's; `formatSchoolDay` from
  the string's parts.
- **`attendance.service.spec.ts`**: the roster follows `meta` across pages and
  stops; `status=active` is always sent; `day`, `mark` and `clear` hit their
  routes with the right bodies.
- **`check-in.page.spec.ts`**: search is local, accent-insensitive and capped
  at six; check in sends one request, clears the search and offers Undo; a
  second press while in flight sends nothing; Undo puts back the previous mark
  or clears; Today is newest first; a 403 on branches renders the no-branches
  state without Retry; a failed write leaves the marks unchanged; a rolled-over
  day reloads instead of writing.
- **`mark-dialog.component.spec.ts`**: prefilled from the current mark; no
  status, no request; the reason is sent only for absent and excused; Remove
  sends a `DELETE`.
- **`fake-attendance-api.interceptor.spec.ts`**, wired behind `apiInterceptor`
  as the app wires it: pass-through, `PUT` then `GET`, `marked_at` kept when
  only the note changes, a 400 that reaches the caller as an `ApiError`.

## Boundaries

**Always:** compute today in the school's timezone, and again before every
write; search only the loaded roster; keep a failed write from changing what is
on screen.

**Ask first:** any backend change; changing the proposed contract; touching
`student-roster` files; new dependencies.

**Never:** mark anyone absent by default; import the fake from feature code or
enable it outside development; show the browser's day or time as the school's.

## Success Criteria

1. All fifteen acceptance criteria hold.
2. `npx ng test --watch=false --browsers=ChromeHeadless` passes: 455 and never
   fewer, plus the new specs.
3. `npm run build` succeeds, and production has `fakeAttendanceApi: false`.
4. `npm start`: check a real student in at a real branch, undo it, mark one
   absent with a reason, change it to present, and remove it.
5. `.knowledge/features-attendance.md` records that the contract is proposed,
   where the fake lives, and how to retire it.

## Open Questions

None block the UI. For the backend slice:

1. **`marked_at` moves only on a status change** (assumed above).
2. **A student whose enrollment is not active:** 409 proposed. The check-in
   roster only lists active students, so this is a race, not a path.
3. **Full-name search on the server.** Not needed here, since search is local,
   but `GET /students?q=` matches each name column separately, so `Ana Reyes`
   finds nothing. Worth fixing before any screen searches server-side by full
   name.
