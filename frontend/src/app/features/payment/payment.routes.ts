import { Routes } from '@angular/router';
import { BranchService } from '../branch/services/branch.service';
import { BalancesPage } from './payments/balances.page';
import { PaymentsPage } from './payments/payments.page';
import { FeeService } from './services/fee.service';
import { PaymentService } from './services/payment.service';

/**
 * `/payments`, lazy, a child of `AppLayoutComponent` (`authGuard`,
 * `appGuard`). No role guard (roadmap D2): staff see the same pages, narrowed
 * to their own branches by the server.
 *
 * Two tabs, each a page with its own URL: **Balances** at `/payments`, which
 * the sidebar opens, and **Collected** at `/payments/collected`.
 *
 * Each route provides its own services, as `STUDENT_ROUTES` does. The student
 * page's sections provide their own instances; they never meet these.
 */
export const PAYMENT_ROUTES: Routes = [
  {
    path: '',
    component: BalancesPage,
    providers: [FeeService, BranchService],
    title: 'Balances · Payments | Tono',
  },
  {
    path: 'collected',
    component: PaymentsPage,
    providers: [PaymentService],
    title: 'Collected · Payments | Tono',
  },
];
