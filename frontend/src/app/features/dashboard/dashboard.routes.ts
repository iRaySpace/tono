import { Routes } from '@angular/router';
import { DashboardPage } from './dashboard.page';
import { DashboardDataService } from './services/dashboard-data.service';

/** `/`, lazy, a child of `AppLayoutComponent`. No role guard: staff land here too. */
export const DASHBOARD_ROUTES: Routes = [
  {
    path: '',
    component: DashboardPage,
    providers: [DashboardDataService],
    title: 'Dashboard | Tono',
  },
];
