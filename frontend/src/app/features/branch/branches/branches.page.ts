import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, distinctUntilChanged, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { Branch, BranchQuery } from '../branch.types';
import { BranchService } from '../services/branch.service';
import { BranchFormModalComponent } from './components/branch-form-modal/branch-form-modal.component';
import { DeleteBranchModalComponent } from './components/delete-branch-modal/delete-branch-modal.component';
import { BranchTableComponent } from './components/branch-table/branch-table.component';

/** Rows per page. The TailAdmin demo uses 5; a branch list is short and wide. */
const PAGE_SIZE = 10;

/** Long enough to outlast typing, short enough not to feel laggy. */
const SEARCH_DEBOUNCE_MS = 300;

/** One settled response, success or failure — `switchMap` needs a single type. */
type Result =
  | { ok: true; items: Branch[]; meta: PageMeta }
  | { ok: false; error: unknown };

/**
 * `/branches`. Owns every piece of state the screen can be in — rows, meta,
 * query, loading, error — and does all the fetching. `branch-table` is
 * presentational: rows in, events out, no HTTP.
 *
 * Query state is **one signal**, not four. Separate `page` and `q` signals
 * invite the bug where changing the search forgets to reset the page, which
 * surfaces as an empty table on page 3 of a one-page search.
 *
 * Requests go through a single `switchMap`, which is what makes a stale
 * response harmless: type quickly and the first request is still open when the
 * second is issued, so without cancellation the slow first answer lands last
 * and overwrites the right rows with the wrong ones.
 */
@Component({
  selector: 'app-branches',
  imports: [BranchTableComponent, BranchFormModalComponent, DeleteBranchModalComponent],
  templateUrl: './branches.page.html',
})
export class BranchesPage {

  private readonly branches = inject(BranchService);
  private readonly session = inject(SessionStore);

  /**
   * Whether to render write controls. Not a security boundary — every write is
   * gated by `requireAdmin` on the server, which answers 403 no matter what
   * this says. It keeps buttons off the screen that would only ever fail.
   */
  readonly isAdmin = this.session.isAdmin;

  readonly rows = signal<Branch[]>([]);
  readonly meta = signal<PageMeta | null>(null);
  readonly query = signal<BranchQuery>({ page: 1, limit: PAGE_SIZE });

  /** What is in the search box right now. Written only through `setSearch`. */
  readonly searchTerm = signal('');

  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  /**
   * A staff account with no branch assignments. Deliberately *not* an error:
   * `applyScope` fails closed with a 403 rather than falling through to an
   * org-wide read, so "an admin has not set you up yet" and "you are not
   * allowed here" arrive as the same status. Only one of them is worth alarming
   * someone about, and it is not this one.
   */
  readonly notAssigned = signal(false);

  /**
   * Nothing on screen yet, so there is nothing to preserve — skeleton rows.
   * Also covers a retry after a failure, since a failure empties the table.
   */
  readonly isInitialLoad = computed(() => this.loading() && this.rows().length === 0);

  /**
   * A load with rows already showing: a search, a page change, a refetch after
   * saving. Those keep their rows and dim, because swapping the table out for a
   * loading message makes it flash away and back on every debounce pause.
   */
  readonly isRefreshing = computed(() => this.loading() && this.rows().length > 0);

  /** True only for a genuinely empty result — not while loading or failing. */
  readonly isEmpty = computed(
    () =>
      !this.loading() &&
      !this.errorMessage() &&
      !this.notAssigned() &&
      this.rows().length === 0,
  );

  /** Whether the empty table means "nothing here" or "nothing matched". */
  readonly isFiltered = computed(() => (this.query().q ?? '') !== '');

  /**
   * From `meta.total`, not `rows().length`. The rows in hand are one page; the
   * demo component this table is modelled on paginates a local array with
   * `slice()`, which against a paginating server would report one page and hide
   * everything after it.
   */
  readonly totalPages = computed(() => {
    const meta = this.meta();
    if (!meta || meta.total === 0) return 0;
    return Math.ceil(meta.total / meta.limit);
  });

  readonly hasPrevious = computed(() => this.query().page > 1);
  readonly hasNext = computed(() => this.query().page < this.totalPages());

  /** Page numbers for the pager, 1…n. */
  readonly pages = computed(() =>
    Array.from({ length: this.totalPages() }, (_, index) => index + 1),
  );

  /** The open form, or `null`. `editing` distinguishes create from edit. */
  readonly formOpen = signal(false);
  readonly editing = signal<Branch | null>(null);

  /** The row queued for deletion, or `null`. */
  readonly deleting = signal<Branch | null>(null);

  /** Briefly shown after a save so the change is acknowledged. */
  readonly notice = signal<string | null>(null);

  /**
   * The skeleton's shape: five rows, and one width per column reused by both
   * the header and the rows so the placeholder lines up like a table instead of
   * a stack of unrelated bars. Roughly proportional to what each column holds —
   * name, address, city/province, phone, email.
   */
  readonly skeletonRows = Array.from({ length: 5 });
  readonly skeletonColumns = ['8rem', '10rem', '7rem', '6rem', '9rem'];

  private readonly requests = new Subject<BranchQuery>();

  /**
   * Keystrokes, before debouncing. A plain Subject rather than
   * `toObservable(searchTerm)`: that helper is backed by an effect, so the
   * debounce would only start once change detection flushed it — a scheduling
   * dependency this screen has no reason to carry.
   */
  private readonly searchInput = new Subject<string>();

  constructor() {
    this.requests
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.errorMessage.set(null);
          this.notAssigned.set(false);
        }),
        switchMap((query) =>
          this.branches.list(query).pipe(
            // Failures are mapped into the stream rather than thrown through
            // it: an error reaching `switchMap` would kill the subscription and
            // the screen would stop responding to every later search.
            switchMap(({ items, meta }) => of<Result>({ ok: true, items, meta })),
            catchError((error: unknown) => of<Result>({ ok: false, error })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this.apply(result));

    this.searchInput
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((term) => {
        // Back to page 1 on every new search — see the class comment.
        this.query.update((query) => ({ ...query, q: term, page: 1 }));
        this.fetch();
      });

    this.fetch();
  }

  /** Re-runs whatever the current query is — which is exactly what Retry needs. */
  fetch() {
    this.requests.next(this.query());
  }

  openCreate() {
    this.editing.set(null);
    this.notice.set(null);
    this.formOpen.set(true);
  }

  openEdit(branch: Branch) {
    this.editing.set(branch);
    this.notice.set(null);
    this.formOpen.set(true);
  }

  openDelete(branch: Branch) {
    this.notice.set(null);
    this.deleting.set(branch);
  }

  closeDelete() {
    this.deleting.set(null);
  }

  closeForm() {
    this.formOpen.set(false);
    this.editing.set(null);
  }

  /**
   * Refetch rather than splice the row in. The server owns `country`, the
   * normalized `phone_no` and both timestamps, so the returned row is the only
   * accurate one — and a refetch also keeps the total and the paging honest.
   */
  onSaved(branch: Branch) {
    const wasEditing = this.editing() !== null;
    this.closeForm();
    this.notice.set(
      wasEditing ? `Saved changes to ${branch.branch_name}.` : `Added ${branch.branch_name}.`,
    );
    this.fetch();
  }

  goToPage(page: number) {
    if (page < 1 || page > this.totalPages() || page === this.query().page) return;

    this.query.update((query) => ({ ...query, page }));
    this.fetch();
  }

  /** The one way the search box changes: keeps the signal and stream in step. */
  setSearch(term: string) {
    this.searchTerm.set(term);
    this.searchInput.next(term);
  }

  clearSearch() {
    this.setSearch('');
  }

  onSearchInput(event: Event) {
    this.setSearch((event.target as HTMLInputElement).value);
  }

  /**
   * Deleting the only row on the last page would otherwise leave someone
   * staring at an empty page 3 that no longer exists — an empty state that
   * reads as "everything is gone" rather than "you are past the end". Step back
   * one page first, then refetch: `fetch()` reads the query, so order matters.
   */
  onDeleted(branch: Branch) {
    this.closeDelete();
    this.notice.set(`Deleted ${branch.branch_name}.`);

    if (this.rows().length === 1 && this.query().page > 1) {
      this.query.update((query) => ({ ...query, page: query.page - 1 }));
    }

    this.fetch();
  }

  private apply(result: Result) {
    this.loading.set(false);

    if (result.ok) {
      this.rows.set(result.items);
      this.meta.set(result.meta);
      return;
    }

    // Rows from the last successful load would sit under an error banner
    // looking like live data. Better to show nothing than something stale.
    this.rows.set([]);
    this.meta.set(null);

    if (result.error instanceof ApiError && result.error.status === 403) {
      this.notAssigned.set(true);
      return;
    }

    this.errorMessage.set(
      result.error instanceof ApiError
        ? result.error.message
        : 'We could not load branches. Please try again.',
    );
  }
}
