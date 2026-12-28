import { describe, expect, it } from 'vitest';
import { formatMinorSafe } from '../../packages/ui/src/finance/money';
import {
  allocateRemainder,
  allocateSplit,
  formatMinor,
  parseMinor,
} from '../../convex/shared/money';

describe('integer money', () => {
  it('parses Indian currency without floating point', () => {
    expect(parseMinor('₹1,240.50', 'INR')).toBe(124050n);
  });

  it('formats bigint minor units at the presentation boundary', () => {
    expect(formatMinor(124050n, 'INR', 'en-IN')).toContain('1,240.50');
    expect(formatMinor(124000n, 'INR', 'en-IN')).toBe('₹1,240');
  });

  it('groups and formats bigint and wire-string minor units without losing trailing digits', () => {
    expect(formatMinor(900719925474099301n, 'USD', 'en-US')).toBe('$9,007,199,254,740,993.01');
    expect(formatMinor('-900719925474099301', 'USD', 'en-US')).toBe('-$9,007,199,254,740,993.01');
    expect(formatMinor('9007199254740993', 'JPY', 'en-US')).toBe('¥9,007,199,254,740,993');
    expect(formatMinor('900719925474099301', 'INR')).toBe('₹9,00,71,99,25,47,40,993.01');
  });

  it('preserves minor-unit precision for zero, two- and three-decimal currencies', () => {
    expect(formatMinor(0n, 'INR')).toBe('₹0');
    expect(formatMinor('-0', 'INR')).toBe('₹0');
    expect(formatMinor(1n, 'INR')).toBe('₹0.01');
    expect(formatMinor(-12345n, 'USD', 'en-US')).toBe('-$123.45');
    expect(formatMinor(12345n, 'KWD', 'en-US')).toBe('KWD12.345');
    expect(formatMinor(1n, 'KWD', 'en-US')).toBe('KWD0.001');
    expect(formatMinor(123456n, 'EUR', 'de-DE')).toBe('€1.234,56');
  });

  it('does not coerce malformed minor-unit strings or unsupported amounts to money', () => {
    for (const amount of ['1.2', '1e3', ' 1', '1\n', '+1', '01', '', 'NaN']) {
      expect(() => formatMinor(amount, 'INR')).toThrow('INVALID_AMOUNT');
    }
    expect(() => formatMinor(1 as unknown as bigint, 'INR')).toThrow('INVALID_AMOUNT');
    expect(() => formatMinor('0', 'INVALID_CURRENCY')).toThrow('INVALID_CURRENCY');
  });

  it('keeps the signed 64-bit minor-unit boundaries exact', () => {
    expect(formatMinor(9223372036854775807n, 'USD', 'en-US')).toBe('$92,233,720,368,547,758.07');
    expect(formatMinor('-9223372036854775808', 'USD', 'en-US')).toBe(
      '-$92,233,720,368,547,758.08',
    );
  });

  it('applies each currency minor-unit exponent without mixing currencies', () => {
    expect(formatMinor('12345', 'INR', 'en-IN')).toBe('₹123.45');
    expect(formatMinor('12345', 'JPY', 'en-US')).toBe('¥12,345');
    expect(formatMinor('12345', 'KWD', 'en-US')).toBe('KWD12.345');
  });

  it('preserves unavailable, known zero and unsupported currency fallback contracts', () => {
    expect(formatMinorSafe(null, 'INR')).toBe('—');
    expect(formatMinorSafe(undefined, 'INR')).toBe('—');
    expect(formatMinorSafe(0n, 'INR')).toBe('₹0');
    expect(() => formatMinor(1n, 'ZZZ')).toThrow('INVALID_CURRENCY');
    expect(formatMinorSafe(1n, 'ZZZ')).toBe('1');
    expect(formatMinorSafe(0n, 'ZZZ')).toBe('0');
  });

  it('allocates remainders by supplied participant order', () => {
    expect(allocateRemainder(100n, ['a', 'b', 'c'])).toEqual({ a: 34n, b: 33n, c: 33n });
  });

  it('supports every split method and preserves the total', () => {
    expect(allocateSplit(100n, ['a', 'b', 'c'], { method: 'equal' })).toEqual({
      a: 34n,
      b: 33n,
      c: 33n,
    });
    expect(allocateSplit(100n, ['a', 'b'], { method: 'exact', values: [25n, 75n] })).toEqual({
      a: 25n,
      b: 75n,
    });
    expect(
      allocateSplit(100n, ['a', 'b', 'c'], { method: 'percentage', values: [3333, 3333, 3334] }),
    ).toEqual({ a: 33n, b: 33n, c: 34n });
    expect(
      allocateSplit(100n, ['a', 'b', 'c'], { method: 'shares', values: [1n, 1n, 1n] }),
    ).toEqual({ a: 34n, b: 33n, c: 33n });
    expect(allocateSplit(100n, ['a', 'b'], { method: 'adjustment', values: [40n, 60n] })).toEqual({
      a: 40n,
      b: 60n,
    });
  });

  it('rejects invalid totals and allocations', () => {
    expect(() => allocateSplit(100n, ['a', 'b'], { method: 'exact', values: [25n, 25n] })).toThrow(
      'INVALID_SPLIT',
    );
    expect(() =>
      allocateSplit(100n, ['a', 'b'], { method: 'percentage', values: [5000, 5000] }),
    ).not.toThrow();
    expect(() =>
      allocateSplit(100n, ['a', 'b'], { method: 'percentage', values: [5000, 4000] }),
    ).toThrow('INVALID_SPLIT');
  });
});
