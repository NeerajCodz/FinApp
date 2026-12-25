import {
  aggregateAnalytics,
  UNASSIGNED_ACCOUNT_ID,
  UNCATEGORIZED_ID,
  UNSPECIFIED_MERCHANT,
  type AnalyticsBreakdownItem,
  type AnalyticsPeriod,
} from '@convex/analytics/domain';
import {
  buildAliasMap,
  filterAnalyticsTransactions,
  type AnalyticsAccountRecord,
  type AnalyticsCategoryRecord,
  type AnalyticsTransactionRecord,
  type AnalyticsType,
} from './model';

export type AnalyticsBreakdownDimension = 'category' | 'account' | 'merchant';
type ScalarParam = string | readonly string[] | undefined;

export type AnalyticsBreakdownRawQuery = {
  dimension?: ScalarParam;
  key?: ScalarParam;
  period?: ScalarParam;
  startAt?: ScalarParam;
  endAt?: ScalarParam;
  currency?: ScalarParam;
  account?: ScalarParam;
  category?: ScalarParam;
  type?: ScalarParam;
};

export type AnalyticsBreakdownQuery = {
  valid: boolean;
  dimension?: AnalyticsBreakdownDimension;
  dimensionTitle: string;
  key: string;
  period?: AnalyticsPeriod;
  startAt: number;
  endAt: number;
  currency: string;
  accountFilter: string;
  categoryFilter: string;
  typeFilter: AnalyticsType;
};

export type AnalyticsBreakdownResult = {
  item: AnalyticsBreakdownItem | undefined;
  rows: readonly AnalyticsTransactionRecord[];
  spentMinor: bigint;
  sharePercent: number | null;
  categoryIcon?: string;
};

const VALID_TYPES = new Set<AnalyticsType>([
  'all',
  'expense',
  'income',
  'transfer',
  'refund',
  'adjustment',
]);

const scalar = (value: ScalarParam) =>
  Array.isArray(value) ? value[0] : typeof value === 'string' ? value : undefined;

export function getBreakdownDimensionTitle(dimension: string | undefined): string {
  return dimension === 'category' ? 'Category' : dimension === 'account' ? 'Account' : 'Merchant';
}

export function parseBreakdownQuery(
  raw: AnalyticsBreakdownRawQuery | null,
  defaultCurrency: string,
): AnalyticsBreakdownQuery {
  const dimensionRaw = scalar(raw?.dimension);
  const dimension =
    dimensionRaw === 'category' || dimensionRaw === 'account' || dimensionRaw === 'merchant'
      ? dimensionRaw
      : undefined;
  const key = scalar(raw?.key) ?? '';
  const periodRaw = scalar(raw?.period);
  const period =
    periodRaw === 'week' || periodRaw === 'month' || periodRaw === 'year' ? periodRaw : undefined;
  const startRaw = scalar(raw?.startAt);
  const endRaw = scalar(raw?.endAt);
  const startAt = startRaw && /^\d+$/.test(startRaw) ? Number(startRaw) : NaN;
  const endAt = endRaw && /^\d+$/.test(endRaw) ? Number(endRaw) : NaN;
  const typeRaw = scalar(raw?.type) ?? 'all';
  return {
    valid:
      Boolean(key) &&
      dimension !== undefined &&
      period !== undefined &&
      Number.isSafeInteger(startAt) &&
      Number.isSafeInteger(endAt) &&
      startAt >= 0 &&
      endAt > startAt,
    dimension,
    dimensionTitle: getBreakdownDimensionTitle(dimensionRaw),
    key,
    period,
    startAt,
    endAt,
    currency: scalar(raw?.currency) || defaultCurrency,
    accountFilter: scalar(raw?.account) || 'all',
    categoryFilter: scalar(raw?.category) || 'all',
    typeFilter: VALID_TYPES.has(typeRaw as AnalyticsType) ? (typeRaw as AnalyticsType) : 'all',
  };
}

export function computeBreakdownSharePercent(
  amountMinor: bigint,
  spentMinor: bigint,
): number | null {
  if (amountMinor < 0n || spentMinor <= 0n || amountMinor > spentMinor) return null;
  return Number((amountMinor * 1000n) / spentMinor) / 10;
}

export function resolveAnalyticsBreakdown(input: {
  query: AnalyticsBreakdownQuery;
  transactions: readonly AnalyticsTransactionRecord[];
  categories: readonly AnalyticsCategoryRecord[];
  accounts: readonly AnalyticsAccountRecord[];
  timeZone: string;
  ready?: boolean;
}): AnalyticsBreakdownResult | null {
  const { query, transactions, categories, accounts, timeZone, ready = true } = input;
  if (!ready || !query.valid || !query.dimension || !query.period) return null;
  const accountById = buildAliasMap(accounts);
  const categoryById = buildAliasMap(categories);
  const filtered = filterAnalyticsTransactions(
    transactions,
    {
      accountFilter: query.accountFilter,
      categoryFilter: query.categoryFilter,
      typeFilter: query.typeFilter,
    },
    accountById,
    categoryById,
  );
  const summary = aggregateAnalytics(
    filtered,
    categories,
    query.currency,
    query.period,
    query.startAt,
    query.endAt,
    timeZone,
    accounts,
  );
  const items =
    query.dimension === 'category'
      ? summary.categoryBreakdown
      : query.dimension === 'account'
        ? summary.accountBreakdown
        : summary.merchantBreakdown;
  const item = items.find((entry) => entry.id === query.key);
  const rows = filtered
    .filter((tx) => {
      if (
        (tx.type !== 'expense' && tx.type !== 'refund') ||
        tx.status !== 'posted' ||
        tx.deletedAt !== undefined ||
        tx.currency !== query.currency ||
        tx.occurredAt < query.startAt ||
        tx.occurredAt >= query.endAt
      )
        return false;
      const resolved =
        query.dimension === 'category'
          ? (categoryById.get(tx.categoryId ?? '')?.id ?? UNCATEGORIZED_ID)
          : query.dimension === 'account'
            ? (accountById.get(tx.accountId ?? '')?.id ?? UNASSIGNED_ACCOUNT_ID)
            : tx.merchant?.trim() || UNSPECIFIED_MERCHANT;
      return resolved === query.key;
    })
    .sort((a, b) => b.occurredAt - a.occurredAt);
  return {
    item,
    rows,
    spentMinor: summary.spentMinor,
    sharePercent: item ? computeBreakdownSharePercent(item.amountMinor, summary.spentMinor) : null,
    categoryIcon: query.dimension === 'category' ? categoryById.get(query.key)?.icon : undefined,
  };
}
