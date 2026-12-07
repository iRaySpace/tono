import { WritableSignal, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { PriceItem } from '../fee.types';
import { FeeService } from '../services/fee.service';
import { PriceListPage } from './price-list.page';

/** `/price-list`: one read, what each role may do, and archive and restore. */
describe('PriceListPage', () => {

  let fees: jasmine.SpyObj<FeeService>;
  let listResult: () => Observable<{ items: PriceItem[]; meta: PageMeta }>;
  let isAdmin: WritableSignal<boolean>;
  let fixture: ComponentFixture<PriceListPage>;
  let page: PriceListPage;

  const item = (overrides: Partial<PriceItem> = {}): PriceItem => ({
    id: 'i1',
    organization_id: 'org1',
    kind: 'package',
    name: '8-lesson piano package',
    price: '4500.00',
    currency: 'PHP',
    lessons: 8,
    valid_for: 2,
    valid_unit: 'months',
    charge_count: 41,
    archived_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  });

  const fee = item({ id: 'i2', kind: 'fee', name: 'Registration fee', price: '1500.00', lessons: null, valid_for: null, valid_unit: null, charge_count: 0 });

  function build() {
    TestBed.configureTestingModule({
      imports: [PriceListPage],
      providers: [
        { provide: FeeService, useValue: fees },
        { provide: SessionStore, useValue: { isAdmin, organization: signal({ currency: 'PHP', locale: 'en-PH' }) } },
      ],
    });
    fixture = TestBed.createComponent(PriceListPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const buttons = () =>
    Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).map(
      (button) => button.textContent?.trim() ?? '',
    );

  beforeEach(() => {
    isAdmin = signal(true);
    listResult = () => of({ items: [item(), fee], meta: { page: 1, limit: 100, total: 2 } });
    fees = jasmine.createSpyObj<FeeService>('FeeService', ['listItems', 'createItem', 'updateItem', 'archiveItem', 'restoreItem']);
    fees.listItems.and.callFake(() => listResult());
    fees.archiveItem.and.returnValue(of(item({ archived_at: '2026-11-06T00:00:00Z' })));
    fees.restoreItem.and.returnValue(of(item()));
  });

  it('asks once for the whole list, without archived items', () => {
    build();

    expect(fees.listItems).toHaveBeenCalledOnceWith({ page: 1, limit: 100, include_archived: false });
    expect(text()).toContain('2 items offered');
  });

  it('shows each item with its kind, price, lessons, validity and use', () => {
    build();
    const cells = (index: number) =>
      Array.from(fixture.nativeElement.querySelectorAll('tbody tr')[index].querySelectorAll('th, td') as NodeListOf<HTMLElement>)
        .slice(0, 6)
        .map((cell) => cell.textContent!.trim());

    expect(cells(0)).toEqual(['8-lesson piano package', 'Lesson package', '₱4,500.00', '8', '2 months', '41 times']);
    expect(cells(1)).toEqual(['Registration fee', 'Fee', '₱1,500.00', '—', '—', 'Not yet']);
  });

  it('asks again with archived items when they are shown', () => {
    build();
    const box = fixture.nativeElement.querySelector('#show-archived') as HTMLInputElement;

    box.click();
    fixture.detectChanges();

    expect(fees.listItems.calls.mostRecent().args[0]).toEqual({ page: 1, limit: 100, include_archived: true });
  });

  it('gives admins Add, Edit and Archive, and staff a read-only list', () => {
    build();
    expect(buttons()).toContain('Add item');
    expect(buttons().filter((label) => label === 'Edit').length).toBe(2);

    TestBed.resetTestingModule();
    isAdmin = signal(false);
    build();

    expect(buttons()).not.toContain('Add item');
    expect(buttons()).not.toContain('Edit');
    expect(text()).toContain('Only admins change the price list.');
  });

  it('archives after asking, saying what is not affected, then reloads', () => {
    build();

    page.askArchive(item());
    fixture.detectChanges();
    expect(text()).toContain('The 41 charges already made are not affected.');

    page.confirmArchive();
    fixture.detectChanges();

    expect(fees.archiveItem).toHaveBeenCalledWith('i1');
    expect(page.notice()).toContain('Archived 8-lesson piano package');
    expect(fees.listItems).toHaveBeenCalledTimes(2);
  });

  it('restores an archived item without asking', () => {
    listResult = () => of({ items: [item({ archived_at: '2026-11-01T00:00:00Z' })], meta: { page: 1, limit: 100, total: 1 } });
    build();

    expect(text()).toContain('Archived');
    page.restore(page.items()[0]);

    expect(fees.restoreItem).toHaveBeenCalledWith('i1');
    expect(page.notice()).toContain('Restored');
  });

  it('says nothing is listed yet, in words for the role', () => {
    listResult = () => of({ items: [], meta: { page: 1, limit: 100, total: 0 } });
    build();

    expect(text()).toContain('Add the fees and lesson packages your school sells.');
  });

  it('shows staff with no branches what to do instead of the list', () => {
    listResult = () => throwError(() => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403));
    isAdmin = signal(false);
    build();

    expect(text()).toContain('No branches assigned to you yet');
    expect(buttons()).not.toContain('Try again');
  });
});
