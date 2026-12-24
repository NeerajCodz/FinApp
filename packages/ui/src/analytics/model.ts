import {
  aggregateAnalytics,
  getAnalyticsRange,
  UNCATEGORIZED_ID,
  type AnalyticsBreakdownItem,
  type AnalyticsBucket,
  type AnalyticsPeriod,
  type AnalyticsTransaction,
} from '@convex/analytics/domain';
import { formatMinor } from '@convex/shared/money';
import { scaledMinor } from './chart-utils';

export type AnalyticsType = 'all' | 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';
export type AnalyticsCategoryChartType = 'donut' | 'bars';
export type AnalyticsDailyChartType = 'bars' | 'line';
export type AnalyticsOption = { value: string; label: string };
export type AnalyticsCustomRange = { startAt: number; endAt: number };
export type AnalyticsComputedRange = { startAt: number; endAt: number; previousStartAt: number };

export type AnalyticsTransactionRecord = AnalyticsTransaction & {
  id: string;
  transferAccountId?: string;
  groupId?: string;
  hasTime?: boolean;
};

export type AnalyticsCategoryRecord = {
  id: string;
  aliases?: readonly string[];
  name: string;
  icon?: string;
  archivedAt?: number;
  monthlyLimitMinor?: bigint;
  limitCurrency?: string;
  limitAlertPercent?: number;
};

export type AnalyticsAccountRecord = {
  id: string;
  aliases?: readonly string[];
  name: string;
  currency?: string;
  archivedAt?: number;
  includeInAnalytics?: boolean;
  balanceMinor?: bigint;
};

export type AnalyticsGroupRecord = {
  id: string;
  aliases?: readonly string[];
  name: string;
  currency?: string;
  archivedAt?: number;
};

export type AnalyticsSettlementRecord = {
  id: string;
  groupId?: string;
  amountMinor: bigint;
  currency?: string;
  occurredAt: number;
  status?: string;
  deletedAt?: number;
};

export type AnalyticsRecurringRuleRecord = {
  id: string;
  name: string;
  enabled: boolean;
  deletedAt?: number;
  frequency?: string;
  nextOccurrence?: number;
  template?: { amountMinor?: bigint; currency?: string; categoryId?: string; accountId?: string };
};

export type AnalyticsDashboardInput = {
  period: AnalyticsPeriod;
  range: AnalyticsComputedRange | null;
  referenceAt: number | null;
  currency: string;
  defaultCurrency: string;
  timeZone: string;
  accountFilter: string;
  categoryFilter: string;
  typeFilter: AnalyticsType;
  transactions: readonly AnalyticsTransactionRecord[];
  rangeTransactions?: readonly AnalyticsTransactionRecord[];
  categories: readonly AnalyticsCategoryRecord[];
  accounts: readonly AnalyticsAccountRecord[];
  groups: readonly AnalyticsGroupRecord[];
  settlements: readonly AnalyticsSettlementRecord[];
  recurringRules: readonly AnalyticsRecurringRuleRecord[];
  ready?: boolean;
  now?: number;
};

export const ANALYTICS_PERIOD_OPTIONS: { value: AnalyticsPeriod; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
];
export const ANALYTICS_CATEGORY_CHART_TYPES = [
  { value: 'donut', label: 'Donut' },
  { value: 'bars', label: 'Bars' },
] as const;
export const ANALYTICS_DAILY_CHART_TYPES = [
  { value: 'bars', label: 'Bars' },
  { value: 'line', label: 'Line' },
] as const;

export function entityIds(entity: { id: string; aliases?: readonly string[] }): string[] {
  return [...new Set([entity.id, ...(entity.aliases ?? [])].filter(Boolean))];
}

export function buildAliasMap<T extends { id: string; aliases?: readonly string[] }>(
  items: readonly T[],
): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) for (const id of entityIds(item)) map.set(id, item);
  return map;
}

export function spendingContribution(type: string, amountMinor: bigint): bigint {
  return type === 'expense' ? amountMinor : type === 'refund' ? -amountMinor : 0n;
}

export function computeAnalyticsRange(
  period: AnalyticsPeriod,
  referenceAt: number,
  timeZone: string,
  customRange: AnalyticsCustomRange | null,
): AnalyticsComputedRange {
  if (customRange) {
    const duration = customRange.endAt - customRange.startAt;
    return { ...customRange, previousStartAt: customRange.startAt - duration };
  }
  return getAnalyticsRange(period, referenceAt, timeZone);
}

export function formatRangeTitle(
  startAt: number,
  endAt: number,
  period: AnalyticsPeriod,
  timeZone: string,
): string {
  const date = new Intl.DateTimeFormat(undefined, {
    timeZone,
    ...(period === 'week'
      ? { month: 'short', day: 'numeric' }
      : period === 'month'
        ? { month: 'long', year: 'numeric' }
        : { year: 'numeric' }),
  });
  if (period === 'year') return date.format(startAt);
  const first = date.format(startAt);
  const last = date.format(Math.max(startAt, endAt - 1));
  return first === last ? first : `${first} – ${last}`;
}

export function formatCustomRangeTitle(startAt: number, endAt: number, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat(undefined, {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const first = formatter.format(startAt);
  const last = formatter.format(Math.max(startAt, endAt - 1));
  return first === last ? first : `${first} – ${last}`;
}

export function deriveCurrencyOptions(input: {
  defaultCurrency: string;
  selectedCurrency?: string;
  transactions: readonly AnalyticsTransactionRecord[];
  rangeTransactions?: readonly AnalyticsTransactionRecord[];
  accounts: readonly AnalyticsAccountRecord[];
  recurringRules: readonly AnalyticsRecurringRuleRecord[];
  groups: readonly AnalyticsGroupRecord[];
  settlements: readonly AnalyticsSettlementRecord[];
}): string[] {
  const set = new Set<string>();
  const add = (value?: string) => {
    if (value) set.add(value);
  };
  add(input.defaultCurrency);
  add(input.selectedCurrency);
  for (const r of input.rangeTransactions ?? []) add(r.currency);
  for (const r of input.transactions) add(r.currency);
  for (const r of input.accounts) add(r.currency);
  for (const r of input.recurringRules) add(r.template?.currency);
  for (const r of input.groups) add(r.currency);
  for (const r of input.settlements) add(r.currency);
  return [...set].sort();
}

export function deriveAccountOptions(
  accounts: readonly AnalyticsAccountRecord[],
  currency: string,
  defaultCurrency: string,
): AnalyticsOption[] {
  return accounts
    .filter(
      (a) => a.archivedAt === undefined && (a.currency ?? defaultCurrency) === currency && a.id,
    )
    .map((a) => ({ value: a.id, label: a.name }));
}

export function deriveCategoryOptions(
  categories: readonly AnalyticsCategoryRecord[],
): AnalyticsOption[] {
  return categories
    .filter((c) => c.archivedAt === undefined && c.id)
    .map((c) => ({ value: c.id, label: c.name }));
}

export function matchesAnalyticsAccount(
  record: { accountId?: string; transferAccountId?: string; type?: string },
  accountFilter: string,
  accountById: ReadonlyMap<string, AnalyticsAccountRecord>,
): boolean {
  const sourceId = record.accountId ?? '';
  const destinationId = record.type === 'transfer' ? (record.transferAccountId ?? '') : '';
  if (accountFilter === 'all') {
    return (
      accountById.get(sourceId)?.includeInAnalytics !== false ||
      Boolean(destinationId && accountById.get(destinationId)?.includeInAnalytics !== false)
    );
  }
  const account = accountById.get(accountFilter);
  const ids = account ? entityIds(account) : [accountFilter];
  return ids.includes(sourceId) || Boolean(destinationId && ids.includes(destinationId));
}

export function filterAnalyticsTransactions(
  transactions: readonly AnalyticsTransactionRecord[],
  filters: { accountFilter: string; categoryFilter: string; typeFilter: AnalyticsType },
  accountById: ReadonlyMap<string, AnalyticsAccountRecord>,
  categoryById: ReadonlyMap<string, AnalyticsCategoryRecord>,
): AnalyticsTransactionRecord[] {
  const cat =
    filters.categoryFilter !== 'all' ? categoryById.get(filters.categoryFilter) : undefined;
  const catIds = cat ? entityIds(cat) : [filters.categoryFilter];
  return transactions.filter(
    (tx) =>
      matchesAnalyticsAccount(tx, filters.accountFilter, accountById) &&
      (filters.categoryFilter === 'all' || catIds.includes(tx.categoryId ?? '')) &&
      (filters.typeFilter === 'all' || tx.type === filters.typeFilter),
  );
}

export function buildDailyChartSeries(
  buckets: readonly AnalyticsBucket[],
  period: AnalyticsPeriod,
  currency: string,
  timeZone: string,
  now = Date.now(),
) {
  const maxMinor = buckets.reduce((max, b) => (b.amountMinor > max ? b.amountMinor : max), 0n);
  const axisFmt = new Intl.DateTimeFormat(undefined, {
    timeZone,
    ...(period === 'year' ? { month: 'short' } : { day: 'numeric' }),
  });
  const detailFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone });
  const currentBucket = buckets.findIndex((b) => now >= b.startAt && now < b.endAt);
  return {
    hasNegativeBucket: buckets.some((b) => b.amountMinor < 0n),
    hasPositiveBucket: buckets.some((b) => b.amountMinor > 0n),
    negativeFallbackBuckets: buckets
      .filter((b) => b.amountMinor !== 0n)
      .map((b) => ({
        startAt: b.startAt,
        label: detailFmt.format(b.startAt),
        amountMinor: b.amountMinor,
      })),
    values: buckets.map((b) => scaledMinor(b.amountMinor, maxMinor)),
    labels: buckets.map((b) => axisFmt.format(b.startAt)),
    details: buckets.map((b) => detailFmt.format(b.startAt)),
    amounts: buckets.map((b) => formatMinor(b.amountMinor, currency)),
    highlightIndex: currentBucket >= 0 ? currentBucket : undefined,
  };
}

function formatComparison(spent: bigint, prev: bigint): string {
  if (prev === 0n)
    return spent === 0n ? 'No spending in either period' : 'No spending in the previous period';
  const delta = spent >= prev ? spent - prev : prev - spent;
  const denom = prev < 0n ? -prev : prev;
  return `${spent >= prev ? 'Up' : 'Down'} ${((delta * 100n) / denom).toString()}% vs previous period`;
}

export function deriveAnalyticsDashboard(input: AnalyticsDashboardInput) {
  const {
    period,
    range,
    referenceAt,
    currency,
    defaultCurrency,
    timeZone,
    accountFilter,
    categoryFilter,
    typeFilter,
    transactions,
    rangeTransactions = transactions,
    categories,
    accounts,
    groups,
    settlements,
    recurringRules,
    ready = true,
    now = Date.now(),
  } = input;

  const accountById = buildAliasMap(accounts);
  const categoryById = buildAliasMap(categories);
  const filtered = filterAnalyticsTransactions(
    rangeTransactions,
    { accountFilter, categoryFilter, typeFilter },
    accountById,
    categoryById,
  );
  const analytics =
    ready && range
      ? (() => {
          const agg = (start: number, end: number) =>
            aggregateAnalytics(
              filtered,
              categories,
              currency,
              period,
              start,
              end,
              timeZone,
              accounts,
            );
          const cur = agg(range.startAt, range.endAt);
          const prev = agg(range.previousStartAt, range.startAt);
          return {
            ...cur,
            netMinor: cur.incomeMinor - cur.spentMinor,
            previousSpentMinor: prev.spentMinor,
          };
        })()
      : null;

  const postedCurrentTransactions = range
    ? filtered.filter(
        (tx) =>
          tx.status === 'posted' &&
          tx.deletedAt === undefined &&
          tx.currency === currency &&
          tx.occurredAt >= range.startAt &&
          tx.occurredAt < range.endAt,
      )
    : [];

  const savingsRatePercent =
    analytics && analytics.incomeMinor !== 0n
      ? Number(((analytics.incomeMinor - analytics.spentMinor) * 1000n) / analytics.incomeMinor) /
        10
      : null;
  const dailyChart = buildDailyChartSeries(
    analytics?.buckets ?? [],
    period,
    currency,
    timeZone,
    now,
  );
  const catBreakdown = analytics?.categoryBreakdown ?? [];
  const hasNegativeCategory = catBreakdown.some((item) => item.amountMinor < 0n);
  const categoryChart = {
    hasNegativeCategory,
    values: catBreakdown.map((item) =>
      analytics && analytics.spentMinor > 0n
        ? Number((item.amountMinor * 10000n) / analytics.spentMinor) / 100
        : 0,
    ),
    labels: catBreakdown.map((item) => item.label),
    details: catBreakdown.map((item) =>
      analytics && !hasNegativeCategory && analytics.spentMinor > 0n
        ? `${Number((item.amountMinor * 1000n) / analytics.spentMinor) / 10}% of net spending`
        : 'Share unavailable when net spending is zero or negative',
    ),
    amounts: catBreakdown.map((item) => formatMinor(item.amountMinor, currency)),
  };

  const categoryCounts = new Map<string, number>();
  for (const tx of postedCurrentTransactions) {
    if (tx.type !== 'expense' && tx.type !== 'refund') continue;
    const key = categoryById.get(tx.categoryId ?? '')?.id ?? UNCATEGORIZED_ID;
    categoryCounts.set(key, (categoryCounts.get(key) ?? 0) + 1);
  }

  const preferredType = typeFilter === 'all' ? 'expense' : typeFilter;
  const topTransactions = postedCurrentTransactions
    .filter((tx) => tx.type === preferredType)
    .sort((a, b) => (a.amountMinor === b.amountMinor ? 0 : b.amountMinor > a.amountMinor ? 1 : -1))
    .slice(0, 5);

  const currencyGroups = groups.filter(
    (g) => g.archivedAt === undefined && g.id && (g.currency ?? defaultCurrency) === currency,
  );
  const currencyGroupIds = new Set(currencyGroups.flatMap(entityIds));
  const sharedTxs = postedCurrentTransactions.filter(
    (tx) =>
      (tx.type === 'expense' || tx.type === 'refund') &&
      typeof tx.groupId === 'string' &&
      currencyGroupIds.has(tx.groupId),
  );
  const sharedExpenseMinor = sharedTxs.reduce(
    (sum, tx) => sum + spendingContribution(tx.type, tx.amountMinor),
    0n,
  );
  const settlementsInRange = range
    ? settlements
        .filter((s) => {
          const gid = s.groupId ?? '';
          const g = currencyGroups.find((c) => entityIds(c).includes(gid));
          return (
            s.deletedAt === undefined &&
            s.status !== 'voided' &&
            currencyGroupIds.has(gid) &&
            (s.currency ?? g?.currency ?? defaultCurrency) === currency &&
            s.occurredAt >= range.startAt &&
            s.occurredAt < range.endAt
          );
        })
        .sort((a, b) => b.occurredAt - a.occurredAt)
    : [];
  const settlementsMinor = settlementsInRange.reduce((sum, s) => sum + s.amountMinor, 0n);
  const groupSummaries = currencyGroups.map((group) => {
    const aliases = entityIds(group);
    return {
      group,
      id: group.id,
      name: group.name,
      spentMinor: sharedTxs
        .filter((tx) => aliases.includes(tx.groupId ?? ''))
        .reduce((sum, tx) => sum + spendingContribution(tx.type, tx.amountMinor), 0n),
      settledMinor: settlementsInRange
        .filter((s) => aliases.includes(s.groupId ?? ''))
        .reduce((sum, s) => sum + s.amountMinor, 0n),
    };
  });

  const limitProgress =
    referenceAt === null
      ? []
      : (() => {
          const at = new Date(referenceAt);
          const monthStart = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1);
          const monthEnd = Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1);
          return categories
            .filter(
              (c) =>
                c.archivedAt === undefined &&
                c.monthlyLimitMinor !== undefined &&
                c.monthlyLimitMinor > 0n &&
                (c.limitCurrency ?? defaultCurrency) === currency,
            )
            .map((category) => {
              const keys = entityIds(category);
              const limitMinor = category.monthlyLimitMinor!;
              const spentMinor = transactions.reduce((sum, tx) => {
                if (
                  (tx.type !== 'expense' && tx.type !== 'refund') ||
                  tx.status !== 'posted' ||
                  tx.deletedAt !== undefined ||
                  tx.currency !== currency ||
                  tx.occurredAt < monthStart ||
                  tx.occurredAt >= monthEnd ||
                  !keys.includes(tx.categoryId ?? '') ||
                  !matchesAnalyticsAccount(tx, accountFilter, accountById)
                )
                  return sum;
                return sum + spendingContribution(tx.type, tx.amountMinor);
              }, 0n);
              return {
                category,
                id: category.id,
                name: category.name,
                icon: category.icon,
                spentMinor,
                limitMinor,
                alertPercent: category.limitAlertPercent ?? 80,
              };
            })
            .sort(
              (a, b) =>
                Number((b.spentMinor * 1000n) / b.limitMinor) -
                Number((a.spentMinor * 1000n) / a.limitMinor),
            );
        })();

  const monthDayFmt = new Intl.DateTimeFormat(undefined, {
    timeZone,
    month: 'short',
    day: 'numeric',
  });
  const ruleCurrency = (rule: AnalyticsRecurringRuleRecord) =>
    rule.template?.currency ??
    accountById.get(rule.template?.accountId ?? '')?.currency ??
    defaultCurrency;
  const recurringItems = recurringRules
    .filter(
      (rule) =>
        rule.enabled === true &&
        rule.deletedAt === undefined &&
        ruleCurrency(rule) === currency &&
        matchesAnalyticsAccount(
          { accountId: rule.template?.accountId },
          accountFilter,
          accountById,
        ),
    )
    .slice()
    .sort((a, b) => Number(a.nextOccurrence ?? 0) - Number(b.nextOccurrence ?? 0))
    .slice(0, 4)
    .map((rule) => ({
      rule,
      id: rule.id,
      name: rule.name,
      frequency: rule.frequency ?? 'Scheduled',
      amountMinor: rule.template?.amountMinor,
      currency: ruleCurrency(rule),
      nextOccurrence: rule.nextOccurrence,
      nextOccurrenceLabel:
        rule.nextOccurrence !== undefined
          ? monthDayFmt.format(rule.nextOccurrence)
          : 'Date unavailable',
    }));

  const activeAccounts = accounts
    .filter(
      (a) =>
        a.archivedAt === undefined &&
        a.id &&
        matchesAnalyticsAccount({ accountId: a.id }, accountFilter, accountById) &&
        (a.currency ?? defaultCurrency) === currency,
    )
    .map((account) => {
      const aliases = entityIds(account);
      const breakdown = analytics?.accountBreakdown.find((item) => aliases.includes(item.id));
      return {
        account,
        id: account.id,
        name: account.name,
        balanceMinor: account.balanceMinor,
        spentMinor: breakdown?.amountMinor ?? 0n,
        breakdown,
      };
    });

  return {
    analytics,
    postedCurrentTransactions,
    transactionCount: postedCurrentTransactions.length,
    comparison: analytics
      ? formatComparison(analytics.spentMinor, analytics.previousSpentMinor)
      : '',
    savingsRate: savingsRatePercent === null ? '—' : `${savingsRatePercent}%`,
    savingsRatePercent,
    dailyChart,
    categoryChart,
    categoryCounts,
    topTransactions,
    limitProgress,
    recurringItems,
    currencyGroups,
    groupSummaries,
    sharedExpenseMinor,
    settlementsMinor,
    activeAccounts,
    accountById,
    categoryById,
  };
}

export type AnalyticsDashboardModel = ReturnType<typeof deriveAnalyticsDashboard>;
export type AnalyticsDailyChartModel = ReturnType<typeof buildDailyChartSeries>;

const FORMULA_PREFIX = /^(?:[\t\r]|\s*[=+\-@])/;
const NEGATIVE_NUMBER = /^-\d+(\.\d+)?$/;

export function csvValue(value: unknown): string {
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'number') return String(value);
  const text = String(value ?? '');
  const safe = FORMULA_PREFIX.test(text) && !NEGATIVE_NUMBER.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const ANALYTICS_CSV_HEADERS = [
  'date',
  'type',
  'title',
  'merchant',
  'category',
  'account',
  'amount',
  'currency',
  'status',
] as const;

export function formatAnalyticsCsv(
  transactions: readonly AnalyticsTransactionRecord[],
  accountById: ReadonlyMap<string, AnalyticsAccountRecord>,
  categoryById: ReadonlyMap<string, AnalyticsCategoryRecord>,
): string {
  if (transactions.length === 0) return '';
  const rows = transactions.map((tx) => [
    tx.occurredAt ? new Date(tx.occurredAt).toISOString() : '',
    tx.type,
    tx.title ?? '',
    tx.merchant ?? '',
    categoryById.get(tx.categoryId ?? '')?.name ?? '',
    accountById.get(tx.accountId ?? '')?.name ?? '',
    formatMinor(tx.type === 'expense' ? -tx.amountMinor : tx.amountMinor, tx.currency),
    tx.currency,
    tx.status,
  ]);
  return [
    ANALYTICS_CSV_HEADERS.map(csvValue).join(','),
    ...rows.map((row) => row.map(csvValue).join(',')),
  ].join('\n');
}

export type { AnalyticsBreakdownItem };
export * from './breakdown';

type RawRecord = Record<string, unknown>;
const TX_TYPES = new Set(['expense', 'income', 'transfer', 'refund', 'adjustment']);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' ? v : undefined);

function rawIds(r: RawRecord): string[] {
  return [r.id, r._id, r.cloudId].filter((v): v is string => typeof v === 'string' && v.length > 0);
}

function asMinor(v: unknown): bigint | undefined {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return BigInt(Math.trunc(v));
  return typeof v === 'string' && /^-?\d+$/.test(v) ? BigInt(v) : undefined;
}

export function normalizeAnalyticsTransactions(
  records: readonly RawRecord[],
  defaultCurrency?: string,
): AnalyticsTransactionRecord[] {
  return records.flatMap((r) => {
    const id = rawIds(r)[0];
    const type = typeof r.type === 'string' && TX_TYPES.has(r.type) ? r.type : undefined;
    const amountMinor = asMinor(r.amountMinor);
    const currency = str(r.currency) ?? defaultCurrency;
    const occurredAt = num(r.occurredAt) ?? (defaultCurrency ? 0 : undefined);
    const status =
      r.status === 'pending' || r.status === 'voided' || r.status === 'posted'
        ? r.status
        : defaultCurrency
          ? 'posted'
          : undefined;
    if (
      !id ||
      !type ||
      amountMinor === undefined ||
      !currency ||
      occurredAt === undefined ||
      !status
    )
      return [];
    return [
      {
        id,
        type: type as AnalyticsTransaction['type'],
        status,
        amountMinor,
        currency,
        occurredAt,
        hasTime: r.hasTime === true,
        deletedAt: num(r.deletedAt),
        categoryId: str(r.categoryId),
        accountId: str(r.accountId),
        transferAccountId: str(r.transferAccountId),
        groupId: str(r.groupId),
        merchant: str(r.merchant),
        title: str(r.title),
      },
    ];
  });
}

export function normalizeAnalyticsCategories(
  records: readonly RawRecord[],
): AnalyticsCategoryRecord[] {
  return records.flatMap((r) => {
    const [id, ...aliases] = rawIds(r);
    const name = str(r.name);
    if (!id || !name) return [];
    return [
      {
        id,
        aliases,
        name,
        icon: str(r.icon),
        archivedAt: num(r.archivedAt),
        monthlyLimitMinor: asMinor(r.monthlyLimitMinor),
        limitCurrency: str(r.limitCurrency),
        limitAlertPercent: num(r.limitAlertPercent),
      },
    ];
  });
}

export function normalizeAnalyticsAccounts(
  records: readonly RawRecord[],
  options?: {
    formatName?: (name: string) => string;
    balanceFor?: (record: RawRecord, id: string, aliases: readonly string[]) => bigint | undefined;
  },
): AnalyticsAccountRecord[] {
  return records.flatMap((r) => {
    const [id, ...aliases] = rawIds(r);
    const rawName = str(r.name);
    if (!id || !rawName) return [];
    return [
      {
        id,
        aliases,
        name: options?.formatName ? options.formatName(rawName) : rawName,
        currency: str(r.currency),
        archivedAt: num(r.archivedAt),
        includeInAnalytics:
          typeof r.includeInAnalytics === 'boolean' ? r.includeInAnalytics : undefined,
        balanceMinor: options?.balanceFor
          ? options.balanceFor(r, id, aliases)
          : asMinor(r.currentBalance),
      },
    ];
  });
}

export function normalizeAnalyticsGroups(records: readonly RawRecord[]): AnalyticsGroupRecord[] {
  return records.flatMap((r) => {
    const [id, ...aliases] = rawIds(r);
    if (!id) return [];
    return [
      {
        id,
        aliases,
        name: str(r.name) ?? 'Shared group',
        currency: str(r.currency),
        archivedAt: num(r.archivedAt),
      },
    ];
  });
}

export function normalizeAnalyticsSettlements(
  records: readonly RawRecord[],
): AnalyticsSettlementRecord[] {
  return records.flatMap((r) => {
    const id = rawIds(r)[0];
    const amountMinor = asMinor(r.amountMinor);
    const occurredAt = num(r.occurredAt) ?? num(r.createdAt);
    if (!id || amountMinor === undefined || occurredAt === undefined) return [];
    return [
      {
        id,
        groupId: str(r.groupId),
        amountMinor,
        currency: str(r.currency),
        occurredAt,
        status: str(r.status),
        deletedAt: num(r.deletedAt),
      },
    ];
  });
}

export function normalizeAnalyticsRecurringRules(
  records: readonly RawRecord[],
): AnalyticsRecurringRuleRecord[] {
  return records.flatMap((r) => {
    const id = rawIds(r)[0];
    if (!id) return [];
    const tpl =
      r.template && typeof r.template === 'object' && !Array.isArray(r.template)
        ? (r.template as RawRecord)
        : undefined;
    return [
      {
        id,
        name: str(r.name) ?? 'Recurring payment',
        enabled: r.enabled === true,
        deletedAt: num(r.deletedAt),
        frequency: str(r.frequency),
        nextOccurrence: num(r.nextOccurrence),
        template: tpl
          ? {
              amountMinor: asMinor(tpl.amountMinor),
              currency: str(tpl.currency),
              categoryId: str(tpl.categoryId),
              accountId: str(tpl.accountId),
            }
          : undefined,
      },
    ];
  });
}
