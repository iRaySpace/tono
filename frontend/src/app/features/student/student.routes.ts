import { Routes } from '@angular/router';
import { BranchService } from '../branch/services/branch.service';
import { StudentDetailPage } from './student-detail/student-detail.page';
import { StudentsPage } from './students/students.page';
import { StudentService } from './services/student.service';

/**
 * `/students` and `/students/:id`, lazy. No `canActivate` of its own: it is
 * mounted as a child of `AppLayoutComponent`, which already carries `authGuard`
 * and `appGuard`, and a second opinion about who may be here is how two guards
 * start disagreeing.
 *
 * No role guard either, and that is deliberate rather than an omission —
 * `studentRouter` has no role gate on the server. Admin and staff both belong
 * here; `applyScope` decides which students each of them sees.
 *
 * `StudentService` is provided here rather than at root, so it lives exactly as
 * long as the feature does — the same call `BRANCH_ROUTES` makes.
 *
 * `BranchService` is *imported* from the branch feature rather than duplicated,
 * for the branch filter and the create form's enrollment picker.
 * `staff-list.page` already does exactly this; a second HTTP client for
 * `GET /branches` would be a second thing to keep in step.
 *
 * The detail page hosts sections from other features, such as Payments. Each
 * provides its own service, so this file does not grow with them.
 */
export const STUDENT_ROUTES: Routes = [
  {
    path: '',
    component: StudentsPage,
    providers: [StudentService, BranchService],
    title: 'Students | Tono',
  },
  {
    path: ':id',
    component: StudentDetailPage,
    providers: [StudentService, BranchService],
    title: 'Student | Tono',
  },
];
