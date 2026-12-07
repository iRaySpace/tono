import { Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { todayIn } from '../../../core/time/school-day';
import { EnrollmentWithBranch } from '../../student/student.types';
import { formatBirthdate } from '../../student/students/components/student-table/student-table.component';
import { formatMoney } from '../payment-format';
import { METHOD_LABELS, Payment } from '../payment.types';
import { PaymentService } from '../services/payment.service';
import { RecordPaymentModalComponent } from './components/record-payment-modal/record-payment-modal.component';
import { VoidPaymentModalComponent } from './components/void-payment-modal/void-payment-modal.component';

/** A section within a page, not a screen of its own. */
const PAGE_SIZE = 10;

/** One settled response, success or failure: `switchMap` needs a single type. */
type Result =
  | { ok: true; items: Payment[]; meta: PageMeta }
  | { ok: false; error: unknown };

/**
 * The Payments section of `/students/:id`: one list across the student's
 * enrollments, a Record payment control, and Void on each standing payment.
 *
 * **It owns its state and HTTP, like a page,** and provides its own
 * `PaymentService`. The detail page passes the student's id, name and
 * enrollments and nothing else, so mounting it there is one import and one
 * element.
 *
 * Staff scoping needs no check here. The enrollments come from
 * `GET /students/:id`, which is already narrowed to the caller's branches, and
 * the server enforces the rest. Void has no role check at all (roadmap D5).
 *
 * Nothing here adds money up. Each amount is shown in the currency stored on
 * that payment; totals are `payment-summary`'s, summed by the server.
 */
@Component({
  selector: 'app-student-payments',
  imports: [RecordPaymentModalComponent, VoidPaymentModalComponent],
  providers: [PaymentService],
  templateUrl: './student-payments.component.html',
})
export class StudentPaymentsComponent implements OnInit {

  private readonly payments = inject(PaymentService);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly studentId = input.required<string>();
  readonly studentName = input('');
  readonly enrollments = input<EnrollmentWithBranch[]>([]);

  /** A payment was recorded or voided: what the student owes has moved, so the page reloads Balance. */
  readonly changed = output<void>();

  readonly rows = signal<Payment[]>([]);
  readonly meta = signal<PageMeta | null>(null);
  readonly page = signal(1);

  /** Skeleton rows: nothing to show yet. */
  readonly isInitialLoad = signal(true);
  /** Rows stay, dimmed: a page is on its way. */
  readonly isRefreshing = signal(false);
  readonly errorMessage = signal<string | null>(null);
  /** A 403: the server's words, and no Try again, because retrying changes nothing. */
  readonly forbiddenMessage = signal<string | null>(null);

  readonly notice = signal<string | null>(null);
  readonly recordOpen = signal(false);
  readonly voiding = signal<Payment | null>(null);
  /** The row a person just recorded or voided, tinted so the eye finds it. */
  readonly lastChangedId = signal<string | null>(null);

  readonly canRecord = computed(() => this.enrollments().length > 0);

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

  readonly view = computed(() => {
    const organization = this.session.organization();
    const locale = organization?.locale ?? 'en-PH';
    const timeZone = organization?.timezone ?? 'UTC';

    return this.rows().map((payment) => {
      const amount = formatMoney(payment.amount, payment.currency, locale);
      const date = formatBirthdate(payment.paid_on);
      return {
        payment,
        date,
        amount,
        method: METHOD_LABELS[payment.method] ?? payment.method,
        branch: this.branchName(payment.enrollment_id),
        reference: payment.reference ?? '—',
        note: payment.note,
        recordedBy: payment.recorded_by_name ?? '—',
        isVoid: payment.voided_at !== null,
        // `voided_at` is an instant, so its day is the school's, not the browser's.
        voidText: payment.voided_at
          ? `Voided ${formatBirthdate(todayIn(timeZone, new Date(payment.voided_at)))} by ` +
            `${payment.voided_by_name ?? 'someone'}: ${payment.void_reason ?? 'no reason given'}`
          : '',
        voidLabel: `Void ${amount} paid ${date}`,
        highlighted: payment.id === this.lastChangedId(),
      };
    });
  });

  readonly voidingBranch = computed(() => {
    const payment = this.voiding();
    return payment ? this.branchName(payment.enrollment_id) : '—';
  });

  private readonly requests = new Subject<number>();

  ngOnInit() {
    this.requests
      .pipe(
        tap(() => {
          if (!this.isInitialLoad()) this.isRefreshing.set(true);
          this.errorMessage.set(null);
        }),
        // One stream for every read: a slow page cannot land over a later one.
        switchMap((page) =>
          this.payments.list(this.studentId(), { page, limit: PAGE_SIZE }).pipe(
            map((result): Result => ({ ok: true, ...result })),
            catchError((error: unknown) => of<Result>({ ok: false, error })),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.settle(result));

    this.load(1);
  }

  load(page: number) {
    this.page.set(page);
    this.requests.next(page);
  }

  retry() {
    this.isInitialLoad.set(true);
    this.load(this.page());
  }

  openRecord() {
    this.notice.set(null);
    this.recordOpen.set(true);
  }

  /** History reloads at page 1, where a payment dated today lands. */
  onRecorded(payment: Payment) {
    this.recordOpen.set(false);
    this.lastChangedId.set(payment.id);
    const locale = this.session.organization()?.locale ?? 'en-PH';
    const method = (METHOD_LABELS[payment.method] ?? payment.method).toLowerCase();
    this.notice.set(
      `Payment recorded: ${formatMoney(payment.amount, payment.currency, locale)}, ${method}, ` +
        `at ${this.branchName(payment.enrollment_id)}.`,
    );
    this.load(1);
    this.changed.emit();
  }

  openVoid(payment: Payment) {
    this.notice.set(null);
    this.voiding.set(payment);
  }

  /** The row is replaced where it stands, so the reader's place is kept. */
  onVoided(payment: Payment) {
    this.voiding.set(null);
    this.lastChangedId.set(payment.id);
    this.rows.update((rows) => rows.map((row) => (row.id === payment.id ? payment : row)));
    this.notice.set('Payment voided. It stays in the history, marked void.');
    this.changed.emit();
  }

  /** The void dialog met a 409: someone else got there first. */
  onStale() {
    this.load(this.page());
  }

  private branchName(enrollmentId: string): string {
    return this.enrollments().find((e) => e.id === enrollmentId)?.branch_name ?? '—';
  }

  private settle(result: Result) {
    this.isInitialLoad.set(false);
    this.isRefreshing.set(false);

    if (result.ok) {
      this.rows.set(result.items);
      this.meta.set(result.meta);
      this.forbiddenMessage.set(null);
      return;
    }

    this.rows.set([]);
    this.meta.set(null);

    if (result.error instanceof ApiError && result.error.status === 403) {
      this.forbiddenMessage.set(result.error.message);
      return;
    }

    this.errorMessage.set(
      result.error instanceof ApiError
        ? result.error.message
        : 'We could not load payments. Please try again.',
    );
  }
}
