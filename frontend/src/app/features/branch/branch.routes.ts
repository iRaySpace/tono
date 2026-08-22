import { Routes } from '@angular/router';
import { BranchesPage } from './branches/branches.page';
import { BranchService } from './services/branch.service';

/**
 * `/branches`, lazy. No `canActivate` of its own: it is mounted as a child of
 * `AppLayoutComponent`, which already carries `authGuard` and `appGuard`, and a
 * second opinion about who may be here is how two guards start disagreeing.
 *
 * `BranchService` is provided here rather than at root, so it lives exactly as
 * long as the feature does — the same call `ONBOARDING_ROUTES` makes.
 */
export const BRANCH_ROUTES: Routes = [
  {
    path: '',
    component: BranchesPage,
    providers: [BranchService],
    title: 'Branches | Tono',
  },
];
