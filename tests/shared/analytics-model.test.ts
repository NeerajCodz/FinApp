import { describe, expect, it } from 'vitest';
import {
  UNCATEGORIZED_ID,
  UNASSIGNED_ACCOUNT_ID,
  UNSPECIFIED_MERCHANT,
} from '@convex/analytics/domain';
import {
  buildAliasMap,
  buildDailyChartSeries,
  computeAnalyticsRange,
  computeBreakdownSharePercent,
  csvValue,
  deriveAccountOptions,
  deriveAnalyticsDashboard,
  deriveCategoryOptions,
  deriveCurrencyOptions,
  formatAnalyticsCsv,
  formatCustomRangeTitle,
  formatRangeTitle,
  matchesAnalyticsAccount,
  parseBreakdownQuery,
  resolveAnalyticsBreakdown,
  type AnalyticsAccountRecord,
  type AnalyticsCategoryRecord,
  type AnalyticsGroupRecord,
  type AnalyticsRecurringRuleRecord,
  type AnalyticsSettlementRecord,
  type AnalyticsTransactionRecord,
} from '../../packages/ui/src/analytics/model';

const accounts: AnalyticsAccountRecord[] = [
  { id: 'acc-checking', aliases: ['cloud-checking'], name: 'Checking', currency: 'USD' },
  {
    id: 'acc-excluded',
    aliases: ['cloud-excluded'],
    name: 'Hidden Vault',
    currency: 'USD',
    includeInAnalytics: false,
  },
  { id: 'acc-eur', name: 'Euro Bank', currency: 'EUR' },
  { id: 'acc-archived', name: 'Old Card', currency: 'USD', archivedAt: 1000 },
];

const categories: AnalyticsCategoryRecord[] = [
  {
    id: 'cat-food',
    aliases: ['cloud-food'],
    name: 'Food',
    icon: '🍔',
    monthlyLimitMinor: 10000n,
    limitCurrency: 'USD',
    limitAlertPercent: 80,
  },
  {
    id: 'cat-travel',
    name: 'Travel',
    icon: '✈️',
    monthlyLimitMinor: 5000n,
    limitCurrency: 'USD',
    limitAlertPercent: 75,
  },
  { id: 'cat-archived', name: 'Archived', archivedAt: 1000 },
];

const groups: AnalyticsGroupRecord[] = [
  { id: 'grp-trip', aliases: ['cloud-trip'], name: 'Weekend Trip', currency: 'USD' },
  { id: 'grp-eur', name: 'Europe', currency: 'EUR' },
  { id: 'grp-archived', name: 'Old Group', currency: 'USD', archivedAt: 1000 },
];

describe('analytics range titles and filter options', () => {
  it('formats week, month, year, and custom range titles', () => {
    const start = Date.UTC(2026, 2, 1);
    const weekEnd = Date.UTC(2026, 2, 8);
    const monthEnd = Date.UTC(2026, 3, 1);
    const yearEnd = Date.UTC(2027, 0, 1);

    const short = new Intl.DateTimeFormat(undefined, {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
    });
    const full = new Intl.DateTimeFormat(undefined, {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const month = new Intl.DateTimeFormat(undefined, {
      timeZone: 'UTC',
      month: 'long',
      year: 'numeric',
    });
    const year = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', year: 'numeric' });
    const march7 = Date.UTC(2026, 2, 7);
    expect(formatRangeTitle(start, weekEnd, 'week', 'UTC')).toBe(
      `${short.format(start)} – ${short.format(march7)}`,
    );
    expect(formatRangeTitle(start, monthEnd, 'month', 'UTC')).toBe(month.format(start));
    expect(formatRangeTitle(Date.UTC(2026, 0, 1), yearEnd, 'year', 'UTC')).toBe(year.format(start));
    expect(formatCustomRangeTitle(start, weekEnd, 'UTC')).toBe(
      `${full.format(start)} – ${full.format(march7)}`,
    );
    expect(formatCustomRangeTitle(start, Date.UTC(2026, 2, 2), 'UTC')).toBe(full.format(start));
  });

  it('derives sorted currency, non-archived account, and category filter options', () => {
    const currencies = deriveCurrencyOptions({
      defaultCurrency: 'USD',
      selectedCurrency: 'GBP',
      transactions: [
        {
          id: 't1',
          type: 'expense',
          amountMinor: 100n,
          currency: 'INR',
          occurredAt: Date.UTC(2026, 2, 5),
          status: 'posted',
        },
      ],
      accounts,
      recurringRules: [],
      groups,
      settlements: [],
    });
    expect(currencies).toEqual(['EUR', 'GBP', 'INR', 'USD']);

    expect(deriveAccountOptions(accounts, 'USD', 'USD')).toEqual([
      { value: 'acc-checking', label: 'Checking' },
      { value: 'acc-excluded', label: 'Hidden Vault' },
    ]);
    expect(deriveCategoryOptions(categories)).toEqual([
      { value: 'cat-food', label: 'Food' },
      { value: 'cat-travel', label: 'Travel' },
    ]);
  });
});

describe('matchesAnalyticsAccount transfer consistency', () => {
  const accountById = buildAliasMap(accounts);

  it('includes transfers when either source or destination is included in analytics', () => {
    // Source excluded, destination included -> included when filter is 'all'
    expect(
      matchesAnalyticsAccount(
        {
          type: 'transfer',
          accountId: 'acc-excluded',
          transferAccountId: 'acc-checking',
        },
        'all',
        accountById,
      ),
    ).toBe(true);

    // Both source and destination excluded -> excluded when filter is 'all'
    expect(
      matchesAnalyticsAccount(
        {
          type: 'transfer',
          accountId: 'acc-excluded',
          transferAccountId: 'cloud-excluded',
        },
        'all',
        accountById,
      ),
    ).toBe(false);

    // Non-transfer on excluded account -> excluded when filter is 'all'
    expect(
      matchesAnalyticsAccount({ type: 'expense', accountId: 'acc-excluded' }, 'all', accountById),
    ).toBe(false);
  });

  it('matches transfer source and destination aliases when filtering by a specific account', () => {
    expect(
      matchesAnalyticsAccount(
        {
          type: 'transfer',
          accountId: 'acc-excluded',
          transferAccountId: 'cloud-checking',
        },
        'acc-checking',
        accountById,
      ),
    ).toBe(true);
    expect(
      matchesAnalyticsAccount(
        {
          type: 'transfer',
          accountId: 'cloud-checking',
          transferAccountId: 'acc-excluded',
        },
        'acc-checking',
        accountById,
      ),
    ).toBe(true);
    expect(
      matchesAnalyticsAccount(
        {
          type: 'expense',
          accountId: 'acc-excluded',
          transferAccountId: 'acc-checking',
        },
        'acc-checking',
        accountById,
      ),
    ).toBe(false);
  });
});

describe('deriveAnalyticsDashboard parity reconciliations', () => {
  const ref = Date.UTC(2026, 2, 15, 12, 0, 0);
  const range = computeAnalyticsRange('month', ref, 'UTC', null);

  const transactions: AnalyticsTransactionRecord[] = [
    // Shared group expense & refund (tests net shared spending + category counts)
    {
      id: 'tx-1',
      type: 'expense',
      amountMinor: 5000n,
      currency: 'USD',
      categoryId: 'cloud-food',
      accountId: 'cloud-checking',
      groupId: 'cloud-trip',
      merchant: 'Bistro',
      title: 'Group dinner',
      occurredAt: Date.UTC(2026, 2, 10),
      status: 'posted',
    },
    {
      id: 'tx-2',
      type: 'refund',
      amountMinor: 1200n,
      currency: 'USD',
      categoryId: 'cat-food',
      accountId: 'acc-checking',
      groupId: 'grp-trip',
      merchant: 'Bistro',
      title: 'Overcharge refund',
      occurredAt: Date.UTC(2026, 2, 11),
      status: 'posted',
    },
    // Income transactions for topTransactions when typeFilter === 'income'
    {
      id: 'tx-inc-1',
      type: 'income',
      amountMinor: 25000n,
      currency: 'USD',
      accountId: 'acc-checking',
      title: 'Salary',
      occurredAt: Date.UTC(2026, 2, 1),
      status: 'posted',
    },
    {
      id: 'tx-inc-2',
      type: 'income',
      amountMinor: 8000n,
      currency: 'USD',
      accountId: 'acc-checking',
      title: 'Freelance',
      occurredAt: Date.UTC(2026, 2, 12),
      status: 'posted',
    },
    // Extra expenses to verify topTransactions slicing to 5
    ...Array.from({ length: 5 }, (_, index) => ({
      id: `tx-exp-${index}`,
      type: 'expense' as const,
      amountMinor: BigInt((index + 1) * 1000),
      currency: 'USD',
      categoryId: 'cat-travel',
      accountId: 'acc-checking',
      merchant: 'Transit',
      title: `Ride ${index + 1}`,
      occurredAt: Date.UTC(2026, 2, 2 + index),
      status: 'posted' as const,
    })),
    // Pending and deleted rows must be ignored
    {
      id: 'tx-pending',
      type: 'expense',
      amountMinor: 99999n,
      currency: 'USD',
      categoryId: 'cat-food',
      accountId: 'acc-checking',
      occurredAt: Date.UTC(2026, 2, 14),
      status: 'pending',
    },
    {
      id: 'tx-deleted',
      type: 'refund',
      amountMinor: 99999n,
      currency: 'USD',
      categoryId: 'cat-food',
      accountId: 'acc-checking',
      occurredAt: Date.UTC(2026, 2, 14),
      status: 'posted',
      deletedAt: Date.UTC(2026, 2, 15),
    },
    // Previous month expense must NOT count toward March monthly UTC category limit
    {
      id: 'tx-prev-month',
      type: 'expense',
      amountMinor: 4000n,
      currency: 'USD',
      categoryId: 'cat-food',
      accountId: 'acc-checking',
      occurredAt: Date.UTC(2026, 1, 20),
      status: 'posted',
    },
  ];

  const settlements: AnalyticsSettlementRecord[] = [
    {
      id: 'set-1',
      groupId: 'cloud-trip',
      amountMinor: 1500n,
      currency: 'USD',
      occurredAt: Date.UTC(2026, 2, 12),
      status: 'posted',
    },
    {
      id: 'set-voided',
      groupId: 'grp-trip',
      amountMinor: 900n,
      currency: 'USD',
      occurredAt: Date.UTC(2026, 2, 12),
      status: 'voided',
    },
  ];

  const recurringRules: AnalyticsRecurringRuleRecord[] = [
    {
      id: 'rec-late',
      name: 'Gym',
      enabled: true,
      nextOccurrence: Date.UTC(2026, 2, 28),
      template: { amountMinor: 4000n, currency: 'USD', accountId: 'acc-checking' },
    },
    {
      id: 'rec-disabled',
      name: 'Paused',
      enabled: false,
      nextOccurrence: Date.UTC(2026, 2, 1),
      template: { amountMinor: 1000n, currency: 'USD', accountId: 'acc-checking' },
    },
    {
      id: 'rec-deleted',
      name: 'Deleted',
      enabled: true,
      deletedAt: Date.UTC(2026, 2, 1),
      nextOccurrence: Date.UTC(2026, 2, 2),
      template: { amountMinor: 1000n, currency: 'USD', accountId: 'acc-checking' },
    },
    {
      id: 'rec-excluded-acc',
      name: 'Vault fee',
      enabled: true,
      nextOccurrence: Date.UTC(2026, 2, 3),
      template: { amountMinor: 1000n, currency: 'USD', accountId: 'acc-excluded' },
    },
    {
      id: 'rec-eur',
      name: 'Euro sub',
      enabled: true,
      nextOccurrence: Date.UTC(2026, 2, 4),
      template: { amountMinor: 1000n, currency: 'EUR', accountId: 'acc-eur' },
    },
    {
      id: 'rec-1',
      name: 'Rent',
      enabled: true,
      nextOccurrence: Date.UTC(2026, 2, 5),
      template: { amountMinor: 100000n, currency: 'USD', accountId: 'acc-checking' },
    },
    {
      id: 'rec-2',
      name: 'Internet',
      enabled: true,
      nextOccurrence: Date.UTC(2026, 2, 10),
      template: { amountMinor: 6000n, currency: 'USD', accountId: 'acc-checking' },
    },
    {
      id: 'rec-3',
      name: 'Music',
      enabled: true,
      nextOccurrence: Date.UTC(2026, 2, 15),
      template: { amountMinor: 1200n, currency: 'USD', accountId: 'acc-checking' },
    },
    {
      id: 'rec-4',
      name: 'Cloud',
      enabled: true,
      nextOccurrence: Date.UTC(2026, 2, 20),
      template: { amountMinor: 500n, currency: 'USD', accountId: 'acc-checking' },
    },
  ];

  it('computes net shared spending for both summary and per-group rows', () => {
    const model = deriveAnalyticsDashboard({
      period: 'month',
      range,
      referenceAt: ref,
      currency: 'USD',
      defaultCurrency: 'USD',
      timeZone: 'UTC',
      accountFilter: 'all',
      categoryFilter: 'all',
      typeFilter: 'all',
      transactions,
      categories,
      accounts,
      groups,
      settlements,
      recurringRules,
      now: ref,
    });

    // 5000 expense - 1200 refund = 3800 net shared spending
    expect(model.sharedExpenseMinor).toBe(3800n);
    expect(model.settlementsMinor).toBe(1500n);
    expect(model.groupSummaries).toHaveLength(1);
    expect(model.groupSummaries[0]?.spentMinor).toBe(3800n);
    expect(model.groupSummaries[0]?.settledMinor).toBe(1500n);
  });

  it('counts both posted expenses and refunds in categoryCounts', () => {
    const model = deriveAnalyticsDashboard({
      period: 'month',
      range,
      referenceAt: ref,
      currency: 'USD',
      defaultCurrency: 'USD',
      timeZone: 'UTC',
      accountFilter: 'all',
      categoryFilter: 'all',
      typeFilter: 'all',
      transactions,
      categories,
      accounts,
      groups,
      settlements,
      recurringRules,
      now: ref,
    });

    // Food has 1 posted expense + 1 posted refund = 2 (pending/deleted excluded)
    expect(model.categoryCounts.get('cat-food')).toBe(2);
    expect(model.categoryCounts.get('cat-travel')).toBe(5);
  });

  it('filters topTransactions by typeFilter defaulting all to expense and slicing to 5', () => {
    const defaultModel = deriveAnalyticsDashboard({
      period: 'month',
      range,
      referenceAt: ref,
      currency: 'USD',
      defaultCurrency: 'USD',
      timeZone: 'UTC',
      accountFilter: 'all',
      categoryFilter: 'all',
      typeFilter: 'all',
      transactions,
      categories,
      accounts,
      groups,
      settlements,
      recurringRules,
      now: ref,
    });
    expect(defaultModel.topTransactions).toHaveLength(5);
    expect(defaultModel.topTransactions.every((tx) => tx.type === 'expense')).toBe(true);
    expect(defaultModel.topTransactions[0]?.amountMinor).toBe(5000n);

    const incomeModel = deriveAnalyticsDashboard({
      period: 'month',
      range,
      referenceAt: ref,
      currency: 'USD',
      defaultCurrency: 'USD',
      timeZone: 'UTC',
      accountFilter: 'all',
      categoryFilter: 'all',
      typeFilter: 'income',
      transactions,
      categories,
      accounts,
      groups,
      settlements,
      recurringRules,
      now: ref,
    });
    expect(incomeModel.topTransactions.map((tx) => tx.id)).toEqual(['tx-inc-1', 'tx-inc-2']);
  });

  it('calculates monthly UTC category limits net of refunds and sorted by usage ratio', () => {
    const model = deriveAnalyticsDashboard({
      period: 'month',
      range,
      referenceAt: ref,
      currency: 'USD',
      defaultCurrency: 'USD',
      timeZone: 'UTC',
      accountFilter: 'all',
      categoryFilter: 'all',
      typeFilter: 'all',
      transactions,
      categories,
      accounts,
      groups,
      settlements,
      recurringRules,
      now: ref,
    });

    // Travel: 1000+2000+3000+4000+5000 = 15000 / 5000 (300%), Food: 5000 - 1200 = 3800 / 10000 (38%)
    expect(model.limitProgress.map((item) => item.id)).toEqual(['cat-travel', 'cat-food']);
    expect(model.limitProgress[0]?.spentMinor).toBe(15000n);
    expect(model.limitProgress[1]?.spentMinor).toBe(3800n);
  });

  it('filters recurring rules by enabled, deletedAt, currency, account, sorts by nextOccurrence, and slices to 4', () => {
    const model = deriveAnalyticsDashboard({
      period: 'month',
      range,
      referenceAt: ref,
      currency: 'USD',
      defaultCurrency: 'USD',
      timeZone: 'UTC',
      accountFilter: 'all',
      categoryFilter: 'all',
      typeFilter: 'all',
      transactions,
      categories,
      accounts,
      groups,
      settlements,
      recurringRules,
      now: ref,
    });

    // Excluded: disabled, deleted, excluded-account, EUR; remaining 5 sorted ascending, sliced to 4 (rec-late dropped)
    expect(model.recurringItems.map((item) => item.id)).toEqual([
      'rec-1',
      'rec-2',
      'rec-3',
      'rec-4',
    ]);
  });

  it('exposes hasNegativeBucket and normalized values for daily charts', () => {
    const series = buildDailyChartSeries(
      [
        {
          startAt: Date.UTC(2026, 2, 1),
          endAt: Date.UTC(2026, 2, 2),
          amountMinor: 2000n,
          incomeMinor: 0n,
          label: 'Mar 1',
        },
        {
          startAt: Date.UTC(2026, 2, 2),
          endAt: Date.UTC(2026, 2, 3),
          amountMinor: -500n,
          incomeMinor: 0n,
          label: 'Mar 2',
        },
        {
          startAt: Date.UTC(2026, 2, 3),
          endAt: Date.UTC(2026, 2, 4),
          amountMinor: 0n,
          incomeMinor: 0n,
          label: 'Mar 3',
        },
      ],
      'month',
      'USD',
      'UTC',
      Date.UTC(2026, 2, 2, 12),
    );

    expect(series.hasNegativeBucket).toBe(true);
    expect(series.hasPositiveBucket).toBe(true);
    expect(series.values[0]).toBe(1);
    expect(series.values[1]).toBe(-0.25);
    expect(series.values[2]).toBe(0);
    expect(series.highlightIndex).toBe(1);
    expect(series.negativeFallbackBuckets).toHaveLength(2);
  });
});

describe('breakdown query validation, resolution, and share guards', () => {
  const startAt = Date.UTC(2026, 2, 1);
  const endAt = Date.UTC(2026, 3, 1);

  it('validates breakdown query parameters consistently', () => {
    const valid = parseBreakdownQuery(
      {
        dimension: 'category',
        key: 'cat-food',
        period: 'month',
        startAt: String(startAt),
        endAt: String(endAt),
      },
      'USD',
    );
    expect(valid.valid).toBe(true);
    expect(valid.dimension).toBe('category');
    expect(valid.dimensionTitle).toBe('Category');
    expect(valid.currency).toBe('USD');

    expect(
      parseBreakdownQuery(
        {
          dimension: 'invalid',
          key: 'cat-food',
          period: 'month',
          startAt: String(startAt),
          endAt: String(endAt),
        },
        'USD',
      ).valid,
    ).toBe(false);

    expect(
      parseBreakdownQuery(
        {
          dimension: 'category',
          key: 'cat-food',
          period: 'month',
          startAt: String(endAt),
          endAt: String(startAt),
        },
        'USD',
      ).valid,
    ).toBe(false);
  });

  it('guards sharePercent to require amountMinor >= 0n, spentMinor > 0n, and amountMinor <= spentMinor', () => {
    expect(computeBreakdownSharePercent(250n, 1000n)).toBe(25);
    expect(computeBreakdownSharePercent(0n, 1000n)).toBe(0);
    expect(computeBreakdownSharePercent(1000n, 1000n)).toBe(100);
    expect(computeBreakdownSharePercent(-100n, 1000n)).toBeNull();
    expect(computeBreakdownSharePercent(250n, 0n)).toBeNull();
    expect(computeBreakdownSharePercent(250n, -500n)).toBeNull();
    expect(computeBreakdownSharePercent(1200n, 1000n)).toBeNull();
  });

  it('resolves category, account, and merchant breakdowns with sorted rows and safe share guard', () => {
    const txs: AnalyticsTransactionRecord[] = [
      {
        id: 't1',
        type: 'expense',
        amountMinor: 1000n,
        currency: 'USD',
        categoryId: 'cloud-food',
        accountId: 'cloud-checking',
        merchant: 'Cafe',
        occurredAt: Date.UTC(2026, 2, 5),
        status: 'posted',
      },
      {
        id: 't2',
        type: 'refund',
        amountMinor: 400n,
        currency: 'USD',
        categoryId: 'cat-travel',
        accountId: 'acc-checking',
        occurredAt: Date.UTC(2026, 2, 8),
        status: 'posted',
      },
      {
        id: 't3',
        type: 'expense',
        amountMinor: 200n,
        currency: 'USD',
        occurredAt: Date.UTC(2026, 2, 9),
        status: 'posted',
      },
    ];

    // Total spent = 1000 - 400 + 200 = 800. Food = 1000 (> total 800 -> sharePercent guarded to null!)
    const foodQuery = parseBreakdownQuery(
      {
        dimension: 'category',
        key: 'cat-food',
        period: 'month',
        startAt: String(startAt),
        endAt: String(endAt),
      },
      'USD',
    );
    const foodResult = resolveAnalyticsBreakdown({
      query: foodQuery,
      transactions: txs,
      categories,
      accounts,
      timeZone: 'UTC',
    });
    expect(foodResult?.item?.amountMinor).toBe(1000n);
    expect(foodResult?.spentMinor).toBe(800n);
    expect(foodResult?.sharePercent).toBeNull();
    expect(foodResult?.categoryIcon).toBe('🍔');
    expect(foodResult?.rows.map((row) => row.id)).toEqual(['t1']);

    // Uncategorized / Unassigned / Unspecified merchant resolution
    const uncatQuery = parseBreakdownQuery(
      {
        dimension: 'category',
        key: UNCATEGORIZED_ID,
        period: 'month',
        startAt: String(startAt),
        endAt: String(endAt),
      },
      'USD',
    );
    const uncatResult = resolveAnalyticsBreakdown({
      query: uncatQuery,
      transactions: txs,
      categories,
      accounts,
      timeZone: 'UTC',
    });
    expect(uncatResult?.item?.amountMinor).toBe(200n);
    expect(uncatResult?.sharePercent).toBe(25);

    const unassignedAccResult = resolveAnalyticsBreakdown({
      query: parseBreakdownQuery(
        {
          dimension: 'account',
          key: UNASSIGNED_ACCOUNT_ID,
          period: 'month',
          startAt: String(startAt),
          endAt: String(endAt),
        },
        'USD',
      ),
      transactions: txs,
      categories,
      accounts,
      timeZone: 'UTC',
    });
    expect(unassignedAccResult?.rows.map((row) => row.id)).toEqual(['t3']);

    const unspecifiedMerchantResult = resolveAnalyticsBreakdown({
      query: parseBreakdownQuery(
        {
          dimension: 'merchant',
          key: UNSPECIFIED_MERCHANT,
          period: 'month',
          startAt: String(startAt),
          endAt: String(endAt),
        },
        'USD',
      ),
      transactions: txs,
      categories,
      accounts,
      timeZone: 'UTC',
    });
    expect(unspecifiedMerchantResult?.rows.map((row) => row.id)).toEqual(['t3', 't2']);
  });
});

describe('canonical formula-safe CSV export', () => {
  it('escapes RFC-4180 delimiters and formula prefixes while preserving plain negative numbers', () => {
    expect(csvValue('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvValue('+cmd')).toBe("'+cmd");
    expect(csvValue('@evil')).toBe("'@evil");
    expect(csvValue('\t123')).toBe("'\t123");
    expect(csvValue('-42.50')).toBe('-42.50');
    expect(csvValue('-$10.00')).toBe("'-$10.00");
    expect(csvValue('Coffee, "Latte"')).toBe('"Coffee, ""Latte"""');
  });

  it('returns empty string for empty transactions and canonical columns for posted rows', () => {
    const accountById = buildAliasMap(accounts);
    const categoryById = buildAliasMap(categories);
    expect(formatAnalyticsCsv([], accountById, categoryById)).toBe('');

    const csv = formatAnalyticsCsv(
      [
        {
          id: 't1',
          type: 'expense',
          amountMinor: 1250n,
          currency: 'USD',
          categoryId: 'cloud-food',
          accountId: 'cloud-checking',
          merchant: '=HYPERLINK("http://bad")',
          title: 'Lunch, "special"',
          occurredAt: Date.UTC(2026, 2, 10, 12, 0, 0),
          status: 'posted',
        },
      ],
      accountById,
      categoryById,
    );

    const lines = csv.split('\n');
    expect(lines[0]).toBe('date,type,title,merchant,category,account,amount,currency,status');
    expect(lines[1]).toBe(
      '2026-03-10T12:00:00.000Z,expense,"Lunch, ""special""","\'=HYPERLINK(""http://bad"")",Food,Checking,\'-$12.50,USD,posted',
    );
  });
});
