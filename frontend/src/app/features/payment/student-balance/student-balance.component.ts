import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { EnrollmentWithBranch } from '../../student/student.types';
import { balanceHeadline, lessonsLeftLabel, owesLabel } from '../fee-format';
import { StudentBalance } from '../fee.types';
import { formatMoney, isZeroAmount } from '../payment-format';
import { FeeService } from '../services/fee.service';

type Result = { ok: true; balance: StudentBalance } | { ok: false; error: unknown };

/**
 * The Balance section of `/students/:id`: what the student owes, per branch
 * and in total, and the lessons left on their packages.
 *
 * **Every number is the server's.** `GET /students/:id/balance` sums charges
 * and payments in `numeric` and counts lessons from attendance (D7); this only
 * words them. A credit is read off the sign of the string, never computed.
 *
 * The page calls `reload()` when Fees or Payments change something, so the
 * balance follows a charge or a payment without a page reload.
 */
@Component({
  selector: 'app-student-balance',
  providers: [FeeService],
  templateUrl: './student-balance.component.html',
})
export class StudentBalanceComponent implements OnInit {

  private readonly fees = inject(FeeService);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly studentId = input.required<string>();
  readonly studentName = input('');
  readonly enrollments = input<EnrollmentWithBranch[]>([]);

  readonly balance = signal<StudentBalance | null>(null);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  /** A 403: the server's words, and no Try again. */
  readonly forbiddenMessage = signal<string | null>(null);

  readonly isInitialLoad = computed(() => this.loading() && !this.balance());

  readonly view = computed(() => {
    const balance = this.balance();
    if (!balance) return null;
    const locale = this.session.organization()?.locale ?? 'en-PH';
    const { currency } = balance;

    return {
      headline: balanceHeadline(balance.owes, currency, locale),
      rows: balance.enrollments.map((row) => ({
        id: row.enrollment_id,
        branch: this.enrollments().find((e) => e.id === row.enrollment_id)?.branch_name ?? '—',
        charged: formatMoney(row.charged, currency, locale),
        paid: formatMoney(row.paid, currency, locale),
        owes: owesLabel(row.owes, currency, locale),
        tone: isZeroAmount(row.owes.replace('-', '')) ? 'clear' : row.owes.startsWith('-') ? 'credit' : 'owes',
        lessons: lessonsLeftLabel(row.lessons_left, row.next_expiry),
        hasLessons: row.lessons_left > 0,
      })),
    };
  });

  private readonly requests = new Subject<void>();

  ngOnInit() {
    this.requests
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.errorMessage.set(null);
        }),
        // A reload asked for while one is out replaces it.
        switchMap(() =>
          this.fees.balance(this.studentId()).pipe(
            map((balance): Result => ({ ok: true, balance })),
            catchError((error: unknown) => of<Result>({ ok: false, error })),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.settle(result));

    this.reload();
  }

  /** Asked for again after anything on the page changes what is owed. */
  reload() {
    this.requests.next();
  }

  private settle(result: Result) {
    this.loading.set(false);

    if (result.ok) {
      this.balance.set(result.balance);
      this.forbiddenMessage.set(null);
      return;
    }

    this.balance.set(null);
    if (result.error instanceof ApiError && result.error.status === 403) {
      this.forbiddenMessage.set(result.error.message);
      return;
    }
    this.errorMessage.set(
      result.error instanceof ApiError ? result.error.message : 'We could not load the balance. Please try again.',
    );
  }
}
