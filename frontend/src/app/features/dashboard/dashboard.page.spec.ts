import { Component, WritableSignal, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { SessionStore } from '../../core/auth/session.store';
import { ApiError } from '../../core/http/api.types';
import { CollectedChartComponent } from '../payment/payments/components/collected-chart/collected-chart.component';
import { PaymentSummary } from '../payment/payment.types';
import { DashboardPage } from './dashboard.page';
import { DashboardBalances, DashboardOverview } from './dashboard.types';
import { fixtureOverview } from './dev/dashboard.fixture';
import { DashboardDataService } from './services/dashboard-data.service';

/** ApexCharts draws nothing these specs need; its options have their own spec. */
@Component({ selector: 'app-collected-chart', template: '' })
class ChartStub {
  readonly summary = input.required<PaymentSummary>();
  readonly current = input.required<string>();
  readonly locale = input('en-PH');
  readonly label = input('');
  readonly currentFill = input<string | null>(null);
  readonly fit = input(false);
}

/**
 * Against the real service and fixture, except where a failure or an empty
 * school is the point. No `HttpClient` is provided, so a request would throw.
 */
describe('DashboardPage', () => {
  let isAdmin: WritableSignal<boolean>;
  let branchIds: WritableSignal<string[]>;
  let fixture: ComponentFixture<DashboardPage>;

  function build(stub?: Partial<DashboardDataService>) {
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        provideRouter([]),
        stub ? { provide: DashboardDataService, useValue: stub } : DashboardDataService,
        {
          provide: SessionStore,
          useValue: {
            isAdmin,
            me: () => ({ profile: { branch_ids: branchIds() } }),
            organization: signal({ timezone: 'Asia/Manila', locale: 'en-PH' }),
          },
        },
      ],
    });
    TestBed.overrideComponent(DashboardPage, {
      remove: { imports: [CollectedChartComponent] },
      add: { imports: [ChartStub] },
    });
    fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const tileLinks = () =>
    Array.from(fixture.nativeElement.querySelectorAll('app-stat-tile a') as NodeListOf<HTMLAnchorElement>).map((a) =>
      a.getAttribute('href'),
    );
  /** A tile's label, value and sub, spaced: the template has no whitespace between them. */
  const tile = (label: string) =>
    Array.from(fixture.nativeElement.querySelectorAll('app-stat-tile a') as NodeListOf<HTMLElement>)
      .map((a) => Array.from(a.children).slice(1).map((span) => span.textContent!.trim()).join(' '))
      .find((line) => line.startsWith(label));
  const chart = () => fixture.debugElement.query((el) => el.componentInstance instanceof ChartStub).componentInstance as ChartStub;

  function pickBranch(id: string) {
    const select = fixture.nativeElement.querySelector('#dashboard-branch') as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  beforeEach(() => {
    isAdmin = signal(true);
    branchIds = signal([]);
  });

  it('shows the whole school to an admin', () => {
    build();
    expect(text()).toContain('Tue, Nov 10, 2026 · all branches');
    expect(tile('Checked in')).toBe('Checked in today 28 4 absent · 2 excused');
    expect(tile('Collected')).toBe('Collected this month ₱128,150.00 October 2026: ₱203,750.00');
    expect(tile('Students')).toBe('Students who owe 13 As of today');
    expect(tile('Active')).toBe('Active students 165 At 3 branches');
  });

  it('links each tile to the screen behind it', () => {
    build();
    expect(tileLinks()).toEqual(['/attendance', '/payments/collected', '/payments', '/students']);
  });

  it('marks the page as sample data', () => {
    build();
    expect(text()).toContain('Sample data');
  });

  it('adds no attendance rate, since nothing knows who was expected', () => {
    build();
    expect(text()).not.toMatch(/\d+%|\bof \d+\b|expected/i);
  });

  it('shows no total owed across students', () => {
    build();
    expect(text()).toContain('Who owes the most');
    expect(text()).not.toMatch(/total owed/i);
  });

  it('words the lists the way Balances does', () => {
    build();
    expect(text()).toContain('Reyes, Ana');
    expect(text()).toContain('₱9,500.00');
    expect(text()).toContain('Oct 12, 2026 · ₱4,500.00');
    expect(text()).toContain('None yet');
    expect(text()).toContain('None left');
    expect(text()).toContain('Expired · 2 unused');
    expect(text()).toContain('1 left · next expiry Nov 14');
  });

  it('reads check-in times at the school', () => {
    build();
    expect(text()).toContain('Main Campus · 10:42');
  });

  it('narrows every block when a branch is picked, and hides By branch', () => {
    build();
    expect(text()).toContain('By branch');
    pickBranch('makati');

    expect(text()).toContain('· Makati');
    expect(tile('Checked in')).toBe('Checked in today 9 1 absent · 0 excused');
    expect(text()).toContain('₱41,250.00');
    expect(tile('Students')).toBe('Students who owe 4 As of today');
    expect(tile('Active')).toBe('Active students 52 At Makati');
    expect(text()).toContain('Dela Cruz, Miguel');
    expect(text()).not.toContain('Reyes, Ana');
    expect(text()).not.toContain('By branch');
    expect(chart().summary().total).toBe('344000.00');
  });

  it('goes back to the school on All branches', () => {
    build();
    pickBranch('makati');
    pickBranch('');
    expect(tile('Active')).toBe('Active students 165 At 3 branches');
    expect(text()).toContain('By branch');
  });

  it('gives the chart this month, the lighter fill, and a label with every amount', () => {
    build();
    expect(chart().current()).toBe('2026-11');
    expect(chart().currentFill()).toBe('#9cb9ff');
    expect(chart().label()).toContain('June 2026: ₱170,500.00');
    expect(chart().label()).toContain('November 2026: ₱128,150.00');
  });

  it('narrows staff to their branches and changes the words', () => {
    isAdmin.set(false);
    branchIds.set(['main', 'makati']);
    build();

    expect(text()).toContain('All your branches');
    expect(text()).toContain('· your branches');
    expect(tile('Active')).toBe('Active students 135 At 2 branches');
    expect(text()).not.toContain('Quezon City');
  });

  it('tells staff with no branches so, without a Try again', () => {
    isAdmin.set(false);
    branchIds.set([]);
    build();

    expect(text()).toContain('No branches assigned to you yet');
    expect(text()).not.toContain('Try again');
    expect(fixture.nativeElement.querySelector('#dashboard-branch')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-stat-tile')).toBeNull();
  });

  describe('with a stubbed service', () => {
    const overview = fixtureOverview({ isAdmin: true, branchId: null });
    const balances: DashboardBalances = {
      students_owing: 13,
      top_owing: [],
      owing_by_branch: [{ branch_id: 'main', students_owing: 7 }],
    };
    const failure = () => throwError(() => new ApiError('Server error.', 'INTERNAL', 500));

    it('keeps everything else when the balances fail, then recovers on Try again', () => {
      let answer: Observable<DashboardBalances> = failure();
      build({ overview: () => of(overview), balances: () => answer });

      expect(text()).toContain('We could not load the balances.');
      expect(tile('Students')).toBe('Students who owe — Could not load');
      expect(text()).toContain('Today at the desk');
      expect(tile('Active')).toBe('Active students 165 At 3 branches');

      answer = of(balances);
      (fixture.nativeElement.querySelector('app-top-owing button') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(text()).not.toContain('We could not load the balances.');
      expect(tile('Students')).toBe('Students who owe 13 As of today');
    });

    it('offers Try again when the overview fails', () => {
      let answer: Observable<DashboardOverview> = failure();
      build({ overview: () => answer, balances: () => of(balances) });
      expect(text()).toContain('We could not load the dashboard.');

      answer = of(overview);
      (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(text()).not.toContain('We could not load the dashboard.');
      expect(text()).toContain('Today at the desk');
    });

    it('shows zeros and the setup list to a new school', () => {
      const empty: DashboardOverview = {
        ...overview,
        branches: [],
        by_branch: [],
        present: 0,
        active_students: 0,
        collected_this_month: '0.00',
      };
      build({
        overview: () => of(empty),
        balances: () => of({ students_owing: 0, top_owing: [], owing_by_branch: [] }),
      });

      expect(text()).toContain('Set up your school');
      expect(tile('Checked in')).toBe('Checked in today 0 Nobody marked yet');
      expect(text()).toContain('₱0.00');
      expect(text()).toContain('Invite your staff');
      expect(text()).not.toContain('Today at the desk');
      expect(fixture.nativeElement.querySelector('#dashboard-branch')).toBeNull();
    });

    it('shows a skeleton until the overview answers', () => {
      build({ overview: () => new Observable<DashboardOverview>(), balances: () => of(balances) });
      expect(fixture.nativeElement.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(text()).toContain('Loading the dashboard');
    });
  });
});
