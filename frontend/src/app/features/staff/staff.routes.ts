import { Routes } from '@angular/router';
import { BranchService } from '../branch/services/branch.service';
import { StaffListPage } from './staff-list/staff-list.page';
import { StaffService } from './services/staff.service';

/**
 * `/staff`, lazy. No `canActivate` of its own: it is mounted as a child of
 * `AppLayoutComponent`, which already carries `authGuard` and `appGuard`, and a
 * second opinion about who may be here is how two guards start disagreeing.
 *
 * Note there is deliberately no *admin* guard either, even though every
 * endpoint behind this screen is admin-only. The 403 is rendered as a state by
 * the page; a guard would have to invent a destination for someone who is
 * signed in, provisioned, and simply not allowed here.
 *
 * `BranchService` is provided alongside `StaffService` because the roster shows
 * branch names and filters by branch. It is already route-provided rather than
 * root, so borrowing it costs one array entry instead of a duplicated service.
 */
export const STAFF_ROUTES: Routes = [
  {
    path: '',
    component: StaffListPage,
    providers: [StaffService, BranchService],
    title: 'Staff | Tono',
  },
];
