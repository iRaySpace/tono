import { Component, computed, inject, signal } from '@angular/core';
import { DropdownComponent } from '../../ui/dropdown/dropdown.component';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { DropdownItemTwoComponent } from '../../ui/dropdown/dropdown-item/dropdown-item.component-two';
import { AuthService } from '../../../../core/auth/auth.service';
import { SessionStore } from '../../../../core/auth/session.store';

@Component({
  selector: 'app-user-dropdown',
  templateUrl: './user-dropdown.component.html',
  imports:[CommonModule,RouterModule,DropdownComponent,DropdownItemTwoComponent]
})
export class UserDropdownComponent {

  private readonly store = inject(SessionStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  isOpen = false;
  readonly signingOut = signal(false);

  /**
   * The address they signed in with, not `profile.email`. The profile's is a
   * contact field an admin types on someone's behalf and is nullable; this one
   * exists for anyone this header renders for.
   */
  readonly email = computed(() => this.store.session()?.user.email ?? '');

  /**
   * `first last`, else the email's local part, else `Account` — never blank.
   * `me()` is legitimately `null` in the `unreachable` and `unprovisioned`
   * states, and this header renders in both.
   */
  readonly fullName = computed(() => {
    const profile = this.store.me()?.profile;
    const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');
    return name || this.email().split('@')[0] || 'Account';
  });

  /**
   * Seeded by the profile id rather than the email: the id is stable across a
   * change of address and keeps the address out of a URL we hand to a third
   * party. Falls back to the Supabase user id, which is present whenever a
   * session is.
   */
  readonly avatarUrl = computed(() => {
    const seed = this.store.me()?.profile.id ?? this.store.session()?.user.id ?? '';
    return `https://i.pravatar.cc/150?u=${encodeURIComponent(seed)}`;
  });

  /**
   * Set by the image's own `error`. Blocked, offline and CSP-refused are
   * indistinguishable from here and all end the same way, so there is one flag
   * rather than three. Deliberately one-way: it stays set for the life of the
   * layout even if `me()` later resolves to a different seed, which is a
   * cheaper trade than an effect watching the seed for a fallback that only
   * runs when a third-party image is unavailable.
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

  toggleDropdown() {
    this.isOpen = !this.isOpen;
  }

  closeDropdown() {
    this.isOpen = false;
  }

  /**
   * Ends the Supabase session, where the old markup was a `routerLink` to
   * `/signin` that ended nothing — the guard read a session that was still
   * perfectly valid and sent the person straight back to the dashboard.
   *
   * Navigates on both branches, like `set-password.page.ts` does: the point of
   * the button is leaving, and a failed network call must not keep someone in a
   * session they have already walked away from.
   */
  signOut() {
    if (this.signingOut()) return;
    this.signingOut.set(true);
    this.closeDropdown();

    this.auth.signOut().subscribe({
      next: () => void this.router.navigateByUrl('/signin'),
      error: () => void this.router.navigateByUrl('/signin'),
    });
  }
}
