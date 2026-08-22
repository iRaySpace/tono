import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { BranchService } from '../../branch/services/branch.service';
import { Branch } from '../../branch/branch.types';
import { Profile, ProfileStatus, Role, StaffQuery } from '../staff.types';
import { DropdownComponent } from '../../../shared/components/ui/dropdown/dropdown.component';
import { StaffService } from '../services/staff.service';
import { InviteStaffModalComponent } from './components/invite-staff-modal/invite-staff-modal.component';
import { DeactivateStaffModalComponent } from './components/deactivate-staff-modal/deactivate-staff-modal.component';
import { ManageBranchesModalComponent } from './components/manage-branches-modal/manage-branches-modal.component';
import { StaffFormModalComponent } from './components/staff-form-modal/staff-form-modal.component';
import { StaffTableComponent, displayName } from './components/staff-table/staff-table.component';

/** One settled response, success or failure — `switchMap` needs a single type. */
type Result = { ok: true; items: Profile[] } | { ok: false; error: unknown };

/** Filter chip wording. The badges in the table have their own copy. */
const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  staff: 'Staff',
  platform_admin: 'Platform admin',
};

const STATUS_LABELS: Record<ProfileStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
};

/**
 * `/staff`. Owns every piece of state the screen can be in — rows, filters,
 * loading, error — and does all the fetching. `staff-table` is presentational:
 * rows in, nothing out yet.
 *
 * Filters are **server** state and go over the wire; the search box added in T3
 * is **client** state and never does. That split is forced by the API: there is
 * no `q` parameter and no pagination, so the page holds the whole roster.
 *
 * Requests go through a single `switchMap`, which is what makes a stale
 * response harmless: change two filters quickly and the first request is still
 * open when the second is issued, so without cancellation the slow first answer
 * lands last and overwrites the right rows with the wrong ones.
 */
@Component({
  selector: 'app-staff-list',
  imports: [
    DropdownComponent,
    StaffTableComponent,
    InviteStaffModalComponent,
    StaffFormModalComponent,
    ManageBranchesModalComponent,
    DeactivateStaffModalComponent,
  ],
  templateUrl: './staff-list.page.html',
  // On the page rather than on the panel: the dropdown can be opened without
  // focus ever entering it, and a keydown bound to the panel would then never
  // fire. The guard inside keeps this inert whenever the panel is shut.
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class StaffListPage {

  private readonly staff = inject(StaffService);
  private readonly branches = inject(BranchService);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The viewer's own profile id, `null` until `GET /me` lands. Everything that
   * reads it *withholds* a control, so an unknown id errs towards showing one
   * more action rather than hiding a row's worth of them.
   */
  readonly myProfileId = computed(() => this.session.me()?.profile.id ?? null);

  readonly rows = signal<Profile[]>([]);
  readonly query = signal<StaffQuery>({});

  /** What is in the search box right now. Written only through `setSearch`. */
  readonly searchTerm = signal('');

  /**
   * The branches this organization has, for the Branches column and the branch
   * filter. One request, on open.
   */
  readonly branchOptions = signal<Branch[]>([]);
  readonly branchOptionsFailed = signal(false);

  /** Branch id → name, which is all the table needs. */
  readonly branchNames = computed(() =>
    Object.fromEntries(this.branchOptions().map((branch) => [branch.id, branch.branch_name])),
  );

  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  /**
   * A staff member who reached this screen. Deliberately not an error: every
   * route in the profile module is `requireAdmin`, so this is the API working
   * exactly as intended, and retrying cannot change a role.
   */
  readonly forbidden = signal(false);

  /** True until the first response settles, so the empty state cannot flash. */
  private readonly settled = signal(false);

  /**
   * Nothing on screen yet, so there is nothing to preserve — skeleton rows.
   * Also covers a retry after a failure, since a failure empties the table.
   */
  readonly isInitialLoad = computed(() => this.loading() && this.rows().length === 0);

  /**
   * A load with rows already showing: a filter change, or a refetch after a
   * write. Those keep their rows and dim, because swapping the table out makes
   * it flash away and back on every filter click.
   */
  readonly isRefreshing = computed(() => this.loading() && this.rows().length > 0);

  /**
   * The rows actually shown. Search is **client** state: `GET /profiles` has no
   * `q` parameter and returns the whole roster, so filtering in memory is not
   * an optimization, it is the only option — and it is why there is no debounce
   * here. A debounce exists to avoid requests, and this makes none.
   *
   * Server order is preserved: `filter` keeps it, and re-sorting would make the
   * order change under a search for no reason the viewer can see.
   */
  readonly visibleRows = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    if (!term) return this.rows();

    return this.rows().filter((profile) => {
      const haystack = [
        profile.first_name,
        profile.middle_name,
        profile.last_name,
        profile.email,
      ]
        .filter((part): part is string => !!part)
        .join(' ')
        .toLowerCase();

      return haystack.includes(term);
    });
  });

  /** True only for a genuinely empty result — not while loading or failing. */
  readonly isEmpty = computed(
    () =>
      this.settled() &&
      !this.loading() &&
      !this.errorMessage() &&
      !this.forbidden() &&
      this.visibleRows().length === 0,
  );

  /** Whether an empty table means "nobody here" or "nothing matched". */
  readonly isFiltered = computed(
    () =>
      !!this.searchTerm().trim() || Object.values(this.query()).some((value) => !!value),
  );

  /**
   * Whether the filter panel is open. The three filters live behind one button
   * rather than in a permanent row: most visits do not filter, and the row cost
   * every visit the vertical space anyway.
   */
  readonly filtersOpen = signal(false);

  private readonly filterTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('filterTrigger');

  /**
   * The active filters, as text. The panel hides the fact that a filter is on,
   * which the old always-visible row could not, so the summary is what keeps a
   * filtered table from looking like the whole roster.
   *
   * The search term is deliberately absent: it is client state with its own
   * visible box, and repeating it here would suggest it went to the server.
   */
  readonly activeFilters = computed<{ key: keyof StaffQuery; label: string }[]>(() => {
    const query = this.query();
    const chips: { key: keyof StaffQuery; label: string }[] = [];

    if (query.role) chips.push({ key: 'role', label: `Role: ${ROLE_LABELS[query.role]}` });
    if (query.status) {
      chips.push({ key: 'status', label: `Status: ${STATUS_LABELS[query.status]}` });
    }
    if (query.branch_id) {
      // An id with no name is a branch loaded into the filter before its
      // options failed, or one deleted since. Naming it "Unknown" beats an
      // empty chip that cannot be read or explained.
      const name = this.branchNames()[query.branch_id] ?? 'Unknown branch';
      chips.push({ key: 'branch_id', label: `Branch: ${name}` });
    }

    return chips;
  });

  /** Badge on the Filter button. Server filters only — see `activeFilters`. */
  readonly activeFilterCount = computed(() => this.activeFilters().length);

  /** Whether the invite modal is open. */
  readonly inviteOpen = signal(false);

  /** The row open in the edit modal, or `null`. */
  readonly editing = signal<Profile | null>(null);

  /** The row open in the manage-branches modal, or `null`. */
  readonly assigning = signal<Profile | null>(null);

  /** The row queued for deactivation, or `null`. */
  readonly deactivating = signal<Profile | null>(null);

  /**
   * A failure from an action that has no dialog of its own to report in.
   * Reactivate is the only one: it is a single call with no form behind it.
   */
  readonly actionError = signal<string | null>(null);

  /** Whether the row being edited is the viewer's own. */
  readonly editingSelf = computed(() => {
    const id = this.myProfileId();
    return !!id && this.editing()?.id === id;
  });

  /** Briefly shown after a write so the change is acknowledged. */
  readonly notice = signal<string | null>(null);

  /** The Role radios. `''` is the "no filter" row, not a role. */
  readonly roleOptions: { value: Role | ''; label: string }[] = [
    { value: '', label: 'All roles' },
    { value: 'admin', label: 'Admin' },
    { value: 'staff', label: 'Staff' },
  ];

  readonly statusOptions: { value: ProfileStatus | ''; label: string }[] = [
    { value: '', label: 'All statuses' },
    { value: 'active', label: 'Active' },
    { value: 'inactive', label: 'Inactive' },
  ];

  /** Placeholder geometry: one width per column, shared by header and rows. */
  readonly skeletonColumns = ['20%', '24%', '10%', '20%', '10%', '6%'];
  readonly skeletonRows = [0, 1, 2, 3, 4];

  private readonly requests = new Subject<StaffQuery>();

  constructor() {
    this.requests
      .pipe(
        tap(() => this.onRequestStart()),
        switchMap((query) => this.fetch(query)),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this.onResult(result));

    this.loadBranchOptions();
    this.load();
  }

  /** Refetch with the current filters. Also the Retry action. */
  load(): void {
    this.requests.next(this.query());
  }

  /** Sets one filter and refetches. An empty value clears it. */
  setFilter<K extends keyof StaffQuery>(key: K, value: StaffQuery[K] | ''): void {
    const next = { ...this.query() };

    if (value) next[key] = value as StaffQuery[K];
    else delete next[key];

    this.query.set(next);
    this.load();
  }

  /** Filters in memory. Never a request — there is no `q` on this endpoint. */
  setSearch(term: string): void {
    this.searchTerm.set(term);
  }

  toggleFilters(): void {
    this.filtersOpen.update((open) => !open);
  }

  /**
   * `restoreFocus` is on for a dismissal the viewer drove from the keyboard and
   * off for a click outside — pulling focus back to the trigger after a click
   * would yank it away from whatever they just clicked.
   */
  closeFilters(restoreFocus = false): void {
    if (!this.filtersOpen()) return;

    this.filtersOpen.set(false);
    if (restoreFocus) this.filterTrigger()?.nativeElement.focus();
  }

  onEscape(): void {
    this.closeFilters(true);
  }

  openInvite(): void {
    this.notice.set(null);
    this.inviteOpen.set(true);
  }

  closeInvite(): void {
    this.inviteOpen.set(false);
  }

  /**
   * Refetch rather than splice the row in: the server owns the normalized
   * `phone_no`, the lowercased email and both timestamps, so the row it
   * returned is the only accurate one — and a refetch keeps the current filters
   * honest about whether the new person even belongs on screen.
   *
   * The wording is "Invite sent" and nothing stronger. Nothing here knows
   * whether it was accepted: the row is `active` from the moment it is written,
   * and no endpoint reports otherwise.
   */
  onInvited(profile: Profile): void {
    this.closeInvite();
    this.notice.set(`Invite sent to ${profile.email ?? 'the new staff member'}.`);
    this.load();
  }

  openEdit(profile: Profile): void {
    this.notice.set(null);
    this.editing.set(profile);
  }

  closeEdit(): void {
    this.editing.set(null);
  }

  /**
   * Refetch rather than splice the row in: the server owns the normalized
   * `phone_no`, the lowercased email and `updated_at`, and a change of role or
   * status can move the row out of the current filters entirely.
   */
  onSaved(profile: Profile): void {
    this.closeEdit();
    this.notice.set(`Saved changes to ${displayName(profile)}.`);
    this.load();
  }

  openBranches(profile: Profile): void {
    this.notice.set(null);
    this.assigning.set(profile);
  }

  closeBranches(): void {
    this.assigning.set(null);
  }

  /**
   * The server returns the profile with its new assignments, but the list is
   * refetched anyway: a reassignment can move the row out of an active branch
   * filter, and only a refetch knows that.
   */
  onBranchesSaved(profile: Profile): void {
    this.closeBranches();
    this.notice.set(`Updated branches for ${displayName(profile)}.`);
    this.load();
  }

  openDeactivate(profile: Profile): void {
    this.notice.set(null);
    this.actionError.set(null);
    this.deactivating.set(profile);
  }

  closeDeactivate(): void {
    this.deactivating.set(null);
  }

  onDeactivated(profile: Profile): void {
    this.closeDeactivate();
    this.notice.set(`${displayName(profile)} can no longer sign in. Nothing was deleted.`);
    this.load();
  }

  /**
   * The way back from deactivation, and deliberately without a confirm step:
   * restoring someone's access is reversible by the same menu that undid it,
   * and a dialog for it would only add a click.
   *
   * `PATCH { status: 'active' }` is the documented route back, which is why
   * this reuses `update` rather than adding a `reactivate` endpoint call.
   */
  reactivate(profile: Profile): void {
    this.notice.set(null);
    this.actionError.set(null);

    this.staff
      .update(profile.id, { status: 'active' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.notice.set(`${displayName(updated)} can sign in again.`);
          this.load();
        },
        error: (error: unknown) => {
          this.actionError.set(
            error instanceof ApiError && error.status === 404
              ? 'That account is no longer available.'
              : error instanceof ApiError
                ? error.message
                : 'We could not reactivate this account. Please try again.',
          );
          // The row on screen may be wrong either way — a 404 means it is gone,
          // and any other failure leaves the status unchanged.
          this.load();
        },
      });
  }

  /** A 404 on a write: the row is gone, so the list on screen is wrong. */
  onGone(): void {
    this.closeEdit();
    this.notice.set('That account is no longer available.');
    this.load();
  }

  /** A 404 on invite means the options in hand no longer match the server. */
  reloadBranchOptions(): void {
    this.branchOptionsFailed.set(false);
    this.loadBranchOptions();
  }

  clearFilters(): void {
    this.searchTerm.set('');
    this.query.set({});
    this.load();
  }

  /**
   * The branch picker and the Branches column, in one request.
   *
   * A failure here does **not** fail the screen: the roster is the point, and
   * the branch names are a convenience on top of it. `limit` is the server's
   * `MAX_LIMIT`; a school with more than 100 branches truncates the picker,
   * which is recorded in the spec rather than solved.
   */
  private loadBranchOptions(): void {
    this.branches
      .list({ page: 1, limit: 100 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => this.branchOptions.set(result.items),
        error: () => this.branchOptionsFailed.set(true),
      });
  }

  private fetch(query: StaffQuery) {
    return this.staff.list(query).pipe(
      switchMap((items) => of<Result>({ ok: true, items })),
      catchError((error: unknown) => of<Result>({ ok: false, error })),
    );
  }

  private onRequestStart(): void {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.forbidden.set(false);
  }

  private onResult(result: Result): void {
    this.loading.set(false);
    this.settled.set(true);

    if (result.ok) {
      this.rows.set(result.items);
      return;
    }

    // Rows are cleared on failure so a stale table never sits under an error
    // banner looking like live data.
    this.rows.set([]);

    const error = result.error;

    if (error instanceof ApiError && error.status === 403) {
      this.forbidden.set(true);
      return;
    }

    this.errorMessage.set(
      error instanceof ApiError
        ? error.message
        : 'Something went wrong. Please try again.',
    );
  }
}
