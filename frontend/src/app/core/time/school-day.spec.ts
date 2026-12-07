import { clockTimeIn, formatSchoolDay, todayIn } from './school-day';

/**
 * The school's day, not the runner's. Every case pins an instant near a
 * midnight somewhere, because that is the only place these can go wrong.
 */
describe('school-day', () => {

  describe('todayIn', () => {
    it('is already tomorrow in Manila while it is still today in UTC', () => {
      // 00:30 on Nov 3 in Manila, 16:30 on Nov 2 in UTC.
      const instant = new Date('2026-11-02T16:30:00Z');

      expect(todayIn('Asia/Manila', instant)).toBe('2026-11-03');
      expect(todayIn('UTC', instant)).toBe('2026-11-02');
    });

    it('is still yesterday in Los Angeles', () => {
      // 18:00 on Nov 2 in Los Angeles, which has left daylight time by then.
      expect(todayIn('America/Los_Angeles', new Date('2026-11-03T02:00:00Z'))).toBe(
        '2026-11-02',
      );
    });

    it('pads single-digit months and days', () => {
      expect(todayIn('UTC', new Date('2026-01-05T12:00:00Z'))).toBe('2026-01-05');
    });
  });

  describe('clockTimeIn', () => {
    it('reads the instant on the school clock, not the runner clock', () => {
      // ICU puts a narrow no-break space before the day period; compare words.
      const time = clockTimeIn('2026-11-03T07:44:00Z', 'Asia/Manila', 'en-US');

      expect(time.replace(/\s/g, ' ')).toBe('3:44 PM');
    });
  });

  describe('formatSchoolDay', () => {
    it('formats the day the string names', () => {
      expect(formatSchoolDay('2026-11-03', 'en-US')).toBe('Tue, Nov 3, 2026');
    });

    it('does not slide the first of a month back into the last', () => {
      expect(formatSchoolDay('2026-03-01', 'en-US')).toBe('Sun, Mar 1, 2026');
    });
  });
});
