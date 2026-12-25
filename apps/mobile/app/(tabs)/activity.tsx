import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityFilters,
  ActivityHeader,
  ActivityStatus,
  ActivitySummary,
  ActivityTopCategories,
  ActivityTransactionList,
  getActivityComparisonRange,
  type ActivityCategoryItem,
} from '@finapp/ui/activity';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { Button, Empty, useTheme } from '@finapp/ui/native';
import {
  collectAvailableCurrencies,
  compareTransactionAmounts,
  FinanceEmptyState,
  formatActivityAccountLabel,
  normalizeCurrencyCode,
  resolveActiveCurrency,
  resolveTrashRetentionDays,
  trashMoveDescription,
  useActiveCurrency,
} from '@finapp/ui/finance';

import {
  getAnalyticsCalendarDate,
  getAnalyticsCustomRange,
  getAnalyticsDayRange,
  getAnalyticsRange,
  type AnalyticsPeriod,
} from '@convex/analytics/domain';
import { formatMinor } from '@/lib/money';
import { spendingContribution } from '@/lib/analytics-spending';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';
import { displayAccountName, recordId, recordIndex } from '@/lib/ledger';
import {
  activityTypeOptions,
  buildActivityTimelineItems,
  filterActivityTimeline,
  type ActivityFilter,
} from '@/lib/activityTimeline';
import { useLocalSync } from '@/providers/LocalSyncProvider';

type Range = { startAt: number; endAt: number; label: string };
type ActivityPeriod = AnalyticsPeriod | 'all';
type QuickRange = 'Today' | 'Last month' | 'Last 3 months';

const periodPresets = [
  { value: 'quick:Today', label: 'Today' },
  { value: 'period:week', label: 'This week' },
  { value: 'period:month', label: 'This month' },
  { value: 'quick:Last month', label: 'Last month' },
  { value: 'quick:Last 3 months', label: 'Last 3 months' },
  { value: 'period:year', label: 'This year' },
  { value: 'period:all', label: 'All time' },
];

const openTransaction = (id: string) =>
  router.push({ pathname: '/transaction/[id]', params: { id } });

function scalarParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatRange(range: Range, timeZone: string, period?: ActivityPeriod) {
  if (range.label) return range.label;
  const formatter = new Intl.DateTimeFormat(undefined, {
    timeZone,
    ...(period === 'month'
      ? { month: 'long', year: 'numeric' }
      : period === 'year'
        ? { year: 'numeric' }
        : { dateStyle: 'medium' }),
  });
  const first = formatter.format(range.startAt);
  const last = formatter.format(Math.max(range.startAt, range.endAt - 1));
  return first === last ? first : `${first} – ${last}`;
}

export default function ActivityScreen() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<ActivityFilter>('all');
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
    if (
      !Number.isSafeInteger(startAt) ||
      !Number.isSafeInteger(endAt) ||
      endAt <= startAt ||
      endAt > 8.64e15
    )
      return;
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
    (source: readonly LocalRecord[] | undefined, startAt: number, endAt: number) =>
      filterActivityTimeline(source, {
        startAt,
        endAt,
        accountId: accountFilter,
        categoryId: categoryFilter,
        currency,
        type: filter,
        query,
        accounts,
        categories,
      }),
    [accountFilter, accounts, categories, categoryFilter, currency, filter, query],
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

  // The timeline is a ledger; the summary still honors the account analytics setting.
  const posted = useMemo(
    () =>
      visible.flatMap(({ transaction, account }) =>
        transaction.status === 'posted' &&
        (accountFilter !== 'all' || account?.includeInAnalytics !== false)
          ? [transaction]
          : [],
      ),
    [accountFilter, visible],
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
    if (!previousVisible || !rangeState.covered) return undefined;
    return previousVisible.reduce<{ income: bigint; expenses: bigint }>(
      (sum, { transaction, account }) => {
        if (
          transaction.status !== 'posted' ||
          (accountFilter === 'all' && account?.includeInAnalytics === false)
        )
          return sum;
        if (transaction.type === 'income') sum.income += transaction.amountMinor;
        sum.expenses += spendingContribution(transaction.type, transaction.amountMinor);
        return sum;
      },
      { income: 0n, expenses: 0n },
    );
  }, [accountFilter, previousVisible, rangeState.covered]);
  const selectableIds = useMemo(
    () =>
      new Set(
        visible.flatMap(({ id, record }) =>
          record.ownerId === userId && record.groupId === undefined ? [id] : [],
        ),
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
                const record = visible.find((candidate) => candidate.id === id)?.record;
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
  const categoryItems = useMemo<ActivityCategoryItem[]>(() => {
    const byCategory = new Map<string, bigint>();
    let total = 0n;
    for (const transaction of posted) {
      if (transaction.type !== 'expense' && transaction.type !== 'refund') continue;
      const category = transaction.categoryId ? categories.get(transaction.categoryId) : undefined;
      const id = category ? recordId(category) : (transaction.categoryId ?? '__uncategorized__');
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
          share:
            total > 0n && amount >= 0n && amount <= total
              ? Number((amount * 1000n) / total) / 10
              : NaN,
        };
      });
  }, [posted, categories, currency]);

  const transactionItems = useMemo(
    () => buildActivityTimelineItems(visible, timeZone),
    [visible, timeZone],
  );

  const toggleSelection = useCallback((id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((selected) => selected !== id) : [...current, id],
    );
  }, []);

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
      setCustomRange({ ...getAnalyticsDayRange(referenceAt, timeZone), label: name });
      return;
    }
    const monthRange = getAnalyticsRange('month', referenceAt, timeZone);
    setPeriod('month');
    if (name === 'Last month') {
      setCustomRange({
        startAt: monthRange.previousStartAt,
        endAt: monthRange.startAt,
        label: name,
      });
      return;
    }
    const priorMonth = getAnalyticsRange('month', monthRange.previousStartAt, timeZone);
    setCustomRange({
      startAt: priorMonth.previousStartAt,
      endAt: getAnalyticsDayRange(referenceAt, timeZone).endAt,
      label: name,
    });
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

  const pickerStartAt = period === 'all' && !customRange ? referenceAt : range.startAt;
  const pickerEndAt = period === 'all' && !customRange ? referenceAt : range.endAt - 1;
  const rangeLabel = formatRange(range, timeZone, customRange ? undefined : period);
  const net = totals.income - totals.expenses;
  const statusMessage = rangeState.refreshing
    ? 'Refreshing activity…'
    : error
      ? !isConnected
        ? 'Offline. Showing activity saved on this device.'
        : ready
          ? 'Activity may be incomplete. Try refreshing.'
          : 'Could not load activity. Try again.'
      : '';

  return (
    <ActivityTransactionList
      key={userId}
      items={transactionItems}
      loading={!ready && !error}
      query={query}
      onSelect={openTransaction}
      selectableIds={selectableIds}
      selectedIds={selectedIds}
      onToggleSelect={toggleSelection}
      onClearSelection={() => setSelectedIds([])}
      onDeleteSelected={deleteSelected}
      deletePending={deletePending}
      actionError={actionError}
      empty={
        !ready && error ? (
          <FinanceEmptyState
            compact
            kind="activity"
            title={isConnected ? 'Activity could not load' : 'No saved activity'}
            description={
              isConnected
                ? 'Retry to load this date range.'
                : 'Connect to the internet to load this date range.'
            }
          />
        ) : query.trim() ||
          filter !== 'all' ||
          accountFilter !== 'all' ||
          categoryFilter !== 'all' ? (
          <FinanceEmptyState
            compact
            kind="search"
            title="No matching transactions"
            description="Try another search or clear the filters."
            action={
              <Button
                size="sm"
                variant="outline"
                style={{ minHeight: 48 }}
                onPress={() => {
                  setQuery('');
                  setFilter('all');
                  setAccountFilter('all');
                  setCategoryFilter('all');
                }}
              >
                Clear search and filters
              </Button>
            }
          />
        ) : undefined
      }
      header={
        <>
          <ActivityHeader
            query={query}
            onQueryChange={setQuery}
            onClearQuery={() => setQuery('')}
            onOpenAnalytics={() => router.push('/analytics')}
          />
          <ActivityFilters
            rangeLabel={rangeLabel}
            rangeStartDate={getAnalyticsCalendarDate(pickerStartAt, timeZone)}
            rangeEndDate={getAnalyticsCalendarDate(pickerEndAt, timeZone)}
            presets={periodPresets}
            onPresetSelect={(value) => {
              const [kind, selected] = value.split(':');
              if (kind === 'period') {
                setPeriod(selected as ActivityPeriod);
                setCustomRange(null);
              } else if (kind === 'quick') setQuickRange(selected as QuickRange);
            }}
            onRangeApply={(startDate, endDate) => {
              setPeriod('month');
              setCustomRange({
                ...getAnalyticsCustomRange(startDate, endDate, timeZone),
                label: '',
              });
            }}
            filters={activityTypeOptions}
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
                  label: 'Total spending',
                  icon: 'spent',
                  value: formatMinor(totals.expenses, currency),
                  color: tokens.expense,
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
                  label: 'Total income',
                  icon: 'income',
                  value: formatMinor(totals.income, currency),
                  color: tokens.income,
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
                  label: 'Net cash flow',
                  icon: 'net',
                  value: formatMinor(net, currency),
                  color: net >= 0n ? tokens.income : tokens.expense,
                  delta: comparisonRange
                    ? compareTransactionAmounts(
                        net,
                        previousTotals
                          ? previousTotals.income - previousTotals.expenses
                          : undefined,
                        false,
                        comparisonRange.periodLabel,
                      )
                    : null,
                },
                {
                  label: 'Posted',
                  icon: 'transactions',
                  value: String(totals.count),
                  color: tokens.foreground,
                  subtitle: `${totals.expenseCount} expenses · ${totals.incomeCount} income`,
                },
              ]}
            />
          )}
        </>
      }
      footer={
        ready && categoryItems.length > 0 ? (
          <ActivityTopCategories
            items={categoryItems}
            rangeLabel={rangeLabel}
            onSelect={(id) =>
              categories.has(id)
                ? router.push({
                    pathname: '/category/[id]',
                    params: { id },
                  })
                : router.push('/analytics')
            }
          />
        ) : null
      }
    />
  );
}
