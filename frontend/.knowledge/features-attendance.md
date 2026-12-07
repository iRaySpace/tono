# features/attendance

**Purpose:** Front-desk check-in. Staff and admins search the branch's students by name and check each one in with one press as they arrive; absences and excuses are marked when a parent calls. One mark per student, per branch, per day. Built **UI first, against a proposed contract**. The backend now answers it (`backend/src/modules/attendance`), from memory until a table exists; the dev-only fake is off (`fakeAttendanceApi: false` in development) and stays until then.

## Files
- `src/app/features/attendance/attendance.routes.ts` — lazy; provides `AttendanceService` and `BranchService` at route level
- `src/app/features/attendance/attendance.types.ts` — the **proposed** wire contract (`AttendanceMark`, `MarkInput`), from `.spec/attendance-checkin.md`
- `src/app/features/attendance/attendance-text.ts` — labels, `fullName`, `initials`, `searchKey`, `writeFailure`
- `src/app/features/attendance/services/attendance.service.ts` — `roster` (real), `day`, `mark`, `clear` (proposed)
- `src/app/features/attendance/check-in/check-in.page.ts` / `.html` — owns branches, roster, marks, search, notice/undo, dialog
- `src/app/features/attendance/check-in/components/mark-dialog/` — absent or excused with a reason, change, remove; does its own write
- `src/app/features/attendance/dev/fake-attendance-api.interceptor.ts` — **dev only**; in-memory answers to the three proposed routes
- `src/app/core/time/school-day.ts` — `todayIn`, `clockTimeIn`, `formatSchoolDay`, the `NOW` token; shared with `payment-entry` next
- `src/app/app.config.ts`, `src/environments/*` — `fakeAttendanceApi` flag and registration

## Entry points
- `ATTENDANCE_ROUTES` — `/attendance`, lazy child of `AppLayoutComponent`; no role guard
- `CheckInPage` — the only stateful screen
- `AttendanceService` — the seam
- `fakeAttendanceApi` — registered only when `environment.fakeAttendanceApi` is true

## Dependencies
- Internal: `core/http/*`, `core/auth/session.store.ts` (timezone, locale), `core/time/school-day.ts`, `features/branch/services/branch.service.ts`, `features/student/student.types.ts`, `shared/components/ui/modal`
- External, real: `GET /branches`, `GET /branches/:id/students?status=active`, and `GET /students/:id` (used by the fake)
- External, proposed: `GET /branches/:branchId/attendance?date=`, `PUT` and `DELETE /branches/:branchId/attendance/:date/students/:studentId`

## How it connects
- `app.routes.ts` and `app-sidebar.component.ts` each gained one entry; Attendance sits after Students, no `adminOnly`
- Branch chosen → roster (every page) and the day's marks load together behind **one `switchMap`** → search filters the roster in memory → Check in sends one `PUT` → the notice offers Undo
- The dialog writes for itself and emits `{ date, previous, mark }`; the page records it and builds the Undo from `previous`
- In development the fake sits **behind** `apiInterceptor`, so base URL, token and error mapping are real; only the attendance server is fake

## Gotchas
- **The contract is proposed.** When the backend ships: delete `features/attendance/dev/`, the `fakeAttendanceApi` flag in both environments and its line in `app.config.ts`; re-read every field from backend source and correct `.spec/attendance-checkin.md` where it differs.
- **The day is the school's.** `todayIn(organization.timezone)`, never the browser's. It is worked out when a branch loads **and again before every write**: past midnight, nothing is written, the new day loads, and the notice says so. A desk left open overnight would otherwise check the morning's students in to yesterday.
- **Search is local and accent-blind.** `searchKey` strips combining marks after `NFD`, so `pena` finds `Peña`. Server search (`GET /students?q=`) matches each name column separately and cannot find "Ana Reyes" typed in full; that is one reason the roster loads whole.
- **Unmarked is not absent.** There are no lesson schedules, so nothing knows who was expected. Nobody is defaulted to absent, and there is no "hasn't arrived" list.
- **Undo puts back what was there**, not "the opposite": a fresh check-in is undone with `DELETE`, a change over an earlier mark with a `PUT` of that mark. Only the latest action is undoable, and switching branch drops it.
- `marked_at` is "checked in at". In the proposed contract it moves only when the status changes, so editing a reason never moves a check-in time; the fake does the same.
- `PUT` is idempotent, so a double-pressed Check in records one mark server-side; the page's `pending` set stops the second request anyway.
- Writes that land after a branch switch are ignored: `upsert`/`drop` check the mark's branch and day against the screen's.
- Student names are plain text here: `/students/:id` is not routed yet (`student-roster` T9).

## Related
- `.spec/attendance-checkin.md` — the spec and the proposed contract
- `.spec/roadmap.md` — feature 3 and decision D4
- `.knowledge/features-branch.md` — the `switchMap` and 403 patterns this copies
