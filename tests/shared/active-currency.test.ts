import { describe, expect, it } from 'vitest';
import {
  buildOtherCurrencyAccountGroups,
  collectAvailableCurrencies,
  formatActivityAccountLabel,
  resolveActiveCurrency,
  resolveRecordCurrency,
} from '../../packages/ui/src/finance/activeCurrency';
import { buildHomeDashboard } from '../../packages/ui/src/home/model';

const now = Date.UTC(2026, 11, 13, 12);

describe('active currency helpers', () => {
  it('detects distinct currencies across non-archived accounts and posted transactions', () => {
    const currencies = collectAvailableCurrencies({
      defaultCurrency: 'INR',
      accounts: [
        { currency: 'usd', isIncludedInTotal: true },
        { currency: 'INR', isIncludedInTotal: true },
        { currency: 'GBP', archivedAt: now },
        { currency: 'JPY', trashedAt: now },
        { currency: 'CAD', purgingAt: now },
      ],
      transactions: [
        { currency: 'eur', status: 'posted' },
        { currency: 'AUD', status: 'pending' },
        { currency: 'CHF', status: 'posted', deletedAt: now },
      ],
    });

    expect(currencies).toEqual(['INR', 'EUR', 'USD']);
  });

  it('returns only the default currency when no accounts or posted transactions exist', () => {
    expect(
      collectAvailableCurrencies({
        defaultCurrency: 'usd',
        accounts: [],
        transactions: [],
      }),
    ).toEqual(['USD']);
  });

  it('resolves the active currency from session selection with safe fallbacks', () => {
    expect(resolveActiveCurrency('USD', ['INR', 'USD'], 'INR')).toBe('USD');
    expect(resolveActiveCurrency('EUR', ['INR', 'USD'], 'INR')).toBe('INR');
    expect(resolveActiveCurrency(null, ['USD'], 'INR')).toBe('USD');
    expect(resolveActiveCurrency(null, [], 'EUR')).toBe('EUR');
  });

  it('summarizes eligible active accounts in other currencies', () => {
    const groups = buildOtherCurrencyAccountGroups(
      [
        { currency: 'USD', isIncludedInTotal: true },
        { currency: 'INR', isIncludedInTotal: true },
        { currency: 'INR', isIncludedInTotal: true },
        { currency: 'INR', isIncludedInTotal: false },
        { currency: 'EUR', isIncludedInTotal: true, includeInAnalytics: false },
        { currency: 'GBP', isIncludedInTotal: true, archivedAt: now },
      ],
      'USD',
      ['INR', 'USD'],
    );

    expect(groups).toEqual([{ currency: 'INR', count: 2 }]);
  });

  it('formats Activity account labels with currency codes only when multi-currency', () => {
    expect(formatActivityAccountLabel('Travel Card', 'USD', true)).toBe('Travel Card (USD)');
    expect(formatActivityAccountLabel('Travel Card', 'USD', false)).toBe('Travel Card');
    expect(formatActivityAccountLabel('Travel Card', undefined, true)).toBe('Travel Card');
  });

  it('resolves transaction currency consistently from record, account, and fallback', () => {
    expect(resolveRecordCurrency({ currency: 'usd' }, { currency: 'INR' }, 'EUR')).toBe('USD');
    expect(resolveRecordCurrency({}, { currency: 'eur' }, 'INR')).toBe('EUR');
    expect(resolveRecordCurrency({}, undefined, 'INR')).toBe('INR');
  });
});

describe('buildHomeDashboard multi-currency scoping', () => {
  const input = {
    now,
    startAt: now - 30 * 86_400_000,
    endAt: now + 1,
    accounts: [
      {
        id: 'inr-bank',
        name: 'HDFC Checking',
        currency: 'INR',
        balanceMinor: 500_000n,
        isIncludedInTotal: true,
      },
      {
        id: 'eur-bank',
        name: 'N26 Euro',
        currency: 'EUR',
        balanceMinor: 120_000n,
        isIncludedInTotal: true,
      },
    ],
    transactions: [
      {
        id: 'inr-expense',
        accountId: 'inr-bank',
        categoryId: 'dining',
        title: 'Dinner',
        type: 'expense',
        status: 'posted',
        currency: 'INR',
        occurredAt: now - 86_400_000,
        amountMinor: 25_000n,
      },
      {
        id: 'eur-expense',
        accountId: 'eur-bank',
        categoryId: 'travel',
        title: 'Berlin Train',
        type: 'expense',
        status: 'posted',
        currency: 'EUR',
        occurredAt: now - 86_400_000,
        amountMinor: 8_500n,
      },
      {
        id: 'eur-income',
        accountId: 'eur-bank',
        title: 'EU Retainer',
        type: 'income',
        status: 'posted',
        currency: 'EUR',
        occurredAt: now - 2 * 86_400_000,
        amountMinor: 200_000n,
      },
    ],
    categories: [
      { id: 'dining', name: 'Dining', monthlyLimitMinor: 100_000n, limitCurrency: 'INR' },
      { id: 'travel', name: 'Travel', monthlyLimitMinor: 50_000n, limitCurrency: 'EUR' },
    ],
    groups: [],
    groupMembers: [],
    recurringRules: [
      {
        id: 'inr-bill',
        name: 'Fiber',
        enabled: true,
        nextOccurrence: now + 3 * 86_400_000,
        template: { type: 'expense', accountId: 'inr-bank', currency: 'INR', amountMinor: 9_990n },
      },
      {
        id: 'eur-bill',
        name: 'Cloud EU',
        enabled: true,
        nextOccurrence: now + 5 * 86_400_000,
        template: { type: 'expense', accountId: 'eur-bank', currency: 'EUR', amountMinor: 4_500n },
      },
    ],
    goals: [
      { id: 'inr-goal', name: 'Emergency INR', currency: 'INR', targetAmountMinor: 1_000_000n },
      { id: 'eur-goal', name: 'Europe Trip', currency: 'EUR', targetAmountMinor: 300_000n },
    ],
    goalContributions: [
      { id: 'c1', goalId: 'inr-goal', currency: 'INR', amountMinor: 250_000n },
      { id: 'c2', goalId: 'eur-goal', currency: 'EUR', amountMinor: 75_000n },
    ],
  };

  it('scopes balance, cash flow, bills, goals, limits, and recent transactions to EUR when switched', () => {
    const eur = buildHomeDashboard({ ...input, currency: 'EUR' });
    expect(eur.balanceMinor).toBe(120_000n);
    expect(eur.spentMinor).toBe(8_500n);
    expect(eur.incomeMinor).toBe(200_000n);
    expect(eur.netMinor).toBe(191_500n);
    expect(eur.upcomingBills.map((bill) => bill.id)).toEqual(['eur-bill']);
    expect(eur.upcomingBillsMinor).toBe(4_500n);
    expect(eur.goals.map((goal) => ({ id: goal.id, savedMinor: goal.savedMinor }))).toEqual([
      { id: 'eur-goal', savedMinor: 75_000n },
    ]);
    expect(
      eur.categoryLimits.map((limit) => ({ id: limit.id, spentMinor: limit.spentMinor })),
    ).toEqual([{ id: 'travel', spentMinor: 8_500n }]);
    expect(eur.transactions.map((item) => item.id)).toEqual(['eur-expense', 'eur-income']);

    const inr = buildHomeDashboard({ ...input, currency: 'INR' });
    expect(inr.balanceMinor).toBe(500_000n);
    expect(inr.spentMinor).toBe(25_000n);
    expect(inr.incomeMinor).toBe(0n);
    expect(inr.upcomingBills.map((bill) => bill.id)).toEqual(['inr-bill']);
    expect(inr.goals.map((goal) => goal.id)).toEqual(['inr-goal']);
    expect(inr.categoryLimits.map((limit) => limit.id)).toEqual(['dining']);
    expect(inr.transactions.map((item) => item.id)).toEqual(['inr-expense']);
  });
});
