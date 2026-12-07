import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DataEnvelope, ListEnvelope, PageMeta } from '../../../core/http/api.types';
import { unwrapData, unwrapList } from '../../../core/http/unwrap';
import {
  Payment,
  PaymentQuery,
  PaymentSummary,
  RecordPaymentInput,
  SummaryQuery,
  VoidPaymentInput,
} from '../payment.types';

/**
 * The payments seam onto the API. Every route here is the **proposed**
 * contract, answered in development by `dev/fake-payment-api.interceptor.ts`
 * until the backend builds it.
 *
 * Provided by the component that uses it, not root, like every other feature
 * service: it lives exactly as long as the Payments section does.
 */
@Injectable()
export class PaymentService {

  private readonly http = inject(HttpClient);

  /**
   * `GET /students/:id/payments` — newest `paid_on` first, voided payments
   * included. For staff, only payments at their own branches; `meta.total` is
   * exact, because a payment has one enrollment and so no join fans it out.
   */
  list(studentId: string, query: PaymentQuery): Observable<{ items: Payment[]; meta: PageMeta }> {
    return this.http
      .get<ListEnvelope<Payment>>(`/students/${studentId}/payments`, {
        params: new HttpParams().set('page', query.page).set('limit', query.limit),
      })
      .pipe(unwrapList());
  }

  /** `POST /students/:id/payments` — 201 with the new payment. */
  record(studentId: string, input: RecordPaymentInput): Observable<Payment> {
    return this.http
      .post<DataEnvelope<Payment>>(`/students/${studentId}/payments`, input)
      .pipe(unwrapData());
  }

  /**
   * `POST /students/:id/payments/:paymentId/void` — 200 with the voided payment.
   * A `POST` and not a `DELETE`: the row survives and gains a reason.
   */
  void(studentId: string, paymentId: string, input: VoidPaymentInput): Observable<Payment> {
    return this.http
      .post<DataEnvelope<Payment>>(`/students/${studentId}/payments/${paymentId}/void`, input)
      .pipe(unwrapData());
  }

  /**
   * `GET /payments/summary` — gross collected per month, every total included.
   * One object, not a list: the range is bounded, so there is nothing to page.
   *
   * `branch_id` goes only when a branch is chosen. The query is `.strict()`, and
   * an empty one would be a 400 rather than "every branch".
   */
  summary(query: SummaryQuery): Observable<PaymentSummary> {
    let params = new HttpParams().set('from', query.from).set('to', query.to);
    if (query.branch_id) params = params.set('branch_id', query.branch_id);

    return this.http
      .get<DataEnvelope<PaymentSummary>>('/payments/summary', { params })
      .pipe(unwrapData());
  }
}
