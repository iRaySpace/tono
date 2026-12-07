import { describe, expect, it } from 'vitest';
import {
  decimalsProblem,
  fromMinor,
  minorUnits,
  normalizeAmount,
  toMinor,
} from '../../src/common/money.js';

describe('minorUnits', () => {
  it('reads the digits from ISO 4217', () => {
    expect(minorUnits('PHP')).toBe(2);
    expect(minorUnits('JPY')).toBe(0);
    expect(minorUnits('BHD')).toBe(3);
  });
});

describe('decimalsProblem', () => {
  it('allows up to the currency’s decimals', () => {
    expect(decimalsProblem('1500.50', 'PHP')).toBeNull();
    expect(decimalsProblem('1500', 'JPY')).toBeNull();
  });

  it('refuses more decimals than the currency has', () => {
    expect(decimalsProblem('1.234', 'PHP')).toBe('Use at most 2 decimal places.');
    expect(decimalsProblem('1.5', 'JPY')).toBe('JPY amounts have no decimals.');
  });
});

describe('normalizeAmount', () => {
  it('writes an amount as a numeric column would hand it back', () => {
    expect(normalizeAmount('0150.5', 'PHP')).toBe('150.50');
    expect(normalizeAmount('1500', 'PHP')).toBe('1500.00');
    expect(normalizeAmount('0007', 'JPY')).toBe('7');
    expect(normalizeAmount('0.5', 'PHP')).toBe('0.50');
  });
});

describe('minor units', () => {
  it('adds without the drift a float would have', () => {
    expect(fromMinor(toMinor('0.10', 2) + toMinor('0.20', 2), 2)).toBe('0.30');
  });

  it('writes zero, credit and whole-unit currencies', () => {
    expect(fromMinor(0n, 2)).toBe('0.00');
    expect(fromMinor(-50000n, 2)).toBe('-500.00');
    expect(fromMinor(5n, 2)).toBe('0.05');
    expect(fromMinor(1500n, 0)).toBe('1500');
  });
});
