import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** One figure on the dashboard, and a link to the screen behind it. The icon is projected. */
@Component({
  selector: 'app-stat-tile',
  imports: [RouterLink],
  template: `
    <a
      [routerLink]="link()"
      class="block h-full p-5 transition bg-white border border-gray-200 rounded-2xl hover:border-gray-300 focus-visible:outline-2 focus-visible:outline-brand-500 dark:border-white/[0.05] dark:bg-white/[0.03] dark:hover:border-white/[0.15]"
    >
      <span class="flex items-center justify-center w-12 h-12 text-gray-700 bg-gray-100 rounded-xl dark:bg-gray-800 dark:text-white/90">
        <ng-content />
      </span>
      <span class="block mt-4 text-sm text-gray-500 dark:text-gray-400">{{ label() }}</span>
      <span class="block mt-1 text-2xl font-semibold text-gray-800 tabular-nums dark:text-white/90">{{ value() }}</span>
      <span class="block mt-0.5 text-theme-xs text-gray-500 dark:text-gray-400">{{ sub() }}</span>
    </a>
  `,
})
export class StatTileComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly sub = input.required<string>();
  readonly link = input.required<string>();
}
