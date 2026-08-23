import { Component, Input } from '@angular/core';
import { Profile } from '../../../../../core/me/me.types';

/**
 * The five contact fields, read-only. Editing them lives on the identity card
 * above — one button into one modal, rather than two places to keep in step.
 *
 * Presentational: profile in, nothing out. The page owns the state and the HTTP.
 */
@Component({
  selector: 'app-account-info-card',
  templateUrl: './account-info-card.component.html',
  // A component host is `display: inline` until told otherwise, and a
  // `margin-top` on an inline box is ignored — which is why the page's
  // `space-y-*` produced no gap at all. Block makes the card a real box.
  host: { class: 'block' },
})
export class AccountInfoCardComponent {

  @Input() profile: Profile | null = null;

  /**
   * Every name column on `profiles` is nullable, and `phone_no` and `email` are
   * too. An em dash says "nothing recorded here" where a blank cell reads as a
   * rendering bug and `{{ null }}` reads as one.
   */
  show(value: string | null | undefined): string {
    return value?.trim() || '—';
  }
}
