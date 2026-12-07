import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { NOW, todayIn } from '../../../core/time/school-day';
import { Branch } from '../../branch/branch.types';
import { BranchService } from '../../branch/services/branch.service';
import { formatBirthdate } from '../../student/students/components/student-table/student-table.component';
import { balanceLessonsLabel, owesLabel } from '../fee-format';
import { BalanceQuery, BalanceRow, BalanceSort } from '../fee.types';
import { formatMoney, isZeroAmount } from '../payment-format';
import { FeeService } from '../services/fee.service';
import { PaymentsTabsComponent } from './components/payments-tabs/payments-tabs.component';

const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 300;

type Result = { ok: true; items: BalanceRow[]; meta: PageMeta } | { ok: false; error: unknown };

/**
 * `/payments`, the **Balances** tab: every student in scope with what they
 * owe, their lessons left and their last payment, as of today (roadmap
 * feature 5). By default only the students who owe, most owed first.
 *
 * Every number on a row is the server's, as on the student page's Balance.
 * The page shows no total across students, and adds nothing up: the sentence
 * counts students, not money.
 *
 * The role only changes the wording ("All your branches"). The server narrows
 * staff to their own branches.
 */
@Component({
  selector: 'app-balances',
  imports: [RouterLink, PaymentsTabsComponent],
  templateUrl: './balances.page.html',
})
export class BalancesPage implements OnInit {

  private readonly fees = inject(FeeService);
  private readonly branches = inject(BranchService);
  private readonly session = inject(SessionStore);
  private readonly now = inject(NOW);
  private readonly destroyRef = inject(DestroyRef);

  readonly query = signal<BalanceQuery>({ page: 1, limit: PAGE_SIZE, owing: true, sort: 'owed' });
  readonly searchTerm = signal('');
  readonly branchOptions = signal<Branch[]>([]);

  readonly rows = signal<BalanceRow[]>([]);
  readonly meta = signal<PageMeta | null>(null);
  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly notAssigned = signal(false);
  /** Today at the school, as of the last request: what "as of" names. */
  readonly today = signal('');

  readonly isAdmin = computed(() => this.session.isAdmin());
  readonly allLabel = computed(() => (this.isAdmin() ? 'All branches' : 'All your branches'));
  readonly intro = computed(() =>
    this.isAdmin()
      ? 'Who still owes: fees and package prices minus payments, per student, as of today. Lessons left count attended lessons.'
      : 'Who still owes at your branches: fees and package prices minus payments, as of today. Lessons left count attended lessons.',
  );

  /** Where the list looks, in the words its sentences use. */
  readonly where = computed(() => {
    const branchId = this.query().branch_id;
    if (!branchId) return this.isAdmin() ? 'all branches' : 'your branches';
    return this.branchOptions().find((branch) => branch.id === branchId)?.branch_name ?? 'this branch';
  });

  readonly title = computed(() => (this.query().owing ? 'Who still owes' : 'All students'));

  readonly sentence = computed(() => {
    const total = this.meta()?.total ?? 0;
    const order = this.query().sort === 'name' ? 'A to Z by last name.' : 'Largest balance first.';
    const asOf = `as of ${formatBirthdate(this.today())}`;
    if (this.query().owing) {
      if (total === 0) return `Nobody owes anything at ${this.where()}.`;
      return `${total} ${total === 1 ? 'student owes' : 'students owe'} money at ${this.where()}, ${asOf}. ${order}`;
    }
    return `${total} ${total === 1 ? 'student' : 'students'} at ${this.where()}, ${asOf}. ${order}`;
  });

  readonly emptyText = computed(() => {
    const q = this.query().q;
    if (q) return `No student at ${this.where()} matches “${q}”.`;
    return this.query().owing ? `Everyone at ${this.where()} is paid up.` : `No students at ${this.where()} yet.`;
  });

  readonly view = computed(() => {
    const locale = this.session.organization()?.locale ?? 'en-PH';
    return this.rows().map((row) => ({
      id: row.student_id,
      // Last name first, the order the list sorts by when sorted by name.
      name: `${row.last_name}, ${[row.first_name, row.middle_name].filter(Boolean).join(' ')}`,
      branches: row.branches.map((branch) => branch.branch_name ?? '—').join(', ') || '—',
      owes: owesLabel(row.owes, row.currency, locale),
      tone: isZeroAmount(row.owes.replace('-', '')) ? 'clear' : row.owes.startsWith('-') ? 'credit' : 'owes',
      lessons: balanceLessonsLabel(row),
      hasLessons: row.lessons_left > 0,
      lastDate: row.last_payment ? formatBirthdate(row.last_payment.paid_on) : 'None yet',
      lastAmount: row.last_payment ? formatMoney(row.last_payment.amount, row.currency, locale) : null,
    }));
  });

  readonly totalPages = computed(() => {
    const meta = this.meta();
    return meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;
  });

  readonly showing = computed(() => {
    const meta = this.meta();
    if (!meta) return '';
    const start = (meta.page - 1) * meta.limit + 1;
    return `Showing ${start}–${start + this.rows().length - 1} of ${meta.total}`;
  });

  readonly nameSort = computed(() => (this.query().sort === 'name' ? 'ascending' : 'none'));
  readonly owedSort = computed(() => (this.query().sort === 'name' ? 'none' : 'descending'));

  private readonly requests = new Subject<BalanceQuery>();
  /** Keystrokes, before debouncing, as on the student list. */
  private readonly searchInput = new Subject<string>();

  ngOnInit() {
    this.requests
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.errorMessage.set(null);
        }),
        // One stream for every read: a slow answer cannot land over a later one.
        switchMap((query) =>
          this.fees.balances(query).pipe(
            map((result): Result => ({ ok: true, ...result })),
            catchError((error: unknown) => of<Result>({ ok: false, error })),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.settle(result));

    this.searchInput
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((term) => this.narrow({ q: term.trim() || undefined }));

    this.branches.list({ page: 1, limit: 100 }).subscribe({
      next: (result) => this.branchOptions.set(result.items),
      // The list itself says what went wrong; the filter just offers All.
      error: () => this.branchOptions.set([]),
    });

    this.fetch();
  }

  onSearchInput(event: Event) {
    const term = (event.target as HTMLInputElement).value;
    this.searchTerm.set(term);
    this.searchInput.next(term);
  }

  onBranch(event: Event) {
    this.narrow({ branch_id: (event.target as HTMLSelectElement).value || undefined });
  }

  onOwing(event: Event) {
    this.narrow({ owing: (event.target as HTMLInputElement).checked });
  }

  sortBy(sort: BalanceSort) {
    if (this.query().sort !== sort) this.narrow({ sort });
  }

  goToPage(page: number) {
    if (page < 1 || page > this.totalPages() || page === this.query().page) return;
    this.query.update((query) => ({ ...query, page }));
    this.fetch();
  }

  retry() {
    this.fetch();
  }

  /** Any change of what is listed goes back to page one. */
  private narrow(patch: Partial<BalanceQuery>) {
    this.query.update((query) => ({ ...query, ...patch, page: 1 }));
    this.fetch();
  }

  private fetch() {
    this.today.set(todayIn(this.session.organization()?.timezone ?? 'UTC', this.now()));
    this.requests.next(this.query());
  }

  private settle(result: Result) {
    this.loading.set(false);
    this.loaded.set(true);

    if (result.ok) {
      this.rows.set(result.items);
      this.meta.set(result.meta);
      this.notAssigned.set(false);
      return;
    }

    this.rows.set([]);
    this.meta.set(null);
    if (result.error instanceof ApiError && result.error.status === 403) {
      this.notAssigned.set(true);
      return;
    }
    this.errorMessage.set(
      result.error instanceof ApiError ? result.error.message : 'We could not load the balances. Please try again.',
    );
  }
}
