import { describe, expect, it, vi } from 'vitest';
import type { ChargeRecord } from '../../src/modules/fee/fee.types.js';

vi.mock('../../src/modules/student/student.repository.js');
vi.mock('../../src/modules/organization/organization.repository.js');
vi.mock('../../src/modules/profile/profile.repository.js');
vi.mock('../../src/modules/branch/branch.repository.js');

const { lessonsUsed } = await import('../../src/modules/fee/fee.service.js');

function aPackage(id: string, overrides: Partial<ChargeRecord> = {}): ChargeRecord {
  return {
    id,
    organization_id: 'org',
    enrollment_id: 'enrollment',
    price_item_id: 'item',
    kind: 'package',
    name: '4 lessons',
    amount: '2400.00',
    currency: 'PHP',
    charged_on: '2026-01-01',
    lessons: 2,
    expires_on: null,
    note: null,
    charged_by: 'someone',
    charged_by_name: null,
    created_at: '2026-01-01T00:00:00Z',
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
    ...overrides,
  };
}

describe('lessonsUsed', () => {
  it('takes each present mark from the oldest package with a lesson left', () => {
    const used = lessonsUsed(
      [aPackage('new', { charged_on: '2026-01-05' }), aPackage('old')],
      ['2026-01-10', '2026-01-11', '2026-01-12'],
    );

    expect(used.get('old')).toBe(2);
    expect(used.get('new')).toBe(1);
  });

  it('keeps same-day packages in the order they were made', () => {
    const used = lessonsUsed([aPackage('first'), aPackage('second')], ['2026-01-10']);

    expect(used.get('first')).toBe(1);
    expect(used.get('second')).toBeUndefined();
  });

  it('does not count a mark from before the package was sold', () => {
    expect(lessonsUsed([aPackage('p')], ['2025-12-31']).size).toBe(0);
  });

  it('does not count a mark after the package expired, but does on the last day', () => {
    const packages = [aPackage('p', { expires_on: '2026-01-31' })];

    expect(lessonsUsed(packages, ['2026-02-01']).size).toBe(0);
    expect(lessonsUsed(packages, ['2026-01-31']).get('p')).toBe(1);
  });

  it('moves marks on to the next package when one is voided', () => {
    const used = lessonsUsed(
      [aPackage('voided', { voided_at: '2026-01-20T00:00:00Z' }), aPackage('next')],
      ['2026-01-10'],
    );

    expect(used.get('voided')).toBeUndefined();
    expect(used.get('next')).toBe(1);
  });

  it('ignores fees and spends nothing when no package can take the mark', () => {
    const fee = aPackage('fee', { kind: 'fee', lessons: null });

    expect(lessonsUsed([fee], ['2026-01-10']).size).toBe(0);
  });

  it('never uses more lessons than a package holds', () => {
    const used = lessonsUsed([aPackage('p')], ['2026-01-10', '2026-01-11', '2026-01-12']);

    expect(used.get('p')).toBe(2);
  });
});
