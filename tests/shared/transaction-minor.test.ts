import { describe, expect, it } from 'vitest';
import { asTransactionMinor } from '../../packages/ui/src/finance/transactionMinor';

/** Existing local coercion only; synthetic values, not authoritative
 * connected balances, provider data or a new money validation policy. */
describe('existing legacy transaction minor coercion', () => {
  it('returns bigint inputs exactly, including zero and signed large values', () => {
    for (const value of [0n, -1n, 1n, 900719925474099301n, -9223372036854775808n,
      9223372036854775807n, 9223372036854775808n]) {
      expect(asTransactionMinor(value)).toBe(value);
    }
  });

  it('preserves finite number truncation toward zero and legacy unsafe finite conversion', () => {
    for (const [value, expected] of [
      [1.99, 1n], [-1.99, -1n], [0.99, 0n], [-0.99, 0n], [-0, 0n], [0, 0n],
      [Number.MAX_SAFE_INTEGER, 9007199254740991n],
      [Number.MAX_SAFE_INTEGER + 1, 9007199254740992n],
    ] as const) expect(asTransactionMinor(value)).toBe(expected);
    // The legacy implementation does not promise original precision for a
    // number input; it converts the existing represented finite number.
    expect(asTransactionMinor(Number.MAX_VALUE)).toBe(BigInt(Math.trunc(Number.MAX_VALUE)));
  });

  it('retains exact legacy integer-string behavior and signed/leading-zero inputs', () => {
    for (const [value, expected] of [
      ['0', 0n], ['-0', 0n], ['000', 0n], ['0017', 17n], ['-0017', -17n],
      ['900719925474099301', 900719925474099301n],
      ['-9223372036854775808', -9223372036854775808n],
      ['9223372036854775808', 9223372036854775808n],
    ] as const) expect(asTransactionMinor(value)).toBe(expected);
  });

  it('keeps the existing invalid, absent and unsupported input fallback without interpreting alternate forms', () => {
    for (const value of [
      undefined, null, false, true, NaN, Infinity, -Infinity,
      '', '+17', ' 17', '17 ', '17.0', '1e2', '0x11', 'NaN', '١٢٣',
      {}, [], [17], Object(17), Symbol('fixture'),
    ]) expect(asTransactionMinor(value)).toBe(0n);
  });

  it('does not coerce object contents, read getters or call user conversion methods', () => {
    let reads = 0;
    const opaque = {
      get value() { reads++; throw Error('private synthetic getter'); },
      valueOf() { reads++; throw Error('private synthetic valueOf'); },
      toString() { reads++; throw Error('private synthetic toString'); },
      [Symbol.toPrimitive]() { reads++; throw Error('private synthetic coercion'); },
    };
    const proxy = new Proxy({}, {
      get() { reads++; throw Error('private synthetic proxy getter'); },
      getPrototypeOf() { reads++; throw Error('private synthetic proxy prototype'); },
    });
    expect(asTransactionMinor(opaque)).toBe(0n);
    expect(asTransactionMinor(proxy)).toBe(0n);
    expect(reads).toBe(0);
  });
});
