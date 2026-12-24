import { useState } from 'react';

export type CategoryDetailRecord = {
  id: string;
  name: string;
  icon?: string;
  kind: 'expense' | 'income';
  isSystem?: boolean;
  archivedAt?: number;
  monthlyLimitMinor?: bigint;
  limitCurrency?: string;
  /** Spending alert level for the limit, in percent (default 80). */
  limitAlertPercent?: number;
  updatedAt?: number;
};

export type CategoryDetailTransaction = {
  id: string;
  type: string;
  title: string;
  merchant?: string;
  account?: string;
  amountMinor: bigint;
  currency: string;
  occurredAt: number;
  hasTime?: boolean;
  status: string;
  deletedAt?: number;
  groupId?: string;
};

export type CategoryDetailProfile = {
  timezone?: string;
  defaultExpenseCategoryId?: string;
  defaultIncomeCategoryId?: string;
};

export type CategoryDetailScreenProps = {
  category: CategoryDetailRecord | null;
  profile?: CategoryDetailProfile | null;
  transactions: readonly CategoryDetailTransaction[];
  currency: string;
  loading?: boolean;
  error?: string;
  pending?: boolean;
  formError?: string | null;
  limitValue: string;
  /** Alert level input (percent); shown with the limit form when `onAlertChange` is given. */
  alertValue?: string;
  isDefaultExpense: boolean;
  isDefaultIncome: boolean;
  confirmingArchive: boolean;
  onBack: () => void;
  onAddTransaction: () => void;
  onOpenTransaction: (id: string) => void;
  onEditName: () => void;
  onIconChange: (value?: string) => void;
  onLimitChange: (value: string) => void;
  onAlertChange?: (value: string) => void;
  onSaveLimit: () => void;
  onClearLimit: () => void;
  onToggleDefault: (type: 'expense' | 'income') => void;
  onRequestArchive: () => void;
  /** `deleteTransactions`: also move the category's transactions to Trash. */
  onConfirmArchive: (deleteTransactions: boolean) => void;
  onCancelArchive: () => void;
};

export type CategoryDetailPeriod = 'week' | 'month' | 'year';
export type CategoryDetailChartType = 'expense' | 'income';
export type CategoryLimitToneKey = 'expense' | 'warning' | 'income';

export type CategoryDetailBucket = {
  label: string;
  key: number;
  value: bigint;
};

export type CategoryDetailMerchant = {
  name: string;
  amount: bigint;
  count: number;
};

const DAY_MS = 86_400_000;

export function categoryDetailDateRange(period: CategoryDetailPeriod, now: Date): [number, number] {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  if (period === 'week') {
    return [Date.UTC(y, m, now.getUTCDate() - 6), Date.UTC(y, m, now.getUTCDate() + 1)];
  }
  if (period === 'month') {
    return [Date.UTC(y, m, 1), Date.UTC(y, m + 1, 1)];
  }
  return [Date.UTC(y, 0, 1), Date.UTC(y, m, now.getUTCDate() + 1)];
}

export function categoryDetailAmountTotal(
  rows: readonly CategoryDetailTransaction[],
  type: CategoryDetailChartType,
  currency: string,
): bigint {
  return rows
    .filter(
      (row) =>
        (row.type === type || (type === 'expense' && row.type === 'refund')) &&
        row.currency === currency,
    )
    .reduce((sum, row) => sum + (row.type === 'refund' ? -row.amountMinor : row.amountMinor), 0n);
}

export function formatCategoryUpdatedDate(value?: number): string {
  return value
    ? new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(value)
    : 'Not available';
}

export function deriveCategoryDetailViewModel(params: {
  category: CategoryDetailRecord | null;
  transactions: readonly CategoryDetailTransaction[];
  currency: string;
  period: CategoryDetailPeriod;
  chartType: CategoryDetailChartType;
  now?: Date;
}) {
  const { category, transactions, currency, period, chartType } = params;
  const now = params.now ?? new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const [startAt, endAt] = categoryDetailDateRange(period, now);

  const validTransactions = transactions
    .filter((row) => row.status === 'posted' && row.deletedAt === undefined)
    .slice()
    .sort((a, b) => b.occurredAt - a.occurredAt);

  const inPeriod = validTransactions.filter(
    (row) => row.occurredAt >= startAt && row.occurredAt < endAt && row.currency === currency,
  );

  const monthStart = Date.UTC(y, m, 1);
  const monthEnd = Date.UTC(y, m + 1, 1);
  const inMonth = validTransactions.filter(
    (row) => row.occurredAt >= monthStart && row.occurredAt < monthEnd && row.currency === currency,
  );

  const spent = categoryDetailAmountTotal(inPeriod, 'expense', currency);
  const received = categoryDetailAmountTotal(inPeriod, 'income', currency);
  const monthlySpent = categoryDetailAmountTotal(inMonth, 'expense', currency);
  const monthlyIncome = categoryDetailAmountTotal(inMonth, 'income', currency);

  const monthlyLimit = category?.monthlyLimitMinor;
  const monthlySpendingTransactions = inMonth.filter(
    (row) => row.type === 'expense' || row.type === 'refund',
  );
  const averageExpense = monthlySpendingTransactions.length
    ? monthlySpent / BigInt(monthlySpendingTransactions.length)
    : 0n;
  const biggestExpense = monthlySpendingTransactions.reduce(
    (max, row) => (row.type === 'expense' && row.amountMinor > max ? row.amountMinor : max),
    0n,
  );

  const remaining = monthlyLimit === undefined ? undefined : monthlyLimit - monthlySpent;
  const remainingNote =
    remaining === undefined
      ? 'Set a monthly limit'
      : remaining < 0n
        ? 'Over monthly limit'
        : remaining === 0n
          ? 'Limit reached'
          : monthlyLimit! > 0n
            ? `${Number((remaining * 100n) / monthlyLimit!)}% left`
            : 'No limit available';

  const limitUsed =
    monthlyLimit && monthlyLimit > 0n
      ? Math.min(100, Number((monthlySpent * 100n) / monthlyLimit))
      : 0;
  const alertPercent = category?.limitAlertPercent ?? 80;
  const limitToneKey: CategoryLimitToneKey =
    monthlyLimit !== undefined && monthlyLimit > 0n && monthlySpent > monthlyLimit
      ? 'expense'
      : limitUsed >= alertPercent
        ? 'warning'
        : 'income';

  const buckets: CategoryDetailBucket[] = Array.from(
    { length: period === 'week' ? 7 : 12 },
    (_, index) => {
      if (period === 'year') {
        const start = Date.UTC(y, index, 1);
        const end = Date.UTC(y, index + 1, 1);
        return {
          label: new Intl.DateTimeFormat(undefined, { month: 'short' }).format(start),
          key: start,
          value: categoryDetailAmountTotal(
            inPeriod.filter((row) => row.occurredAt >= start && row.occurredAt < end),
            chartType,
            currency,
          ),
        };
      }
      if (period === 'week') {
        const start = Date.UTC(y, m, now.getUTCDate() - 6 + index);
        const end = start + DAY_MS;
        return {
          label: new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(start),
          key: start,
          value: categoryDetailAmountTotal(
            inPeriod.filter((row) => row.occurredAt >= start && row.occurredAt < end),
            chartType,
            currency,
          ),
        };
      }
      const totalDays = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const fromDay = Math.floor((index * totalDays) / 12) + 1;
      const toDay = Math.floor(((index + 1) * totalDays) / 12) + 1;
      const start = Date.UTC(y, m, fromDay);
      const end = Date.UTC(y, m, toDay);
      return {
        label: String(fromDay),
        key: start,
        value: categoryDetailAmountTotal(
          inPeriod.filter(
            (row) => row.occurredAt >= start && row.occurredAt < Math.max(end, start + DAY_MS),
          ),
          chartType,
          currency,
        ),
      };
    },
  );

  const merchantMap = new Map<string, { amount: bigint; count: number }>();
  for (const row of inPeriod) {
    if (row.type !== 'expense' && row.type !== 'refund') continue;
    const name = row.merchant?.trim() || row.title;
    const aggregate = merchantMap.get(name) ?? { amount: 0n, count: 0 };
    aggregate.amount += row.type === 'refund' ? -row.amountMinor : row.amountMinor;
    aggregate.count += 1;
    merchantMap.set(name, aggregate);
  }
  const topMerchants: CategoryDetailMerchant[] = [...merchantMap]
    .sort((left, right) =>
      left[1].amount === right[1].amount
        ? left[0].localeCompare(right[0])
        : left[1].amount > right[1].amount
          ? -1
          : 1,
    )
    .slice(0, 6)
    .map(([name, total]) => ({ name, amount: total.amount, count: total.count }));

  const periodLabel =
    period === 'week' ? 'This week' : period === 'year' ? 'This year' : 'This month';
  const dateUpdated = formatCategoryUpdatedDate(category?.updatedAt);

  return {
    startAt,
    endAt,
    validTransactions,
    inPeriod,
    inMonth,
    spent,
    received,
    monthlySpent,
    monthlyIncome,
    monthlyLimit,
    monthlySpendingTransactions,
    averageExpense,
    biggestExpense,
    remaining,
    remainingNote,
    limitUsed,
    alertPercent,
    limitToneKey,
    buckets,
    topMerchants,
    periodLabel,
    dateUpdated,
  };
}

export function useCategoryDetailViewModel(params: {
  category: CategoryDetailRecord | null;
  transactions: readonly CategoryDetailTransaction[];
  currency: string;
}) {
  const [period, setPeriod] = useState<CategoryDetailPeriod>('month');
  const [chartType, setChartType] = useState<CategoryDetailChartType>('expense');
  const [deleteWithTransactions, setDeleteWithTransactions] = useState(false);

  const derived = deriveCategoryDetailViewModel({
    category: params.category,
    transactions: params.transactions,
    currency: params.currency,
    period,
    chartType,
  });

  return {
    ...derived,
    period,
    setPeriod,
    chartType,
    setChartType,
    deleteWithTransactions,
    setDeleteWithTransactions,
  };
}
