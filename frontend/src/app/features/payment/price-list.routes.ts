import { Routes } from '@angular/router';
import { PriceListPage } from './price-list/price-list.page';
import { FeeService } from './services/fee.service';

/**
 * `/price-list`, lazy, a child of `AppLayoutComponent` (`authGuard`,
 * `appGuard`). No role guard: staff read the list. The server's `requireAdmin`
 * keeps the writes to admins, and the page shows its buttons to admins only.
 */
export const PRICE_LIST_ROUTES: Routes = [
  {
    path: '',
    component: PriceListPage,
    providers: [FeeService],
    title: 'Price list | Tono',
  },
];
