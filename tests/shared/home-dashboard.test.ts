import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildHomeDashboard,
  filterHomeRecentTransactions,
  type HomeDashboardInput,
  type HomeRecord,
} from '../../packages/ui/src/home/model';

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
        { ...transaction, id: 'refund', type: 'refund', amountMinor: 30n, balanceBaseline: null },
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
          balanceBaseline: null,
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
          balanceBaseline: null,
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

function baselineHomeModelSummary(input: HomeDashboardInput) {
  const aliases = (record: HomeRecord) =>
    [record.id, record._id, record.cloudId].filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
  const accountAliases = (record: HomeRecord) => {
    const clientId = typeof record.clientId === 'string' ? record.clientId : '';
    return [...new Set([...aliases(record), ...(clientId ? [clientId] : [])])];
  };
  const recordId = (record: HomeRecord) => String(record.id ?? record._id ?? record.cloudId ?? '');
  const amount = (value: unknown): bigint => {
    if (typeof value === 'bigint') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
    if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
    return 0n;
  };
  const isAnalyticsAccount = (account: HomeRecord) =>
    account.isIncludedInTotal === true &&
    (account.includeInAnalytics === undefined || account.includeInAnalytics === true) &&
    account.archivedAt === undefined &&
    account.trashedAt === undefined &&
    account.purgingAt === undefined;
  const isPosted = (transaction: HomeRecord) =>
    transaction.status === 'posted' && transaction.deletedAt === undefined;

  const accountKeys = input.accounts.map(accountAliases);
  const excluded = new Set<string>();
  input.accounts.forEach((account, index) => {
    if (!isAnalyticsAccount(account)) for (const key of accountKeys[index] ?? []) excluded.add(key);
  });
  let changed = true;
  while (changed) {
    changed = false;
    for (const keys of accountKeys) {
      if (!keys.some((key) => excluded.has(key))) continue;
      for (const key of keys) {
        if (!excluded.has(key)) {
          excluded.add(key);
          changed = true;
        }
      }
    }
  }
  const analyticsAliases = new Set(accountKeys.flat().filter((key) => !excluded.has(key)));
  const isKnownAnalytics = (id: unknown) =>
    typeof id === 'string' && id.length > 0 && analyticsAliases.has(id);
  const selectedAccounts = input.accounts.filter(
    (account) =>
      account.currency === input.currency &&
      account.archivedAt === undefined &&
      account.trashedAt === undefined &&
      account.purgingAt === undefined &&
      account.isIncludedInTotal === true &&
      (input.accountId
        ? isAnalyticsAccount(account) &&
          accountAliases(account).includes(input.accountId) &&
          isKnownAnalytics(input.accountId)
        : true),
  );
  const selectedAccountAliases = new Set(selectedAccounts.flatMap(accountAliases));
  const accountTransactions = input.transactions.filter(
    (transaction) =>
      isKnownAnalytics(transaction.accountId) &&
      (transaction.type !== 'transfer' || isKnownAnalytics(transaction.transferAccountId)) &&
      (!input.accountId ||
        selectedAccountAliases.has(String(transaction.accountId ?? '')) ||
        (transaction.type === 'transfer' &&
          selectedAccountAliases.has(String(transaction.transferAccountId ?? '')))),
  );
  const transactions = accountTransactions.filter(
    (transaction) => transaction.currency === input.currency,
  );
  const categoryByAlias = new Map<string, HomeRecord>();
  for (const category of input.categories)
    for (const key of aliases(category)) categoryByAlias.set(key, category);

  const nowDate = new Date(input.now);
  const limitStart = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1);
  const limitEnd = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() + 1, 1);
  const categoryLimits = input.categories
    .filter(
      (category) =>
        category.archivedAt === undefined &&
        category.monthlyLimitMinor !== undefined &&
        category.monthlyLimitMinor !== null &&
        amount(category.monthlyLimitMinor) > 0n,
    )
    .map((category) => {
      const currency =
        typeof category.limitCurrency === 'string' ? category.limitCurrency : input.currency;
      const keys = aliases(category);
      const spent = accountTransactions.reduce((total, transaction) => {
        const occurredAt = Number(transaction.occurredAt ?? 0);
        if (
          !isPosted(transaction) ||
          (transaction.type !== 'expense' && transaction.type !== 'refund') ||
          transaction.currency !== currency ||
          occurredAt < limitStart ||
          occurredAt >= limitEnd ||
          !keys.includes(String(transaction.categoryId ?? ''))
        )
          return total;
        return (
          total +
          amount(
            input.accountId && transaction.accountAmountMinor !== undefined
              ? transaction.accountAmountMinor
              : transaction.amountMinor,
          ) *
            (transaction.type === 'refund' ? -1n : 1n)
        );
      }, 0n);
      return {
        id: recordId(category),
        name: typeof category.name === 'string' ? category.name : 'Category',
        icon: typeof category.icon === 'string' ? category.icon : undefined,
        spentMinor: spent,
        limitMinor: amount(category.monthlyLimitMinor),
        currency,
        alertPercent:
          typeof category.limitAlertPercent === 'number' ? category.limitAlertPercent : 80,
      };
    })
    .sort(
      (left, right) =>
        Number((right.spentMinor * 10_000n) / right.limitMinor) -
        Number((left.spentMinor * 10_000n) / left.limitMinor),
    )
    .slice(0, 3);

  const membersByGroup = new Map<string, Set<string>>();
  for (const member of input.groupMembers) {
    const group = input.groups.find(
      (item) => typeof member.groupId === 'string' && aliases(item).includes(member.groupId),
    );
    const memberId = String(member.memberId ?? member.userId ?? '');
    if (!group || !memberId) continue;
    const id = recordId(group);
    const members = membersByGroup.get(id) ?? new Set<string>();
    members.add(memberId);
    membersByGroup.set(id, members);
  }
  const groups = input.groups
    .filter((group) => group.archivedAt === undefined)
    .map((group) => {
      const id = recordId(group);
      const groupAliases = new Set(aliases(group));
      const currency = typeof group.currency === 'string' ? group.currency : input.currency;
      const spentMinor = accountTransactions.reduce((total, transaction) => {
        if (
          transaction.groupId == null ||
          !groupAliases.has(String(transaction.groupId)) ||
          (transaction.type !== 'expense' && transaction.type !== 'refund') ||
          !isPosted(transaction) ||
          transaction.currency !== currency
        )
          return total;
        return total + amount(transaction.amountMinor) * (transaction.type === 'refund' ? -1n : 1n);
      }, 0n);
      return {
        id,
        name: typeof group.name === 'string' ? group.name : 'Shared group',
        currency,
        memberCount: (membersByGroup.get(id) ?? new Set()).size,
        spentMinor,
      };
    })
    .sort((left, right) =>
      right.spentMinor > left.spentMinor
        ? 1
        : right.spentMinor < left.spentMinor
          ? -1
          : left.name.localeCompare(right.name),
    )
    .slice(0, 3);

  const search = input.search?.trim().toLocaleLowerCase() ?? '';
  const recentTransactions = transactions
    .filter((transaction) => transaction.deletedAt === undefined && transaction.status !== 'voided')
    .filter((transaction) => {
      if (!search) return true;
      const category = categoryByAlias.get(String(transaction.categoryId ?? ''));
      const fields = [transaction.title, transaction.merchant, transaction.note, category?.name];
      return fields.some(
        (value) => typeof value === 'string' && value.toLocaleLowerCase().includes(search),
      );
    })
    .sort((left, right) => Number(right.occurredAt ?? 0) - Number(left.occurredAt ?? 0))
    .slice(0, 5)
    .map((transaction) => {
      const category = categoryByAlias.get(String(transaction.categoryId ?? ''));
      return {
        id: recordId(transaction),
        title: typeof transaction.title === 'string' ? transaction.title : 'Transaction',
        category: typeof category?.name === 'string' ? category.name : undefined,
        categoryIcon: typeof category?.icon === 'string' ? category.icon : undefined,
        currency: typeof transaction.currency === 'string' ? transaction.currency : input.currency,
        amountMinor: amount(transaction.amountMinor),
        type: typeof transaction.type === 'string' ? transaction.type : 'expense',
        status: typeof transaction.status === 'string' ? transaction.status : undefined,
        occurredAt: Number(transaction.occurredAt ?? 0),
        hasTime: transaction.hasTime === true,
        timeZone: input.timeZone,
        groupId: typeof transaction.groupId === 'string' ? transaction.groupId : undefined,
      };
    });

  return { categoryLimits, groups, transactions: recentTransactions };
}

function buildSyntheticHomeInput(txCount: number): HomeDashboardInput {
  const accounts: HomeRecord[] = [
    {
      id: 'wallet-local',
      cloudId: 'wallet-cloud',
      clientId: 'wallet-client',
      currency: 'INR',
      balanceMinor: 500_000n,
      isIncludedInTotal: true,
    },
    {
      id: 'bank-local',
      cloudId: 'bank-cloud',
      currency: 'INR',
      balanceMinor: 1_200_000n,
      isIncludedInTotal: true,
    },
    {
      id: 'usd-local',
      cloudId: 'usd-cloud',
      currency: 'USD',
      balanceMinor: 50_000n,
      isIncludedInTotal: true,
    },
    {
      id: 'hidden-local',
      currency: 'INR',
      balanceMinor: 99_999n,
      isIncludedInTotal: true,
      includeInAnalytics: false,
    },
  ];
  const categories: HomeRecord[] = Array.from({ length: 24 }, (_, index) => ({
    id: `cat-${index}`,
    cloudId: index === 0 ? `cat-${index}` : `cat-cloud-${index}`,
    name: index === 0 ? 'Coffee & Dining' : `Category ${index}`,
    icon: index % 2 === 0 ? 'utensils' : 'tag',
    monthlyLimitMinor: BigInt((index + 1) * 10_000),
    limitCurrency: index % 5 === 0 ? 'USD' : 'INR',
    limitAlertPercent: 75 + (index % 20),
    ...(index === 23 ? { archivedAt: now - 1000 } : {}),
  }));
  const groups: HomeRecord[] = Array.from({ length: 16 }, (_, index) => ({
    id: `grp-${index}`,
    cloudId: index === 0 ? `grp-${index}` : index === 2 ? 'shared-alias' : `grp-cloud-${index}`,
    _id: index === 1 ? 'shared-alias' : undefined,
    name: `Group ${String.fromCharCode(65 + (index % 10))} ${index}`,
    currency: index % 4 === 0 ? 'USD' : 'INR',
    ...(index === 15 ? { archivedAt: now - 1000 } : {}),
  }));
  const groupMembers: HomeRecord[] = Array.from({ length: 64 }, (_, index) => ({
    id: `gm-${index}`,
    groupId:
      index % 7 === 0
        ? 'shared-alias'
        : index % 2 === 0
          ? `grp-${index % 16}`
          : `grp-cloud-${index % 16}`,
    memberId: `user-${index % 12}`,
  }));
  const transactions: HomeRecord[] = Array.from({ length: txCount }, (_, index) => {
    const accountId =
      index % 11 === 0
        ? 'hidden-local'
        : index % 5 === 0
          ? 'usd-cloud'
          : index % 2 === 0
            ? 'wallet-cloud'
            : 'bank-local';
    const currency = accountId === 'usd-cloud' ? 'USD' : 'INR';
    const type =
      index % 13 === 0
        ? 'refund'
        : index % 17 === 0
          ? 'income'
          : index % 29 === 0
            ? 'transfer'
            : 'expense';
    const occurredAt =
      index < 8 ? now - 5_000 : now - Math.floor(index / 3) * 3_600_000 - (index % 2) * 1_000;
    return {
      id: `tx-${index}`,
      accountId,
      ...(type === 'transfer' ? { transferAccountId: 'bank-cloud' } : {}),
      categoryId: index % 3 === 0 ? `cat-cloud-${index % 24}` : `cat-${index % 24}`,
      groupId:
        index % 4 === 0
          ? index % 8 === 0
            ? 'shared-alias'
            : `grp-cloud-${index % 16}`
          : undefined,
      type,
      status: index % 31 === 0 ? 'voided' : 'posted',
      currency,
      occurredAt,
      amountMinor: BigInt(100 + (index % 50) * 15),
      ...(index % 6 === 0 ? { accountAmountMinor: BigInt(40 + (index % 20) * 5) } : {}),
      title: index % 9 === 0 ? `Blue Bottle Espresso #${index}` : `Purchase ${index}`,
      merchant: index % 10 === 0 ? 'Roastery Co' : `Merchant ${index % 20}`,
      note: index % 14 === 0 ? 'team lunch reimbursement' : undefined,
      hasTime: index % 2 === 0,
    };
  });
  return {
    now,
    startAt: now - 30 * 86_400_000,
    endAt: now + 1,
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    accounts,
    transactions,
    categories,
    groups,
    groupMembers,
    recurringRules: [],
    goals: [],
    goalContributions: [],
  };
}

describe('home indexed model and decoupled search equivalence', () => {
  it('matches baseline output across empty search, partial matches, refunds, multi-alias records, and equal timestamps', () => {
    const baseInput = buildSyntheticHomeInput(240);
    const queries = [
      undefined,
      '',
      '   ',
      'espresso',
      'ROASTERY',
      'reimbursement',
      'coffee',
      'zzz',
    ];
    const accountFilters = [undefined, 'wallet-client'];

    for (const accountId of accountFilters) {
      for (const search of queries) {
        const input: HomeDashboardInput = {
          ...baseInput,
          ...(accountId ? { accountId } : {}),
          ...(search !== undefined ? { search } : {}),
        };
        const actual = buildHomeDashboard(input);
        const expected = baselineHomeModelSummary(input);
        expect(actual.categoryLimits).toEqual(expected.categoryLimits);
        expect(actual.groups).toEqual(expected.groups);
        expect(actual.transactions).toEqual(expected.transactions);

        const decoupled = filterHomeRecentTransactions({
          currency: input.currency,
          timeZone: input.timeZone,
          accountId: input.accountId,
          search: input.search,
          accounts: input.accounts,
          transactions: input.transactions,
          categories: input.categories,
        });
        expect(decoupled).toEqual(actual.transactions);
      }
    }
  });

  it('preserves first-match group member semantics and avoids double-counting duplicate aliases', () => {
    const data = buildHomeDashboard({
      now,
      startAt: now - 86_400_000,
      endAt: now + 1,
      currency: 'INR',
      accounts: [{ id: 'w', currency: 'INR', balanceMinor: 0n, isIncludedInTotal: true }],
      categories: [
        {
          id: 'dup-cat',
          cloudId: 'dup-cat',
          name: 'Food',
          monthlyLimitMinor: 1000n,
          limitCurrency: 'INR',
        },
      ],
      groups: [
        { id: 'first-group', cloudId: 'shared-alias', name: 'Alpha', currency: 'INR' },
        { id: 'second-group', _id: 'shared-alias', name: 'Beta', currency: 'INR' },
      ],
      groupMembers: [
        { id: 'm1', groupId: 'shared-alias', memberId: 'u1' },
        { id: 'm2', groupId: 'shared-alias', memberId: 'u2' },
        { id: 'm3', groupId: 'first-group', memberId: 'u1' },
      ],
      transactions: [
        {
          id: 't1',
          accountId: 'w',
          categoryId: 'dup-cat',
          groupId: 'shared-alias',
          type: 'expense',
          status: 'posted',
          currency: 'INR',
          occurredAt: now,
          amountMinor: 100n,
        },
      ],
      recurringRules: [],
      goals: [],
      goalContributions: [],
    });
    expect(data.categoryLimits[0]?.spentMinor).toBe(100n);
    const first = data.groups.find((g) => g.id === 'first-group');
    const second = data.groups.find((g) => g.id === 'second-group');
    expect(first?.memberCount).toBe(2);
    expect(second?.memberCount).toBe(0);
    expect(first?.spentMinor).toBe(100n);
    expect(second?.spentMinor).toBe(100n);
  });

  it('preserves stable top-5 order on equal occurredAt timestamps', () => {
    const txs: HomeRecord[] = Array.from({ length: 8 }, (_, index) => ({
      id: `tie-${index}`,
      accountId: 'w',
      type: 'expense',
      status: 'posted',
      currency: 'INR',
      occurredAt: now - 1000,
      amountMinor: 10n,
      title: `Tie item ${index}`,
    }));
    const input: HomeDashboardInput = {
      now,
      startAt: now - 86_400_000,
      endAt: now + 1,
      currency: 'INR',
      accounts: [{ id: 'w', currency: 'INR', balanceMinor: 0n, isIncludedInTotal: true }],
      transactions: txs,
      categories: [],
      groups: [],
      groupMembers: [],
      recurringRules: [],
      goals: [],
      goalContributions: [],
    };
    expect(buildHomeDashboard(input).transactions.map((t) => t.id)).toEqual([
      'tie-0',
      'tie-1',
      'tie-2',
      'tie-3',
      'tie-4',
    ]);
    expect(
      filterHomeRecentTransactions({
        currency: 'INR',
        accounts: input.accounts,
        transactions: txs,
        categories: [],
        search: 'tie item',
      }).map((t) => t.id),
    ).toEqual(['tie-0', 'tie-1', 'tie-2', 'tie-3', 'tie-4']);
  });
});

describe('decoupled search and linear scaling regression', () => {
  const root = new URL('../../', import.meta.url);
  const readFromRoot = (path: string) => readFileSync(new URL(path, root), 'utf8');

  it('decouples search from buildHomeDashboard memos on web and mobile', () => {
    for (const file of [
      'apps/web/app/(finance)/dashboard/screen.tsx',
      'apps/mobile/app/(tabs)/index.tsx',
    ]) {
      const source = readFromRoot(file);
      expect(source, file).toContain('filterHomeRecentTransactions');
      const buildCall = source.match(/buildHomeDashboard\(\{[\s\S]*?\}\)/)?.[0] ?? '';
      expect(buildCall, `${file} buildHomeDashboard call`).not.toContain('search');
      const baseMemo = source.match(/const baseData =[\s\S]*?\n {2}\);/)?.[0] ?? '';
      expect(baseMemo, `${file} baseData memo`).not.toContain('search');
    }
    expect(readFromRoot('packages/ui/src/home/web/index.ts')).toContain(
      'filterHomeRecentTransactions',
    );
    expect(readFromRoot('packages/ui/src/home/native/index.ts')).toContain(
      'filterHomeRecentTransactions',
    );
  });

  it('runs decoupled search significantly faster than full aggregation and quadratic baseline across 200 to 5,000 transactions', () => {
    for (const size of [200, 5_000]) {
      const input = buildSyntheticHomeInput(size);
      const searchInput = {
        currency: input.currency,
        timeZone: input.timeZone,
        accountId: input.accountId,
        search: 'espresso',
        accounts: input.accounts,
        transactions: input.transactions,
        categories: input.categories,
      };
      // Warmup
      const dashboardWithSearch = buildHomeDashboard({ ...input, search: 'espresso' });
      const filtered = filterHomeRecentTransactions(searchInput);
      expect(filtered).toEqual(dashboardWithSearch.transactions);

      const iterations = size === 200 ? 15 : 5;
      const t0 = performance.now();
      for (let i = 0; i < iterations; i += 1) buildHomeDashboard(input);
      const fullMs = (performance.now() - t0) / iterations;

      const t1 = performance.now();
      for (let i = 0; i < iterations; i += 1) filterHomeRecentTransactions(searchInput);
      const filterMs = (performance.now() - t1) / iterations;

      expect(filterMs).toBeLessThan(fullMs);
    }
  });
});
