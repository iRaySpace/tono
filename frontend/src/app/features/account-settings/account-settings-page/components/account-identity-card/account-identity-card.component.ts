import { Component, EventEmitter, Input, Output, computed, signal } from '@angular/core';
import { Profile, Role } from '../../../../../core/me/me.types';

/**
 * Avatar, name, role, organization — and the page's only Edit button.
 *
 * The avatar and initials logic is copied from `user-dropdown.component.ts`
 * rather than shared with it. It is ~12 lines, and hoisting it into a helper
 * means editing the header, which this feature has no other reason to touch
 * (SPEC.md files that under *ask first*). Extract it when a third consumer
 * appears.
 */
@Component({
  selector: 'app-account-identity-card',
  templateUrl: './account-identity-card.component.html',
  // A component host is `display: inline` until told otherwise, and a
  // `margin-top` on an inline box is ignored — which is why the page's
  // `space-y-*` produced no gap at all. Block makes the card a real box.
  host: { class: 'block' },
})
export class AccountIdentityCardComponent {

  @Input() profile: Profile | null = null;

  /**
   * The address they signed in with, not `profile.email`. The profile's is a
   * contact field an admin types on someone's behalf and is nullable; this one
   * exists for anyone this page renders for, which is what makes it usable as
   * the last resort for a name.
   */
  @Input() loginEmail = '';

  @Input() organizationName: string | null = null;

  @Output() edit = new EventEmitter<void>();

  /**
   * `first last`, else the login email's local part, else `Account` — never
   * blank. Both name columns are nullable, and an invited account can arrive
   * with neither set.
   */
  readonly fullName = computed(() => {
    const name = [this.profile?.first_name, this.profile?.last_name]
      .filter(Boolean)
      .join(' ');
    return name || this.loginEmail.split('@')[0] || 'Account';
  });

  /**
   * Seeded by the profile id rather than either email: the id is stable across
   * a change of address and keeps the address out of a URL we hand to a third
   * party.
   */
  readonly avatarUrl = computed(
    () => `https://i.pravatar.cc/150?u=${encodeURIComponent(this.profile?.id ?? '')}`,
  );

  /**
   * Set by the image's own `error`. Blocked, offline and CSP-refused are
   * indistinguishable from here and all end the same way, so there is one flag
   * rather than three. Deliberately one-way — a person's own profile id does
   * not change under them, so there is no second seed worth re-trying for.
   */
  readonly avatarFailed = signal(false);

  /** Off `fullName()`, so an email-derived name still yields a letter. */
  readonly initials = computed(() =>
    this.fullName()
      .split(' ')
      .map((word) => word[0])
      .join('')
      .toUpperCase()
      .slice(0, 2),
  );

  readonly roleLabel = computed(() => ROLE_LABELS[this.profile?.role ?? 'staff']);
}

/**
 * Spelled out rather than title-cased from the value: `platform_admin` would
 * come out as "Platform_admin", and these three strings are what a person
 * reads to understand what they may do.
 */
const ROLE_LABELS: Record<Role, string> = {
  platform_admin: 'Platform admin',
  admin: 'Admin',
  staff: 'Staff',
};
