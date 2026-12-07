import {
  MAX_MONTHS,
  RangePreset,
  addMonths,
  currentMonth,
  eachMonth,
  formatMonth,
  monthAbbr,
  monthCount,
  monthOptions,
  presetRange,
} from './month-range';

/**
 * The month rules, which go wrong quietly: at a year boundary, and on the
 * night a month turns over somewhere other than where the browser is.
 */
describe('month-range', () => {

  describe('currentMonth', () => {
    it("is already December in Manila while it is still November in UTC", () => {
      // 00:30 on Dec 1 in Manila, 16:30 on Nov 30 in UTC.
      const instant = new Date('2026-11-30T16:30:00Z');

      expect(currentMonth('Asia/Manila', instant)).toBe('2026-12');
      expect(currentMonth('UTC', instant)).toBe('2026-11');
    });
  });

  describe('addMonths', () => {
    it('crosses a year in both directions', () => {
      expect(addMonths('2026-01', -1)).toBe('2025-12');
      expect(addMonths('2025-12', 1)).toBe('2026-01');
      expect(addMonths('2026-11', -11)).toBe('2025-12');
      expect(addMonths('2026-03', -27)).toBe('2023-12');
    });

    it('leaves the month alone at zero', () => {
      expect(addMonths('2026-03', 0)).toBe('2026-03');
    });
  });

  describe('monthCount and eachMonth', () => {
    it('counts both ends', () => {
      expect(monthCount({ from: '2025-12', to: '2026-11' })).toBe(12);
      expect(monthCount({ from: '2026-11', to: '2026-11' })).toBe(1);
    });

    it('lists every month oldest first, and none when the range runs backwards', () => {
      expect(eachMonth({ from: '2025-11', to: '2026-02' })).toEqual([
        '2025-11',
        '2025-12',
        '2026-01',
        '2026-02',
      ]);
      expect(monthCount({ from: '2026-02', to: '2026-01' })).toBeLessThan(1);
      expect(eachMonth({ from: '2026-02', to: '2026-01' })).toEqual([]);
    });
  });

  describe('presetRange', () => {
    it('ends every preset but last year with the current month', () => {
      expect(presetRange('last12', '2026-11')).toEqual({ from: '2025-12', to: '2026-11' });
      expect(presetRange('last6', '2026-11')).toEqual({ from: '2026-06', to: '2026-11' });
      expect(presetRange('thisYear', '2026-11')).toEqual({ from: '2026-01', to: '2026-11' });
      expect(presetRange('lastYear', '2026-11')).toEqual({ from: '2025-01', to: '2025-12' });
    });

    it('holds in January, when this year is one month long', () => {
      expect(presetRange('last12', '2026-01')).toEqual({ from: '2025-02', to: '2026-01' });
      expect(presetRange('thisYear', '2026-01')).toEqual({ from: '2026-01', to: '2026-01' });
      expect(presetRange('lastYear', '2026-01')).toEqual({ from: '2025-01', to: '2025-12' });
    });

    it('holds in December, when this year and the last 12 months agree', () => {
      expect(presetRange('thisYear', '2026-12')).toEqual({ from: '2026-01', to: '2026-12' });
      expect(presetRange('last12', '2026-12')).toEqual({ from: '2026-01', to: '2026-12' });
    });

    it('never asks for more than the server allows', () => {
      const presets: RangePreset[] = ['last12', 'last6', 'thisYear', 'lastYear'];
      for (const preset of presets) {
        expect(monthCount(presetRange(preset, '2026-12'))).toBeLessThanOrEqual(MAX_MONTHS);
      }
    });
  });

  describe('monthOptions', () => {
    it('offers the 36 months ending with the current one, newest first', () => {
      const options = monthOptions('2026-11');

      expect(options.length).toBe(36);
      expect(options[0]).toBe('2026-11');
      expect(options[1]).toBe('2026-10');
      expect(options.at(-1)).toBe('2023-12');
    });
  });

  describe('labels', () => {
    it('names a month short or long, by splitting the string', () => {
      expect(formatMonth('2025-11')).toBe('Nov 2025');
      expect(formatMonth('2025-11', 'long')).toBe('November 2025');
      expect(formatMonth('2026-01', 'long')).toBe('January 2026');
      expect(monthAbbr('2026-12')).toBe('Dec');
    });

    it('shows anything malformed as it came', () => {
      expect(formatMonth('2026-13')).toBe('2026-13');
      expect(formatMonth('soon')).toBe('soon');
    });
  });
});
