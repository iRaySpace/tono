import { Component, EventEmitter, Input, Output } from '@angular/core';
import { BadgeComponent } from '../../../../../shared/components/ui/badge/badge.component';
import { TableDropdownComponent } from '../../../../../shared/components/common/table-dropdown/table-dropdown.component';
import { Profile, Role } from '../../../staff.types';

/**
 * A person's name for display.
 *
 * Every name column on `profiles` is nullable — `last_name` included — so
 * `${first} ${last}` prints "null null" for a row created by some path that did
 * not set them. Falls back to the email, which is the only other thing that
 * identifies somebody, and then to an em dash.
 */
export function displayName(profile: Profile): string {
  const name = [profile.first_name, profile.middle_name, profile.last_name]
    .map((part) => part?.trim())
    .filter((part): part is string => !!part)
    .join(' ');

  return name || profile.email || '—';
}

/**
 * The rows, and nothing else. No HTTP, no filter state, no opinion about what
 * an empty list means — `staff-list.page` owns all of that and renders the card
 * around this table.
 *
 * Markup and Tailwind classes come from `basic-table-three`, which stays
 * untouched and keeps rendering `/basic-tables`. Its paging and its inert row
 * menu are deliberately not copied; see `branch-table` for the same note.
 */
@Component({
  selector: 'app-staff-table',
  imports: [BadgeComponent, TableDropdownComponent],
  templateUrl: './staff-table.component.html',
})
export class StaffTableComponent {

  @Input({ required: true }) rows: Profile[] = [];

  /**
   * Branch id → name, from the page's one `GET /branches`. A map rather than
   * the branch rows themselves: the table needs a label and nothing else.
   */
  @Input() branchNames: Record<string, string> = {};

  /**
   * The signed-in person's own profile id, or `null` before `GET /me` lands.
   *
   * Used only to *withhold* actions, so an unknown id is the safe default: it
   * shows nothing extra, it just fails to hide something — and the row it would
   * fail to hide is the viewer's own, which the server protects anyway for the
   * one case that matters.
   */
  @Input() currentProfileId: string | null = null;

  @Output() edit = new EventEmitter<Profile>();
  @Output() manageBranches = new EventEmitter<Profile>();
  @Output() deactivate = new EventEmitter<Profile>();
  @Output() reactivate = new EventEmitter<Profile>();

  readonly displayName = displayName;

  /**
   * Whether this row may have its status changed from here.
   *
   * **Never your own.** The server refuses only the *last* active admin, so
   * with a second admin present, deactivating yourself succeeds — and locks you
   * out on your next request with no way back in from inside the app. This is
   * the one place the UI is deliberately stricter than the API.
   */
  canChangeStatus(profile: Profile): boolean {
    return !this.isSelf(profile);
  }

  /**
   * Whether branch assignments mean anything for this row.
   *
   * An admin has no `profile_branches` rows *by construction* — they are never
   * branch-scoped — so offering the dialog would invite someone to assign a set
   * the server would refuse to act on.
   */
  canManageBranches(profile: Profile): boolean {
    return profile.role === 'staff';
  }

  /** Whether this row is the viewer's own. See `currentProfileId`. */
  isSelf(profile: Profile): boolean {
    return !!this.currentProfileId && profile.id === this.currentProfileId;
  }

  /** Row click and Enter both open the row for editing. */
  onRowClick(profile: Profile) {
    this.edit.emit(profile);
  }

  /**
   * Space activates a `role="button"` too, but its default is to scroll the
   * page — so the key has to be swallowed before it acts.
   */
  onRowKeydownSpace(event: Event, profile: Profile) {
    event.preventDefault();
    this.edit.emit(profile);
  }

  /**
   * What the Branches cell says.
   *
   * An admin's `branch_ids` is `[]` **by design** — admins are never
   * branch-scoped — so an em dash there would say "nobody has set them up yet",
   * which is the opposite of the truth.
   *
   * An id with no matching option is reachable: the picker asks for the
   * server's maximum of 100 branches, and a school with more would truncate it.
   * Such an id is dropped rather than printed raw.
   */
  branchLabel(profile: Profile): string {
    if (profile.role !== 'staff') return 'All branches';

    const names = profile.branch_ids
      .map((id) => this.branchNames[id])
      .filter((name): name is string => !!name);

    return names.join(', ') || '—';
  }

  /**
   * `platform_admin` is included because the roster can *show* one even though
   * nobody here can create one — `profileQuerySchema` accepts every role as a
   * filter while the invite and update schemas accept only two.
   */
  roleLabel(role: Role): string {
    return { platform_admin: 'Platform admin', admin: 'Admin', staff: 'Staff' }[role];
  }
}
