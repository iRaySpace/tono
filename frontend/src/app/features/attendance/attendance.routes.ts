import { Routes } from '@angular/router';
import { BranchService } from '../branch/services/branch.service';
import { CheckInPage } from './check-in/check-in.page';
import { AttendanceService } from './services/attendance.service';

/**
 * `/attendance`, lazy. No guard of its own: it is a child of
 * `AppLayoutComponent`, which already carries `authGuard` and `appGuard`.
 *
 * No role guard either. The front desk is staff, and the server scopes every
 * read and write to the caller's own branches.
 *
 * `BranchService` is imported from the branch feature, not copied — the same
 * call `STUDENT_ROUTES` makes for its branch filter.
 */
export const ATTENDANCE_ROUTES: Routes = [
  {
    path: '',
    component: CheckInPage,
    providers: [AttendanceService, BranchService],
    title: 'Attendance | Tono',
  },
];
