import { useMemo, useState } from 'react';
import { chartPalette } from '../tokens';

export type AnalyticsCategory = {
  id: string;
  name: string;
  icon?: string;
  kind: 'expense' | 'income';
  currency: string;
  monthlyLimitMinor?: bigint;
  /** Alert level for the limit, in percent (default 80). */
  limitAlertPercent?: number;
};

export type AnalyticsAccount = { id: string; name: string; currency?: string };

export type AnalyticsTransaction = {
  id: string;
  categoryId?: string;
  accountId?: string;
  amountMinor: bigint;
  currency: string;
  type: string;
  title: string;
  merchant?: string;
  occurredAt: number;
  status: string;
  deletedAt?: number;
};

export type CategoryAnalyticsScreenProps = {
  categories: readonly AnalyticsCategory[];
  accounts: readonly AnalyticsAccount[];
  transactions: readonly AnalyticsTransaction[];
  defaultCurrency: string;
  loading?: boolean;
  error?: string;
  onOpenCategory: (id: string) => void;
  /** Native only: pushed screens show a back arrow. */
  onBack?: () => void;
};

export type CategoryAnalyticsPeriod = 'week' | 'month' | 'year';
export type CategoryAnalyticsScope = 'all' | 'expense' | 'income' | 'with-limit';

export const categoryAnalyticsPeriodOptions: readonly {
  value: CategoryAnalyticsPeriod;
  label: string;
}[] = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'year', label: 'This year' },
];

export const categoryAnalyticsScopeOptions: readonly {
  value: CategoryAnalyticsScope;
  label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'with-limit', label: 'With limit' },
];

export const categoryAnalyticsPalette = [
  chartPalette.pink,
  chartPalette.orange,
  chartPalette.blue,
  chartPalette.violet,
  chartPalette.yellow,
  chartPalette.volt,
  chartPalette.cyan,
] as const;

export function categoryAnalyticsColor(index: number, primary: string): string {
  const colorIndex = index % (categoryAnalyticsPalette.length + 1);
  return colorIndex === categoryAnalyticsPalette.length
    ? primary
    : categoryAnalyticsPalette[colorIndex]!;
}

export function categoryAnalyticsPercent(numerator: bigint, denominator: bigint): number {
  return denominator > 0n ? Number((numerator * 100n) / denominator) : 0;
}

const DAY_MS = 86_400_000;

export function categoryAnalyticsPeriodRange(
  period: CategoryAnalyticsPeriod,
  now: Date,
  previous = false,
): [number, number] {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  if (period === 'week') {
    const end = Date.UTC(y, m, now.getUTCDate() + (previous ? -6 : 1));
    return [end - DAY_MS * 7, end];
  }
  if (period === 'month') {
    const startMonth = m + (previous ? -1 : 0);
    return [Date.UTC(y, startMonth, 1), Date.UTC(y, startMonth + 1, 1)];
  }
  const startYear = y - (previous ? 1 : 0);
  return [
    Date.UTC(startYear, 0, 1),
    previous ? Date.UTC(y, 0, 1) : Date.UTC(y, m, now.getUTCDate() + 1),
  ];
}

export function formatCategoryAnalyticsCompactDate(value: number): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(value);
}

export function deriveCategoryAnalyticsCurrencyOptions(
  categories: readonly AnalyticsCategory[],
  transactions: readonly AnalyticsTransaction[],
  defaultCurrency: string,
): string[] {
  return [
    ...new Set([
      defaultCurrency,
      ...categories.map((item) => item.currency),
      ...transactions.map((item) => item.currency),
    ]),
  ].filter(Boolean);
}

export function deriveCategoryAnalyticsViewModel(params: {
  categories: readonly AnalyticsCategory[];
  transactions: readonly AnalyticsTransaction[];
  defaultCurrency: string;
  period: CategoryAnalyticsPeriod;
  scope: CategoryAnalyticsScope;
  accountId: string;
  categoryId: string;
  currency: string;
  search: string;
  now?: Date;
}) {
  const {
    categories,
    transactions,
    defaultCurrency,
    period,
    scope,
    accountId,
    categoryId,
    currency,
    search,
  } = params;
  const now = params.now ?? new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const [startAt, endAt] = categoryAnalyticsPeriodRange(period, now);
  const [previousStartAt, previousEndAt] = categoryAnalyticsPeriodRange(period, now, true);

  const currencyOptions = deriveCategoryAnalyticsCurrencyOptions(
    categories,
    transactions,
    defaultCurrency,
  );

  const needle = search.trim().toLocaleLowerCase();
  const scopedCategories = categories.filter(
    (item) =>
      (categoryId === 'all' || item.id === categoryId) &&
      (scope !== 'expense' || item.kind === 'expense') &&
      (scope !== 'income' || item.kind === 'income') &&
      (scope !== 'with-limit' || item.monthlyLimitMinor !== undefined) &&
      item.name.toLocaleLowerCase().includes(needle),
  );
  const categoryById = new Map(scopedCategories.map((item) => [item.id, item]));
  const matchesAccount = (item: AnalyticsTransaction) =>
    accountId === 'all' || item.accountId === accountId;

  const isValid = (item: AnalyticsTransaction, from: number, until: number) =>
    item.status === 'posted' &&
    item.deletedAt === undefined &&
    (item.type === 'expense' || item.type === 'refund' || item.type === 'income') &&
    item.occurredAt >= from &&
    item.occurredAt < until &&
    item.currency === currency &&
    categoryById.has(item.categoryId ?? '') &&
    matchesAccount(item);

  const currentTx = transactions.filter((item) => isValid(item, startAt, endAt));
  const previousTx = transactions.filter((item) => isValid(item, previousStartAt, previousEndAt));

  const monthStart = Date.UTC(y, m, 1);
  const monthEnd = Date.UTC(y, m + 1, 1);
  const monthSpentByCategory = new Map<string, bigint>();
  for (const transaction of transactions) {
    const category = categoryById.get(transaction.categoryId ?? '');
    if (
      !category ||
      transaction.status !== 'posted' ||
      transaction.deletedAt !== undefined ||
      (transaction.type !== 'expense' && transaction.type !== 'refund') ||
      transaction.occurredAt < monthStart ||
      transaction.occurredAt >= monthEnd ||
      transaction.currency !== category.currency ||
      !matchesAccount(transaction)
    ) {
      continue;
    }
    monthSpentByCategory.set(
      category.id,
      (monthSpentByCategory.get(category.id) ?? 0n) +
        (transaction.type === 'refund' ? -transaction.amountMinor : transaction.amountMinor),
    );
  }

  const summarize = (rows: readonly AnalyticsTransaction[]) => {
    const perCategory = new Map<string, { spent: bigint; received: bigint; count: number }>();
    let spent = 0n;
    let received = 0n;
    for (const row of rows) {
      const key = row.categoryId ?? '';
      const value = perCategory.get(key) ?? { spent: 0n, received: 0n, count: 0 };
      value.count += 1;
      if (row.type === 'expense') {
        value.spent += row.amountMinor;
        spent += row.amountMinor;
      } else if (row.type === 'refund') {
        value.spent -= row.amountMinor;
        spent -= row.amountMinor;
      } else {
        value.received += row.amountMinor;
        received += row.amountMinor;
      }
      perCategory.set(key, value);
    }
    return { spent, received, perCategory };
  };

  const current = summarize(currentTx);
  const previous = summarize(previousTx);

  const rows = scopedCategories.map((category) => {
    const total = current.perCategory.get(category.id) ?? { spent: 0n, received: 0n, count: 0 };
    const prior = previous.perCategory.get(category.id)?.spent ?? 0n;
    const change = prior > 0n ? Number(((total.spent - prior) * 100n) / prior) : null;
    return {
      ...category,
      ...total,
      change,
      monthSpent: monthSpentByCategory.get(category.id) ?? 0n,
      limitMinor: category.monthlyLimitMinor,
    };
  });

  const expenseRows = rows
    .filter((item) => item.spent !== 0n)
    .sort((a, b) =>
      a.spent === b.spent ? a.name.localeCompare(b.name) : a.spent > b.spent ? -1 : 1,
    );
  const incomeRows = rows
    .filter((item) => item.received > 0n)
    .sort((a, b) =>
      a.received === b.received ? a.name.localeCompare(b.name) : a.received > b.received ? -1 : 1,
    );

  const limitsAtRisk = rows.filter(
    (item) =>
      item.limitMinor !== undefined &&
      item.limitMinor > 0n &&
      categoryAnalyticsPercent(item.monthSpent, item.limitMinor) >= (item.limitAlertPercent ?? 80),
  ).length;

  const expenseCount = rows.filter((item) => item.kind === 'expense').length;
  const average = expenseCount > 0 ? current.spent / BigInt(expenseCount) : 0n;

  // A donut cannot represent negative slices. Its legend and total describe only
  // positive net categories; the ranked list and performance table include refunds.
  const donutRows = expenseRows.filter((item) => item.spent > 0n);
  const donutTotal = donutRows.reduce((sum, item) => sum + item.spent, 0n);
  const donutLegendRows = donutRows.slice(0, 8);
  const donutOther = donutRows.slice(8).reduce((sum, item) => sum + item.spent, 0n);

  const monthlyBuckets = Array.from({ length: 6 }, (_, index) => {
    const from = Date.UTC(y, m - 5 + index, 1);
    const until = Date.UTC(y, m - 4 + index, 1);
    const values = scopedCategories
      .map((category) => ({
        category,
        amount: transactions
          .filter(
            (item) =>
              item.status === 'posted' &&
              item.deletedAt === undefined &&
              (item.type === 'expense' || item.type === 'refund') &&
              item.categoryId === category.id &&
              item.currency === currency &&
              matchesAccount(item) &&
              item.occurredAt >= from &&
              item.occurredAt < until,
          )
          .reduce(
            (sum, item) => sum + (item.type === 'refund' ? -item.amountMinor : item.amountMinor),
            0n,
          ),
      }))
      .filter((item) => item.amount !== 0n);
    return {
      key: from,
      label: new Intl.DateTimeFormat(undefined, { month: 'short' }).format(from),
      values,
      total: values.reduce((sum, item) => sum + item.amount, 0n),
    };
  });

  const monthlyCategories = scopedCategories
    .map((category) => ({
      category,
      total: monthlyBuckets.reduce(
        (sum, bucket) =>
          sum + (bucket.values.find((item) => item.category.id === category.id)?.amount ?? 0n),
        0n,
      ),
    }))
    .filter((item) =>
      monthlyBuckets.some((bucket) =>
        bucket.values.some((entry) => entry.category.id === item.category.id),
      ),
    )
    .sort((a, b) =>
      a.total === b.total
        ? a.category.name.localeCompare(b.category.name)
        : a.total > b.total
          ? -1
          : 1,
    )
    .slice(0, 6)
    .map((item) => item.category);

  const monthlyOtherValues = monthlyBuckets.map((bucket) =>
    bucket.values.reduce(
      (sum, item) =>
        sum +
        (monthlyCategories.some((category) => category.id === item.category.id) ? 0n : item.amount),
      0n,
    ),
  );

  const growing = [...rows]
    .filter((item) => item.change !== null && item.change > 0)
    .sort((a, b) => (b.change ?? 0) - (a.change ?? 0))[0];
  const mostActive = [...rows]
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)[0];
  const inactive = rows.find((item) => item.count === 0);
  const highestIncome = incomeRows[0];

  const periodLabel =
    period === 'week' ? 'this week' : period === 'year' ? 'this year' : 'this month';
  const periodRange = `${formatCategoryAnalyticsCompactDate(startAt)} – ${formatCategoryAnalyticsCompactDate(Math.max(startAt, endAt - 1))}`;
  const usageRows = rows
    .filter((item) => item.limitMinor !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
  const performanceRows = [...rows].sort((a, b) => a.name.localeCompare(b.name));

  return {
    startAt,
    endAt,
    previousStartAt,
    previousEndAt,
    currencyOptions,
    scopedCategories,
    current,
    previous,
    rows,
    expenseRows,
    incomeRows,
    limitsAtRisk,
    expenseCount,
    average,
    donutRows,
    donutTotal,
    donutLegendRows,
    donutOther,
    monthlyBuckets,
    monthlyCategories,
    monthlyOtherValues,
    growing,
    mostActive,
    inactive,
    highestIncome,
    periodLabel,
    periodRange,
    usageRows,
    performanceRows,
  };
}

export function useCategoryAnalyticsViewModel(params: {
  categories: readonly AnalyticsCategory[];
  transactions: readonly AnalyticsTransaction[];
  defaultCurrency: string;
}) {
  const [period, setPeriod] = useState<CategoryAnalyticsPeriod>('month');
  const [scope, setScope] = useState<CategoryAnalyticsScope>('all');
  const [accountId, setAccountId] = useState('all');
  const [categoryId, setCategoryId] = useState('all');
  const [currency, setCurrency] = useState(params.defaultCurrency);
  const [search, setSearch] = useState('');

  const currencyOptions = useMemo(
    () =>
      deriveCategoryAnalyticsCurrencyOptions(
        params.categories,
        params.transactions,
        params.defaultCurrency,
      ),
    [params.categories, params.defaultCurrency, params.transactions],
  );

  const derived = deriveCategoryAnalyticsViewModel({
    categories: params.categories,
    transactions: params.transactions,
    defaultCurrency: params.defaultCurrency,
    period,
    scope,
    accountId,
    categoryId,
    currency,
    search,
  });

  return {
    ...derived,
    currencyOptions,
    period,
    setPeriod,
    scope,
    setScope,
    accountId,
    setAccountId,
    categoryId,
    setCategoryId,
    currency,
    setCurrency,
    search,
    setSearch,
  };
}
