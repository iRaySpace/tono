import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, Subject, catchError, map, of, switchMap } from 'rxjs';
import { SessionStore } from '../../core/auth/session.store';
import { ApiError } from '../../core/http/api.types';
import { formatSchoolDay } from '../../core/time/school-day';
import { formatMonth } from '../payment/month-range';
import { formatMoney } from '../payment/payment-format';
import { CollectedChartComponent } from '../payment/payments/components/collected-chart/collected-chart.component';
import { ByBranchRow, ByBranchTableComponent } from './components/by-branch-table/by-branch-table.component';
import { PackagesRunningOutComponent } from './components/packages-running-out/packages-running-out.component';
import { StatTileComponent } from './components/stat-tile/stat-tile.component';
import { TodayMarksComponent } from './components/today-marks/today-marks.component';
import { TopOwingComponent } from './components/top-owing/top-owing.component';
import { DashboardBalances, DashboardOverview } from './dashboard.types';
import { DashboardDataService } from './services/dashboard-data.service';

type Result<T> = { ok: true; value: T } | { ok: false; error: unknown };

/** Lighter than the finished months: a month in progress is not a full bar yet. */
const CURRENT_MONTH_FILL = '#9cb9ff';

const SETUP_STEPS = [
  { title: 'Add your first branch', body: 'Every student, payment and check-in belongs to a branch.', cta: 'Add branch', link: '/branches' },
  { title: 'Add your students', body: 'Enroll each student at the branch they attend.', cta: 'Add students', link: '/students' },
  { title: 'Set your price list', body: 'The fees and lesson packages your school sells.', cta: 'Open price list', link: '/price-list' },
  { title: 'Invite your staff', body: 'Front-desk accounts see only their own branches.', cta: 'Invite staff', link: '/staff' },
];

/**
 * `/`, the home screen: how the school's day is going, and links to the
 * screens that deal with it. It writes nothing and adds no money up: every
 * figure is a field of what the service answers.
 *
 * Overview and balances load apart, so a failure in one leaves the other. The
 * role changes words only; the service narrows staff, as the server will.
 */
@Component({
  selector: 'app-dashboard',
  imports: [
    RouterLink,
    CollectedChartComponent,
    StatTileComponent,
    TodayMarksComponent,
    TopOwingComponent,
    PackagesRunningOutComponent,
    ByBranchTableComponent,
  ],
  templateUrl: './dashboard.page.html',
})
export class DashboardPage implements OnInit {
  private readonly data = inject(DashboardDataService);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly overviewRequests = new Subject<void>();
  private readonly balanceRequests = new Subject<void>();

  readonly branchId = signal<string | null>(null);
  readonly overview = signal<DashboardOverview | null>(null);
  readonly overviewFailed = signal(false);
  readonly notAssigned = signal(false);
  readonly balances = signal<DashboardBalances | null>(null);
  readonly balancesFailed = signal(false);

  readonly currentFill = CURRENT_MONTH_FILL;
  readonly locale = computed(() => this.session.organization()?.locale ?? 'en-PH');
  readonly timezone = computed(() => this.session.organization()?.timezone ?? 'Asia/Manila');
  readonly allLabel = computed(() => (this.session.isAdmin() ? 'All branches' : 'All your branches'));

  /** No branch in scope and no 403: a school nobody has set up yet. */
  readonly isNewSchool = computed(() => this.overview()?.branches.length === 0);
  readonly setupSteps = computed(() =>
    SETUP_STEPS.filter((step) => step.link !== '/staff' || this.session.isAdmin()),
  );

  readonly selectedBranchName = computed(
    () => this.overview()?.branches.find((branch) => branch.id === this.branchId())?.name ?? null,
  );
  /** How the page names what it is showing: "all branches", "your branches", "Makati". */
  readonly scopeWords = computed(
    () => this.selectedBranchName() ?? (this.session.isAdmin() ? 'all branches' : 'your branches'),
  );
  readonly dateLine = computed(() => {
    const overview = this.overview();
    if (!overview) return '';
    const day = formatSchoolDay(overview.as_of, this.locale());
    return this.isNewSchool() ? day : `${day} · ${this.scopeWords()}`;
  });

  readonly checkedInSub = computed(() => {
    const overview = this.overview();
    if (!overview || this.isNewSchool()) return 'Nobody marked yet';
    return `${overview.absent} absent · ${overview.excused} excused`;
  });
  readonly collectedValue = computed(() => {
    const overview = this.overview();
    return overview ? this.money(overview.collected_this_month, overview.currency) : '';
  });
  readonly collectedSub = computed(() => {
    const overview = this.overview();
    if (!overview || this.isNewSchool()) return 'No payments yet';
    return `${formatMonth(overview.previous_month, 'long')}: ${this.money(overview.collected_last_month, overview.currency)}`;
  });
  readonly owingValue = computed(() => {
    const balances = this.balances();
    return balances ? String(balances.students_owing) : '—';
  });
  readonly owingSub = computed(() => (this.balancesFailed() ? 'Could not load' : 'As of today'));
  readonly activeSub = computed(() => {
    const overview = this.overview();
    if (!overview || this.isNewSchool()) return 'No branches yet';
    const selected = this.selectedBranchName();
    if (selected) return `At ${selected}`;
    return overview.branches.length === 1 ? 'At 1 branch' : `At ${overview.branches.length} branches`;
  });

  /** The chart is one image to assistive technology, so its label carries every amount. */
  readonly chartLabel = computed(() => {
    const overview = this.overview();
    if (!overview) return '';
    const months = overview.summary.months
      .map((month) => `${formatMonth(month.month, 'long')}: ${this.money(month.total, overview.currency)}`)
      .join('; ');
    return `Collected per month at ${this.scopeWords()}. ${months}.`;
  });

  readonly showByBranch = computed(
    () => this.branchId() === null && (this.overview()?.by_branch.length ?? 0) > 1,
  );
  readonly byBranchRows = computed<ByBranchRow[]>(() => {
    const overview = this.overview();
    if (!overview) return [];
    const owing = this.balances()?.owing_by_branch ?? [];
    return overview.by_branch.map((row) => ({
      branch_id: row.branch_id,
      branch_name: row.branch_name,
      active_students: row.active_students,
      present: row.present,
      collected: this.money(row.collected_this_month, overview.currency),
      owing: String(owing.find((entry) => entry.branch_id === row.branch_id)?.students_owing ?? '—'),
    }));
  });

  ngOnInit(): void {
    this.overviewRequests
      .pipe(
        switchMap(() => this.settle(this.data.overview(this.branchId()))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.applyOverview(result));

    this.balanceRequests
      .pipe(
        switchMap(() => this.settle(this.data.balances(this.branchId()))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.applyBalances(result));

    this.loadAll();
  }

  onBranch(event: Event): void {
    this.branchId.set((event.target as HTMLSelectElement).value || null);
    this.loadAll();
  }

  retryOverview(): void {
    this.overviewRequests.next();
  }

  retryBalances(): void {
    this.balanceRequests.next();
  }

  private loadAll(): void {
    this.overviewRequests.next();
    this.balanceRequests.next();
  }

  private settle<T>(request: Observable<T>): Observable<Result<T>> {
    return request.pipe(
      map((value): Result<T> => ({ ok: true, value })),
      catchError((error: unknown) => of<Result<T>>({ ok: false, error })),
    );
  }

  private applyOverview(result: Result<DashboardOverview>): void {
    if (result.ok) {
      this.overview.set(result.value);
      this.overviewFailed.set(false);
      this.notAssigned.set(false);
      return;
    }
    // A staff account with no branches is a state, not a failure: no Try again.
    if (this.isForbidden(result.error)) {
      this.notAssigned.set(true);
      return;
    }
    this.overviewFailed.set(true);
  }

  private applyBalances(result: Result<DashboardBalances>): void {
    if (result.ok) {
      this.balances.set(result.value);
      this.balancesFailed.set(false);
      return;
    }
    // The overview's answer already says so; this card has nothing to add.
    if (this.isForbidden(result.error)) return;
    this.balances.set(null);
    this.balancesFailed.set(true);
  }

  private isForbidden(error: unknown): boolean {
    return error instanceof ApiError && error.status === 403;
  }

  private money(amount: string, currency: string): string {
    return formatMoney(amount, currency, this.locale());
  }
}
