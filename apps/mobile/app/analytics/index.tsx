import React, { useMemo, type ReactNode } from 'react';
import { Alert, ScrollView, Share, View, type ViewStyle } from 'react-native';
import type { AnalyticsBreakdownItem } from '@convex/analytics/domain';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  AnalyticsFilters,
  AnalyticsHeader,
  AnalyticsSummary,
  BarChart,
  CashFlowChart,
  SpendingLineChart,
  resolveAnalyticsStatusNotice,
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
  type AnalyticsCategoryChartType,
  type AnalyticsDashboardModel,
} from '@finapp/ui/analytics/model';
import { useAnalyticsDashboard, useAnalyticsRangeState } from '@finapp/ui/analytics/use-analytics';
import { DonutChart, Meter, seriesColor } from '@finapp/ui/charts';
import {
  TransactionRow,
  formatTransactionDate,
  projectAccountBalance,
  projectAccountBalanceDeltas,
} from '@finapp/ui/finance';
import { Button, Empty, Pressable, Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@/lib/money';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import type { LocalRecord } from '@/local/repository';
import { displayAccountName } from '@/lib/ledger';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { ScreenErrorBoundary } from '@/components/AppErrorBoundary';

function InlineLink({ label, onPress }: { label: string; onPress: () => void }) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: 'flex-start',
        justifyContent: 'center',
        minHeight: 44,
        minWidth: 44,
        maxWidth: '100%',
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <Typography variant="small" style={{ color: tokens.primary }}>
        {label}
      </Typography>
    </Pressable>
  );
}

function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        gap: 4,
        paddingTop: 9,
        borderTopWidth: 1,
        borderTopColor: tokens.borderSubtle,
      }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 }}>
        <Typography
          accessibilityRole="header"
          variant="bodyLarge"
          style={{ flexGrow: 1, flexShrink: 1 }}
        >
          {title}
        </Typography>
        {action}
      </View>
      {description ? <Typography variant="caption">{description}</Typography> : null}
      {children}
    </View>
  );
}

function PanelMessage({ children }: { children: ReactNode }) {
  return (
    <Typography variant="small" style={{ paddingVertical: 5 }}>
      {children}
    </Typography>
  );
}

function ChartView({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${option.label}`}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => ({
              minHeight: 44,
              minWidth: 44,
              maxWidth: '100%',
              justifyContent: 'center',
              paddingHorizontal: 7,
              borderRadius: 8,
              backgroundColor: selected || pressed ? tokens.surfaceRaised : 'transparent',
            })}
          >
            <Typography
              variant="caption"
              style={{ color: selected ? tokens.primary : tokens.foregroundMuted }}
            >
              {option.label}
            </Typography>
          </Pressable>
        );
      })}
    </View>
  );
}

function FinancialRow({
  label,
  detail,
  amount,
  amountDetail,
  mutedAmount,
  series,
  onPress,
  accessory,
}: {
  label: string;
  detail?: string;
  amount: string;
  amountDetail?: string;
  mutedAmount?: boolean;
  series?: string;
  onPress?: () => void;
  accessory?: ReactNode;
}) {
  const { tokens } = useTheme();
  const style: ViewStyle = {
    borderTopWidth: 1,
    borderTopColor: tokens.borderSubtle,
    minHeight: 44,
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 5,
  };
  const content = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 10 }}>
        <View
          style={{
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 106,
            minWidth: 0,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {series ? (
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: series }} />
          ) : null}
          <View style={{ flexShrink: 1, minWidth: 0 }}>
            <Typography variant="small">{label}</Typography>
            {detail ? <Typography variant="caption">{detail}</Typography> : null}
          </View>
        </View>
        <View style={{ maxWidth: '100%', flexShrink: 1, marginLeft: 'auto' }}>
          <Typography
            variant="small"
            style={{
              textAlign: 'right',
              color: mutedAmount ? tokens.foregroundMuted : tokens.foreground,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontVariant: ['tabular-nums'],
            }}
          >
            {amount}
          </Typography>
          {amountDetail ? (
            <Typography variant="caption" style={{ textAlign: 'right' }}>
              {amountDetail}
            </Typography>
          ) : null}
        </View>
      </View>
      {accessory}
    </>
  );

  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, detail, amount, amountDetail].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [style, pressed ? { opacity: 0.7 } : null]}
    >
      {content}
    </Pressable>
  );
}

function CategorySpending({
  dashboard,
  items,
  spentMinor,
  onSelect,
}: {
  dashboard: Pick<AnalyticsDashboardModel, 'categoryChart' | 'categoryById' | 'categoryCounts'> & {
    categoryChartType: AnalyticsCategoryChartType;
    currency: string;
  };
  items: readonly AnalyticsBreakdownItem[];
  spentMinor: bigint;
  onSelect: (item: AnalyticsBreakdownItem) => void;
}) {
  const { isDark, tokens } = useTheme();
  const { categoryChart, categoryById, categoryCounts, categoryChartType, currency } = dashboard;
  const showDonut = !categoryChart.hasNegativeCategory && categoryChartType === 'donut';
  const showBars = !categoryChart.hasNegativeCategory && categoryChartType === 'bars';
  const donutItems = useMemo(() => {
    if (!showDonut) return [];
    const leading = items.slice(0, 7).map((item, index) => ({
      id: item.id,
      label: item.label,
      value: Number(item.amountMinor),
      display: categoryChart.amounts[index] ?? formatMinor(item.amountMinor, currency),
    }));
    const remainingMinor = items.slice(7).reduce((sum, item) => sum + item.amountMinor, 0n);
    if (remainingMinor > 0n)
      leading.push({
        id: '__other__',
        label: `Other (${items.length - 7})`,
        value: Number(remainingMinor),
        display: formatMinor(remainingMinor, currency),
      });
    return leading;
  }, [showDonut, items, categoryChart.amounts, currency]);

  if (!items.length) return <PanelMessage>No posted expenses in this period.</PanelMessage>;

  return (
    <>
      {categoryChart.hasNegativeCategory ? (
        <Typography variant="caption">
          Net category spending includes refunds; negative amounts are shown below.
        </Typography>
      ) : showDonut && spentMinor > 0n ? (
        <DonutChart items={donutItems} size={148} legend={false} centerLabel="Share of spending" />
      ) : null}
      <View>
        {items.map((item, index) => {
          const icon = categoryById.get(item.id)?.icon;
          const count = categoryCounts.get(item.id) ?? 0;
          const share =
            !categoryChart.hasNegativeCategory && spentMinor > 0n
              ? `${Number((item.amountMinor * 1000n) / spentMinor) / 10}%`
              : 'share unavailable';
          const ratio = Math.min(100, Math.max(0, categoryChart.values[index] ?? 0));
          const color = seriesColor(Math.min(index, 7), isDark);
          return (
            <FinancialRow
              key={item.id}
              label={icon ? `${icon} ${item.label}` : item.label}
              detail={`${count} ${count === 1 ? 'transaction' : 'transactions'} · ${share}`}
              amount={categoryChart.amounts[index] ?? formatMinor(item.amountMinor, currency)}
              series={showDonut && spentMinor > 0n ? color : undefined}
              onPress={() => onSelect(item)}
              accessory={
                showBars ? (
                  <View
                    style={{ height: 4, borderRadius: 2, backgroundColor: tokens.surfaceRaised }}
                  >
                    <View
                      style={{
                        height: 4,
                        borderRadius: 2,
                        width: `${ratio}%`,
                        backgroundColor: color,
                      }}
                    />
                  </View>
                ) : null
              }
            />
          );
        })}
      </View>
    </>
  );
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

  const balanceDeltas = useMemo(
    () => (transactionState.data ? projectAccountBalanceDeltas(transactionState.data) : undefined),
    [transactionState.data],
  );
  const currentBalanceDeltas =
    accountState.error || transactionState.error ? undefined : balanceDeltas;
  const accounts = useMemo(
    () =>
      normalizeAnalyticsAccounts(accountState.data ?? [], {
        formatName: displayAccountName,
        balanceFor: (account) =>
          currentBalanceDeltas
            ? (projectAccountBalance(account, currentBalanceDeltas) ?? undefined)
            : undefined,
      }),
    [accountState.data, currentBalanceDeltas],
  );
  const transactions = useMemo(
    () => normalizeAnalyticsTransactions(transactionState.data ?? []),
    [transactionState.data],
  );
  const rangeTransactions = useMemo(
    () => normalizeAnalyticsTransactions(txRangeState.data ?? []),
    [txRangeState.data],
  );
  const normalized = useMemo(
    () => ({
      categories: normalizeAnalyticsCategories(categoryState.data ?? []),
      groups: normalizeAnalyticsGroups(groupState.data ?? []),
      settlements: normalizeAnalyticsSettlements(settlementState.data ?? []),
      recurringRules: normalizeAnalyticsRecurringRules(recurringState.data ?? []),
    }),
    [categoryState.data, groupState.data, recurringState.data, settlementState.data],
  );

  const dashboard = useAnalyticsDashboard({
    timeZone,
    defaultCurrency,
    ...normalized,
    accounts,
    transactions,
    rangeTransactions,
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

  const coreError =
    profileState.error || categoryState.error || accountState.error || transactionState.error;
  const rangeError = txRangeState.error;
  const auxiliaryError = recurringState.error || groupState.error || settlementState.error;
  const error = coreError || rangeError || auxiliaryError;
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
  const notice = resolveAnalyticsStatusNotice({
    isConnected,
    rangeLoading: txRangeState.refreshing,
    hasCoreError: Boolean(coreError) || (Boolean(error) && !(dashboard.analytics && hasRangeData)),
    hasRangeError: Boolean(rangeError),
    hasAuxiliaryError: Boolean(auxiliaryError),
  });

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
  const { analytics, currency, dailyChart } = dashboard;
  const transactionKind =
    dashboard.typeFilter === 'all' || dashboard.typeFilter === 'expense'
      ? 'expenses'
      : dashboard.typeFilter === 'income'
        ? 'income'
        : `${dashboard.typeFilter}s`;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: tokens.background,
        paddingTop: insets.top + 2,
        paddingLeft: insets.left + 12,
        paddingRight: insets.right + 12,
      }}
    >
      <AnalyticsHeader
        onExport={exportAnalytics}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)' as never))}
      />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 16, gap: 12 }}
        contentInsetAdjustmentBehavior="never"
        scrollIndicatorInsets={{ bottom: insets.bottom }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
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
          canNavigate={dashboard.range !== null}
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
        {notice ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <Typography
              accessibilityRole={notice.role === 'alert' ? 'alert' : undefined}
              accessibilityLiveRegion="polite"
              variant="caption"
              style={{
                flexGrow: 1,
                flexBasis: 160,
                color: notice.isDestructive ? tokens.destructive : tokens.foregroundMuted,
              }}
            >
              {notice.message}
            </Typography>
            {notice.showRetry ? (
              <Button variant="outline" onPress={retry}>
                Retry
              </Button>
            ) : null}
          </View>
        ) : null}
        {!userId || (profileState.data && !profile) ? (
          <Empty
            title="Analytics unavailable"
            description="Sign in to see your spending and income."
          />
        ) : (!analytics || !hasRangeData) && !error ? (
          <Typography variant="small" accessibilityLiveRegion="polite">
            Loading analytics…
          </Typography>
        ) : analytics && hasRangeData ? (
          <>
            <AnalyticsSummary
              metrics={[
                {
                  label: 'Net Cash Flow',
                  icon: 'net',
                  value: formatMinor(analytics.netMinor, currency),
                  color: analytics.netMinor >= 0n ? tokens.income : tokens.expense,
                },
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
            {dashboard.transactionCount === 0 ? (
              <Section title="No activity in this period">
                <Typography variant="caption">
                  Record a transaction to start seeing trends.
                </Typography>
                <InlineLink
                  label="Add transaction"
                  onPress={() => router.push('/transaction/new' as never)}
                />
              </Section>
            ) : null}
            <Section title="Cash flow" description="Select a period to inspect its activity">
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
                <PanelMessage>
                  Cash flow appears after you record income or expenses in this period.
                </PanelMessage>
              )}
            </Section>
            <Section
              title="Spending by category"
              description={`Posted expenses less refunds · ${currency}`}
              action={
                <ChartView
                  label="Category chart"
                  value={dashboard.categoryChartType}
                  options={ANALYTICS_CATEGORY_CHART_TYPES}
                  onChange={dashboard.onCategoryChartTypeChange}
                />
              }
            >
              <CategorySpending
                dashboard={dashboard}
                items={analytics.categoryBreakdown}
                spentMinor={analytics.spentMinor}
                onSelect={(item) => navigate('category', item)}
              />
            </Section>
            <Section
              title={dashboard.period === 'year' ? 'Monthly spending' : 'Daily spending'}
              description={`Expenses less refunds · ${currency}`}
              action={
                <ChartView
                  label="Spending chart"
                  value={dashboard.dailyChartType}
                  options={ANALYTICS_DAILY_CHART_TYPES}
                  onChange={dashboard.onDailyChartTypeChange}
                />
              }
            >
              {dailyChart.hasNegativeBucket ? (
                <>
                  <Typography variant="caption">
                    Net spending includes refunds; negative periods are shown below.
                  </Typography>
                  {dailyChart.negativeFallbackBuckets.map((bucket) => (
                    <FinancialRow
                      key={bucket.startAt}
                      label={bucket.label}
                      amount={formatMinor(bucket.amountMinor, currency)}
                    />
                  ))}
                </>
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
                <PanelMessage>No spending in this period.</PanelMessage>
              )}
            </Section>
            <Section
              title="Accounts & balances"
              description={`Current balances and net spending · ${currency}`}
              action={
                <InlineLink
                  label="All accounts"
                  onPress={() => router.push('/accounts' as never)}
                />
              }
            >
              {accountState.loading || transactionState.loading ? (
                <PanelMessage>Loading account balances…</PanelMessage>
              ) : !currentBalanceDeltas ? (
                <PanelMessage>Account balances could not be loaded.</PanelMessage>
              ) : dashboard.activeAccounts.length ? (
                dashboard.activeAccounts.map((entry) => (
                  <FinancialRow
                    key={entry.id}
                    label={entry.name}
                    amount={
                      entry.balanceMinor === undefined
                        ? 'Balance updating'
                        : formatMinor(entry.balanceMinor, currency)
                    }
                    amountDetail={`Spent ${formatMinor(entry.spentMinor, currency)}`}
                    mutedAmount={entry.balanceMinor === undefined}
                    onPress={() => {
                      if (entry.balanceMinor === undefined && entry.breakdown) {
                        navigate('account', entry.breakdown);
                      } else {
                        router.push({
                          pathname: '/account/[id]',
                          params: { id: entry.id },
                        } as never);
                      }
                    }}
                  />
                ))
              ) : (
                <PanelMessage>Accounts in this currency will appear here.</PanelMessage>
              )}
            </Section>
            <Section
              title="Category limits"
              description="Spent this month against each limit"
              action={
                <InlineLink
                  label="View categories"
                  onPress={() => router.push('/categories' as never)}
                />
              }
            >
              {categoryState.loading ? (
                <PanelMessage>Loading categories…</PanelMessage>
              ) : dashboard.limitProgress.length ? (
                dashboard.limitProgress.slice(0, 4).map((item) => (
                  <FinancialRow
                    key={item.id || item.name}
                    label={item.icon ? `${item.icon} ${item.name}` : item.name}
                    amount={formatMinor(item.spentMinor, currency)}
                    amountDetail={`of ${formatMinor(item.limitMinor, currency)}`}
                    onPress={
                      item.id
                        ? () =>
                            router.push({
                              pathname: '/category/[id]',
                              params: { id: item.id },
                            } as never)
                        : undefined
                    }
                    accessory={
                      <View
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                      >
                        <Meter
                          value={Number(item.spentMinor)}
                          max={Number(item.limitMinor)}
                          warnAt={item.alertPercent / 100}
                          thin
                        />
                      </View>
                    }
                  />
                ))
              ) : (
                <PanelMessage>Set a monthly limit on a category to track your plan.</PanelMessage>
              )}
            </Section>
            <Section
              title="Recurring & subscriptions"
              action={
                <InlineLink
                  label="View recurring"
                  onPress={() => router.push('/recurring' as never)}
                />
              }
            >
              {recurringState.loading ? (
                <PanelMessage>Loading recurring payments…</PanelMessage>
              ) : recurringState.error ? (
                <PanelMessage>Recurring records could not be loaded.</PanelMessage>
              ) : dashboard.recurringItems.length ? (
                dashboard.recurringItems.map((rule) => (
                  <FinancialRow
                    key={rule.id || rule.name}
                    label={rule.name}
                    detail={rule.frequency}
                    amount={
                      rule.amountMinor === undefined
                        ? '—'
                        : formatMinor(rule.amountMinor, rule.currency)
                    }
                    amountDetail={rule.nextOccurrenceLabel}
                  />
                ))
              ) : (
                <PanelMessage>No recurring payments are enabled.</PanelMessage>
              )}
            </Section>
            <Section
              title="Groups, splits & settlements"
              action={
                <InlineLink label="View groups" onPress={() => router.push('/groups' as never)} />
              }
            >
              {groupState.loading ? (
                <PanelMessage>Loading groups…</PanelMessage>
              ) : groupState.error ? (
                <PanelMessage>Groups could not be loaded.</PanelMessage>
              ) : dashboard.groupSummaries.length ? (
                <>
                  <Typography variant="caption">Net shared expenses in this range</Typography>
                  {dashboard.groupSummaries.map((entry) => (
                    <FinancialRow
                      key={entry.id}
                      label={entry.name}
                      amount={formatMinor(entry.spentMinor, currency)}
                      amountDetail={`Settled ${formatMinor(entry.settledMinor, currency)}`}
                      onPress={
                        entry.id
                          ? () =>
                              router.push({
                                pathname: '/group/[id]',
                                params: { id: entry.id },
                              } as never)
                          : undefined
                      }
                    />
                  ))}
                  <FinancialRow
                    label="Group totals"
                    amount={formatMinor(dashboard.sharedExpenseMinor, currency)}
                    amountDetail={`Settled ${formatMinor(dashboard.settlementsMinor, currency)}`}
                  />
                </>
              ) : (
                <PanelMessage>
                  Group activity appears after you join or create a group.
                </PanelMessage>
              )}
            </Section>
            <Section
              title={dashboard.typeFilter === 'income' ? 'Top income' : 'Top transactions'}
              description={`Highest posted ${transactionKind} in this period`}
            >
              {dashboard.topTransactions.length ? (
                dashboard.topTransactions.map((record) => {
                  const category = dashboard.categoryById.get(record.categoryId ?? '');
                  const account = dashboard.accountById.get(record.accountId ?? '');
                  return (
                    <React.Fragment key={record.id}>
                      <View style={{ height: 1, backgroundColor: tokens.borderSubtle }} />
                      <TransactionRow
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
                    </React.Fragment>
                  );
                })
              ) : (
                <PanelMessage>No posted {transactionKind} in this period.</PanelMessage>
              )}
            </Section>
            <Section
              title="Top merchants"
              description={`Posted expenses less refunds · ${currency}`}
            >
              {analytics.merchantBreakdown.length ? (
                analytics.merchantBreakdown
                  .slice(0, 7)
                  .map((item) => (
                    <FinancialRow
                      key={item.id}
                      label={item.label}
                      amount={formatMinor(item.amountMinor, currency)}
                      onPress={() => navigate('merchant', item)}
                    />
                  ))
              ) : (
                <PanelMessage>
                  Merchant totals appear when expenses are recorded in this range.
                </PanelMessage>
              )}
            </Section>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

export default function AnalyticsScreen() {
  return (
    <ScreenErrorBoundary>
      <AnalyticsContent />
    </ScreenErrorBoundary>
  );
}
