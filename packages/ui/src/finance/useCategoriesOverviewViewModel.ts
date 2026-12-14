import { useMemo, useState } from 'react';
import { formatTransactionDate } from './datetime';
import { formatMinor } from './money';

export type CategoryOverviewItem = {
  id: string;
  name: string;
  icon?: string;
  kind: 'expense' | 'income';
  currency: string;
  monthSpentMinor: bigint;
  monthReceivedMinor: bigint;
  recentSpendMinor: bigint;
  monthlyLimitMinor?: bigint;
  /** Alert level for the limit, in percent (default 80). */
  limitAlertPercent?: number;
  transactionCount: number;
  lastActivityAt?: number;
};

export type CategoriesOverviewProps = {
  items: readonly CategoryOverviewItem[];
  defaultCurrency: string;
  loading?: boolean;
  error?: string;
  onOpenCategory: (id: string) => void;
  onAddCategory: () => void;
  onOpenAnalytics: () => void;
};

export type CategoryOverviewFilter = 'all' | 'expense' | 'income' | 'with-limit';

export const categoryOverviewFilters: readonly {
  value: CategoryOverviewFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'with-limit', label: 'With limit' },
];

export function categoryActivityDateLabel(timestamp?: number): string {
  if (timestamp === undefined) return 'No activity in last 30 days';
  return formatTransactionDate(timestamp, false, 'UTC');
}

export function deriveCategoriesOverviewSummary(
  items: readonly CategoryOverviewItem[],
  defaultCurrency: string,
) {
  return {
    total: items.length,
    limited: items.filter((item) => item.monthlyLimitMinor !== undefined).length,
    recentSpendMinor: items
      .filter((item) => item.currency === defaultCurrency)
      .reduce((total, item) => total + item.recentSpendMinor, 0n),
    inactive: items.filter((item) => item.lastActivityAt === undefined).length,
  };
}

export function filterCategoriesOverviewItems(
  items: readonly CategoryOverviewItem[],
  filter: CategoryOverviewFilter,
  query: string,
): CategoryOverviewItem[] {
  const needle = query.trim().toLocaleLowerCase();
  return items.filter((item) => {
    if (filter === 'expense' && item.kind !== 'expense') return false;
    if (filter === 'income' && item.kind !== 'income') return false;
    if (filter === 'with-limit' && item.monthlyLimitMinor === undefined) return false;
    return item.name.toLocaleLowerCase().includes(needle);
  });
}

export function deriveCategoriesOverviewViewModel(
  items: readonly CategoryOverviewItem[],
  defaultCurrency: string,
  filter: CategoryOverviewFilter = 'all',
  query = '',
) {
  const summary = deriveCategoriesOverviewSummary(items, defaultCurrency);
  const visible = filterCategoriesOverviewItems(items, filter, query);
  const recentSpendLabel = formatMinor(summary.recentSpendMinor, defaultCurrency);

  return {
    summary,
    visible,
    recentSpendLabel,
  };
}

export function useCategoriesOverviewViewModel(
  items: readonly CategoryOverviewItem[],
  defaultCurrency: string,
) {
  const [filter, setFilter] = useState<CategoryOverviewFilter>('all');
  const [query, setQuery] = useState('');
  const summary = useMemo(
    () => deriveCategoriesOverviewSummary(items, defaultCurrency),
    [defaultCurrency, items],
  );
  const visible = filterCategoriesOverviewItems(items, filter, query);
  const recentSpendLabel = formatMinor(summary.recentSpendMinor, defaultCurrency);

  return {
    filter,
    setFilter,
    query,
    setQuery,
    summary,
    visible,
    recentSpendLabel,
  };
}
