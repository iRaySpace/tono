import { PaymentSummary } from '../../../payment.types';
import { collectedChartOptions } from './collected-chart.component';

/**
 * The chart's options, not its SVG: what each bar is fed, how it is labelled,
 * and that every amount a person reads is the server's string.
 */
describe('collectedChartOptions', () => {

  const summary = (totals: Record<string, string>): PaymentSummary => ({
    currency: 'PHP',
    from: Object.keys(totals)[0],
    to: Object.keys(totals).at(-1)!,
    branches: [],
    months: Object.entries(totals).map(([month, total]) => ({ month, total, by_branch: [] })),
    total: Object.values(totals).every((total) => total === '0.00') ? '0.00' : '1.00',
  });

  const at = (dataPointIndex: number) => ({ dataPointIndex }) as never;

  const options = collectedChartOptions(
    summary({ '2025-12': '1500.10', '2026-01': '0.00', '2026-02': '980.00' }),
    '2026-02',
    'en-PH',
  );

  it('gives one bar per month, oldest first, from each month total', () => {
    expect(options.series).toEqual([{ name: 'Collected', data: [1500.1, 0, 980] }]);
  });

  it('puts the year under the first bar and each January, and "to date" under this month', () => {
    expect(options.xaxis.categories).toEqual([
      ['Dec', '2025'],
      ['Jan', '2026'],
      ['Feb', 'to date'],
    ]);
  });

  it("reads the tooltip from the server's string, not from the bar's number", () => {
    const y = options.tooltip.y as { formatter: (value: number, opts: never) => string };
    const x = options.tooltip.x as { formatter: (value: number, opts: never) => string };

    expect(y.formatter(1500.1, at(0))).toBe('₱1,500.10');
    expect(x.formatter(0, at(0))).toBe('Dec 2025');
    expect(x.formatter(0, at(2))).toBe('Feb 2026 to date');
  });

  it('labels an empty month ₱0, and no other', () => {
    const label = options.dataLabels.formatter!;

    expect(label(0, at(1))).toBe('₱0');
    expect(label(1500.1, at(0))).toBe('');
  });

  it('writes axis ticks as compact money', () => {
    const yaxis = options.yaxis as { labels: { show: boolean; formatter: (value: number) => string } };

    expect(yaxis.labels.show).toBe(true);
    expect(yaxis.labels.formatter(150000)).toBe('₱150K');
  });

  it('paints every bar alike unless given a colour for this month', () => {
    expect(options.colors).toEqual(['#465fff']);
    expect(options.plotOptions.bar!.distributed).toBe(false);

    const tinted = collectedChartOptions(
      summary({ '2026-01': '10.00', '2026-02': '20.00' }),
      '2026-02',
      'en-PH',
      '#9cb9ff',
    );

    expect(tinted.colors).toEqual(['#465fff', '#9cb9ff']);
    expect(tinted.plotOptions.bar!.distributed).toBe(true);
  });

  it('drops the scale when every month is zero', () => {
    const empty = collectedChartOptions(summary({ '2026-01': '0.00', '2026-02': '0.00' }), '2026-02', 'en-PH');

    expect((empty.yaxis as { labels: { show: boolean } }).labels.show).toBe(false);
  });
});
