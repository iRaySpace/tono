import { WritableSignal, signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { NOW } from '../../../core/time/school-day';
import { BranchService } from '../../branch/services/branch.service';
import { BalanceRow } from '../fee.types';
import { FeeService } from '../services/fee.service';
import { BalancesPage } from './balances.page';

/** The Balances tab: what it asks for, how it words a row, and what each filter sends. */
describe('BalancesPage', () => {

  let fees: jasmine.SpyObj<FeeService>;
  let branches: jasmine.SpyObj<BranchService>;
  let answer: () => Observable<{ items: BalanceRow[]; meta: PageMeta }>;
  let isAdmin: WritableSignal<boolean>;
  let fixture: ComponentFixture<BalancesPage>;
  let page: BalancesPage;

  const row = (overrides: Partial<BalanceRow> = {}): BalanceRow => ({
    student_id: 's1',
    first_name: 'Ana',
    middle_name: 'Santos',
    last_name: 'Reyes',
    branches: [{ branch_id: 'b1', branch_name: 'Main Campus' }, { branch_id: 'b2', branch_name: 'Makati' }],
    currency: 'PHP',
    owes: '1500.00',
    lessons_left: 7,
    next_expiry: '2026-12-31',
    lessons_expired: 0,
    packages: 3,
    last_payment: { paid_on: '2026-11-03', amount: '4500.00' },
    ...overrides,
  });

  const meta = (total: number, pageNumber = 1): PageMeta => ({ page: pageNumber, limit: 10, total });

  function build() {
    TestBed.configureTestingModule({
      imports: [BalancesPage],
      providers: [
        provideRouter([]),
        { provide: FeeService, useValue: fees },
        { provide: BranchService, useValue: branches },
        { provide: SessionStore, useValue: { isAdmin, organization: signal({ timezone: 'Asia/Manila', locale: 'en-PH' }) } },
        { provide: NOW, useValue: () => new Date('2026-11-06T02:00:00Z') },
      ],
    });
    fixture = TestBed.createComponent(BalancesPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const lastQuery = () => fees.balances.calls.mostRecent().args[0];
  const cells = () =>
    Array.from(fixture.nativeElement.querySelectorAll('tbody tr')[0].querySelectorAll('th, td') as NodeListOf<HTMLElement>).map(
      (cell) => cell.textContent!.replace(/\s+/g, ' ').trim(),
    );

  /** Sets a control the way a person would: a search box hears `input`, the rest `change`. */
  function change(selector: string, apply: (element: HTMLInputElement) => void) {
    // A select is driven through the same `value`, so one type serves both.
    const element = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
    apply(element);
    element.dispatchEvent(new Event(element.getAttribute('type') === 'search' ? 'input' : 'change'));
    fixture.detectChanges();
  }

  beforeEach(() => {
    isAdmin = signal(true);
    answer = () => of({ items: [row()], meta: meta(1) });
    fees = jasmine.createSpyObj<FeeService>('FeeService', ['balances']);
    fees.balances.and.callFake(() => answer());
    branches = jasmine.createSpyObj<BranchService>('BranchService', ['list']);
    branches.list.and.returnValue(
      of({ items: [{ id: 'b2', branch_name: 'Makati' } as never], meta: { page: 1, limit: 100, total: 1 } }),
    );
  });

  it('asks once for who owes, most first, and once for the branches', () => {
    build();

    expect(fees.balances).toHaveBeenCalledOnceWith({ page: 1, limit: 10, owing: true, sort: 'owed' });
    expect(branches.list).toHaveBeenCalledOnceWith({ page: 1, limit: 100 });
  });

  it('words each row, and opens the student from it', () => {
    build();

    expect(cells().slice(0, 4)).toEqual([
      'Reyes, Ana Santos',
      'Main Campus, Makati',
      '₱1,500.00',
      '7 left · next expiry Dec 31',
    ]);
    const lastPayment = Array.from(
      fixture.nativeElement.querySelectorAll('tbody tr td:last-child span') as NodeListOf<HTMLElement>,
    ).map((span) => span.textContent!.trim());
    expect(lastPayment).toEqual(['Nov 3, 2026', '₱4,500.00']);
    expect(fixture.nativeElement.querySelector('tbody a').getAttribute('href')).toBe('/students/s1');
  });

  it('says who owes, where, and as of when', () => {
    build();

    expect(text()).toContain('Who still owes');
    expect(text()).toContain('1 student owes money at all branches, as of Nov 6, 2026. Largest balance first.');
  });

  it('searches after a pause, back on page one', fakeAsync(() => {
    build();

    change('#balance-search', (input) => (input.value = 'pena'));
    expect(fees.balances).toHaveBeenCalledTimes(1);
    tick(300);

    expect(lastQuery()).toEqual({ page: 1, limit: 10, owing: true, sort: 'owed', q: 'pena' });
  }));

  it('narrows by branch, by owing, and sorts by name', () => {
    build();

    change('#balance-branch', (select) => (select.value = 'b2'));
    expect(lastQuery().branch_id).toBe('b2');

    change('#balance-owing', (box) => (box.checked = false));
    expect(lastQuery().owing).toBe(false);
    expect(text()).toContain('All students');

    (fixture.nativeElement.querySelector('thead th button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(lastQuery().sort).toBe('name');
    expect(fixture.nativeElement.querySelector('thead th').getAttribute('aria-sort')).toBe('ascending');
  });

  it('says why the list is empty', fakeAsync(() => {
    answer = () => of({ items: [], meta: meta(0) });
    build();
    expect(text()).toContain('Everyone at all branches is paid up.');
    expect(text()).toContain('Nobody owes anything at all branches.');

    change('#balance-search', (input) => (input.value = 'pena'));
    tick(300);
    fixture.detectChanges();
    expect(text()).toContain('No student at all branches matches “pena”.');
  }));

  it('pages through more than ten', () => {
    answer = () => of({ items: [row()], meta: meta(25) });
    build();

    page.goToPage(2);

    expect(lastQuery().page).toBe(2);
  });

  it('marks Balances as the page it is, and links Collected', () => {
    build();
    const links = Array.from(fixture.nativeElement.querySelectorAll('nav[aria-label="Payments views"] a') as NodeListOf<HTMLAnchorElement>);

    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/payments', '/payments/collected']);
    expect(links[0].getAttribute('aria-current')).toBe('page');
    expect(links[1].getAttribute('aria-current')).toBeNull();
  });

  it('words it for staff, and shows staff with no branches what to do', () => {
    isAdmin = signal(false);
    build();
    expect(text()).toContain('Who still owes at your branches');
    expect(text()).toContain('All your branches');

    TestBed.resetTestingModule();
    answer = () => throwError(() => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403));
    build();
    expect(text()).toContain('No branches assigned to you yet');
  });
});
