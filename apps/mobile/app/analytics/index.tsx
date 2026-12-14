import React, { useMemo } from 'react';
import { Alert, Share, ScrollView, View } from 'react-native';
import type { AnalyticsBreakdownItem } from '@convex/analytics/domain';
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
import {
  ANALYTICS_CATEGORY_CHART_TYPES,
  ANALYTICS_DAILY_CHART_TYPES,
  ANALYTICS_PERIOD_OPTIONS,
  normalizeAnalyticsAccounts,
  normalizeAnalyticsCategories,
  normalizeAnalyticsGroups,
  normalizeAnalyticsRecurringRules,
  normalizeAnalyticsSettlements,
  normalizeAnalyticsTransactions,
} from '@finapp/ui/analytics/model';
import { useAnalyticsDashboard, useAnalyticsRangeState } from '@finapp/ui/analytics/use-analytics';
import { Meter } from '@finapp/ui/charts';
import { FinanceEmptyState, TransactionRow, formatTransactionDate } from '@finapp/ui/finance';
import { Button, Empty, Pressable, Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@/lib/money';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import type { LocalRecord } from '@/local/repository';
import { displayAccountName } from '@/lib/ledger';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { ScreenErrorBoundary } from '@/components/AppErrorBoundary';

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

function mobileAccountBalance(
  account: Record<string, unknown>,
  id: string,
  aliases: readonly string[],
  rawTransactions: readonly LocalRecord[],
): bigint | undefined {
  const opening =
    typeof account.balanceMinor === 'bigint'
      ? account.balanceMinor
      : typeof account.openingBalanceMinor === 'bigint'
        ? account.openingBalanceMinor
        : undefined;
  if (opening === undefined) return undefined;
  const idSet = new Set([id, ...aliases]);
  const delta = rawTransactions.reduce((sum, r) => {
    if (
      typeof r.clientUpdatedAt !== 'number' ||
      r.status !== 'posted' ||
      r.deletedAt !== undefined ||
      typeof r.amountMinor !== 'bigint'
    )
      return sum;
    const src = typeof r.accountId === 'string' ? r.accountId : '';
    const dst = typeof r.transferAccountId === 'string' ? r.transferAccountId : '';
    const srcDelta = idSet.has(src)
      ? r.type === 'expense' || r.type === 'transfer'
        ? -r.amountMinor
        : r.amountMinor
      : 0n;
    return sum + srcDelta + (r.type === 'transfer' && idSet.has(dst) ? r.amountMinor : 0n);
  }, 0n);
  return opening + delta;
}

function AnalyticsContent() {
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

  const rangeState = useAnalyticsRangeState(timeZone);
  const txRangeState = useLocalTransactionRange<LocalRecord>(
    userId,
    rangeState.range?.previousStartAt ?? 0,
    rangeState.range?.endAt ?? 1,
    fetchTransactionRange,
  );

  const normalized = useMemo(
    () => ({
      transactions: normalizeAnalyticsTransactions(transactionState.data ?? []),
      rangeTransactions: normalizeAnalyticsTransactions(txRangeState.data ?? []),
      categories: normalizeAnalyticsCategories(categoryState.data ?? []),
      accounts: normalizeAnalyticsAccounts(accountState.data ?? [], {
        formatName: displayAccountName,
        balanceFor: (account, id, aliases) =>
          mobileAccountBalance(account, id, aliases, transactionState.data ?? []),
      }),
      groups: normalizeAnalyticsGroups(groupState.data ?? []),
      settlements: normalizeAnalyticsSettlements(settlementState.data ?? []),
      recurringRules: normalizeAnalyticsRecurringRules(recurringState.data ?? []),
    }),
    [
      accountState.data,
      categoryState.data,
      groupState.data,
      recurringState.data,
      settlementState.data,
      transactionState.data,
      txRangeState.data,
    ],
  );

  const dashboard = useAnalyticsDashboard({
    timeZone,
    defaultCurrency,
    ...normalized,
    ready: Boolean(profile && categoryState.data && accountState.data && txRangeState.data),
    rangeState,
  });

  const exportAnalytics = () => {
    const csv = dashboard.buildCsv();
    if (!csv) {
      Alert.alert('Nothing to export', 'No posted transactions match this range and filter.');
      return;
    }
    void Share.share({ title: 'Analytics export', message: csv }).catch(() => {
      Alert.alert('Export failed', 'Your device could not open a share sheet.');
    });
  };

  const error =
    profileState.error ||
    categoryState.error ||
    accountState.error ||
    transactionState.error ||
    txRangeState.error ||
    recurringState.error ||
    groupState.error ||
    settlementState.error;
  const hasRangeData = txRangeState.covered || Boolean(txRangeState.data?.length);
  const retry = () => {
    profileState.retry();
    categoryState.retry();
    accountState.retry();
    transactionState.retry();
    txRangeState.retry();
    recurringState.retry();
    groupState.retry();
    settlementState.retry();
  };

  const navigate = (
    dimension: 'category' | 'account' | 'merchant',
    item: AnalyticsBreakdownItem,
  ) => {
    if (!dashboard.range) return;
    router.push({
      pathname: '/analytics/breakdown/[dimension]',
      params: {
        dimension,
        key: item.id,
        period: dashboard.period,
        startAt: String(dashboard.range.startAt),
        endAt: String(dashboard.range.endAt),
        account: dashboard.accountFilter,
        category: dashboard.categoryFilter,
        type: dashboard.typeFilter,
        currency: dashboard.currency,
      },
    });
  };

  const statusText = txRangeState.refreshing
    ? 'Refreshing transactions…'
    : !isConnected
      ? 'Offline: results include only records saved on this device.'
      : error
        ? 'Showing saved data; this range may be incomplete.'
        : txRangeState.covered
          ? 'Selected server date range loaded.'
          : 'Showing records saved on this device for this period.';

  const { analytics, currency, dailyChart, categoryChart } = dashboard;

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
        periods={ANALYTICS_PERIOD_OPTIONS}
        period={dashboard.customRange ? undefined : dashboard.period}
        onPeriodChange={dashboard.onPeriodChange}
        rangeLabel={dashboard.rangeLabel}
        rangeStartDate={dashboard.rangeStartDate}
        rangeEndDate={dashboard.rangeEndDate}
        onRangeApply={dashboard.onRangeApply}
        onPrevious={dashboard.onPrevious}
        onNext={dashboard.onNext}
        onToday={dashboard.onToday}
        canNavigate
        currency={currency}
        currencies={dashboard.currencies}
        onCurrencyChange={dashboard.onCurrencyChange}
        account={dashboard.accountFilter}
        accounts={dashboard.accountOptions}
        onAccountChange={dashboard.onAccountChange}
        category={dashboard.categoryFilter}
        categories={dashboard.categoryOptions}
        onCategoryChange={dashboard.onCategoryChange}
        type={dashboard.typeFilter}
        onTypeChange={dashboard.onTypeChange}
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
                  detail: dashboard.comparison,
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
                  value: formatMinor(analytics.netMinor, currency),
                  color:
                    analytics.incomeMinor >= analytics.spentMinor ? tokens.income : tokens.expense,
                },
                {
                  label: 'Savings Rate',
                  icon: 'savings',
                  value: dashboard.savingsRate,
                  color: tokens.primary,
                },
                {
                  label: 'Transactions',
                  icon: 'transactions',
                  value: String(dashboard.transactionCount),
                  color: tokens.foreground,
                },
              ]}
            />
            {dashboard.transactionCount === 0 && (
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
                        period: dashboard.period,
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
              chartType={dashboard.categoryChartType}
              chartTypes={ANALYTICS_CATEGORY_CHART_TYPES}
              onChartTypeChange={dashboard.onCategoryChartTypeChange}
            >
              {categoryChart.hasNegativeCategory ? (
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
              ) : dashboard.categoryChartType === 'donut' ? (
                <BreakdownDonut
                  items={analytics.categoryBreakdown}
                  totalMinor={analytics.spentMinor}
                  currency={currency}
                  iconForCategory={(id) => dashboard.categoryById.get(id)?.icon}
                  onSelectItem={(item) => navigate('category', item)}
                />
              ) : analytics.categoryBreakdown.length ? (
                <BarChart
                  values={categoryChart.values}
                  labels={categoryChart.labels}
                  details={categoryChart.details}
                  amounts={categoryChart.amounts}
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
              description={`${dashboard.period === 'year' ? 'Monthly' : 'Daily'} expenses less refunds · ${currency}`}
              chartType={dashboard.dailyChartType}
              chartTypes={ANALYTICS_DAILY_CHART_TYPES}
              onChartTypeChange={dashboard.onDailyChartTypeChange}
            >
              {dailyChart.hasNegativeBucket ? (
                <View style={{ gap: 8 }}>
                  <Typography variant="caption">
                    Net spending includes refunds; negative periods are shown below.
                  </Typography>
                  {dailyChart.negativeFallbackBuckets.map((bucket) => (
                    <View
                      key={bucket.startAt}
                      style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}
                    >
                      <Typography variant="small">{bucket.label}</Typography>
                      <Typography variant="small">
                        {formatMinor(bucket.amountMinor, currency)}
                      </Typography>
                    </View>
                  ))}
                </View>
              ) : dailyChart.hasPositiveBucket ? (
                dashboard.dailyChartType === 'bars' ? (
                  <BarChart
                    values={dailyChart.values}
                    labels={dailyChart.labels}
                    details={dailyChart.details}
                    amounts={dailyChart.amounts}
                    highlightIndex={dailyChart.highlightIndex}
                  />
                ) : (
                  <SpendingLineChart
                    values={dailyChart.values}
                    labels={[
                      analytics.buckets[0]?.label ?? 'Start',
                      analytics.buckets.at(-1)?.label ?? 'End',
                    ]}
                    xLabels={dailyChart.labels}
                    details={dailyChart.details}
                    amounts={dailyChart.amounts}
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
              ) : dashboard.activeAccounts.length ? (
                <View>
                  {dashboard.activeAccounts.map((entry) => (
                    <Pressable
                      key={entry.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${entry.name} account`}
                      onPress={() => {
                        if (entry.balanceMinor === undefined && entry.breakdown) {
                          navigate('account', entry.breakdown);
                          return;
                        }
                        router.push({
                          pathname: '/account/[id]',
                          params: { id: entry.id },
                        } as never);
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
                          {entry.name}
                        </Typography>
                        <Typography variant="caption">
                          {entry.balanceMinor === undefined ? 'Net spending' : 'Balance'}
                        </Typography>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        <Typography variant="small" style={{ color: tokens.foreground }}>
                          {formatMinor(entry.balanceMinor ?? entry.spentMinor, currency)}
                        </Typography>
                        <Typography variant="caption">
                          {formatMinor(entry.spentMinor, currency)} spent
                        </Typography>
                      </View>
                    </Pressable>
                  ))}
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
              ) : dashboard.limitProgress.length ? (
                <View style={{ gap: 14 }}>
                  {dashboard.limitProgress.slice(0, 4).map((item) => (
                    <Pressable
                      key={item.id || item.name}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${item.name}`}
                      onPress={() =>
                        item.id &&
                        router.push({
                          pathname: '/category/[id]',
                          params: { id: item.id },
                        } as never)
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
                  ))}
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
              ) : dashboard.recurringItems.length ? (
                <View style={{ gap: 10 }}>
                  {dashboard.recurringItems.map((rule) => (
                    <View key={rule.id || rule.name} style={{ flexDirection: 'row', gap: 10 }}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Typography
                          variant="small"
                          numberOfLines={1}
                          style={{ color: tokens.foreground }}
                        >
                          {rule.name}
                        </Typography>
                        <Typography variant="caption">{rule.frequency}</Typography>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        <Typography variant="small" style={{ color: tokens.foreground }}>
                          {rule.amountMinor !== undefined
                            ? formatMinor(rule.amountMinor, rule.currency)
                            : '—'}
                        </Typography>
                        <Typography variant="caption">{rule.nextOccurrenceLabel}</Typography>
                      </View>
                    </View>
                  ))}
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
              ) : dashboard.groupSummaries.length ? (
                <View style={{ gap: 10 }}>
                  {dashboard.groupSummaries.map((entry) => (
                    <Pressable
                      key={entry.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${entry.name}`}
                      onPress={() =>
                        entry.id &&
                        router.push({ pathname: '/group/[id]', params: { id: entry.id } } as never)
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
                          {entry.name}
                        </Typography>
                        <Typography variant="caption">Net shared expenses</Typography>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        <Typography variant="small" style={{ color: tokens.foreground }}>
                          {formatMinor(entry.spentMinor, currency)}
                        </Typography>
                        <Typography variant="caption">
                          Settled {formatMinor(entry.settledMinor, currency)}
                        </Typography>
                      </View>
                    </Pressable>
                  ))}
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
                Net shared expenses {formatMinor(dashboard.sharedExpenseMinor, currency)} ·
                settlements {formatMinor(dashboard.settlementsMinor, currency)}
              </Typography>
            </AnalyticsChartPanel>
            <AnalyticsChartPanel
              title={dashboard.typeFilter === 'income' ? 'Top income' : 'Top transactions'}
              description={
                dashboard.typeFilter === 'income'
                  ? 'Highest posted income in this period'
                  : 'Highest posted expenses in this period'
              }
            >
              {dashboard.topTransactions.length ? (
                dashboard.topTransactions.map((record) => {
                  const category = dashboard.categoryById.get(record.categoryId ?? '');
                  const account = dashboard.accountById.get(record.accountId ?? '');
                  return (
                    <TransactionRow
                      key={record.id}
                      title={record.title || record.merchant || 'Transaction'}
                      merchant={record.merchant}
                      category={category?.name}
                      categoryIcon={category?.icon}
                      account={account?.name}
                      date={formatTransactionDate(
                        record.occurredAt,
                        record.hasTime === true,
                        timeZone,
                      )}
                      status={record.status}
                      amountMinor={record.amountMinor}
                      currency={record.currency}
                      type={record.type}
                      semanticType={record.groupId ? 'split' : undefined}
                      onPress={() =>
                        router.push({ pathname: '/transaction/[id]', params: { id: record.id } })
                      }
                    />
                  );
                })
              ) : (
                <FinanceEmptyState
                  kind="transaction"
                  compact
                  title={dashboard.typeFilter === 'income' ? 'No income yet' : 'No expenses yet'}
                  description={`Posted ${dashboard.typeFilter === 'income' ? 'income' : 'expenses'} in this period will appear here.`}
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
                    const count = dashboard.categoryCounts.get(item.id) ?? 0;
                    const share =
                      !categoryChart.hasNegativeCategory && analytics.spentMinor > 0n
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
    <ScreenErrorBoundary>
      <AnalyticsContent />
    </ScreenErrorBoundary>
  );
}
