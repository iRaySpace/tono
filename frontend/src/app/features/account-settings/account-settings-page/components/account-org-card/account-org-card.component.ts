import { Component, Input } from '@angular/core';
import { MeOrganization } from '../../../../../core/me/me.types';

/**
 * Which school this account belongs to. Read-only: organization settings are a
 * different screen with a different endpoint, and nothing here is editable
 * through `PATCH /me`.
 *
 * `organization` is `null` for a platform admin, who belongs to none. That is a
 * fact about the account rather than a load that failed, so it gets a sentence
 * instead of an empty card or a spinner.
 */
@Component({
  selector: 'app-account-org-card',
  templateUrl: './account-org-card.component.html',
  // A component host is `display: inline` until told otherwise, and a
  // `margin-top` on an inline box is ignored — which is why the page's
  // `space-y-*` produced no gap at all. Block makes the card a real box.
  host: { class: 'block' },
})
export class AccountOrgCardComponent {

  @Input() organization: MeOrganization | null = null;
}
