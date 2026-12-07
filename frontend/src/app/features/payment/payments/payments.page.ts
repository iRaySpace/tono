import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { NOW, todayIn } from '../../../core/time/school-day';
import { formatBirthdate } from '../../student/students/components/student-table/student-table.component';
import { Month, RangePreset, formatMonth, monthOptions, presetRange } from '../month-range';
import { compactMoney, isZeroAmount } from '../payment-format';
import { PaymentSummary, SummaryBranch, SummaryQuery } from '../payment.types';
import { PaymentService } from '../services/payment.service';
import { CollectedChartComponent } from './components/collected-chart/collected-chart.component';
import { CollectedTableComponent } from './components/collected-table/collected-table.component';
import { PaymentsTabsComponent } from './components/payments-tabs/payments-tabs.component';

export type RangeChoice = RangePreset | 'custom';

export const RANGE_CHOICES: readonly { value: RangeChoice; label: string }[] = [
  { value: 'last12', label: 'Last 12 months' },
  { value: 'last6', label: 'Last 6 months' },
  { value: 'thisYear', label: 'This year' },
  { value: 'lastYear', label: 'Last year' },
  { value: 'custom', label: 'Custom range' },
];

/** What was asked for, kept beside the answer so every label describes what is on screen. */
interface Request {
  query: SummaryQuery;
  /** This month and today at the school, when it was asked. */
  current: Month;
  today: string;
}

interface Shown extends Request {
  summary: PaymentSummary;
}

/** One settled response, success or failure: `switchMap` needs a single type. */
type Result = { ok: true; shown: Shown } | { ok: false; error: unknown };

/**
 * `/payments`: gross collected per month, as a chart and as a table.
 *
 * **Every number on it comes from one response.** The page picks a range and a
 * branch, asks `GET /payments/summary` once, and shows what comes back. It adds
 * nothing up: the month totals, the branch totals and the range total are all
 * fields of the answer, summed by the server in `numeric`.
 *
 * The branch options come from that answer too. Asked without a branch, it
 * names every branch the caller can see, so the page needs no
 * `GET /branches` and has one failure state rather than two.
 *
 * No role decides what anyone sees; the server narrows staff to their own
 * branches. The role only changes the wording.
 *
 * This is the **Collected** tab, at `/payments/collected`. Balances, the tab
 * `/payments` opens on, is `balances.page` (roadmap feature 5).
 */
@Component({
  selector: 'app-payments',
  imports: [CollectedChartComponent, CollectedTableComponent, PaymentsTabsComponent],
  templateUrl: './payments.page.html',
})
export class PaymentsPage implements OnInit {

  private readonly payments = inject(PaymentService);
  private readonly session = inject(SessionStore);
  private readonly now = inject(NOW);
  private readonly destroyRef = inject(DestroyRef);

  readonly rangeChoices = RANGE_CHOICES;
  readonly selectClass = SELECT;
  readonly invalidSelectClass = SELECT_INVALID;

  readonly range = signal<RangeChoice>('last12');
  readonly customFrom = signal<Month>('');
  readonly customTo = signal<Month>('');
  /** `''` is every branch in scope. */
  readonly branchId = signal('');

  readonly shown = signal<Shown | null>(null);
  readonly branchOptions = signal<SummaryBranch[]>([]);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  /** A 403: a staff account with no branches. Retrying changes nothing. */
  readonly notAssigned = signal(false);

  /** This month at the school, as of the last request: where the custom range counts back from. */
  readonly current = signal<Month>('');

  readonly isAdmin = computed(() => this.session.isAdmin());
  readonly allLabel = computed(() => (this.isAdmin() ? 'All branches' : 'All your branches'));
  readonly intro = computed(() =>
    this.isAdmin()
      ? 'Gross collected each month, by date paid. Voided payments are left out.'
      : 'Gross collected each month at your branches, by date paid. Voided payments are left out.',
  );

  readonly monthChoices = computed(() =>
    monthOptions(this.current()).map((month) => ({ month, label: formatMonth(month) })),
  );

  /** Months compare as strings: `YYYY-MM` sorts the way time runs. */
  readonly backwards = computed(
    () => this.range() === 'custom' && this.customFrom() > this.customTo(),
  );

  /** Skeleton: nothing to show yet. */
  readonly isInitialLoad = computed(() => this.loading() && !this.shown());
  /** The numbers stay, dimmed: newer ones are on their way. */
  readonly isRefreshing = computed(() => this.loading() && !!this.shown());

  /** What the chart and the table say about the numbers on screen. */
  readonly view = computed(() => {
    const shown = this.shown();
    if (!shown) return null;

    const { summary, query, current, today } = shown;
    const locale = this.session.organization()?.locale ?? 'en-PH';
    const branch = query.branch_id
      ? (summary.branches[0]?.branch_name ??
        this.branchOptions().find((option) => option.branch_id === query.branch_id)?.branch_name ??
        'this branch')
      : this.allLabel();
    // A range that runs to this month ends today, not at the end of the month.
    const end = summary.to === current ? formatBirthdate(today) : formatMonth(summary.to);
    const range = `${formatMonth(summary.from)} to ${end}`;
    const zero = compactMoney(0, summary.currency, locale);

    return {
      summary,
      current,
      locale,
      subtitle: `${range} · ${branch} · in ${summary.currency}, the school’s currency`,
      label: `Gross collected per month, ${range}, ${branch}`,
      empty: !isZeroAmount(summary.total)
        ? null
        : query.branch_id
          ? `Nothing was collected at ${branch} in this range. Every month shows ${zero}.`
          : `Nothing was collected in this range. Every month shows ${zero}.`,
    };
  });

  private readonly requests = new Subject<Request>();

  ngOnInit() {
    this.requests
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.errorMessage.set(null);
        }),
        // One stream for every read: a slow answer cannot land over a later choice.
        switchMap((request) =>
          this.payments.summary(request.query).pipe(
            map((summary): Result => ({ ok: true, shown: { ...request, summary } })),
            catchError((error: unknown) => of<Result>({ ok: false, error })),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.settle(result));

    this.load();
  }

  onRange(event: Event) {
    const choice = valueOf(event) as RangeChoice;

    if (choice === 'custom') {
      // The range on screen carries over; nothing to ask until a month changes.
      const fallback = presetRange('last12', this.current());
      this.customFrom.set(this.shown()?.summary.from ?? fallback.from);
      this.customTo.set(this.shown()?.summary.to ?? fallback.to);
      this.range.set('custom');
      return;
    }

    this.range.set(choice);
    this.load();
  }

  onFrom(event: Event) {
    this.customFrom.set(valueOf(event));
    this.load();
  }

  onTo(event: Event) {
    this.customTo.set(valueOf(event));
    this.load();
  }

  onBranch(event: Event) {
    this.branchId.set(valueOf(event));
    this.load();
  }

  retry() {
    this.load();
  }

  /**
   * Works out this month at the school now, not when the page opened, so a
   * page left open past the end of a month asks for the new one.
   */
  private load() {
    const today = todayIn(this.session.organization()?.timezone ?? 'UTC', this.now());
    const current = today.slice(0, 7);
    this.current.set(current);

    const choice = this.range();
    const range =
      choice === 'custom' ? { from: this.customFrom(), to: this.customTo() } : presetRange(choice, current);

    // Backwards: the message under the filters says so, and nothing is sent.
    if (range.from > range.to) return;

    // `.strict()` on the server: no empty `branch_id` for "every branch".
    const query: SummaryQuery = { from: range.from, to: range.to };
    if (this.branchId()) query.branch_id = this.branchId();

    this.requests.next({ query, current, today });
  }

  private settle(result: Result) {
    this.loading.set(false);

    if (result.ok) {
      this.shown.set(result.shown);
      this.notAssigned.set(false);
      // Asked for every branch, the answer names them all: those are the options.
      if (!result.shown.query.branch_id) this.branchOptions.set(result.shown.summary.branches);
      return;
    }

    this.shown.set(null);

    if (result.error instanceof ApiError && result.error.status === 403) {
      this.notAssigned.set(true);
      return;
    }

    this.errorMessage.set(
      result.error instanceof ApiError
        ? result.error.message
        : 'We could not load the summary. Please try again.',
    );
  }
}

function valueOf(event: Event): string {
  return (event.target as HTMLSelectElement).value;
}

/** The select `check-in.page` uses, with room on the right for the chevron. */
const SELECT =
  'h-11 appearance-none rounded-lg border border-gray-300 bg-transparent pl-4 pr-11 text-sm text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:focus:border-brand-800';

const SELECT_INVALID = SELECT.replace('border-gray-300', 'border-error-500').replace(
  'dark:border-gray-700',
  'dark:border-error-500',
);
