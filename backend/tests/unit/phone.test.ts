import { describe, expect, it } from 'vitest';
import { normalizePhone } from '../../src/common/phone.js';
import { ValidationError } from '../../src/common/errors.js';

describe('normalizePhone', () => {
  it('passes through a number already in E.164', () => {
    expect(normalizePhone('+639171234567', '+63')).toBe('+639171234567');
  });

  it('strips the separators people actually type', () => {
    expect(normalizePhone('+63 (917) 123-4567', '+63')).toBe('+639171234567');
    expect(normalizePhone('+63.917.123.4567', '+63')).toBe('+639171234567');
  });

  it('expands a national number using the organization country', () => {
    // 0917... is how a Philippine mobile is written locally; the trunk 0 is
    // dropped when the country code goes on.
    expect(normalizePhone('0917 123 4567', '+63')).toBe('+639171234567');
  });

  it('treats a 00 prefix as an international one', () => {
    expect(normalizePhone('00639171234567', '+63')).toBe('+639171234567');
  });

  it('accepts a country code given without a plus', () => {
    expect(normalizePhone('09171234567', '63')).toBe('+639171234567');
  });

  it('returns null for null, undefined and empty input', () => {
    expect(normalizePhone(null, '+63')).toBeNull();
    expect(normalizePhone(undefined, '+63')).toBeNull();
    expect(normalizePhone('   ', '+63')).toBeNull();
  });

  it('refuses to guess when a local number has no country code available', () => {
    // Guessing here would silently write a wrong number that looks right.
    expect(() => normalizePhone('09171234567', null)).toThrow(ValidationError);
  });

  it('rejects something that is not a phone number', () => {
    expect(() => normalizePhone('+0123', '+63')).toThrow(ValidationError);
    expect(() => normalizePhone('+63912345678901234567', '+63')).toThrow(ValidationError);
  });

  it('normalizes two spellings of one number to the same string', () => {
    // The whole point: lookups stay exact-match.
    expect(normalizePhone('0917-123-4567', '+63')).toBe(
      normalizePhone('+63 917 123 4567', '+63'),
    );
  });
});
