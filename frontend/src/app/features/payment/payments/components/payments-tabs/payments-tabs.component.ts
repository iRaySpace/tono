import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export type PaymentsTab = 'balances' | 'collected';

/**
 * Balances | Collected, under the Payments title. Links, not an ARIA tablist:
 * each is a page of its own with its own URL, so the back button and a shared
 * link both land where they should. The page says which one it is.
 */
@Component({
  selector: 'app-payments-tabs',
  imports: [RouterLink],
  template: `
    <nav aria-label="Payments views" class="flex gap-7 mb-5 border-b border-gray-200 dark:border-white/[0.05]">
      <a
        routerLink="/payments"
        [attr.aria-current]="active() === 'balances' ? 'page' : null"
        class="-mb-px inline-flex items-center min-h-11 border-b-2 px-0.5 text-sm font-medium transition"
        [class]="active() === 'balances' ? ACTIVE : IDLE"
      >Balances</a>
      <a
        routerLink="/payments/collected"
        [attr.aria-current]="active() === 'collected' ? 'page' : null"
        class="-mb-px inline-flex items-center min-h-11 border-b-2 px-0.5 text-sm font-medium transition"
        [class]="active() === 'collected' ? ACTIVE : IDLE"
      >Collected</a>
    </nav>
  `,
})
export class PaymentsTabsComponent {
  readonly active = input.required<PaymentsTab>();

  readonly ACTIVE = 'border-brand-500 text-brand-600 dark:text-brand-400';
  readonly IDLE = 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300';
}
