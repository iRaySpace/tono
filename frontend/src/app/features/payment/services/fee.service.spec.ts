import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { FeeService } from './fee.service';

/** The seam: ten routes, their bodies passed through untouched. */
describe('FeeService', () => {

  let service: FeeService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [FeeService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(FeeService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists the price list, archived items only when asked', () => {
    service.listItems({ page: 1, limit: 100 }).subscribe();
    const plain = http.expectOne((r) => r.url === '/price-items');
    expect(plain.request.params.keys().sort()).toEqual(['limit', 'page']);
    plain.flush({ data: [], meta: { page: 1, limit: 100, total: 0 } });

    service.listItems({ page: 1, limit: 100, include_archived: true }).subscribe();
    const all = http.expectOne((r) => r.url === '/price-items');
    expect(all.request.params.get('include_archived')).toBe('true');
    all.flush({ data: [], meta: { page: 1, limit: 100, total: 0 } });
  });

  it('adds, changes, archives and restores an item', () => {
    const body = { kind: 'fee' as const, name: 'Registration fee', price: '1500.00' };

    service.createItem(body).subscribe();
    const created = http.expectOne('/price-items');
    expect(created.request.method).toBe('POST');
    expect(created.request.body).toEqual(body);
    created.flush({ data: {} });

    service.updateItem('i1', body).subscribe();
    const updated = http.expectOne('/price-items/i1');
    expect(updated.request.method).toBe('PATCH');
    expect(updated.request.body).toEqual(body);
    updated.flush({ data: {} });

    service.archiveItem('i1').subscribe();
    expect(http.expectOne('/price-items/i1/archive').request.method).toBe('POST');

    service.restoreItem('i1').subscribe();
    expect(http.expectOne('/price-items/i1/restore').request.method).toBe('POST');
  });

  it("lists, charges and voids a student's charges", () => {
    service.listCharges('s1', { page: 2, limit: 10 }).subscribe();
    const list = http.expectOne((r) => r.url === '/students/s1/charges');
    expect(list.request.params.get('page')).toBe('2');
    expect(list.request.params.get('limit')).toBe('10');
    list.flush({ data: [], meta: { page: 2, limit: 10, total: 0 } });

    const body = {
      enrollment_id: 'e1',
      price_item_id: 'i1',
      amount: '4500.00',
      charged_on: '2026-11-04',
      lessons: 8,
      expires_on: null,
    };
    service.charge('s1', body).subscribe();
    const charged = http.expectOne('/students/s1/charges');
    expect(charged.request.method).toBe('POST');
    expect(charged.request.body).toEqual(body);
    charged.flush({ data: {} }, { status: 201, statusText: 'Created' });

    service.voidCharge('s1', 'c1', { reason: 'Charged twice' }).subscribe();
    const voided = http.expectOne('/students/s1/charges/c1/void');
    expect(voided.request.body).toEqual({ reason: 'Charged twice' });
    voided.flush({ data: {} });
  });

  it('lists balances, sending each filter only when it narrows', () => {
    service.balances({ page: 1, limit: 10, q: '  ', owing: false }).subscribe();
    const plain = http.expectOne((r) => r.url === '/balances');
    expect(plain.request.params.keys().sort()).toEqual(['limit', 'page']);
    plain.flush({ data: [], meta: { page: 1, limit: 10, total: 0 } });

    service.balances({ page: 2, limit: 10, q: ' pena ', branch_id: 'b1', owing: true, sort: 'name' }).subscribe();
    const narrowed = http.expectOne((r) => r.url === '/balances');
    expect(narrowed.request.params.get('q')).toBe('pena');
    expect(narrowed.request.params.get('branch_id')).toBe('b1');
    expect(narrowed.request.params.get('owing')).toBe('true');
    expect(narrowed.request.params.get('sort')).toBe('name');
    narrowed.flush({ data: [], meta: { page: 2, limit: 10, total: 0 } });
  });

  it("unwraps a student's balance", () => {
    let owes: string | undefined;
    service.balance('s1').subscribe((balance) => (owes = balance.owes));

    http.expectOne('/students/s1/balance').flush({ data: { currency: 'PHP', owes: '1500.00', enrollments: [] } });

    expect(owes).toBe('1500.00');
  });
});
