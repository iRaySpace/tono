import { describe, expect, it } from 'vitest';
import { isoDate } from '../../src/common/schema.js';
import { todayIn } from '../../src/common/school-day.js';

describe('todayIn', () => {
  it('is the school’s day, not the server’s', () => {
    const justAfterMidnightInManila = new Date('2026-11-07T16:30:00Z');

    expect(todayIn('Asia/Manila', justAfterMidnightInManila)).toBe('2026-11-08');
    expect(todayIn('UTC', justAfterMidnightInManila)).toBe('2026-11-07');
  });
});

describe('isoDate', () => {
  it('accepts a day that exists', () => {
    expect(isoDate.safeParse('2026-02-28').success).toBe(true);
    expect(isoDate.safeParse('2028-02-29').success).toBe(true);
  });

  it('refuses a day that does not, which Date.parse would roll into the next month', () => {
    expect(isoDate.safeParse('2026-02-30').success).toBe(false);
    expect(isoDate.safeParse('2026-04-31').success).toBe(false);
    expect(isoDate.safeParse('2027-02-29').success).toBe(false);
  });

  it('refuses anything that is not the format', () => {
    expect(isoDate.safeParse('2026-2-3').success).toBe(false);
    expect(isoDate.safeParse('not-a-date').success).toBe(false);
  });
});
