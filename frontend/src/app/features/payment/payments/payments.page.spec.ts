import { Component, WritableSignal, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { Observable, Subject, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { NOW } from '../../../core/time/school-day';
import { eachMonth } from '../month-range';
import { PaymentSummary, SummaryBranch, SummaryQuery } from '../payment.types';
import { PaymentService } from '../services/payment.service';
import { CollectedChartComponent } from './components/collected-chart/collected-chart.component';
import { PaymentsPage } from './payments.page';

/** Stands in for the chart: ApexCharts draws nothing these specs need. */
@Component({ selector: 'app-collected-chart', template: '' })
class StubChart {
  readonly summary = input<PaymentSummary>();
  readonly current = input('');
  readonly locale = input('');
  readonly label = input('');
}

/**
 * `/payments`: what it asks for, what it says about the answer, and that a
 * slow answer never lands over a later choice. The table renders for real;
 * the chart is stubbed.
 */
describe('PaymentsPage', () => {

  /** 00:30 on Dec 1 in Manila, still Nov 30 in UTC: this month at the school is December. */
  const INSTANT = new Date('2026-11-30T16:30:00Z');

  const MAIN: SummaryBranch = { branch_id: 'b1', branch_name: 'Main Campus', total: '1000.00' };
  const MAKATI: SummaryBranch = { branch_id: 'b2', branch_name: 'Makati', total: '500.00' };

  /** What the server would answer: the branch asked for, or every branch. */
  const summaryFor = (query: SummaryQuery, overrides: Partial<PaymentSummary> = {}): PaymentSummary => {
    const branches = query.branch_id ? [MAKATI] : [MAIN, MAKATI];
    return {
      currency: 'PHP',
      from: query.from,
      to: query.to,
      branches,
      months: eachMonth(query).map((month) => ({
        month,
        total: '0.00',
        by_branch: branches.map((branch) => ({ branch_id: branch.branch_id, amount: '0.00' })),
      })),
      total: '1500.00',
      ...overrides,
    };
  };

  let payments: jasmine.SpyObj<PaymentService>;
  let answer: (query: SummaryQuery) => Observable<PaymentSummary>;
  let isAdmin: WritableSignal<boolean>;
  let fixture: ComponentFixture<PaymentsPage>;
  let page: PaymentsPage;

  function build() {
    TestBed.configureTestingModule({
      imports: [PaymentsPage],
      providers: [
        provideRouter([]),
        { provide: PaymentService, useValue: payments },
        {
          provide: SessionStore,
          useValue: {
            isAdmin,
            organization: signal({ timezone: 'Asia/Manila', currency: 'PHP', locale: 'en-PH' }),
          },
        },
        { provide: NOW, useValue: () => INSTANT },
      ],
    });
    TestBed.overrideComponent(PaymentsPage, {
      remove: { imports: [CollectedChartComponent] },
      add: { imports: [StubChart] },
    });

    fixture = TestBed.createComponent(PaymentsPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');

  const lastQuery = () => payments.summary.calls.mostRecent().args[0];

  const select = (id: string) =>
    fixture.nativeElement.querySelector(`#${id}`) as HTMLSelectElement | null;

  const optionLabels = (id: string) =>
    Array.from(select(id)!.options).map((option) => option.textContent?.trim());

  function choose(id: string, value: string) {
    const element = select(id)!;
    element.value = value;
    element.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function button(label: string): HTMLButtonElement {
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    return buttons.find((candidate) => candidate.textContent?.trim() === label)!;
  }

  beforeEach(() => {
    isAdmin = signal(true);
    answer = (query) => of(summaryFor(query));
    payments = jasmine.createSpyObj<PaymentService>('PaymentService', ['summary']);
    payments.summary.and.callFake((query: SummaryQuery) => answer(query));
  });

  it('asks once, for the last 12 months ending this month at the school', () => {
    build();

    // December in Manila, though the browser's UTC clock still says November.
    expect(payments.summary).toHaveBeenCalledOnceWith({ from: '2026-01', to: '2026-12' });
  });

  it('sends the range each preset names', () => {
    build();

    choose('summary-range', 'last6');
    expect(lastQuery()).toEqual({ from: '2026-07', to: '2026-12' });
    choose('summary-range', 'thisYear');
    expect(lastQuery()).toEqual({ from: '2026-01', to: '2026-12' });
    choose('summary-range', 'lastYear');
    expect(lastQuery()).toEqual({ from: '2025-01', to: '2025-12' });
  });

  it('keeps the range on screen when switching to custom, and asks once a month changes', () => {
    build();

    choose('summary-range', 'custom');
    expect(payments.summary).toHaveBeenCalledTimes(1);
    expect(select('summary-from')!.value).toBe('2026-01');
    expect(select('summary-to')!.value).toBe('2026-12');
    expect(select('summary-from')!.options.length).toBe(36);
    expect(optionLabels('summary-from')[0]).toBe('Dec 2026');

    choose('summary-from', '2026-03');
    expect(lastQuery()).toEqual({ from: '2026-03', to: '2026-12' });
  });

  it('sends nothing for a backwards range, and says so over the last numbers that worked', () => {
    build();
    choose('summary-range', 'custom');
    choose('summary-to', '2026-02');

    choose('summary-from', '2026-05');

    expect(payments.summary).toHaveBeenCalledTimes(2);
    expect(text()).toContain('The From month must be on or before the To month.');
    expect(select('summary-from')!.getAttribute('aria-invalid')).toBe('true');
    expect(page.shown()?.query).toEqual({ from: '2026-01', to: '2026-02' });
  });

  it('sends a chosen branch, and keeps offering every branch from the all-branches answer', () => {
    build();

    choose('summary-branch', 'b2');

    expect(lastQuery()).toEqual({ from: '2026-01', to: '2026-12', branch_id: 'b2' });
    expect(optionLabels('summary-branch')).toEqual(['All branches', 'Main Campus', 'Makati']);
    expect(text()).toContain('· Makati ·');
  });

  it('describes what is on screen: the range ending today at the school, the branch, the currency', () => {
    build();

    expect(text()).toContain('Jan 2026 to Dec 1, 2026 · All branches · in PHP, the school’s currency');
  });

  it('says in a sentence when nothing was collected', () => {
    answer = (query) => of(summaryFor(query, { total: '0.00' }));
    build();

    expect(text()).toContain('Nothing was collected in this range. Every month shows ₱0.');

    choose('summary-branch', 'b2');
    expect(text()).toContain('Nothing was collected at Makati in this range. Every month shows ₱0.');
  });

  it('hands the chart and the table what is on screen', () => {
    build();
    const chart = fixture.debugElement.query(By.directive(StubChart)).componentInstance as StubChart;

    expect(chart.summary()?.from).toBe('2026-01');
    expect(chart.current()).toBe('2026-12');
    expect(chart.label()).toBe('Gross collected per month, Jan 2026 to Dec 1, 2026, All branches');
    expect(fixture.nativeElement.querySelector('tfoot').textContent).toContain('₱1,500.00');
  });

  it('shows a failure with a Try again that asks again', () => {
    answer = () => throwError(() => new ApiError('The server had a problem.', 'INTERNAL_ERROR', 500));
    build();

    expect(text()).toContain('We could not load the summary');
    expect(text()).toContain('The server had a problem.');

    answer = (query) => of(summaryFor(query));
    button('Try again').click();
    fixture.detectChanges();

    expect(payments.summary).toHaveBeenCalledTimes(2);
    expect(text()).toContain('Month by month');
  });

  it('tells staff with no branches what to do, with no Try again and no filters', () => {
    answer = () =>
      throwError(() => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403));
    build();

    expect(text()).toContain('No branches assigned to you yet');
    expect(text()).toContain('Ask an admin at your school');
    expect(button('Try again')).toBeUndefined();
    expect(select('summary-range')).toBeNull();
  });

  it('lets only the latest answer land', () => {
    const first = new Subject<PaymentSummary>();
    const second = new Subject<PaymentSummary>();
    const pending = [first, second];
    answer = () => pending.shift()!;
    build();
    choose('summary-range', 'last6');

    second.next(summaryFor({ from: '2026-07', to: '2026-12' }));
    first.next(summaryFor({ from: '2026-01', to: '2026-12' }));
    fixture.detectChanges();

    expect(page.shown()?.summary.from).toBe('2026-07');
  });

  it('shows a skeleton first, then keeps the numbers, dimmed, while newer ones load', () => {
    const first = new Subject<PaymentSummary>();
    const second = new Subject<PaymentSummary>();
    const pending = [first, second];
    answer = () => pending.shift()!;
    build();

    expect(text()).toContain('Loading payments');

    first.next(summaryFor({ from: '2026-01', to: '2026-12' }));
    fixture.detectChanges();
    choose('summary-range', 'last6');

    const busy = fixture.nativeElement.querySelector('[aria-busy="true"]') as HTMLElement;
    expect(busy.classList).toContain('opacity-50');
    expect(text()).toContain('Month by month');
    expect(text()).not.toContain('Loading payments');
  });

  it('words it for staff: their branches', () => {
    isAdmin = signal(false);
    build();

    expect(text()).toContain('Gross collected each month at your branches');
    expect(optionLabels('summary-branch')[0]).toBe('All your branches');
  });
});
