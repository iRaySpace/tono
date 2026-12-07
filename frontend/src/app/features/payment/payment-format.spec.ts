import {
  amountError,
  compactMoney,
  currencySymbol,
  formatMoney,
  isZeroAmount,
  minorUnits,
} from './payment-format';

/**
 * The money rules, which are the ones most likely to be wrong quietly: an
 * amount the form lets through that the server refuses, or a display that
 * reads a payment in the wrong currency.
 */
describe('payment-format', () => {

  describe('minorUnits', () => {
    it('knows two decimals for pesos and none for yen', () => {
      expect(minorUnits('PHP')).toBe(2);
      expect(minorUnits('JPY')).toBe(0);
    });

    it('knows three for a three-decimal currency', () => {
      expect(minorUnits('BHD')).toBe(3);
    });
  });

  describe('amountError', () => {
    it('accepts whole amounts and amounts within the minor unit', () => {
      expect(amountError('1500', 'PHP')).toBeNull();
      expect(amountError('1500.5', 'PHP')).toBeNull();
      expect(amountError('1500.50', 'PHP')).toBeNull();
      expect(amountError('  1500.50  ', 'PHP')).toBeNull();
    });

    it('refuses a blank amount', () => {
      expect(amountError('', 'PHP')).toBe('Amount is required.');
      expect(amountError('   ', 'PHP')).toBe('Amount is required.');
    });

    it('refuses zero in any spelling', () => {
      expect(amountError('0', 'PHP')).toBe('Amount must be more than zero.');
      expect(amountError('0.00', 'PHP')).toBe('Amount must be more than zero.');
      expect(amountError('000', 'PHP')).toBe('Amount must be more than zero.');
    });

    it('refuses anything but digits and one decimal point', () => {
      const message = 'Use digits and a decimal point only, with no commas.';
      expect(amountError('-1', 'PHP')).toBe(message);
      expect(amountError('1e3', 'PHP')).toBe(message);
      expect(amountError('1,500', 'PHP')).toBe(message);
      expect(amountError('₱1500', 'PHP')).toBe(message);
      expect(amountError('1.', 'PHP')).toBe(message);
    });

    it('refuses more decimals than the currency has', () => {
      expect(amountError('1500.505', 'PHP')).toBe('Use at most 2 decimal places.');
      expect(amountError('1500.5', 'JPY')).toBe('JPY amounts have no decimals.');
      expect(amountError('1500', 'JPY')).toBeNull();
    });

    it('refuses more than ten whole digits, the server pattern', () => {
      expect(amountError('12345678901', 'PHP')).toBe(
        'Use digits and a decimal point only, with no commas.',
      );
    });
  });

  describe('formatMoney', () => {
    it('formats in the given currency with the school locale', () => {
      const text = formatMoney('1500', 'PHP', 'en-PH');
      expect(text).toContain('₱');
      expect(text).toContain('1,500.00');
    });

    it("shows each payment in its own currency, not the school's current one", () => {
      const text = formatMoney('20', 'USD', 'en-PH');
      expect(text).toContain('20.00');
      expect(text).not.toContain('₱');
    });

    it('shows no decimals for a currency without them', () => {
      expect(formatMoney('1500', 'JPY', 'en-PH')).not.toContain('.');
    });
  });

  describe('currencySymbol', () => {
    it('is the sign the amount field leads with', () => {
      expect(currencySymbol('PHP', 'en-PH')).toBe('₱');
    });
  });

  describe('compactMoney', () => {
    it('writes axis ticks short, with no forced decimal', () => {
      // Currency style puts `₱150.0K` and `₱0.0` here unless told otherwise.
      expect(compactMoney(150000, 'PHP', 'en-PH')).toBe('₱150K');
      expect(compactMoney(1612000, 'PHP', 'en-PH')).toBe('₱1.6M');
      expect(compactMoney(0, 'PHP', 'en-PH')).toBe('₱0');
    });

    it("writes zero in the summary's own currency", () => {
      expect(compactMoney(0, 'JPY', 'en-PH')).toBe('¥0');
    });
  });

  describe('isZeroAmount', () => {
    it('knows zero in any spelling without parsing', () => {
      expect(isZeroAmount('0.00')).toBe(true);
      expect(isZeroAmount('0')).toBe(true);
      expect(isZeroAmount('0.01')).toBe(false);
      expect(isZeroAmount('100.00')).toBe(false);
    });
  });
});
