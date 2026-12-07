import { Charge } from './fee.types';
import {
  balanceHeadline,
  balanceLessonsLabel,
  dayMonth,
  defaultExpiry,
  lessonsLabel,
  lessonsLeftLabel,
  owesLabel,
  sameAmount,
  validForLabel,
} from './fee-format';

/** The wording of a balance and a package: where a right number can still mislead. */
describe('fee-format', () => {

  const pkg = (overrides: Partial<Charge> = {}): Charge => ({
    id: 'c1',
    organization_id: 'org1',
    enrollment_id: 'e1',
    price_item_id: 'i1',
    kind: 'package',
    name: '8-lesson piano package',
    amount: '4500.00',
    currency: 'PHP',
    charged_on: '2026-11-03',
    lessons: 8,
    expires_on: '2026-12-31',
    note: null,
    charged_by: 'u1',
    charged_by_name: 'Liza Gomez',
    created_at: '2026-11-03T02:00:00Z',
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
    lessons_used: 1,
    lessons_left: 7,
    expired: false,
    ...overrides,
  });

  describe('lessonsLabel', () => {
    it('says what a live package has left, and when it runs out', () => {
      expect(lessonsLabel(pkg())).toBe('7 of 8 left · expires Dec 31');
      expect(lessonsLabel(pkg({ expires_on: null }))).toBe('7 of 8 left');
    });

    it('says when a package is used up, or expired with lessons unused', () => {
      expect(lessonsLabel(pkg({ lessons_used: 8, lessons_left: 0 }))).toBe('All 8 used');
      expect(lessonsLabel(pkg({ expires_on: '2026-10-05', lessons_left: 2, expired: true }))).toBe(
        'Expired Oct 5 · 2 unused',
      );
    });

    it('gives a fee and a voided package no lesson count', () => {
      expect(lessonsLabel(pkg({ kind: 'fee', lessons: null, lessons_left: null }))).toBe('—');
      expect(lessonsLabel(pkg({ voided_at: '2026-11-04T01:00:00Z' }))).toBe('—');
    });
  });

  describe('owesLabel and balanceHeadline', () => {
    it('reads a debt, a credit and nothing owed off the string', () => {
      expect(owesLabel('1500.00', 'PHP', 'en-PH')).toBe('₱1,500.00');
      expect(owesLabel('-500.00', 'PHP', 'en-PH')).toBe('₱500.00 credit');
      expect(owesLabel('0.00', 'PHP', 'en-PH')).toBe('Paid up');
      expect(owesLabel('-0.00', 'PHP', 'en-PH')).toBe('Paid up');
    });

    it('leads the Balance with owed, in credit, or paid up', () => {
      expect(balanceHeadline('1500.00', 'PHP', 'en-PH')).toEqual({ label: 'Owes', value: '₱1,500.00', tone: 'owes' });
      expect(balanceHeadline('-500.00', 'PHP', 'en-PH')).toEqual({ label: 'In credit', value: '₱500.00', tone: 'credit' });
      expect(balanceHeadline('0.00', 'PHP', 'en-PH')).toEqual({ label: 'Balance', value: 'Paid up', tone: 'clear' });
    });
  });

  describe('lessonsLeftLabel', () => {
    it('counts what is left and names the next expiry', () => {
      expect(lessonsLeftLabel(7, '2026-12-31')).toBe('7 left · next expiry Dec 31');
      expect(lessonsLeftLabel(3, null)).toBe('3 left');
      expect(lessonsLeftLabel(0, null)).toBe('None');
    });
  });

  describe('validForLabel', () => {
    it('words a validity, its absence, and a fee', () => {
      expect(validForLabel({ kind: 'package', valid_for: 2, valid_unit: 'months' })).toBe('2 months');
      expect(validForLabel({ kind: 'package', valid_for: 1, valid_unit: 'weeks' })).toBe('1 week');
      expect(validForLabel({ kind: 'package', valid_for: null, valid_unit: null })).toBe('No expiry');
      expect(validForLabel({ kind: 'fee', valid_for: null, valid_unit: null })).toBe('—');
    });
  });

  describe('defaultExpiry', () => {
    it('adds months, landing on the last day when the day does not exist', () => {
      expect(defaultExpiry('2026-11-04', 2, 'months')).toBe('2027-01-04');
      expect(defaultExpiry('2026-01-31', 1, 'months')).toBe('2026-02-28');
      expect(defaultExpiry('2028-01-31', 1, 'months')).toBe('2028-02-29');
    });

    it('adds weeks across a month', () => {
      expect(defaultExpiry('2026-11-25', 2, 'weeks')).toBe('2026-12-09');
    });

    it('gives no expiry without a validity', () => {
      expect(defaultExpiry('2026-11-04', null, null)).toBeNull();
    });
  });

  it('names a day and month by splitting the string', () => {
    expect(dayMonth('2026-03-01')).toBe('Mar 1');
  });

  it("words a student's lessons for the Balances list", () => {
    const row = { lessons_left: 0, next_expiry: null, lessons_expired: 0, packages: 0 };

    expect(balanceLessonsLabel({ ...row, lessons_left: 7, next_expiry: '2026-12-31', packages: 1 })).toBe(
      '7 left · next expiry Dec 31',
    );
    expect(balanceLessonsLabel({ ...row, lessons_expired: 2, packages: 1 })).toBe('Expired · 2 unused');
    expect(balanceLessonsLabel({ ...row, packages: 2 })).toBe('None left');
    expect(balanceLessonsLabel(row)).toBe('—');
  });

  it('tells two spellings of one amount from two amounts, without a float', () => {
    expect(sameAmount('4500', '4500.00')).toBe(true);
    expect(sameAmount('04500.5', '4500.50')).toBe(true);
    expect(sameAmount('4000', '4500.00')).toBe(false);
    expect(sameAmount('4500.01', '4500.00')).toBe(false);
  });
});
