import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityActions,
  ActivityFilters,
  ActivityHeader,
  ActivityStatus,
  ActivitySummary,
  ActivityTopCategories,
  ActivityTransactionList,
  getActivityComparisonRange,
  type ActivityCategoryItem,
  type ActivityTransactionItem,
} from '@finapp/ui/activity';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { Empty, Text, useTheme } from '@finapp/ui/native';
import {
  collectAvailableCurrencies,
  compareTransactionAmounts,
  formatActivityAccountLabel,
  normalizeCurrencyCode,
  resolveActiveCurrency,
  resolveTrashRetentionDays,
  trashMoveDescription,
  useActiveCurrency,
} from '@finapp/ui/finance';
import { layoutTokens } from '@finapp/ui/tokens';

import {
  getAnalyticsCalendarDate,
  getAnalyticsCustomRange,
  getAnalyticsDayRange,
  getAnalyticsRange,
  type AnalyticsPeriod,
} from '@convex/analytics/domain';
import { filterActivity, type ActivityFilter, type ActivityKind } from '@convex/activity/domain';
import { formatMinor } from '@/lib/money';
import { spendingContribution } from '@/lib/analytics-spending';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';
import {
  displayAccountName,
  ledgerTransaction,
  recordId,
  recordIndex,
  transactionRow,
} from '@/lib/ledger';
import { useLocalSync } from '@/providers/LocalSyncProvider';

type Range = { startAt: number; endAt: number; label: string };
type ActivityPeriod = AnalyticsPeriod | 'all';
type QuickRange = 'Today' | 'This week' | 'This month' | 'Last month' | 'All time';

const filters: ActivityFilter[] = ['All', 'Expenses', 'Income', 'Transfers', 'Groups'];
const periodPresets = [
  { value: 'period:week', label: 'Week' },
  { value: 'period:month', label: 'Month' },
  { value: 'period:year', label: 'Year' },
  { value: 'quick:Today', label: 'Today' },
  { value: 'quick:This week', label: 'This week' },
  { value: 'quick:This month', label: 'This month' },
  { value: 'quick:Last month', label: 'Last month' },
  { value: 'period:all', label: 'All time' },
];

function scalarParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatRange(range: Range, timeZone: string) {
  if (range.label) return range.label;
  const formatter = new Intl.DateTimeFormat(undefined, {
    timeZone,
    month: 'short',
    day: 'numeric',
  });
  const first = formatter.format(range.startAt);
  const last = formatter.format(Math.max(range.startAt, range.endAt - 1));
  return first === last ? first : `${first} – ${last}`;
}

export default function ActivityScreen() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<ActivityFilter>('All');
  const [period, setPeriod] = useState<ActivityPeriod>('month');
  const [customRange, setCustomRange] = useState<Range | null>(null);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [referenceAt] = useState(() => Date.now());
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletePending, setDeletePending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const params = useLocalSearchParams<{
    period?: string | string[];
    startAt?: string | string[];
    endAt?: string | string[];
  }>();
  const routePeriod = scalarParam(params.period);
  const routeStart = scalarParam(params.startAt);
  const routeEnd = scalarParam(params.endAt);
  useEffect(() => {
    if (!routeStart || !routeEnd || !/^\d+$/.test(routeStart) || !/^\d+$/.test(routeEnd)) return;
    const startAt = Number(routeStart);
    const endAt = Number(routeEnd);
    if (!Number.isSafeInteger(startAt) || !Number.isSafeInteger(endAt) || endAt <= startAt) return;
    if (routePeriod === 'week' || routePeriod === 'month' || routePeriod === 'year')
      setPeriod(routePeriod);
    setCustomRange({ startAt, endAt, label: '' });
  }, [routePeriod, routeStart, routeEnd]);

  const { userId, fetchTransactionRange, isConnected } = useLocalSync();
  const profileState = useLocalRecords<LocalRecord>(userId, 'profile');
  const accountState = useLocalRecords<LocalRecord>(userId, 'account');
  const categoryState = useLocalRecords<LocalRecord>(userId, 'category');
  const settingsState = useLocalRecords<LocalRecord>(userId, 'settings');
  const profile = profileState.data?.[0];
  const defaultCurrency =
    typeof profile?.defaultCurrency === 'string' ? profile.defaultCurrency : 'INR';
  const timeZone = typeof profile?.timezone === 'string' ? profile.timezone : 'UTC';
  const range = useMemo<Range>(() => {
    if (customRange) return customRange;
    if (period === 'all') return { startAt: 0, endAt: referenceAt + 1, label: 'All time' };
    const selected = getAnalyticsRange(period, referenceAt, timeZone);
    return { startAt: selected.startAt, endAt: selected.endAt, label: '' };
  }, [customRange, period, referenceAt, timeZone]);
  const comparisonRange = useMemo(
    () => getActivityComparisonRange(period, customRange, referenceAt, timeZone),
    [customRange, period, referenceAt, timeZone],
  );
  const rangeState = useLocalTransactionRange<LocalRecord>(
    userId,
    range.startAt,
    range.endAt,
    fetchTransactionRange,
  );
  const { activeCurrency, setActiveCurrency } = useActiveCurrency();
  const availableCurrencies = useMemo(
    () =>
      collectAvailableCurrencies({
        defaultCurrency,
        accounts: accountState.data ?? [],
        transactions: rangeState.data ?? [],
      }),
    [accountState.data, defaultCurrency, rangeState.data],
  );
  const currency = resolveActiveCurrency(activeCurrency, availableCurrencies, defaultCurrency);
  const multiCurrency = availableCurrencies.length > 1;
  const previousRangeState = useLocalTransactionRange<LocalRecord>(
    comparisonRange ? userId : null,
    comparisonRange?.startAt ?? 0,
    comparisonRange?.endAt ?? 0,
    fetchTransactionRange,
  );
  const accounts = useMemo(() => recordIndex(accountState.data ?? []), [accountState.data]);
  const categories = useMemo(() => recordIndex(categoryState.data ?? []), [categoryState.data]);
  const handleCurrencyChange = (nextCurrency: string) => {
    setActiveCurrency(nextCurrency);
    if (accountFilter !== 'all') {
      const selectedAccount = accounts.get(accountFilter);
      const selectedCurrency = normalizeCurrencyCode(selectedAccount?.currency);
      if (selectedCurrency && selectedCurrency !== nextCurrency) {
        setAccountFilter('all');
      }
    }
  };
  const handleAccountChange = (nextAccountId: string) => {
    setAccountFilter(nextAccountId);
    if (nextAccountId !== 'all') {
      const selectedAccount = accounts.get(nextAccountId);
      const selectedCurrency = normalizeCurrencyCode(selectedAccount?.currency);
      if (selectedCurrency && selectedCurrency !== currency) {
        setActiveCurrency(selectedCurrency);
      }
    }
  };

  const filterRecordsForBounds = useCallback(
    (source: readonly LocalRecord[] | undefined, startAt: number, endAt: number) => {
      if (!source) return [];
      const records = new Map(source.map((record) => [recordId(record), record]));
      const rows = source.flatMap((record) => {
        const transaction = ledgerTransaction(record);
        const id = recordId(record);
        if (
          !transaction ||
          !id ||
          transaction.deletedAt !== undefined ||
          transaction.occurredAt < startAt ||
          transaction.occurredAt >= endAt
        )
          return [];
        const kind: ActivityKind =
          record.groupId && transaction.type === 'expense' ? 'group' : transaction.type;
        return [
          {
            id,
            ownerId: userId ?? '',
            kind,
            occurredAt: transaction.occurredAt,
            merchant: transaction.merchant,
            amountMinor: transaction.amountMinor,
          },
        ];
      });
      const needle = query.trim().toLocaleLowerCase();
      return filterActivity(rows, filter)
        .filter((row) => {
          const record = records.get(row.id);
          const transaction = record ? ledgerTransaction(record) : null;
          if (!record || !transaction) return false;
          if (transaction.currency !== currency) return false;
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
          if (
            categoryFilter !== 'all' &&
            recordId(categories.get(transaction.categoryId ?? '') ?? {}) !== categoryFilter
          )
            return false;
          if (!needle) return true;
          const accountName = accounts.get(transaction.accountId ?? '')?.name;
          return [
            transaction.title,
            transaction.merchant,
            categories.get(transaction.categoryId ?? '')?.name,
            typeof accountName === 'string' ? displayAccountName(accountName) : undefined,
            transaction.amountMinor.toString(),
            formatMinor(transaction.amountMinor, transaction.currency),
          ].some((value) =>
            String(value ?? '')
              .toLocaleLowerCase()
              .includes(needle),
          );
        })
        .sort((a, b) => b.occurredAt - a.occurredAt)
        .map((row) => records.get(row.id)!);
    },
    [accountFilter, accounts, categories, categoryFilter, currency, filter, query, userId],
  );

  const visible = useMemo(
    () => filterRecordsForBounds(rangeState.data, range.startAt, range.endAt),
    [filterRecordsForBounds, range.endAt, range.startAt, rangeState.data],
  );
  const previousVisible = useMemo(() => {
    if (!comparisonRange || !previousRangeState.covered) return undefined;
    return filterRecordsForBounds(
      previousRangeState.data,
      comparisonRange.startAt,
      comparisonRange.endAt,
    );
  }, [
    comparisonRange,
    filterRecordsForBounds,
    previousRangeState.covered,
    previousRangeState.data,
  ]);

  // Posted (not pending or voided) rows drive the totals, exactly like the web page.
  const posted = useMemo(
    () =>
      visible.flatMap((record) => {
        const transaction = ledgerTransaction(record);
        return transaction && transaction.status !== 'pending' && transaction.status !== 'voided'
          ? [transaction]
          : [];
      }),
    [visible],
  );
  const totals = useMemo(
    () =>
      posted.reduce(
        (sum, transaction) => {
          if (transaction.type === 'income') {
            sum.income += transaction.amountMinor;
            sum.incomeCount += 1;
          }
          if (transaction.type === 'expense') sum.expenseCount += 1;
          sum.expenses += spendingContribution(transaction.type, transaction.amountMinor);
          sum.count += 1;
          return sum;
        },
        { income: 0n, expenses: 0n, count: 0, expenseCount: 0, incomeCount: 0 },
      ),
    [posted],
  );
  const previousTotals = useMemo(() => {
    if (!previousVisible) return undefined;
    return previousVisible.reduce<{ income: bigint; expenses: bigint }>(
      (sum, record) => {
        const transaction = ledgerTransaction(record);
        if (!transaction || transaction.status === 'pending' || transaction.status === 'voided')
          return sum;
        if (transaction.type === 'income') sum.income += transaction.amountMinor;
        sum.expenses += spendingContribution(transaction.type, transaction.amountMinor);
        return sum;
      },
      { income: 0n, expenses: 0n },
    );
  }, [previousVisible]);
  const selectableIds = useMemo(
    () =>
      new Set(
        visible.flatMap((record) => {
          const id = recordId(record);
          return id && record.ownerId === userId && record.groupId === undefined ? [id] : [];
        }),
      ),
    [userId, visible],
  );
  useEffect(() => {
    setSelectedIds((current) => {
      const next = current.filter((id) => selectableIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [selectableIds]);
  const deleteSelected = () => {
    if (!userId || deletePending || selectedIds.length === 0) return;
    const count = selectedIds.length;
    Alert.alert(
      `Move ${count} ${count === 1 ? 'transaction' : 'transactions'} to Trash?`,
      trashMoveDescription('transactions', resolveTrashRetentionDays(settingsState)),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Move to Trash',
          style: 'destructive',
          onPress: () => {
            setDeletePending(true);
            setActionError(null);
            void Promise.all(
              selectedIds.map(async (id) => {
                if (!selectableIds.has(id)) throw new Error('Transaction is not deletable.');
                const record = visible.find((candidate) => recordId(candidate) === id);
                if (!record) throw new Error('Transaction is unavailable.');
                await commitLocalWrite(
                  userId,
                  'transaction',
                  'transaction.delete',
                  { ...record, deletedAt: Date.now() },
                  { transactionId: id },
                  { recordId: id },
                );
              }),
            )
              .then(() => setSelectedIds([]))
              .catch((cause: unknown) =>
                setActionError(describeSyncError(cause, 'Could not delete transactions.')),
              )
              .finally(() => setDeletePending(false));
          },
        },
      ],
    );
  };
  const metricSparks = useMemo(() => {
    const recent = posted.slice(0, 5).reverse();
    const valuesFor = (kind: 'spent' | 'income' | 'net' | 'count') => {
      const values = recent.map((transaction) => {
        if (kind === 'count') return 1n;
        if (kind === 'spent')
          return spendingContribution(transaction.type, transaction.amountMinor);
        if (kind === 'income') return transaction.type === 'income' ? transaction.amountMinor : 0n;
        if (transaction.type === 'income' || transaction.type === 'refund')
          return transaction.amountMinor;
        if (transaction.type === 'expense') return -transaction.amountMinor;
        return 0n;
      });
      const largest = values.reduce((max, value) => {
        const absolute = value < 0n ? -value : value;
        return absolute > max ? absolute : max;
      }, 0n);
      return values.map((value) => {
        const absolute = value < 0n ? -value : value;
        return largest > 0n ? Math.max(8, Number((absolute * 100n) / largest)) : 0;
      });
    };
    return {
      spent: valuesFor('spent'),
      income: valuesFor('income'),
      net: valuesFor('net'),
      count: valuesFor('count'),
    };
  }, [posted]);

  const categoryItems = useMemo<ActivityCategoryItem[]>(() => {
    const byCategory = new Map<string, bigint>();
    let total = 0n;
    for (const transaction of posted) {
      if (transaction.type !== 'expense' && transaction.type !== 'refund') continue;
      const id = transaction.categoryId ?? '__uncategorized__';
      const spending = spendingContribution(transaction.type, transaction.amountMinor);
      byCategory.set(id, (byCategory.get(id) ?? 0n) + spending);
      total += spending;
    }
    return [...byCategory]
      .sort(([, a], [, b]) => (a === b ? 0 : a > b ? -1 : 1))
      .slice(0, 5)
      .map(([id, amount]) => {
        const category = categories.get(id);
        return {
          id,
          name:
            typeof category?.name === 'string'
              ? category.name
              : id === '__uncategorized__'
                ? 'Uncategorized'
                : 'Category',
          icon: typeof category?.icon === 'string' ? category.icon : '•',
          amount: formatMinor(amount, currency),
          share: total !== 0n ? Number((amount * 1000n) / total) / 10 : NaN,
        };
      });
  }, [posted, categories, currency]);

  const transactionItems = useMemo<ActivityTransactionItem[]>(
    () =>
      visible.flatMap((record) => {
        const row = transactionRow(record, accounts, categories, timeZone);
        const id = recordId(record);
        if (!row || !id) return [];
        return [
          {
            id,
            title: row.title,
            category: row.category ?? 'Uncategorized',
            categoryIcon: row.categoryIcon,
            account: row.account,
            merchant: row.merchant,
            date: row.date,
            amountMinor: row.amountMinor,
            currency: row.currency,
            type: row.type,
          },
        ];
      }),
    [visible, accounts, categories, timeZone],
  );

  const error = profileState.error || accountState.error || categoryState.error || rangeState.error;
  const ready =
    !!profile &&
    !!accountState.data &&
    !!categoryState.data &&
    !!rangeState.data &&
    (rangeState.covered || rangeState.data.length > 0);
  const retry = () => {
    profileState.retry();
    accountState.retry();
    categoryState.retry();
    rangeState.retry();
  };

  const setQuickRange = (name: QuickRange) => {
    if (name === 'Today') {
      setCustomRange({ ...getAnalyticsDayRange(Date.now(), timeZone), label: 'Today' });
      return;
    }
    if (name === 'All time') {
      setPeriod('all');
      setCustomRange(null);
      return;
    }
    if (name === 'This week') {
      setPeriod('week');
      setCustomRange(null);
      return;
    }
    const monthRange = getAnalyticsRange('month', referenceAt, timeZone);
    setPeriod('month');
    setCustomRange(
      name === 'Last month'
        ? { startAt: monthRange.previousStartAt, endAt: monthRange.startAt, label: 'Last month' }
        : null,
    );
  };

  if (!userId || (profileState.data && !profile))
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: tokens.background,
          padding: 20,
          paddingTop: insets.top + 16,
        }}
      >
        <Empty
          title="Activity unavailable"
          description={
            userId ? 'Your local profile could not be found.' : 'Sign in to see your ledger.'
          }
        />
      </View>
    );

  const pickerStartAt = customRange?.startAt ?? referenceAt;
  const pickerEndAt = customRange
    ? Math.max(customRange.startAt, customRange.endAt - 1)
    : pickerStartAt;
  const rangeLabel = formatRange(range, timeZone);
  const net = totals.income - totals.expenses;
  const statusMessage = rangeState.refreshing
    ? 'Refreshing activity…'
    : error
      ? !isConnected
        ? 'Offline: showing transactions already saved on this device.'
        : 'Some saved records could not be loaded.'
      : '';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + layoutTokens.sectionGap,
        gap: 13,
      }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <ActivityHeader
        query={query}
        onQueryChange={setQuery}
        onClearQuery={() => setQuery('')}
        onOpenAnalytics={() => router.push('/analytics' as never)}
      />
      <ActivityFilters
        rangeLabel={rangeLabel}
        rangeStartDate={getAnalyticsCalendarDate(pickerStartAt, timeZone)}
        rangeEndDate={getAnalyticsCalendarDate(pickerEndAt, timeZone)}
        presets={periodPresets}
        period={customRange ? undefined : `period:${period}`}
        onPresetSelect={(value) => {
          const [kind, selected] = value.split(':');
          if (kind === 'period') {
            setPeriod(selected as ActivityPeriod);
            setCustomRange(null);
          } else if (kind === 'quick') setQuickRange(selected as QuickRange);
        }}
        onRangeApply={(startDate, endDate) => {
          setPeriod('month');
          setCustomRange({ ...getAnalyticsCustomRange(startDate, endDate, timeZone), label: '' });
        }}
        filters={filters.map((value) => ({ value, label: value }))}
        filter={filter}
        onFilterChange={(value) => setFilter(value as ActivityFilter)}
        accounts={(accountState.data ?? [])
          .filter(
            (record) =>
              record.archivedAt === undefined &&
              record.trashedAt === undefined &&
              record.purgingAt === undefined,
          )
          .flatMap((record) => {
            const id = recordId(record);
            return id && typeof record.name === 'string'
              ? [
                  {
                    id,
                    label: formatActivityAccountLabel(
                      displayAccountName(record.name),
                      record.currency,
                      multiCurrency,
                    ),
                  },
                ]
              : [];
          })}
        account={accountFilter}
        onAccountChange={handleAccountChange}
        currencies={availableCurrencies}
        currency={currency}
        onCurrencyChange={handleCurrencyChange}
        categories={(categoryState.data ?? [])
          .filter((record) => record.archivedAt === undefined)
          .flatMap((record) => {
            const id = recordId(record);
            return id && typeof record.name === 'string' ? [{ id, label: record.name }] : [];
          })}
        category={categoryFilter}
        onCategoryChange={setCategoryFilter}
      />

      {!!statusMessage && (
        <ActivityStatus
          message={statusMessage}
          alert={Boolean(error)}
          onRetry={error ? retry : undefined}
        />
      )}

      {ready && (
        <ActivitySummary
          metrics={[
            {
              label: 'Total Spent',
              icon: 'spent',
              value: formatMinor(totals.expenses, currency),
              color: tokens.expense,
              spark: metricSparks.spent,
              delta: comparisonRange
                ? compareTransactionAmounts(
                    totals.expenses,
                    previousTotals?.expenses,
                    true,
                    comparisonRange.periodLabel,
                  )
                : null,
            },
            {
              label: 'Total Income',
              icon: 'income',
              value: formatMinor(totals.income, currency),
              color: tokens.income,
              spark: metricSparks.income,
              delta: comparisonRange
                ? compareTransactionAmounts(
                    totals.income,
                    previousTotals?.income,
                    false,
                    comparisonRange.periodLabel,
                  )
                : null,
            },
            {
              label: 'Net',
              icon: 'net',
              value: formatMinor(net, currency),
              color: net >= 0n ? tokens.income : tokens.expense,
              spark: metricSparks.net,
              delta: comparisonRange
                ? compareTransactionAmounts(
                    net,
                    previousTotals ? previousTotals.income - previousTotals.expenses : undefined,
                    false,
                    comparisonRange.periodLabel,
                  )
                : null,
            },
            {
              label: 'Transactions',
              icon: 'transactions',
              value: String(totals.count),
              color: tokens.foreground,
              spark: metricSparks.count,
              subtitle: `${totals.expenseCount} expenses · ${totals.incomeCount} income`,
            },
          ]}
        />
      )}

      <Text
        style={{
          alignSelf: 'flex-end',
          marginTop: -5,
          color: tokens.foregroundMuted,
          fontSize: 12,
          lineHeight: 17,
        }}
      >
        {rangeLabel} · {currency}
      </Text>

      <ActivityTransactionList
        items={transactionItems}
        loading={!ready && !error}
        query={query}
        onSelect={(id) => router.push({ pathname: '/transaction/[id]', params: { id } })}
        selectableIds={selectableIds}
        selectedIds={selectedIds}
        onToggleSelect={(id) =>
          setSelectedIds((current) =>
            current.includes(id) ? current.filter((selected) => selected !== id) : [...current, id],
          )
        }
        onClearSelection={() => setSelectedIds([])}
        onDeleteSelected={deleteSelected}
        deletePending={deletePending}
        actionError={actionError}
      />
      <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ActivityActions onOpenAnalytics={() => router.push('/analytics' as never)} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ActivityTopCategories
            items={categoryItems}
            rangeLabel={rangeLabel}
            onSelect={(id) =>
              categories.has(id)
                ? router.push({
                    pathname: '/category/[id]',
                    params: { id: recordId(categories.get(id)!) || id },
                  } as never)
                : router.push('/analytics' as never)
            }
          />
        </View>
      </View>
    </ScrollView>
  );
}
