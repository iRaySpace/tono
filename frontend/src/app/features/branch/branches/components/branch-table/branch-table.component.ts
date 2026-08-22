import { NgClass } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TableDropdownComponent } from '../../../../../shared/components/common/table-dropdown/table-dropdown.component';
import { Branch } from '../../../branch.types';

/**
 * The rows, and nothing else. No HTTP, no query state, no opinion about what an
 * empty list means — `branches.page` owns all of that and renders the card
 * around this table.
 *
 * Markup and Tailwind classes are lifted from `basic-table-three`, which stays
 * untouched and keeps rendering `/basic-tables`. Two things are deliberately
 * *not* lifted:
 *
 * - Its paging. That component slices a hardcoded array, which against a
 *   paginating server would report one page and hide everything after it.
 * - Its inert row menu. The demo's "View More" and "Delete" buttons carry no
 *   click binding at all and its `handleViewMore` / `handleDelete` methods are
 *   never called, so copying the markup as-is yields a menu that opens and does
 *   nothing. These emit.
 */
@Component({
  selector: 'app-branch-table',
  imports: [TableDropdownComponent, NgClass],
  templateUrl: './branch-table.component.html',
})
export class BranchTableComponent {

  @Input({ required: true }) rows: Branch[] = [];

  /** Write controls are admin-only. The server is the real gate; this hides
   *  buttons that would only ever return 403. */
  @Input() canWrite = false;

  @Output() edit = new EventEmitter<Branch>();
  @Output() remove = new EventEmitter<Branch>();

  /** Row click and Enter both open the branch, for admins only. */
  onRowClick(branch: Branch) {
    if (!this.canWrite) return;
    this.edit.emit(branch);
  }

  /**
   * Space activates a `role="button"` too, but its default is to scroll the
   * page — so the key has to be swallowed before it acts.
   */
  onRowKeydownSpace(event: Event, branch: Branch) {
    if (!this.canWrite) return;
    event.preventDefault();
    this.edit.emit(branch);
  }
}
