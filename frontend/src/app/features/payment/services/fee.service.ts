import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DataEnvelope, ListEnvelope, PageMeta } from '../../../core/http/api.types';
import { unwrapData, unwrapList } from '../../../core/http/unwrap';
import {
  BalanceQuery,
  BalanceRow,
  Charge,
  ChargeInput,
  ChargeQuery,
  PriceItem,
  PriceItemInput,
  PriceItemQuery,
  StudentBalance,
  VoidChargeInput,
} from '../fee.types';

/**
 * The fees seam onto the API: the price list, a student's charges, and their
 * balance. Every route is the **proposed** contract in `.spec/student-fees.md`,
 * answered in development by the payments fake until the backend builds it.
 *
 * Provided by whatever uses it, never root, like every feature service.
 */
@Injectable()
export class FeeService {

  private readonly http = inject(HttpClient);

  /** `GET /price-items`. Archived items only when asked: `.strict()` takes no empty flag. */
  listItems(query: PriceItemQuery): Observable<{ items: PriceItem[]; meta: PageMeta }> {
    let params = new HttpParams().set('page', query.page).set('limit', query.limit);
    if (query.include_archived) params = params.set('include_archived', true);

    return this.http.get<ListEnvelope<PriceItem>>('/price-items', { params }).pipe(unwrapList());
  }

  /** `POST /price-items`, admin only. */
  createItem(input: PriceItemInput): Observable<PriceItem> {
    return this.http.post<DataEnvelope<PriceItem>>('/price-items', input).pipe(unwrapData());
  }

  /** `PATCH /price-items/:id`, admin only. Reaches charges made from now on, never the ones made. */
  updateItem(id: string, input: PriceItemInput): Observable<PriceItem> {
    return this.http.patch<DataEnvelope<PriceItem>>(`/price-items/${id}`, input).pipe(unwrapData());
  }

  /** `POST /price-items/:id/archive`: no longer offered; its charges stand. */
  archiveItem(id: string): Observable<PriceItem> {
    return this.http.post<DataEnvelope<PriceItem>>(`/price-items/${id}/archive`, {}).pipe(unwrapData());
  }

  /** `POST /price-items/:id/restore`. */
  restoreItem(id: string): Observable<PriceItem> {
    return this.http.post<DataEnvelope<PriceItem>>(`/price-items/${id}/restore`, {}).pipe(unwrapData());
  }

  /** `GET /students/:id/charges`, newest first, voided ones included. */
  listCharges(studentId: string, query: ChargeQuery): Observable<{ items: Charge[]; meta: PageMeta }> {
    return this.http
      .get<ListEnvelope<Charge>>(`/students/${studentId}/charges`, {
        params: new HttpParams().set('page', query.page).set('limit', query.limit),
      })
      .pipe(unwrapList());
  }

  /** `POST /students/:id/charges` — 201 with the charge. */
  charge(studentId: string, input: ChargeInput): Observable<Charge> {
    return this.http
      .post<DataEnvelope<Charge>>(`/students/${studentId}/charges`, input)
      .pipe(unwrapData());
  }

  /** `POST /students/:id/charges/:chargeId/void`: the row survives with a reason. */
  voidCharge(studentId: string, chargeId: string, input: VoidChargeInput): Observable<Charge> {
    return this.http
      .post<DataEnvelope<Charge>>(`/students/${studentId}/charges/${chargeId}/void`, input)
      .pipe(unwrapData());
  }

  /** `GET /students/:id/balance`: owed and lessons left, per enrollment and summed. */
  balance(studentId: string): Observable<StudentBalance> {
    return this.http
      .get<DataEnvelope<StudentBalance>>(`/students/${studentId}/balance`)
      .pipe(unwrapData());
  }

  /**
   * `GET /balances`: every student in scope with their balance. `.strict()`,
   * so each filter goes only when it narrows: no empty `q`, no `owing=false`.
   */
  balances(query: BalanceQuery): Observable<{ items: BalanceRow[]; meta: PageMeta }> {
    let params = new HttpParams().set('page', query.page).set('limit', query.limit);
    const q = query.q?.trim();
    if (q) params = params.set('q', q);
    if (query.branch_id) params = params.set('branch_id', query.branch_id);
    if (query.owing) params = params.set('owing', true);
    if (query.sort) params = params.set('sort', query.sort);

    return this.http.get<ListEnvelope<BalanceRow>>('/balances', { params }).pipe(unwrapList());
  }
}
