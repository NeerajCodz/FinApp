import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUICK_ACCOUNT_COLOR,
  DEFAULT_QUICK_ACCOUNT_TYPE,
  QUICK_ACCOUNT_TYPES,
  buildQuickAccountCreateWrite,
} from '../../packages/ui/src/finance/quickAccount';

describe('quickAccount', () => {
  it('defaults to bank type, hex brand color, and four quick account types', () => {
    expect(DEFAULT_QUICK_ACCOUNT_TYPE).toBe('bank');
    expect(DEFAULT_QUICK_ACCOUNT_COLOR).toMatch(/^#[\da-f]{6}$/i);
    expect(QUICK_ACCOUNT_TYPES.map((item) => item.value)).toEqual([
      'cash',
      'bank',
      'card',
      'wallet',
    ]);
  });

  it('builds a zero-balance currency-locked account.create local write', () => {
    const write = buildQuickAccountCreateWrite({
      ownerId: 'user-1',
      name: '  Euro Travel Cash  ',
      type: 'cash',
      currency: 'eur',
      now: 1_700_000_000_000,
    });

    expect(write.record).toEqual({
      ownerId: 'user-1',
      name: 'Euro Travel Cash',
      type: 'cash',
      color: DEFAULT_QUICK_ACCOUNT_COLOR,
      currency: 'EUR',
      openingBalanceMinor: 0n,
      balanceMinor: 0n,
      isIncludedInTotal: true,
      includeInAnalytics: true,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    });

    expect(write.payload).toEqual({
      name: 'Euro Travel Cash',
      type: 'cash',
      color: DEFAULT_QUICK_ACCOUNT_COLOR,
      currency: 'EUR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
      includeInAnalytics: true,
    });
  });

  it('rejects empty account names and missing currency', () => {
    expect(() =>
      buildQuickAccountCreateWrite({
        ownerId: 'user-1',
        name: '   ',
        type: 'bank',
        currency: 'EUR',
      }),
    ).toThrow('Enter an account name.');

    expect(() =>
      buildQuickAccountCreateWrite({
        ownerId: 'user-1',
        name: 'Travel Bank',
        type: 'bank',
        currency: ' ',
      }),
    ).toThrow('Choose a group with a currency first.');
  });
});
