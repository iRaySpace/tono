import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PageMeta } from '../../../core/http/api.types';
import { Payment, PaymentSummary } from '../payment.types';
import { PaymentService } from './payment.service';

/** The seam: four routes, their bodies passed through untouched. */
describe('PaymentService', () => {

  let service: PaymentService;
  let http: HttpTestingController;

  const payment = (overrides: Partial<Payment> = {}): Payment => ({
    id: 'p1',
    organization_id: 'org1',
    enrollment_id: 'e1',
    amount: '1500.00',
    currency: 'PHP',
    paid_on: '2026-11-03',
    method: 'cash',
    reference: null,
    note: null,
    recorded_by: 'u1',
    recorded_by_name: 'Liza Gomez',
    created_at: '2026-11-03T02:00:00Z',
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
    ...overrides,
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [PaymentService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(PaymentService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists a page of one student’s payments and keeps meta', () => {
    let result: { items: Payment[]; meta: PageMeta } | undefined;
    service.list('s1', { page: 2, limit: 10 }).subscribe((value) => (result = value));

    const request = http.expectOne((r) => r.url === '/students/s1/payments');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('limit')).toBe('10');
    request.flush({ data: [payment()], meta: { page: 2, limit: 10, total: 11 } });

    expect(result?.items.map((p) => p.id)).toEqual(['p1']);
    expect(result?.meta.total).toBe(11);
  });

  it('records with the body exactly as given and unwraps the payment', () => {
    const body = {
      enrollment_id: 'e1',
      amount: '1500.00',
      paid_on: '2026-11-03',
      method: 'cash' as const,
    };
    let recorded: Payment | undefined;
    service.record('s1', body).subscribe((value) => (recorded = value));

    const request = http.expectOne('/students/s1/payments');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(body);
    request.flush({ data: payment() }, { status: 201, statusText: 'Created' });

    expect(recorded?.id).toBe('p1');
  });

  it('voids with a POST carrying the reason, not a DELETE', () => {
    let voided: Payment | undefined;
    service.void('s1', 'p1', { reason: 'Entered twice' }).subscribe((value) => (voided = value));

    const request = http.expectOne('/students/s1/payments/p1/void');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ reason: 'Entered twice' });
    request.flush({ data: payment({ voided_at: '2026-11-04T01:00:00Z', void_reason: 'Entered twice' }) });

    expect(voided?.void_reason).toBe('Entered twice');
  });

  describe('summary', () => {
    const summary: PaymentSummary = {
      currency: 'PHP',
      from: '2025-12',
      to: '2026-11',
      branches: [],
      months: [],
      total: '0.00',
    };

    it('asks for a range and unwraps the summary', () => {
      let result: PaymentSummary | undefined;
      service.summary({ from: '2025-12', to: '2026-11' }).subscribe((value) => (result = value));

      const request = http.expectOne((r) => r.url === '/payments/summary');
      expect(request.request.method).toBe('GET');
      expect(request.request.params.keys().sort()).toEqual(['from', 'to']);
      expect(request.request.params.get('from')).toBe('2025-12');
      expect(request.request.params.get('to')).toBe('2026-11');
      request.flush({ data: summary });

      expect(result).toEqual(summary);
    });

    it('sends branch_id only when a branch is chosen', () => {
      service.summary({ from: '2025-12', to: '2026-11', branch_id: 'b1' }).subscribe();

      const request = http.expectOne((r) => r.url === '/payments/summary');
      expect(request.request.params.get('branch_id')).toBe('b1');
      request.flush({ data: summary });
    });
  });
});
