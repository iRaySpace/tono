import { Component, computed, input } from '@angular/core';
import {
  ApexAxisChartSeries,
  ApexChart,
  ApexDataLabels,
  ApexGrid,
  ApexLegend,
  ApexPlotOptions,
  ApexTooltip,
  ApexXAxis,
  ApexYAxis,
  NgApexchartsModule,
} from 'ng-apexcharts';
import { Month, formatMonth, monthAbbr } from '../../../month-range';
import { compactMoney, formatMoney, isZeroAmount } from '../../../payment-format';
import { PaymentSummary } from '../../../payment.types';

export interface CollectedChartOptions {
  series: ApexAxisChartSeries;
  chart: ApexChart;
  colors: string[];
  plotOptions: ApexPlotOptions;
  dataLabels: ApexDataLabels;
  xaxis: ApexXAxis;
  yaxis: ApexYAxis;
  grid: ApexGrid;
  legend: ApexLegend;
  tooltip: ApexTooltip;
}

/**
 * The chart's options, as a function so its spec needs no SVG.
 *
 * The one place a number meets money in this module is `series`: bar heights
 * need numbers, and nothing a person reads comes from them. The tooltip formats
 * the server's own string for that month, so `"1500.10"` cannot read
 * `1,500.1`, and an empty month is labelled ₱0 rather than left as a gap.
 *
 * The rest follows `monthly-sales-chart`. Dark mode needs nothing here: the
 * `.apexcharts-*` rules in `styles.css` restyle axis text and the tooltip.
 */
export function collectedChartOptions(
  summary: PaymentSummary,
  current: Month,
  locale: string,
  currentFill: string | null = null,
): CollectedChartOptions {
  const { months, currency } = summary;
  const nothing = isZeroAmount(summary.total);

  return {
    series: [{ name: 'Collected', data: months.map((month) => Number(month.total)) }],
    chart: {
      type: 'bar',
      height: 300,
      fontFamily: 'Outfit, sans-serif',
      toolbar: { show: false },
    },
    // `distributed` is what lets a single series colour one bar differently.
    colors: currentFill
      ? months.map((month) => (month.month === current ? currentFill : '#465fff'))
      : ['#465fff'],
    plotOptions: {
      bar: {
        horizontal: false,
        distributed: currentFill !== null,
        columnWidth: '39%',
        borderRadius: 5,
        borderRadiusApplication: 'end',
        dataLabels: { position: 'top' },
      },
    },
    // Only an empty month carries a label: a zero should read as a zero.
    dataLabels: {
      enabled: true,
      formatter: (_value, options) =>
        isZeroAmount(months[options.dataPointIndex].total) ? compactMoney(0, currency, locale) : '',
      offsetY: -20,
      style: { fontSize: '12px', fontWeight: 400, colors: ['#667085'] },
    },
    xaxis: {
      categories: months.map((month, index) => axisLabel(month.month, index, current)),
      axisBorder: { show: false },
      axisTicks: { show: false },
      tooltip: { enabled: false },
    },
    yaxis: {
      min: 0,
      // With every month at zero there is no scale worth drawing; the bars say ₱0.
      labels: { show: !nothing, formatter: (value) => compactMoney(value, currency, locale) },
    },
    grid: { yaxis: { lines: { show: true } } },
    legend: { show: false },
    tooltip: {
      x: { formatter: (_value, options) => monthTitle(months[options.dataPointIndex].month, current) },
      y: {
        formatter: (_value, options) =>
          formatMoney(months[options.dataPointIndex].total, currency, locale),
      },
    },
  };
}

/** `Nov` over the year on the first bar and each January, and over "to date" on this month. */
function axisLabel(month: Month, index: number, current: Month): string[] {
  const under = month === current ? 'to date' : index === 0 || month.endsWith('-01') ? month.slice(0, 4) : '';
  return [monthAbbr(month), under];
}

function monthTitle(month: Month, current: Month): string {
  return month === current ? `${formatMonth(month)} to date` : formatMonth(month);
}

/**
 * Gross collected per month, drawn. Display only: it takes the summary and
 * does no HTTP, the way `student-table` sits under `students.page`.
 *
 * To assistive technology it is one image with a label; the table under it is
 * the version a screen reader reads.
 */
@Component({
  selector: 'app-collected-chart',
  imports: [NgApexchartsModule],
  template: `
    <div class="max-w-full overflow-x-auto custom-scrollbar">
      <div [class]="fit() ? 'min-w-full' : 'min-w-[650px] xl:min-w-full'" role="img" [attr.aria-label]="label()">
        <apx-chart
          [series]="options().series"
          [chart]="options().chart"
          [colors]="options().colors"
          [plotOptions]="options().plotOptions"
          [dataLabels]="options().dataLabels"
          [xaxis]="options().xaxis"
          [yaxis]="options().yaxis"
          [grid]="options().grid"
          [legend]="options().legend"
          [tooltip]="options().tooltip"
        />
      </div>
    </div>
  `,
})
export class CollectedChartComponent {
  readonly summary = input.required<PaymentSummary>();
  /** This month at the school when the summary was asked for: labelled "to date". */
  readonly current = input.required<Month>();
  readonly locale = input('en-PH');
  readonly label = input('');
  /** Draws this month in its own colour. Unset, every bar is the same. */
  readonly currentFill = input<string | null>(null);
  /** Fits its container with no scrolling, for a short range that does not need the width. */
  readonly fit = input(false);

  readonly options = computed(() =>
    collectedChartOptions(this.summary(), this.current(), this.locale(), this.currentFill()),
  );
}
