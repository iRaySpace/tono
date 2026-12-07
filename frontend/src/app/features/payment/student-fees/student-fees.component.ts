import { Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { todayIn } from '../../../core/time/school-day';
import { EnrollmentWithBranch } from '../../student/student.types';
import { formatBirthdate } from '../../student/students/components/student-table/student-table.component';
import { lessonsLabel } from '../fee-format';
import { Charge } from '../fee.types';
import { formatMoney } from '../payment-format';
import { FeeService } from '../services/fee.service';
import { AddChargeModalComponent } from './components/add-charge-modal/add-charge-modal.component';
import { VoidChargeModalComponent } from './components/void-charge-modal/void-charge-modal.component';

/** A section within a page, like Payments. */
const PAGE_SIZE = 10;

type Result = { ok: true; items: Charge[]; meta: PageMeta } | { ok: false; error: unknown };

/**
 * The Fees section of `/students/:id`: what the student has been charged, a
 * fee or a lesson package at a time, picked from the price list (D6).
 *
 * It owns its state and requests, like the Payments section beside it, and
 * provides its own `FeeService`. After a charge or a void it emits `changed`,
 * so the page can reload the Balance; it never works a balance out itself.
 *
 * No role check: anyone who can record a payment can charge and void, at
 * their own branches, and the server's scoping is the boundary.
 */
@Component({
  selector: 'app-student-fees',
  imports: [AddChargeModalComponent, VoidChargeModalComponent],
  providers: [FeeService],
  templateUrl: './student-fees.component.html',
})
export class StudentFeesComponent implements OnInit {

  private readonly fees = inject(FeeService);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly studentId = input.required<string>();
  readonly studentName = input('');
  readonly enrollments = input<EnrollmentWithBranch[]>([]);

  /** A charge was added or voided: what the student owes has moved. */
  readonly changed = output<void>();

  readonly rows = signal<Charge[]>([]);
  readonly meta = signal<PageMeta | null>(null);
  readonly page = signal(1);
  readonly isInitialLoad = signal(true);
  readonly isRefreshing = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly forbiddenMessage = signal<string | null>(null);

  readonly notice = signal<string | null>(null);
  readonly addOpen = signal(false);
  readonly voiding = signal<Charge | null>(null);
  readonly lastChangedId = signal<string | null>(null);

  readonly canCharge = computed(() => this.enrollments().length > 0);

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

    return this.rows().map((charge) => {
      const amount = formatMoney(charge.amount, charge.currency, locale);
      const date = formatBirthdate(charge.charged_on);
      const live = charge.kind === 'package' && !charge.voided_at && (charge.lessons_left ?? 0) > 0 && !charge.expired;
      return {
        charge,
        date,
        amount,
        kind: charge.kind === 'package' ? 'Lesson package' : 'Fee',
        branch: this.branchName(charge.enrollment_id),
        lessons: lessonsLabel(charge),
        lessonsLive: live,
        by: charge.charged_by_name ?? '—',
        isVoid: charge.voided_at !== null,
        // `voided_at` is an instant, so its day is the school's, not the browser's.
        voidText: charge.voided_at
          ? `Voided ${formatBirthdate(todayIn(timeZone, new Date(charge.voided_at)))} by ` +
            `${charge.voided_by_name ?? 'someone'}: ${charge.void_reason ?? 'no reason given'}`
          : '',
        voidLabel: `Void ${charge.name}, ${amount}, charged ${date}`,
        highlighted: charge.id === this.lastChangedId(),
      };
    });
  });

  readonly voidingBranch = computed(() => {
    const charge = this.voiding();
    return charge ? this.branchName(charge.enrollment_id) : '—';
  });

  private readonly requests = new Subject<number>();

  ngOnInit() {
    this.requests
      .pipe(
        tap(() => {
          if (!this.isInitialLoad()) this.isRefreshing.set(true);
          this.errorMessage.set(null);
        }),
        switchMap((page) =>
          this.fees.listCharges(this.studentId(), { page, limit: PAGE_SIZE }).pipe(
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

  openAdd() {
    this.notice.set(null);
    this.addOpen.set(true);
  }

  /** Newest first, so a charge dated today lands on page one. */
  onCharged(charge: Charge) {
    this.addOpen.set(false);
    this.lastChangedId.set(charge.id);
    const locale = this.session.organization()?.locale ?? 'en-PH';
    this.notice.set(
      `Charged ${formatMoney(charge.amount, charge.currency, locale)} for ${charge.name} ` +
        `at ${this.branchName(charge.enrollment_id)}.`,
    );
    this.load(1);
    this.changed.emit();
  }

  openVoid(charge: Charge) {
    this.notice.set(null);
    this.voiding.set(charge);
  }

  /** The row is replaced where it stands, so the reader's place is kept. */
  onVoided(charge: Charge) {
    this.voiding.set(null);
    this.lastChangedId.set(charge.id);
    this.rows.update((rows) => rows.map((row) => (row.id === charge.id ? charge : row)));
    this.notice.set('Charge voided. It stays listed, struck through, and no longer counts toward the balance.');
    this.changed.emit();
  }

  /** The void dialog met a 409 or a 404: the list on screen is out of date. */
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
      result.error instanceof ApiError ? result.error.message : 'We could not load the fees. Please try again.',
    );
  }
}
