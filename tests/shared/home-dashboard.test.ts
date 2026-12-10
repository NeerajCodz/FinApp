import { describe, expect, it } from 'vitest';
import { buildHomeDashboard } from '../../packages/ui/src/home/model';

const now = Date.UTC(2026, 5, 15, 12);

function dashboard(accountId?: string) {
  return buildHomeDashboard({
    now,
    startAt: now - 30 * 86_400_000,
    endAt: now + 1,
    currency: 'INR',
    ...(accountId ? { accountId } : {}),
    accounts: [
      {
        id: 'wallet',
        currency: 'INR',
        balanceMinor: 0n,
        openingBalanceMinor: 0n,
        isIncludedInTotal: true,
      },
    ],
    transactions: [
      {
        id: 'shared-expense',
        accountId: 'wallet',
        categoryId: 'food',
        type: 'expense',
        status: 'posted',
        currency: 'INR',
        occurredAt: now,
        amountMinor: 1000n,
        accountAmountMinor: 250n,
      },
    ],
    categories: [{ id: 'food', name: 'Food', monthlyLimitMinor: 2000n, limitCurrency: 'INR' }],
    groups: [],
    groupMembers: [],
    recurringRules: [],
    goals: [],
    goalContributions: [],
  });
}

describe('home dashboard category limits', () => {
  it('uses the selected account share for shared expenses', () => {
    expect(dashboard('wallet').categoryLimits[0]?.spentMinor).toBe(250n);
    expect(dashboard().categoryLimits[0]?.spentMinor).toBe(1000n);
  });
});

describe('home refund analytics', () => {
  const base = {
    now,
    startAt: now - 86_400_000,
    endAt: now + 1,
    currency: 'INR',
    accounts: [
      {
        id: 'wallet',
        cloudId: 'wallet-cloud',
        currency: 'INR',
        balanceMinor: 1000n,
        isIncludedInTotal: true,
      },
      { id: 'hidden', currency: 'INR', isIncludedInTotal: true, includeInAnalytics: false },
    ],
    categories: [{ id: 'food', cloudId: 'food-cloud', name: 'Food', monthlyLimitMinor: 200n }],
    groups: [{ id: 'group', currency: 'INR' }],
    groupMembers: [],
    recurringRules: [],
    goals: [],
    goalContributions: [],
  };
  const transaction = {
    accountId: 'wallet-cloud',
    categoryId: 'food-cloud',
    groupId: 'group',
    status: 'posted',
    currency: 'INR',
    occurredAt: now,
  };

  it('subtracts refunds from spending, not income, while retaining balance inflows', () => {
    const data = buildHomeDashboard({
      ...base,
      transactions: [
        { ...transaction, id: 'expense', type: 'expense', amountMinor: 100n },
        { ...transaction, id: 'refund', type: 'refund', amountMinor: 30n, clientUpdatedAt: now },
        { ...transaction, id: 'income', type: 'income', amountMinor: 50n },
        { ...transaction, id: 'transfer', type: 'transfer', amountMinor: 500n },
        { ...transaction, id: 'hidden', accountId: 'hidden', type: 'refund', amountMinor: 99n },
        { ...transaction, id: 'other-currency', currency: 'USD', type: 'refund', amountMinor: 99n },
        { ...transaction, id: 'void', status: 'voided', type: 'refund', amountMinor: 99n },
      ],
    });
    expect(data.balanceMinor).toBe(1030n);
    expect(data.spentMinor).toBe(70n);
    expect(data.incomeMinor).toBe(50n);
    expect(data.netMinor).toBe(-20n);
    expect(data.categories[0]?.amountMinor).toBe(70n);
    expect(data.categoryLimits[0]?.spentMinor).toBe(70n);
    expect(data.groups[0]?.spentMinor).toBe(70n);
    for (const buckets of Object.values(data.cashFlowRanges)) {
      const bucket = buckets.find((item) => item.startAt <= now && now < item.endAt);
      expect(bucket?.amountMinor).toBe(70n);
      expect(bucket?.incomeMinor).toBe(50n);
    }
  });

  it('retains negative spending in a refund-only period, category, and cash-flow buckets', () => {
    const data = buildHomeDashboard({
      ...base,
      transactions: [
        {
          ...transaction,
          id: 'old-expense',
          type: 'expense',
          amountMinor: 100n,
          occurredAt: now - 40 * 86_400_000,
        },
        { ...transaction, id: 'refund', type: 'refund', amountMinor: 30n },
      ],
    });
    expect(data.spentMinor).toBe(-30n);
    expect(data.incomeMinor).toBe(0n);
    expect(data.netMinor).toBe(30n);
    expect(data.categories[0]?.amountMinor).toBe(-30n);
    expect(data.categoryLimits[0]?.spentMinor).toBe(-30n);
    expect(data.groups[0]?.spentMinor).toBe(70n);
    for (const buckets of Object.values(data.cashFlowRanges)) {
      const bucket = buckets.find((item) => item.startAt <= now && now < item.endAt);
      expect(bucket?.amountMinor).toBe(-30n);
      expect(bucket?.incomeMinor).toBe(0n);
    }
  });

  it('filters refunds by selected account and uses its share for category limits', () => {
    const transactions = [
      {
        ...transaction,
        id: 'expense',
        type: 'expense',
        amountMinor: 100n,
        accountAmountMinor: 40n,
      },
      { ...transaction, id: 'refund', type: 'refund', amountMinor: 30n, accountAmountMinor: 10n },
      { ...transaction, id: 'hidden', accountId: 'hidden', type: 'refund', amountMinor: 50n },
    ];
    expect(buildHomeDashboard({ ...base, transactions }).categoryLimits[0]?.spentMinor).toBe(70n);
    const selected = buildHomeDashboard({ ...base, transactions, accountId: 'wallet' });
    expect(selected.spentMinor).toBe(70n);
    expect(selected.categoryLimits[0]?.spentMinor).toBe(30n);
    expect(buildHomeDashboard({ ...base, transactions, accountId: 'hidden' }).spentMinor).toBe(0n);
  });
});

describe('home analytics account exclusions', () => {
  it('uses account aliases for analytics while retaining offline balance changes and unassigned bills', () => {
    const input = {
      now,
      startAt: now - 86_400_000,
      endAt: now + 1,
      currency: 'INR',
      accounts: [
        {
          id: 'private-local',
          cloudId: 'private-cloud',
          currency: 'INR',
          balanceMinor: 1000n,
          isIncludedInTotal: true,
          includeInAnalytics: false,
        },
        {
          id: 'visible-local',
          cloudId: 'visible-cloud',
          currency: 'INR',
          balanceMinor: 500n,
          isIncludedInTotal: false,
        },
        { id: 'archived', currency: 'INR', balanceMinor: 500n, archivedAt: now },
      ],
      transactions: [
        {
          id: 'private',
          accountId: 'private-cloud',
          categoryId: 'food',
          groupId: 'group',
          type: 'expense',
          status: 'posted',
          currency: 'INR',
          occurredAt: now,
          amountMinor: 100n,
          clientUpdatedAt: now,
        },
        {
          id: 'visible',
          accountId: 'visible-cloud',
          categoryId: 'food',
          groupId: 'group',
          type: 'expense',
          status: 'posted',
          currency: 'INR',
          occurredAt: now,
          amountMinor: 200n,
        },
        {
          id: 'excluded-refund',
          accountId: 'visible-local',
          categoryId: 'food',
          groupId: 'group',
          type: 'refund',
          status: 'posted',
          currency: 'INR',
          occurredAt: now,
          amountMinor: 30n,
        },
        {
          id: 'archived-expense',
          accountId: 'archived',
          categoryId: 'food',
          groupId: 'group',
          type: 'expense',
          status: 'posted',
          currency: 'INR',
          occurredAt: now,
          amountMinor: 30n,
        },
        {
          id: 'unassigned',
          categoryId: 'food',
          groupId: 'group',
          type: 'expense',
          status: 'posted',
          currency: 'INR',
          occurredAt: now,
          amountMinor: 50n,
        },
        {
          id: 'transfer',
          accountId: 'private-cloud',
          transferAccountId: 'visible-cloud',
          type: 'transfer',
          status: 'posted',
          currency: 'INR',
          occurredAt: now,
          amountMinor: 300n,
          clientUpdatedAt: now,
        },
      ],
      categories: [{ id: 'food', monthlyLimitMinor: 1000n, limitCurrency: 'INR' }],
      groups: [{ id: 'group', currency: 'INR' }],
      groupMembers: [],
      recurringRules: [
        {
          id: 'private-bill',
          enabled: true,
          nextOccurrence: now + 1,
          template: { type: 'expense', accountId: 'private-cloud', amountMinor: 10n },
        },
        {
          id: 'excluded-bill',
          enabled: true,
          nextOccurrence: now + 1,
          template: { type: 'expense', accountId: 'visible-local', amountMinor: 30n },
        },
        {
          id: 'unassigned-bill',
          enabled: true,
          nextOccurrence: now + 1,
          template: { type: 'expense', amountMinor: 20n },
        },
      ],
      goals: [],
      goalContributions: [],
    };
    const data = buildHomeDashboard(input);
    expect(data.balanceMinor).toBe(600n);
    expect(data.spentMinor).toBe(0n);
    expect(data.incomeMinor).toBe(0n);
    expect(data.cashFlow[new Date(now).getMonth()]?.amountMinor).toBe(0n);
    expect(data.categoryLimits[0]?.spentMinor).toBe(0n);
    expect(data.categories).toEqual([]);
    expect(data.groups[0]?.spentMinor).toBe(0n);
    expect(data.transactions).toEqual([]);
    expect(data.upcomingBillsMinor).toBe(20n);
    const selected = buildHomeDashboard({ ...input, accountId: 'visible-cloud' });
    expect(selected.balanceMinor).toBe(0n);
    expect(selected.spentMinor).toBe(0n);
    expect(buildHomeDashboard({ ...input, accountId: 'private-cloud' }).spentMinor).toBe(0n);
  });

  it('fails closed for partial, unresolved and conflicting account identities on every activity surface', () => {
    const transaction = {
      type: 'income',
      status: 'posted',
      currency: 'INR',
      occurredAt: now,
      amountMinor: 100n,
    };
    const data = buildHomeDashboard({
      now,
      startAt: now - 86_400_000,
      endAt: now + 1,
      currency: 'INR',
      accounts: [
        { id: 'partial', currency: 'INR' },
        { id: 'bad-flag', currency: 'INR', isIncludedInTotal: true, includeInAnalytics: 'false' },
        { id: 'old-local', cloudId: 'shared-cloud', isIncludedInTotal: true, currency: 'INR' },
        {
          id: 'new-local',
          cloudId: 'shared-cloud',
          clientId: 'original-local',
          isIncludedInTotal: false,
          currency: 'INR',
        },
        {
          id: 'good-local',
          cloudId: 'good-cloud',
          clientId: 'good-client',
          isIncludedInTotal: true,
          currency: 'INR',
        },
      ],
      transactions: [
        { ...transaction, id: 'missing' },
        { ...transaction, id: 'unknown', accountId: 'unknown' },
        { ...transaction, id: 'partial', accountId: 'partial' },
        { ...transaction, id: 'bad-flag', accountId: 'bad-flag' },
        { ...transaction, id: 'stale-alias', accountId: 'old-local' },
        { ...transaction, id: 'client-alias', accountId: 'original-local' },
        { ...transaction, id: 'visible', accountId: 'good-client', amountMinor: 25n },
        {
          ...transaction,
          id: 'bad-transfer',
          type: 'transfer',
          accountId: 'good-cloud',
          transferAccountId: 'unknown',
        },
        {
          ...transaction,
          id: 'visible-expense',
          accountId: 'good-cloud',
          type: 'expense',
          categoryId: 'food',
          groupId: 'group',
          amountMinor: 10n,
        },
        {
          ...transaction,
          id: 'partial-expense',
          accountId: 'partial',
          type: 'expense',
          categoryId: 'food',
          groupId: 'group',
        },
      ],
      categories: [{ id: 'food', monthlyLimitMinor: 1000n }],
      groups: [{ id: 'group', currency: 'INR' }],
      groupMembers: [],
      recurringRules: [
        {
          id: 'unknown-bill',
          enabled: true,
          nextOccurrence: now + 1,
          template: { type: 'expense', accountId: 'unknown', amountMinor: 100n },
        },
        {
          id: 'visible-bill',
          enabled: true,
          nextOccurrence: now + 1,
          template: { type: 'expense', accountId: 'good-client', amountMinor: 15n },
        },
      ],
      goals: [],
      goalContributions: [],
    });
    expect(data.incomeMinor).toBe(25n);
    expect(data.cashFlow[new Date(now).getMonth()]?.incomeMinor).toBe(25n);
    expect(data.spentMinor).toBe(10n);
    expect(data.categoryLimits[0]?.spentMinor).toBe(10n);
    expect(data.categories[0]?.amountMinor).toBe(10n);
    expect(data.groups[0]?.spentMinor).toBe(10n);
    expect(data.upcomingBillsMinor).toBe(15n);
    expect(data.transactions.map((item) => item.id)).toEqual(['visible', 'visible-expense']);
  });
});

describe('home dashboard with no or partial local data', () => {
  const empty = {
    now,
    startAt: now - 86_400_000,
    endAt: now + 1,
    currency: 'INR',
    accounts: [],
    transactions: [],
    categories: [],
    groups: [],
    groupMembers: [],
    recurringRules: [],
    goals: [],
    goalContributions: [],
  };

  it('builds an empty dashboard before anything has synced', () => {
    const data = buildHomeDashboard(empty);
    expect(data.balanceMinor).toBe(0n);
    expect(data.upcomingBillsCount).toBe(0);
    expect(data.cashFlow).toHaveLength(12);
    expect(data.transactions).toEqual([]);
    expect(data.categoryLimits).toEqual([]);
  });

  it('tolerates records with missing fields', () => {
    expect(() =>
      buildHomeDashboard({
        ...empty,
        search: 'x',
        accounts: [{ id: 'a' }],
        transactions: [{ id: 't' }, { id: 'u', status: 'posted', occurredAt: now }],
        categories: [{}],
        groups: [{ id: 'g' }],
        groupMembers: [{}],
        recurringRules: [{ id: 'r' }],
        goals: [{ id: 'goal' }],
        goalContributions: [{}],
      }),
    ).not.toThrow();
  });
});
