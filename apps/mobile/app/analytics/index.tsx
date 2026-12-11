import React, { Component, useMemo, useState } from 'react';
import { Alert, Share, ScrollView, View } from 'react-native';
import {
  aggregateAnalytics,
  getAnalyticsCalendarDate,
  getAnalyticsCustomRange,
  getAnalyticsRange,
  UNCATEGORIZED_ID,
  type AnalyticsBreakdownItem,
  type AnalyticsPeriod,
} from '@convex/analytics/domain';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  AnalyticsChartPanel,
  AnalyticsFilters,
  AnalyticsHeader,
  AnalyticsSummary,
  BarChart,
  BreakdownDonut,
  CashFlowChart,
  SpendingLineChart,
} from '@finapp/ui/analytics';
import { Meter } from '@finapp/ui/charts';
import { FinanceEmptyState, TransactionRow } from '@finapp/ui/finance';
import { Button, Empty, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@/lib/money';
import { spendingContribution } from '@/lib/analytics-spending';
import { exportCsv } from '@/lib/export/csv';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import type { LocalRecord } from '@/local/repository';
import {
  analyticsEntities,
  displayAccountName,
  ledgerTransaction,
  recordId,
  recordIds,
  recordIndex,
  transactionRow,
} from '@/lib/ledger';
import { useLocalSync } from '@/providers/LocalSyncProvider';

const periodOptions = [
  { label: 'Week', value: 'week' },
  { label: 'Month', value: 'month' },
  { label: 'Year', value: 'year' },
];

type AnalyticsProps = { children: React.ReactNode };
type AnalyticsState = { hasError: boolean };
type AnalyticsType = 'all' | 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';

type FilterOption = { id: string; label: string };

class AnalyticsErrorBoundary extends Component<AnalyticsProps, AnalyticsState> {
  state: AnalyticsState = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError)
      return (
        <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
          <Typography variant="heading">Analytics couldn’t load</Typography>
          <Text>Check your saved data and try again.</Text>
          <Button onPress={() => this.setState({ hasError: false })}>Try again</Button>
        </View>
      );
    return this.props.children;
  }
}

const categoryChartTypes = [
  { value: 'donut', label: 'Donut' },
  { value: 'bars', label: 'Bars' },
] as const;
const dailyChartTypes = [
  { value: 'bars', label: 'Bars' },
  { value: 'line', label: 'Line' },
] as const;

/** Web's `finance-inline-link`: a small lime text link. */
function InlineLink({ label, onPress }: { label: string; onPress: () => void }) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
      style={({ pressed }) => ({ alignSelf: 'flex-start', opacity: pressed ? 0.65 : 1 })}
    >
      <Typography variant="small" style={{ color: tokens.primary }}>
        {label}
      </Typography>
    </Pressable>
  );
}

function rangeTitle(startAt: number, endAt: number, period: AnalyticsPeriod, timeZone: string) {
  const date = new Intl.DateTimeFormat('en-US', {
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

function customRangeTitle(startAt: number, endAt: number, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const first = formatter.format(startAt);
  const last = formatter.format(Math.max(startAt, endAt - 1));
  return first === last ? first : `${first} – ${last}`;
}

function localRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function chartValues(amounts: readonly bigint[]) {
  const maximum = amounts.reduce((largest, amount) => (amount > largest ? amount : largest), 0n);
  return amounts.map((amount) => (maximum > 0n ? Number((amount * 10000n) / maximum) / 10000 : 0));
}

function AnalyticsContent() {
  const [period, setPeriod] = useState<AnalyticsPeriod>('month');
  const [customRange, setCustomRange] = useState<{ startAt: number; endAt: number } | null>(null);
  const [referenceAt, setReferenceAt] = useState(() => Date.now());
  const [typeFilter, setTypeFilter] = useState<AnalyticsType>('all');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [categoryChartType, setCategoryChartType] = useState<'donut' | 'bars'>('donut');
  const [dailyChartType, setDailyChartType] = useState<'bars' | 'line'>('bars');
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId, fetchTransactionRange, isConnected } = useLocalSync();
  const profileState = useLocalRecords<LocalRecord>(userId, 'profile');
  const categoryState = useLocalRecords<LocalRecord>(userId, 'category');
  const accountState = useLocalRecords<LocalRecord>(userId, 'account');
  const recurringState = useLocalRecords<LocalRecord>(userId, 'recurringRule');
  const groupState = useLocalRecords<LocalRecord>(userId, 'group');
  const settlementState = useLocalRecords<LocalRecord>(userId, 'settlement');
  const transactionState = useLocalRecords<LocalRecord>(userId, 'transaction');
  const profile = profileState.data?.[0];
  const timeZone = typeof profile?.timezone === 'string' ? profile.timezone : 'UTC';
  const defaultCurrency =
    typeof profile?.defaultCurrency === 'string' ? profile.defaultCurrency : 'INR';
  const currency = currencyFilter || defaultCurrency;
  const range = useMemo(() => {
    if (customRange) {
      const duration = customRange.endAt - customRange.startAt;
      return { ...customRange, previousStartAt: customRange.startAt - duration };
    }
    return getAnalyticsRange(period, referenceAt, timeZone);
  }, [customRange, period, referenceAt, timeZone]);
  const rangeState = useLocalTransactionRange<LocalRecord>(
    userId,
    range.previousStartAt,
    range.endAt,
    fetchTransactionRange,
  );
  const currencyOptions = useMemo<FilterOption[]>(() => {
    const currencies = new Set<string>([defaultCurrency, currency]);
    const addCurrency = (value: unknown) => {
      if (typeof value === 'string' && value) currencies.add(value);
    };
    for (const record of rangeState.data ?? []) {
      addCurrency(ledgerTransaction(record)?.currency);
    }
    for (const record of transactionState.data ?? []) {
      addCurrency(ledgerTransaction(record)?.currency);
    }
    for (const record of accountState.data ?? []) addCurrency(record.currency);
    for (const record of recurringState.data ?? []) {
      addCurrency(localRecord(record.template)?.currency);
    }
    for (const record of groupState.data ?? []) addCurrency(record.currency);
    for (const record of settlementState.data ?? []) addCurrency(record.currency);
    return [...currencies].sort().map((code) => ({ id: code, label: code }));
  }, [
    accountState.data,
    defaultCurrency,
    currency,
    groupState.data,
    rangeState.data,
    transactionState.data,
    recurringState.data,
    settlementState.data,
  ]);
  const accounts = useMemo(() => recordIndex(accountState.data ?? []), [accountState.data]);
  const categories = useMemo(() => recordIndex(categoryState.data ?? []), [categoryState.data]);
  const accountOptions = useMemo<FilterOption[]>(
    () => [
      { id: 'all', label: 'All accounts' },
      ...(accountState.data ?? [])
        .filter(
          (account) =>
            account.archivedAt === undefined && (account.currency ?? defaultCurrency) === currency,
        )
        .flatMap((account) => {
          const id = recordId(account);
          return id && typeof account.name === 'string'
            ? [{ id, label: displayAccountName(account.name) }]
            : [];
        }),
    ],
    [accountState.data, currency, defaultCurrency],
  );
  const categoryOptions = useMemo<FilterOption[]>(
    () => [
      { id: 'all', label: 'All categories' },
      ...(categoryState.data ?? [])
        .filter((category) => category.archivedAt === undefined)
        .flatMap((category) => {
          const id = recordId(category);
          return id && typeof category.name === 'string' ? [{ id, label: category.name }] : [];
        }),
    ],
    [categoryState.data],
  );
  const filteredRecords = useMemo(() => {
    if (!rangeState.data) return [];
    return rangeState.data.filter((record) => {
      const transaction = ledgerTransaction(record);
      if (!transaction) return false;
      const account = accounts.get(transaction.accountId ?? '');
      const transferAccount =
        transaction.type === 'transfer' && typeof record.transferAccountId === 'string'
          ? accounts.get(record.transferAccountId)
          : undefined;
      if (accountFilter === 'all') {
        if (account?.includeInAnalytics === false) return false;
      } else if (
        recordId(account ?? {}) !== accountFilter &&
        recordId(transferAccount ?? {}) !== accountFilter
      ) {
        return false;
      }
      if (typeFilter !== 'all' && transaction.type !== typeFilter) return false;
      if (
        categoryFilter !== 'all' &&
        recordId(categories.get(transaction.categoryId ?? '') ?? {}) !== categoryFilter
      )
        return false;
      return true;
    });
  }, [rangeState.data, typeFilter, accountFilter, categoryFilter, accounts, categories]);
  const analytics = useMemo(() => {
    if (!profile || !categoryState.data || !accountState.data || !rangeState.data) return null;
    const transactions = filteredRecords.flatMap((record) => {
      const transaction = ledgerTransaction(record);
      return transaction ? [transaction] : [];
    });
    const categoriesForAnalytics = analyticsEntities(categoryState.data);
    const accountsForAnalytics = analyticsEntities(accountState.data);
    const current = aggregateAnalytics(
      transactions,
      categoriesForAnalytics,
      currency,
      period,
      range.startAt,
      range.endAt,
      timeZone,
      accountsForAnalytics,
    );
    const previous = aggregateAnalytics(
      transactions,
      categoriesForAnalytics,
      currency,
      period,
      range.previousStartAt,
      range.startAt,
      timeZone,
      accountsForAnalytics,
    );
    return { ...current, previousSpentMinor: previous.spentMinor };
  }, [
    profile,
    categoryState.data,
    accountState.data,
    rangeState.data,
    filteredRecords,
    currency,
    period,
    range,
    timeZone,
  ]);
  const currentRecords = useMemo(
    () =>
      filteredRecords.filter((record) => {
        const transaction = ledgerTransaction(record);
        return (
          transaction &&
          transaction.occurredAt >= range.startAt &&
          transaction.occurredAt < range.endAt
        );
      }),
    [filteredRecords, range.startAt, range.endAt],
  );
  const postedCurrentRecords = useMemo(
    () =>
      currentRecords.filter((record) => {
        const transaction = ledgerTransaction(record);
        return (
          transaction?.status === 'posted' &&
          transaction.deletedAt === undefined &&
          transaction.currency === currency
        );
      }),
    [currentRecords, currency],
  );
  const transactionCount = postedCurrentRecords.length;
  const exportRows = useMemo(
    () =>
      postedCurrentRecords.flatMap((record) => {
        const transaction = ledgerTransaction(record);
        if (!transaction) return [];
        const accountName = accounts.get(transaction.accountId ?? '')?.name;
        return [
          {
            date: new Date(transaction.occurredAt).toISOString(),
            type: transaction.type,
            title: transaction.title ?? '',
            merchant: transaction.merchant ?? '',
            category: categories.get(transaction.categoryId ?? '')?.name ?? '',
            account: typeof accountName === 'string' ? displayAccountName(accountName) : '',
            amount: formatMinor(
              transaction.type === 'expense' ? -transaction.amountMinor : transaction.amountMinor,
              transaction.currency,
            ),
            currency: transaction.currency,
          },
        ];
      }),
    [postedCurrentRecords, categories, accounts],
  );
  const exportAnalytics = () => {
    const csv = exportCsv(exportRows);
    if (!csv) {
      Alert.alert('Nothing to export', 'No posted transactions match this range and filter.');
      return;
    }
    void Share.share({ title: 'Analytics export', message: csv }).catch(() => {
      Alert.alert('Export failed', 'Your device could not open a share sheet.');
    });
  };
  const currencyGroupIds = useMemo(
    () =>
      new Set(
        (groupState.data ?? [])
          .filter(
            (group) =>
              group.archivedAt === undefined && (group.currency ?? defaultCurrency) === currency,
          )
          .flatMap(recordIds),
      ),
    [groupState.data, currency, defaultCurrency],
  );
  const groupExpenses = useMemo(
    () =>
      postedCurrentRecords.filter((record) => {
        const transaction = ledgerTransaction(record);
        return (
          transaction?.type === 'expense' &&
          typeof record.groupId === 'string' &&
          currencyGroupIds.has(record.groupId)
        );
      }),
    [postedCurrentRecords, currencyGroupIds],
  );
  const settlements = useMemo(
    () =>
      (settlementState.data ?? [])
        .filter((record) => {
          const at = typeof record.occurredAt === 'number' ? record.occurredAt : record.createdAt;
          const groupId = typeof record.groupId === 'string' ? record.groupId : '';
          return (
            typeof record.amountMinor === 'bigint' &&
            typeof at === 'number' &&
            currencyGroupIds.has(groupId) &&
            record.currency === currency &&
            at >= range.startAt &&
            at < range.endAt &&
            record.deletedAt === undefined &&
            record.status !== 'voided'
          );
        })
        .sort((left, right) => {
          const leftAt =
            typeof left.occurredAt === 'number' ? left.occurredAt : Number(left.createdAt);
          const rightAt =
            typeof right.occurredAt === 'number' ? right.occurredAt : Number(right.createdAt);
          return rightAt - leftAt;
        }),
    [settlementState.data, currency, range.startAt, range.endAt, currencyGroupIds],
  );
  const settlementsMinor = settlements.reduce(
    (sum, settlement) =>
      sum + (typeof settlement.amountMinor === 'bigint' ? settlement.amountMinor : 0n),
    0n,
  );
  const groups = (groupState.data ?? []).filter(
    (group) => group.archivedAt === undefined && (group.currency ?? defaultCurrency) === currency,
  );
  // Category limits are monthly: usage is this calendar month's (UTC, like the server).
  const limitProgress = useMemo(() => {
    const at = new Date(referenceAt);
    const startAt = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1);
    const endAt = Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1);
    return (categoryState.data ?? [])
      .filter(
        (category) =>
          category.archivedAt === undefined &&
          typeof category.monthlyLimitMinor === 'bigint' &&
          category.monthlyLimitMinor > 0n &&
          (typeof category.limitCurrency === 'string'
            ? category.limitCurrency
            : defaultCurrency) === currency,
      )
      .map((category) => {
        const keys = recordIds(category);
        const limitMinor = category.monthlyLimitMinor as bigint;
        const spentMinor = (transactionState.data ?? []).reduce((sum, record) => {
          const transaction = ledgerTransaction(record);
          if (
            !transaction ||
            (transaction.type !== 'expense' && transaction.type !== 'refund') ||
            transaction.status !== 'posted' ||
            transaction.deletedAt !== undefined ||
            transaction.currency !== currency ||
            (accountFilter === 'all'
              ? accounts.get(transaction.accountId ?? '')?.includeInAnalytics === false
              : recordId(accounts.get(transaction.accountId ?? '') ?? {}) !== accountFilter) ||
            transaction.occurredAt < startAt ||
            transaction.occurredAt >= endAt ||
            !keys.includes(transaction.categoryId ?? '')
          )
            return sum;
          return sum + spendingContribution(transaction.type, transaction.amountMinor);
        }, 0n);
        return {
          category,
          name: typeof category.name === 'string' ? category.name : 'Category',
          icon: typeof category.icon === 'string' ? category.icon : undefined,
          spentMinor,
          limitMinor,
          alertPercent:
            typeof category.limitAlertPercent === 'number' ? category.limitAlertPercent : 80,
        };
      })
      .sort(
        (left, right) =>
          Number((right.spentMinor * 1000n) / right.limitMinor) -
          Number((left.spentMinor * 1000n) / left.limitMinor),
      );
  }, [
    categoryState.data,
    currency,
    defaultCurrency,
    referenceAt,
    transactionState.data,
    accounts,
    accountFilter,
  ]);
  const recurringRules = (recurringState.data ?? [])
    .filter((rule) => rule.enabled === true && rule.deletedAt === undefined)
    .slice()
    .sort((left, right) => Number(left.nextOccurrence ?? 0) - Number(right.nextOccurrence ?? 0));
  const topTransactions = useMemo(() => {
    const preferredType = typeFilter === 'all' ? 'expense' : typeFilter;
    return postedCurrentRecords
      .filter((record) => ledgerTransaction(record)?.type === preferredType)
      .sort((left, right) => {
        const leftAmount = ledgerTransaction(left)?.amountMinor ?? 0n;
        const rightAmount = ledgerTransaction(right)?.amountMinor ?? 0n;
        return leftAmount === rightAmount ? 0 : rightAmount > leftAmount ? 1 : -1;
      })
      .slice(0, 5);
  }, [postedCurrentRecords, typeFilter]);
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const record of postedCurrentRecords) {
      const transaction = ledgerTransaction(record);
      if (transaction?.type !== 'expense' && transaction?.type !== 'refund') continue;
      const category = categories.get(transaction.categoryId ?? '');
      const key = category ? recordId(category) : UNCATEGORIZED_ID;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [postedCurrentRecords, categories]);
  const error =
    profileState.error ||
    categoryState.error ||
    accountState.error ||
    transactionState.error ||
    rangeState.error ||
    recurringState.error ||
    groupState.error ||
    settlementState.error;
  const hasRangeData = rangeState.covered || Boolean(rangeState.data?.length);
  const retry = () => {
    profileState.retry();
    categoryState.retry();
    accountState.retry();
    transactionState.retry();
    rangeState.retry();
    recurringState.retry();
    groupState.retry();
    settlementState.retry();
  };
  const navigate = (
    dimension: 'category' | 'account' | 'merchant',
    item: AnalyticsBreakdownItem,
  ) => {
    router.push({
      pathname: '/analytics/breakdown/[dimension]',
      params: {
        dimension,
        key: item.id,
        period,
        startAt: String(range.startAt),
        endAt: String(range.endAt),
        account: accountFilter,
        category: categoryFilter,
        type: typeFilter,
        currency,
      },
    });
  };
  const comparison = analytics
    ? analytics.previousSpentMinor === 0n
      ? analytics.spentMinor === 0n
        ? 'No spending in either period'
        : 'No spending in the previous period'
      : `${analytics.spentMinor >= analytics.previousSpentMinor ? 'Up' : 'Down'} ${(
          ((analytics.spentMinor >= analytics.previousSpentMinor
            ? analytics.spentMinor - analytics.previousSpentMinor
            : analytics.previousSpentMinor - analytics.spentMinor) *
            100n) /
          (analytics.previousSpentMinor < 0n
            ? -analytics.previousSpentMinor
            : analytics.previousSpentMinor)
        ).toString()}% vs previous period`
    : '';
  const savingsRate = analytics
    ? analytics.incomeMinor === 0n
      ? '—'
      : `${Number(((analytics.incomeMinor - analytics.spentMinor) * 1000n) / analytics.incomeMinor) / 10}%`
    : '—';
  const trendBuckets = analytics?.buckets ?? [];
  const trendAxisFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        ...(period === 'year' ? { month: 'short' } : { day: 'numeric' }),
      }),
    [period, timeZone],
  );
  const trendDetailFormatter = useMemo(
    () => new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone }),
    [timeZone],
  );
  const trendLabels = trendBuckets.map((bucket) => trendAxisFormatter.format(bucket.startAt));
  const trendDetails = trendBuckets.map((bucket) => trendDetailFormatter.format(bucket.startAt));
  const trendAmounts = trendBuckets.map((bucket) => formatMinor(bucket.amountMinor, currency));
  const categoryAmounts = (analytics?.categoryBreakdown ?? []).map((item) =>
    formatMinor(item.amountMinor, currency),
  );
  const categoryDetails = (analytics?.categoryBreakdown ?? []).map((item) =>
    analytics && analytics.spentMinor !== 0n
      ? `${Number((item.amountMinor * 1000n) / analytics.spentMinor) / 10}% of net spending`
      : 'Share unavailable when net spending is zero',
  );
  const currentBucket = trendBuckets.findIndex(
    (bucket) => Date.now() >= bucket.startAt && Date.now() < bucket.endAt,
  );
  const accountBalances = useMemo(() => {
    const balances = new Map<string, bigint>();
    for (const account of accountState.data ?? []) {
      const id = recordId(account);
      const openingBalance =
        typeof account.balanceMinor === 'bigint'
          ? account.balanceMinor
          : typeof account.openingBalanceMinor === 'bigint'
            ? account.openingBalanceMinor
            : undefined;
      if (!id || openingBalance === undefined) continue;
      const ids = new Set(recordIds(account));
      const optimisticDelta = (transactionState.data ?? []).reduce((sum, record) => {
        if (
          typeof record.clientUpdatedAt !== 'number' ||
          record.status !== 'posted' ||
          record.deletedAt !== undefined ||
          typeof record.amountMinor !== 'bigint'
        )
          return sum;
        const sourceId = typeof record.accountId === 'string' ? record.accountId : '';
        const destinationId =
          typeof record.transferAccountId === 'string' ? record.transferAccountId : '';
        const sourceDelta = ids.has(sourceId)
          ? record.type === 'expense' || record.type === 'transfer'
            ? -record.amountMinor
            : record.amountMinor
          : 0n;
        const destinationDelta =
          record.type === 'transfer' && ids.has(destinationId) ? record.amountMinor : 0n;
        return sum + sourceDelta + destinationDelta;
      }, 0n);
      balances.set(id, openingBalance + optimisticDelta);
    }
    return balances;
  }, [accountState.data, transactionState.data]);
  const sharedExpenseMinor = groupExpenses.reduce((sum, record) => {
    const transaction = ledgerTransaction(record);
    return sum + (transaction?.amountMinor ?? 0n);
  }, 0n);
  const recurringItems = recurringRules
    .filter((rule) => {
      const template = localRecord(rule.template);
      const templateCurrency =
        typeof template?.currency === 'string'
          ? template.currency
          : accounts.get(String(template?.accountId ?? ''))?.currency;
      return (
        (typeof templateCurrency === 'string' ? templateCurrency : defaultCurrency) === currency
      );
    })
    .slice(0, 4);
  const monthDay = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' });
  const activeAccounts = (accountState.data ?? []).filter(
    (account) =>
      account.archivedAt === undefined &&
      (accountFilter === 'all'
        ? account.includeInAnalytics !== false
        : recordId(account) === accountFilter) &&
      (account.currency ?? defaultCurrency) === currency,
  );
  const statusText = rangeState.refreshing
    ? 'Refreshing transactions…'
    : !isConnected
      ? 'Offline: results include only records saved on this device.'
      : error
        ? 'Showing saved data; this range may be incomplete.'
        : rangeState.covered
          ? 'Selected server date range loaded.'
          : 'Showing records saved on this device for this period.';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + 48,
        gap: 14,
      }}
      showsVerticalScrollIndicator={false}
    >
      <AnalyticsHeader
        onExport={exportAnalytics}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)' as never))}
      />
      <AnalyticsFilters
        periods={periodOptions}
        period={customRange ? undefined : period}
        onPeriodChange={(value) => {
          setPeriod(value as AnalyticsPeriod);
          setCustomRange(null);
          setReferenceAt(Date.now());
        }}
        rangeLabel={
          customRange
            ? customRangeTitle(customRange.startAt, customRange.endAt, timeZone)
            : rangeTitle(range.startAt, range.endAt, period, timeZone)
        }
        rangeStartDate={getAnalyticsCalendarDate(customRange?.startAt ?? range.startAt, timeZone)}
        rangeEndDate={getAnalyticsCalendarDate(
          customRange
            ? Math.max(customRange.startAt, customRange.endAt - 1)
            : Math.max(range.startAt, range.endAt - 1),
          timeZone,
        )}
        onRangeApply={(startDate, endDate) =>
          setCustomRange(getAnalyticsCustomRange(startDate, endDate, timeZone))
        }
        onPrevious={() => {
          if (customRange) {
            const duration = customRange.endAt - customRange.startAt;
            setCustomRange({ startAt: customRange.startAt - duration, endAt: customRange.startAt });
          } else {
            setReferenceAt(range.previousStartAt + 1);
          }
        }}
        onNext={() => {
          if (customRange) {
            const duration = customRange.endAt - customRange.startAt;
            setCustomRange({ startAt: customRange.endAt, endAt: customRange.endAt + duration });
          } else {
            setReferenceAt(range.endAt);
          }
        }}
        onToday={() => {
          setCustomRange(null);
          setReferenceAt(Date.now());
        }}
        canNavigate
        currency={currency}
        currencies={currencyOptions.map((item) => item.id)}
        onCurrencyChange={(value) => {
          setCurrencyFilter(value);
          setAccountFilter('all');
        }}
        account={accountFilter}
        accounts={accountOptions
          .filter((item) => item.id !== 'all')
          .map((item) => ({ value: item.id, label: item.label }))}
        onAccountChange={setAccountFilter}
        category={categoryFilter}
        categories={categoryOptions
          .filter((item) => item.id !== 'all')
          .map((item) => ({ value: item.id, label: item.label }))}
        onCategoryChange={setCategoryFilter}
        type={typeFilter}
        onTypeChange={(value) => setTypeFilter(value as AnalyticsType)}
      />
      <View
        accessibilityRole={error ? 'alert' : 'text'}
        style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
      >
        <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
          {statusText}
        </Typography>
        {!!error && (
          <Button size="sm" variant="outline" onPress={retry}>
            Retry
          </Button>
        )}
        {!!error && !(analytics && hasRangeData) && (
          <Typography variant="caption" style={{ color: tokens.destructive }}>
            Local finance data could not be loaded.
          </Typography>
        )}
      </View>
      {!userId || (profileState.data && !profile) ? (
        <Empty
          title="Analytics unavailable"
          description="Sign in to see your spending and income."
        />
      ) : (!analytics || !hasRangeData) && !error ? (
        <Typography variant="heading" accessibilityLabel="Loading analytics">
          Loading analytics…
        </Typography>
      ) : (
        analytics &&
        hasRangeData && (
          <>
            <AnalyticsSummary
              metrics={[
                {
                  label: 'Total Spent',
                  icon: 'spent',
                  value: formatMinor(analytics.spentMinor, currency),
                  color: tokens.expense,
                  detail: comparison,
                },
                {
                  label: 'Total Income',
                  icon: 'income',
                  value: formatMinor(analytics.incomeMinor, currency),
                  color: tokens.income,
                },
                {
                  label: 'Net Cash Flow',
                  icon: 'net',
                  value: formatMinor(analytics.incomeMinor - analytics.spentMinor, currency),
                  color:
                    analytics.incomeMinor >= analytics.spentMinor ? tokens.income : tokens.expense,
                },
                {
                  label: 'Savings Rate',
                  icon: 'savings',
                  value: savingsRate,
                  color: tokens.primary,
                },
                {
                  label: 'Transactions',
                  icon: 'transactions',
                  value: String(transactionCount),
                  color: tokens.foreground,
                },
              ]}
            />
            {transactionCount === 0 && (
              <View
                style={{
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: tokens.borderSubtle,
                  backgroundColor: tokens.card,
                }}
              >
                <FinanceEmptyState
                  kind="analytics"
                  title="No activity in this period"
                  description="Record a transaction to start seeing trends from your local finance data."
                  action={
                    <InlineLink
                      label="Add transaction"
                      onPress={() => router.push('/transaction/new' as never)}
                    />
                  }
                />
              </View>
            )}
            <AnalyticsChartPanel
              title="Cash flow"
              description="Select a period to inspect its activity"
            >
              {analytics.buckets.length ? (
                <CashFlowChart
                  buckets={analytics.buckets}
                  currency={currency}
                  timeZone={timeZone}
                  onSelectBucket={(bucket) =>
                    router.push({
                      pathname: '/(tabs)/activity',
                      params: {
                        period,
                        startAt: String(bucket.startAt),
                        endAt: String(bucket.endAt),
                      },
                    } as never)
                  }
                />
              ) : (
                <FinanceEmptyState
                  kind="analytics"
                  compact
                  title="No cash flow in this period"
                  description="Cash flow will appear when you record income or expenses in this period."
                />
              )}
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title="Spending by category"
              description={`Posted expenses less refunds · ${currency}`}
              chartType={categoryChartType}
              chartTypes={categoryChartTypes}
              onChartTypeChange={(value) => setCategoryChartType(value as 'donut' | 'bars')}
            >
              {analytics.categoryBreakdown.some((item) => item.amountMinor < 0n) ? (
                <View style={{ gap: 8 }}>
                  <Typography variant="caption">
                    Net category spending includes refunds; negative amounts are shown below.
                  </Typography>
                  {analytics.categoryBreakdown.map((item) => (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.label}, ${formatMinor(item.amountMinor, currency)}`}
                      onPress={() => navigate('category', item)}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        gap: 10,
                        opacity: pressed ? 0.2 : 1,
                      })}
                    >
                      <Typography variant="small" style={{ flex: 1 }}>
                        {item.label}
                      </Typography>
                      <Typography variant="small">
                        {formatMinor(item.amountMinor, currency)}
                      </Typography>
                    </Pressable>
                  ))}
                </View>
              ) : categoryChartType === 'donut' ? (
                <BreakdownDonut
                  items={analytics.categoryBreakdown}
                  totalMinor={analytics.spentMinor}
                  currency={currency}
                  iconForCategory={(id) => {
                    const icon = categories.get(id)?.icon;
                    return typeof icon === 'string' ? icon : undefined;
                  }}
                  onSelectItem={(item) => navigate('category', item)}
                />
              ) : analytics.categoryBreakdown.length ? (
                <BarChart
                  values={analytics.categoryBreakdown.map((item) =>
                    analytics.spentMinor > 0n
                      ? Number((item.amountMinor * 10000n) / analytics.spentMinor) / 100
                      : 0,
                  )}
                  labels={analytics.categoryBreakdown.map((item) => item.label)}
                  details={categoryDetails}
                  amounts={categoryAmounts}
                  orientation="horizontal"
                />
              ) : (
                <FinanceEmptyState
                  kind="analytics"
                  compact
                  title="No posted expenses"
                  description="Posted expenses in this period will appear here."
                />
              )}
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title="Daily spending"
              description={`${period === 'year' ? 'Monthly' : 'Daily'} expenses less refunds · ${currency}`}
              chartType={dailyChartType}
              chartTypes={dailyChartTypes}
              onChartTypeChange={(value) => setDailyChartType(value as 'bars' | 'line')}
            >
              {analytics.buckets.some((bucket) => bucket.amountMinor < 0n) ? (
                <View style={{ gap: 8 }}>
                  <Typography variant="caption">
                    Net spending includes refunds; negative periods are shown below.
                  </Typography>
                  {analytics.buckets
                    .filter((bucket) => bucket.amountMinor !== 0n)
                    .map((bucket) => (
                      <View
                        key={bucket.startAt}
                        style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}
                      >
                        <Typography variant="small">
                          {trendDetailFormatter.format(bucket.startAt)}
                        </Typography>
                        <Typography variant="small">
                          {formatMinor(bucket.amountMinor, currency)}
                        </Typography>
                      </View>
                    ))}
                </View>
              ) : analytics.buckets.some((bucket) => bucket.amountMinor > 0n) ? (
                dailyChartType === 'bars' ? (
                  <BarChart
                    values={chartValues(analytics.buckets.map((bucket) => bucket.amountMinor))}
                    labels={trendLabels}
                    details={trendDetails}
                    amounts={trendAmounts}
                    highlightIndex={currentBucket >= 0 ? currentBucket : undefined}
                  />
                ) : (
                  <SpendingLineChart
                    values={chartValues(analytics.buckets.map((bucket) => bucket.amountMinor))}
                    labels={[
                      trendBuckets[0]?.label ?? 'Start',
                      trendBuckets.at(-1)?.label ?? 'End',
                    ]}
                    xLabels={trendLabels}
                    details={trendDetails}
                    amounts={trendAmounts}
                  />
                )
              ) : (
                <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                  No daily spending in this period.
                </Typography>
              )}
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title="Accounts & balances"
              description={`Current balances and expense share · ${currency}`}
            >
              {accountState.loading || transactionState.loading ? (
                <Typography variant="small">Loading account balances…</Typography>
              ) : activeAccounts.length ? (
                <View>
                  {activeAccounts.map((account) => {
                    const id = recordId(account);
                    if (!id) return null;
                    const aliases = recordIds(account);
                    const balance = accountBalances.get(id);
                    const breakdown = analytics.accountBreakdown.find((item) =>
                      aliases.includes(item.id),
                    );
                    const spentMinor = breakdown?.amountMinor ?? 0n;
                    return (
                      <Pressable
                        key={id}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${String(account.name ?? 'Account')} account`}
                        onPress={() => {
                          if (balance === undefined && breakdown) {
                            navigate('account', breakdown);
                            return;
                          }
                          router.push({ pathname: '/account/[id]', params: { id } } as never);
                        }}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          paddingVertical: 7,
                          borderBottomWidth: 1,
                          borderColor: tokens.borderSubtle,
                          opacity: pressed ? 0.7 : 1,
                        })}
                      >
                        <View style={{ flex: 1, gap: 3 }}>
                          <Typography
                            variant="small"
                            numberOfLines={1}
                            style={{ color: tokens.foreground }}
                          >
                            {typeof account.name === 'string'
                              ? displayAccountName(account.name)
                              : 'Account'}
                          </Typography>
                          <Typography variant="caption">
                            {balance === undefined ? 'Net spending' : 'Balance'}
                          </Typography>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 3 }}>
                          <Typography variant="small" style={{ color: tokens.foreground }}>
                            {formatMinor(balance ?? spentMinor, currency)}
                          </Typography>
                          <Typography variant="caption">
                            {formatMinor(spentMinor, currency)} spent
                          </Typography>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <FinanceEmptyState
                  kind="account"
                  compact
                  title="No account activity"
                  description="Accounts in this currency will appear here."
                />
              )}
              <InlineLink label="All accounts" onPress={() => router.push('/accounts' as never)} />
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title="Category limits"
              description="Spent this month against each limit"
              action={
                <InlineLink label="View all" onPress={() => router.push('/categories' as never)} />
              }
            >
              {categoryState.loading ? (
                <Typography variant="small">Loading categories…</Typography>
              ) : limitProgress.length ? (
                <View style={{ gap: 14 }}>
                  {limitProgress.slice(0, 4).map((item) => {
                    const id = recordId(item.category);
                    return (
                      <Pressable
                        key={id || item.name}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${item.name}`}
                        onPress={() =>
                          id && router.push({ pathname: '/category/[id]', params: { id } } as never)
                        }
                        style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
                      >
                        <Meter
                          value={Number(item.spentMinor)}
                          max={Number(item.limitMinor)}
                          warnAt={item.alertPercent / 100}
                          label={`${item.icon ? `${item.icon} ` : ''}${item.name}`}
                          detail={`${formatMinor(item.spentMinor, currency)} of ${formatMinor(item.limitMinor, currency)}`}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <FinanceEmptyState
                  kind="budget"
                  compact
                  title="No category limits yet"
                  description="Set a monthly limit on a category to keep an eye on your plan."
                  action={
                    <InlineLink
                      label="Set a category limit"
                      onPress={() => router.push('/categories' as never)}
                    />
                  }
                />
              )}
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title="Recurring & subscriptions"
              description="Saved recurring payments"
              action={
                <InlineLink label="View all" onPress={() => router.push('/recurring' as never)} />
              }
            >
              {recurringState.loading ? (
                <Typography variant="small">Loading recurring payments…</Typography>
              ) : recurringState.error ? (
                <Typography variant="small" accessibilityRole="alert">
                  Recurring records could not be loaded.
                </Typography>
              ) : recurringItems.length ? (
                <View style={{ gap: 10 }}>
                  {recurringItems.map((rule) => {
                    const template = localRecord(rule.template);
                    const amount = template?.amountMinor;
                    const accountCurrency = accounts.get(
                      String(template?.accountId ?? ''),
                    )?.currency;
                    const ruleCurrency =
                      typeof template?.currency === 'string'
                        ? template.currency
                        : typeof accountCurrency === 'string'
                          ? accountCurrency
                          : defaultCurrency;
                    const next =
                      typeof rule.nextOccurrence === 'number' ? rule.nextOccurrence : undefined;
                    return (
                      <View
                        key={recordId(rule) || String(rule.name)}
                        style={{ flexDirection: 'row', gap: 10 }}
                      >
                        <View style={{ flex: 1, gap: 3 }}>
                          <Typography
                            variant="small"
                            numberOfLines={1}
                            style={{ color: tokens.foreground }}
                          >
                            {typeof rule.name === 'string' ? rule.name : 'Recurring payment'}
                          </Typography>
                          <Typography variant="caption">
                            {typeof rule.frequency === 'string' ? rule.frequency : 'Scheduled'}
                          </Typography>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 3 }}>
                          <Typography variant="small" style={{ color: tokens.foreground }}>
                            {typeof amount === 'bigint' ? formatMinor(amount, ruleCurrency) : '—'}
                          </Typography>
                          <Typography variant="caption">
                            {next ? monthDay.format(next) : 'Date unavailable'}
                          </Typography>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <FinanceEmptyState
                  kind="recurring"
                  compact
                  title="No recurring payments"
                  description="Enabled recurring records will be listed here."
                />
              )}
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title="Groups, splits & settlements"
              description="Shared records in this range"
              action={
                <InlineLink label="View groups" onPress={() => router.push('/groups' as never)} />
              }
            >
              {groupState.loading ? (
                <Typography variant="small">Loading groups…</Typography>
              ) : groupState.error ? (
                <Typography variant="small" accessibilityRole="alert">
                  Groups could not be loaded.
                </Typography>
              ) : groups.length ? (
                <View style={{ gap: 10 }}>
                  {groups.map((group) => {
                    const id = recordId(group);
                    const aliases = recordIds(group);
                    const amount = groupExpenses
                      .filter((record) => aliases.includes(String(record.groupId ?? '')))
                      .reduce(
                        (sum, record) => sum + (ledgerTransaction(record)?.amountMinor ?? 0n),
                        0n,
                      );
                    const settled = settlements
                      .filter((record) => aliases.includes(String(record.groupId ?? '')))
                      .reduce(
                        (sum, record) =>
                          sum + (typeof record.amountMinor === 'bigint' ? record.amountMinor : 0n),
                        0n,
                      );
                    return (
                      <Pressable
                        key={id}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${String(group.name ?? 'Shared group')}`}
                        onPress={() =>
                          id && router.push({ pathname: '/group/[id]', params: { id } } as never)
                        }
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          gap: 10,
                          opacity: pressed ? 0.75 : 1,
                        })}
                      >
                        <View style={{ flex: 1, gap: 3 }}>
                          <Typography
                            variant="small"
                            numberOfLines={1}
                            style={{ color: tokens.foreground }}
                          >
                            {typeof group.name === 'string' ? group.name : 'Shared group'}
                          </Typography>
                          <Typography variant="caption">Gross shared expenses</Typography>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 3 }}>
                          <Typography variant="small" style={{ color: tokens.foreground }}>
                            {formatMinor(amount, currency)}
                          </Typography>
                          <Typography variant="caption">
                            Settled {formatMinor(settled, currency)}
                          </Typography>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <FinanceEmptyState
                  kind="group"
                  compact
                  title="No shared groups"
                  description="Group activity will appear after you join or create a group."
                />
              )}
              <Typography variant="caption">
                Total gross shared expenses {formatMinor(sharedExpenseMinor, currency)} ·
                settlements {formatMinor(settlementsMinor, currency)}
              </Typography>
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title={typeFilter === 'income' ? 'Top income' : 'Top transactions'}
              description={
                typeFilter === 'income'
                  ? 'Highest posted income in this period'
                  : 'Highest posted expenses in this period'
              }
            >
              {topTransactions.length ? (
                topTransactions.map((record) => {
                  const row = transactionRow(record, accounts, categories, timeZone);
                  const id = recordId(record);
                  return row && id ? (
                    <TransactionRow
                      key={id}
                      {...row}
                      onPress={() => router.push({ pathname: '/transaction/[id]', params: { id } })}
                    />
                  ) : null;
                })
              ) : (
                <FinanceEmptyState
                  kind="transaction"
                  compact
                  title={typeFilter === 'income' ? 'No income yet' : 'No expenses yet'}
                  description={`Posted ${typeFilter === 'income' ? 'income' : 'expenses'} in this period will appear here.`}
                />
              )}
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title="Top merchants"
              description={`Posted expenses less refunds · ${currency}`}
            >
              {analytics.merchantBreakdown.length ? (
                <View style={{ gap: 4 }}>
                  {analytics.merchantBreakdown.slice(0, 7).map((item) => (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.label}, ${formatMinor(item.amountMinor, currency)}`}
                      onPress={() => navigate('merchant', item)}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        minHeight: 36,
                        opacity: pressed ? 0.65 : 1,
                      })}
                    >
                      <Typography
                        variant="small"
                        numberOfLines={1}
                        style={{ flex: 1, color: tokens.foreground }}
                      >
                        {item.label}
                      </Typography>
                      <Typography variant="small" style={{ color: tokens.foreground }}>
                        {formatMinor(item.amountMinor, currency)}
                      </Typography>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <FinanceEmptyState
                  kind="transaction"
                  compact
                  title="No merchant totals"
                  description="Merchant totals will appear when expenses are recorded in this range."
                />
              )}
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title="Category breakdown"
              description="Counts and share of selected-range spend"
            >
              {analytics.categoryBreakdown.length ? (
                <View>
                  {analytics.categoryBreakdown.map((item, index) => {
                    const count = categoryCounts.get(item.id) ?? 0;
                    const share =
                      analytics.spentMinor !== 0n
                        ? Number((item.amountMinor * 1000n) / analytics.spentMinor) / 10
                        : null;
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${item.label} category, ${formatMinor(item.amountMinor, currency)}, ${share === null ? 'share unavailable' : `${share}% of net spending`}`}
                        onPress={() => navigate('category', item)}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          paddingVertical: 6,
                          borderBottomWidth: 1,
                          borderColor: tokens.borderSubtle,
                          opacity: pressed ? 0.7 : 1,
                        })}
                      >
                        <Typography variant="caption" style={{ width: 24, color: tokens.primary }}>
                          {String(index + 1).padStart(2, '0')}
                        </Typography>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Typography
                            variant="small"
                            numberOfLines={1}
                            style={{ color: tokens.foreground }}
                          >
                            {item.label}
                          </Typography>
                          <Typography variant="caption">
                            {count} transactions ·{' '}
                            {share === null ? 'share unavailable' : `${share}%`}
                          </Typography>
                        </View>
                        <Typography variant="small" style={{ color: tokens.foreground }}>
                          {formatMinor(item.amountMinor, currency)}
                        </Typography>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <FinanceEmptyState
                  kind="category"
                  compact
                  title="No category totals"
                  description="Category totals will appear when categorized expenses are recorded."
                />
              )}
            </AnalyticsChartPanel>
          </>
        )
      )}
    </ScrollView>
  );
}

export default function AnalyticsScreen() {
  return (
    <AnalyticsErrorBoundary>
      <AnalyticsContent />
    </AnalyticsErrorBoundary>
  );
}
