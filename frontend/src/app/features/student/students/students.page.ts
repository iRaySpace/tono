import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  Subject,
  catchError,
  debounceTime,
  distinctUntilChanged,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { DropdownComponent } from '../../../shared/components/ui/dropdown/dropdown.component';
import { Branch } from '../../branch/branch.types';
import { BranchService } from '../../branch/services/branch.service';
import { Student, StudentQuery } from '../student.types';
import { StudentService } from '../services/student.service';
import { DeleteStudentModalComponent } from './components/delete-student-modal/delete-student-modal.component';
import { StudentFormModalComponent } from './components/student-form-modal/student-form-modal.component';
import { StudentTableComponent } from './components/student-table/student-table.component';

/** Rows per page — the API's own default. A roster is long and narrow. */
const PAGE_SIZE = 20;

/** Long enough to outlast typing, short enough not to feel laggy. */
const SEARCH_DEBOUNCE_MS = 300;

/** One settled response, success or failure — `switchMap` needs a single type. */
type Result =
  | { ok: true; items: Student[]; meta: PageMeta }
  | { ok: false; error: unknown };

/**
 * `/students`. Owns every piece of state the screen can be in — rows, meta,
 * query, loading, error — and does all the fetching. `student-table` is
 * presentational: rows in, events out, no HTTP.
 *
 * Query state is **one signal**, not five. Separate `page`, `q`, `branch_id`
 * and `school` signals invite the bug where changing a filter forgets to reset
 * the page, which surfaces as an empty table on page 3 of a one-page result.
 *
 * Requests go through a single `switchMap`, which is what makes a stale
 * response harmless: type quickly and the first request is still open when the
 * second is issued, so without cancellation the slow first answer lands last
 * and overwrites the right rows with the wrong ones.
 *
 * There is no role check anywhere on this screen. `studentRouter` has no role
 * gate — admin and staff both work with students, and *which* students is
 * `applyScope`'s answer, given server-side to an identical request.
 */
@Component({
  selector: 'app-students',
  imports: [
    DropdownComponent,
    StudentTableComponent,
    StudentFormModalComponent,
    DeleteStudentModalComponent,
  ],
  templateUrl: './students.page.html',
  // On the page rather than on the panel: the panel can be open without focus
  // ever entering it, and a keydown bound there would then never fire. The guard
  // in `closeFilters` keeps this inert whenever the panel is shut.
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class StudentsPage {

  private readonly students = inject(StudentService);
  private readonly branches = inject(BranchService);
  private readonly router = inject(Router);

  readonly rows = signal<Student[]>([]);
  readonly meta = signal<PageMeta | null>(null);
  readonly query = signal<StudentQuery>({ page: 1, limit: PAGE_SIZE });

  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  /**
   * A staff account with no branch assignments. Deliberately *not* an error:
   * `applyScope` fails closed with a 403 rather than reading org-wide, so "an
   * admin has not set you up yet" and "you are not allowed here" arrive as the
   * same status. Only one of them is worth alarming someone about, and it is
   * not this one — which is also why this state carries no Retry.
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

  /** What is in the search box right now. Written only through `setSearch`. */
  readonly searchTerm = signal('');

  /** Whether an empty table means "nothing here" or "nothing matched". */
  readonly isFiltered = computed(() => {
    const query = this.query();
    return Boolean(query.q || query.branch_id || query.school);
  });

  /**
   * Whether the filter panel is open, and what its fields hold. The fields are
   * drafts: nothing reaches `query` until Apply, which matters most for School.
   * It is an exact `.eq`, so asking on a half-typed name can only return nothing.
   */
  readonly filtersOpen = signal(false);
  readonly draftSchool = signal('');
  readonly draftBranch = signal('');

  private readonly filterTrigger = viewChild<ElementRef<HTMLButtonElement>>('filterTrigger');

  /**
   * The applied panel filters, as text for the chips under the toolbar. The
   * panel hides that a filter is on, so without these a filtered table reads as
   * the whole roster. The search term is absent because its box is always in
   * view.
   */
  readonly activeFilters = computed<{ key: 'school' | 'branch_id'; label: string }[]>(() => {
    const { school, branch_id } = this.query();
    const chips: { key: 'school' | 'branch_id'; label: string }[] = [];

    if (school) chips.push({ key: 'school', label: `School: ${school}` });
    if (branch_id) {
      // No name means the branch has gone since it was picked. Saying so beats
      // a chip that cannot be read.
      const name = this.branchOptions().find((branch) => branch.id === branch_id)?.branch_name;
      chips.push({ key: 'branch_id', label: `Branch: ${name ?? 'Unknown branch'}` });
    }

    return chips;
  });

  /** The dot on the Filter button. */
  readonly hasPanelFilters = computed(() => this.activeFilters().length > 0);

  /**
   * From `meta.total`, not `rows().length` — the rows in hand are one page.
   *
   * `total` is the server's pre-dedupe `count`, so for a staff member whose
   * branches share a student it can **overstate**. That makes the last page
   * come back short, or empty. Nothing here treats that as a failure: an empty
   * page is the empty state, because there was never a row there to lose.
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

  /**
   * The footer's "Showing 21 to 40". The end counts the rows in hand rather than
   * `page × limit`: `total` can overstate, so a page can come back short, and the
   * footer should not claim rows that are not on screen.
   */
  readonly firstRowNumber = computed(() => {
    const meta = this.meta();
    return meta ? (meta.page - 1) * meta.limit + 1 : 0;
  });
  readonly lastRowNumber = computed(() => this.firstRowNumber() + this.rows().length - 1);

  /**
   * The branch picker's options, from one `GET /branches`.
   *
   * A failure here does **not** fail the screen: the roster is the point and
   * the picker is a convenience on top of it. A staff account with zero
   * assignments answers 403 here exactly as it does for students, in which case
   * the filter is hidden rather than rendered empty — an empty select reads as
   * "this school has no branches", which is a different and wrong statement.
   */
  readonly branchOptions = signal<Branch[]>([]);
  readonly branchOptionsFailed = signal(false);

  /** The open form, or `null`. `editing` distinguishes create from edit. */
  readonly formOpen = signal(false);
  readonly editing = signal<Student | null>(null);

  /** The row queued for removal, or `null`. */
  readonly deleting = signal<Student | null>(null);

  /** Briefly shown after a save so the change is acknowledged. */
  readonly notice = signal<string | null>(null);

  /**
   * The skeleton's shape: five rows, one width per column reused by the header
   * and the rows so the placeholder reads as a table rather than a stack of
   * unrelated bars. Roughly proportional to name, school, phone, birthdate.
   */
  readonly skeletonRows = Array.from({ length: 5 });
  readonly skeletonColumns = ['10rem', '9rem', '7rem', '6rem'];

  private readonly requests = new Subject<StudentQuery>();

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
          this.students.list(query).pipe(
            // Failures are mapped into the stream rather than thrown through
            // it: an error reaching `switchMap` would kill the subscription and
            // the screen would stop responding to every later request.
            switchMap(({ items, meta }) => of<Result>({ ok: true, items, meta })),
            catchError((error: unknown) => of<Result>({ ok: false, error })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this.apply(result));

    this.searchInput
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((term) => this.narrow({ q: term }));

    this.loadBranchOptions();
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

  openEdit(student: Student) {
    this.editing.set(student);
    this.notice.set(null);
    this.formOpen.set(true);
  }

  openDelete(student: Student) {
    this.notice.set(null);
    this.deleting.set(student);
  }

  /** The row is a control for every role; the student's own page is where it leads. */
  openStudent(student: Student) {
    this.router.navigate(['/students', student.id]);
  }

  closeDelete() {
    this.deleting.set(null);
  }

  /**
   * Removing the only row on the last page would otherwise leave someone
   * staring at an empty page 3 that no longer exists — an empty state that
   * reads as "everything is gone" rather than "you are past the end". Step back
   * one page first, then refetch: `fetch()` reads the query, so order matters.
   */
  onDeleted(student: Student) {
    this.closeDelete();
    this.notice.set(`Removed ${student.first_name} ${student.last_name}.`);

    if (this.rows().length === 1 && this.query().page > 1) {
      this.query.update((query) => ({ ...query, page: query.page - 1 }));
    }

    this.fetch();
  }

  closeForm() {
    this.formOpen.set(false);
    this.editing.set(null);
  }

  /**
   * Refetch rather than splice the row in. The server owns the normalized
   * `phone_no` and both timestamps, so the returned row is the only accurate
   * one — and a refetch also keeps the total and the paging honest.
   */
  onSaved(student: Student) {
    const wasEditing = this.editing() !== null;
    this.closeForm();
    this.notice.set(
      wasEditing
        ? `Saved changes to ${student.first_name} ${student.last_name}.`
        : `Added ${student.first_name} ${student.last_name}.`,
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

  /** Opens on what is actually applied, so an abandoned edit does not linger. */
  toggleFilters() {
    if (this.filtersOpen()) {
      this.closeFilters();
      return;
    }

    this.draftSchool.set(this.query().school ?? '');
    this.draftBranch.set(this.query().branch_id ?? '');
    this.filtersOpen.set(true);
  }

  /**
   * `restoreFocus` is off for a click outside, where pulling focus back would
   * yank it away from whatever was just clicked. Everything else needs it: the
   * panel leaves the DOM, and focus would otherwise fall to the top of the page.
   */
  closeFilters(restoreFocus = false) {
    if (!this.filtersOpen()) return;

    this.filtersOpen.set(false);
    if (restoreFocus) this.filterTrigger()?.nativeElement.focus();
  }

  onEscape() {
    this.closeFilters(true);
  }

  applyFilters() {
    this.narrow({ school: this.draftSchool(), branch_id: this.draftBranch() });
    this.closeFilters(true);
  }

  /** The panel's two filters only. The search box is outside it and in view. */
  resetFilters() {
    this.narrow({ school: '', branch_id: '' });
    this.closeFilters(true);
  }

  /** One chip's ✕. Focus moves to the trigger because the chip is about to go. */
  removeFilter(key: 'school' | 'branch_id') {
    this.narrow({ [key]: '' });
    this.filterTrigger()?.nativeElement.focus();
  }

  clearFilters() {
    this.searchTerm.set('');
    this.query.set({ page: 1, limit: PAGE_SIZE });
    this.fetch();
  }

  /**
   * Applies filters and returns to page 1.
   *
   * A blank value **deletes the key** rather than storing `''`. `q=` and
   * `school=` are 400s against `z.string().trim().min(1)` in a `.strict()`
   * schema, and an empty string left in the query would also make `isFiltered`
   * claim a filter is on and offer to clear a filter nobody set.
   */
  private narrow(change: Partial<Pick<StudentQuery, 'q' | 'branch_id' | 'school'>>) {
    this.query.update((query) => {
      const next: StudentQuery = { ...query, page: 1 };

      for (const [key, value] of Object.entries(change)) {
        const trimmed = value?.trim();
        if (trimmed) {
          next[key as 'q' | 'branch_id' | 'school'] = trimmed;
        } else {
          delete next[key as 'q' | 'branch_id' | 'school'];
        }
      }

      return next;
    });

    this.fetch();
  }

  /**
   * The branch picker's options, in one request.
   *
   * `limit` is the server's `MAX_LIMIT`; a school with more than 100 branches
   * truncates the picker, which is recorded rather than solved — the same call
   * `staff-list.page` makes.
   */
  private loadBranchOptions() {
    this.branches
      .list({ page: 1, limit: 100 })
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (result) => this.branchOptions.set(result.items),
        error: () => this.branchOptionsFailed.set(true),
      });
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
        : 'We could not load students. Please try again.',
    );
  }
}
