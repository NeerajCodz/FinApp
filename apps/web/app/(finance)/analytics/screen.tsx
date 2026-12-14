'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { Button, Card, Typography, useTheme } from '@finapp/ui/web';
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
  entityIds,
  normalizeAnalyticsAccounts,
  normalizeAnalyticsCategories,
  normalizeAnalyticsGroups,
  normalizeAnalyticsRecurringRules,
  normalizeAnalyticsSettlements,
  normalizeAnalyticsTransactions,
} from '@finapp/ui/analytics/model';
import { useAnalyticsDashboard } from '@finapp/ui/analytics/use-analytics';
import { Meter } from '@finapp/ui/charts';
import { FinanceEmptyState, TransactionRow, formatTransactionDate } from '@finapp/ui/finance';
import { formatMinor } from '@convex/shared/money';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import type { LocalRecord } from '@/lib/offline/repository';
import { routeIdFor } from '../_personal';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Profile = LocalRecord & { defaultCurrency?: string; timezone?: string };

export default function AnalyticsPage() {
  const { userId, isConnected, fetchTransactionRange, fetchGroupRange } = useBrowserSync();
  const router = useRouter();
  const { tokens } = useTheme();
  const transactionState = useLocalRecords<LocalRecord>('transaction');
  const categoryState = useLocalRecords<LocalRecord>('category');
  const accountState = useLocalRecords<LocalRecord>('account');
  const profileState = useLocalRecords<Profile>('profile');
  const recurringState = useLocalRecords<LocalRecord>('recurringRule');
  const groupState = useLocalRecords<LocalRecord>('group');
  const settlementState = useLocalRecords<LocalRecord>('settlement');
  const [rangeLoading, setRangeLoading] = React.useState(false);
  const [rangeError, setRangeError] = React.useState('');
  const [loadedRange, setLoadedRange] = React.useState('');
  const [groupRangeLoading, setGroupRangeLoading] = React.useState(false);
  const [groupRangeError, setGroupRangeError] = React.useState('');

  const profile = profileState.records[0];
  const timeZone = profile?.timezone ?? 'UTC';
  const defaultCurrency = profile?.defaultCurrency ?? 'INR';

  const normalized = useMemo(
    () => ({
      categories: normalizeAnalyticsCategories(categoryState.records),
      accounts: normalizeAnalyticsAccounts(accountState.records),
      transactions: normalizeAnalyticsTransactions(transactionState.records, defaultCurrency),
      groups: normalizeAnalyticsGroups(groupState.records),
      settlements: normalizeAnalyticsSettlements(settlementState.records),
      recurringRules: normalizeAnalyticsRecurringRules(recurringState.records),
    }),
    [
      accountState.records,
      categoryState.records,
      defaultCurrency,
      groupState.records,
      recurringState.records,
      settlementState.records,
      transactionState.records,
    ],
  );

  const dashboard = useAnalyticsDashboard({
    timeZone,
    defaultCurrency,
    ...normalized,
    deferInitialTimestamp: true,
  });

  const { analytics, currency, dailyChart, categoryChart, range } = dashboard;
  const queryRange = useMemo(
    () => (range ? { startAt: range.previousStartAt, endAt: range.endAt } : null),
    [range],
  );
  const rangeKey = queryRange ? `${queryRange.startAt}:${queryRange.endAt}` : '';

  React.useEffect(() => {
    if (!userId || !queryRange) return;
    const endAt = Math.min(queryRange.endAt, Date.now() + 1);
    if (queryRange.startAt >= endAt) {
      setRangeLoading(false);
      setRangeError('');
      return;
    }
    let active = true;
    setRangeLoading(true);
    setRangeError('');
    void fetchTransactionRange(queryRange.startAt, endAt)
      .then(() => {
        if (active) setLoadedRange(rangeKey);
      })
      .catch((cause: unknown) => {
        if (active)
          setRangeError(
            !isConnected
              ? 'Offline: results include only records already stored in this browser.'
              : describeSyncError(cause, 'Could not load the selected date range.'),
          );
      })
      .finally(() => {
        if (active) setRangeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchTransactionRange, isConnected, queryRange, rangeKey, userId]);

  const groupIds = useMemo(
    () => dashboard.currencyGroups.flatMap(entityIds),
    [dashboard.currencyGroups],
  );
  const groupRangeKey = range ? `${groupIds.join(',')}:${range.startAt}:${range.endAt}` : '';
  React.useEffect(() => {
    if (!userId || !range || !dashboard.currencyGroups.length || !isConnected) return;
    const endAt = Math.min(range.endAt, Date.now() + 1);
    if (range.startAt >= endAt) {
      setGroupRangeLoading(false);
      setGroupRangeError('');
      return;
    }
    let active = true;
    setGroupRangeLoading(true);
    setGroupRangeError('');
    void Promise.all(
      dashboard.currencyGroups.map((group) => fetchGroupRange(group.id, range.startAt, endAt)),
    )
      .catch((cause: unknown) => {
        if (active)
          setGroupRangeError(describeSyncError(cause, 'Could not refresh shared activity.'));
      })
      .finally(() => {
        if (active) setGroupRangeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dashboard.currencyGroups, fetchGroupRange, groupRangeKey, isConnected, range, userId]);

  const breakdownHref = (dimension: 'category' | 'account' | 'merchant', key: string) => {
    if (!range) return '/analytics';
    return `/analytics/breakdown/${dimension}?${new URLSearchParams({
      key,
      period: dashboard.period,
      startAt: String(range.startAt),
      endAt: String(range.endAt),
      currency,
      account: dashboard.accountFilter,
      category: dashboard.categoryFilter,
      type: dashboard.typeFilter,
    }).toString()}`;
  };

  const coreError =
    transactionState.error ?? categoryState.error ?? accountState.error ?? profileState.error;
  const auxiliaryError = recurringState.error ?? groupState.error ?? settlementState.error;
  const loading =
    dashboard.referenceAt === null ||
    transactionState.loading ||
    categoryState.loading ||
    accountState.loading ||
    profileState.loading;

  const downloadCsv = () => {
    const csv = dashboard.buildCsv();
    if (!csv) return;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `finapp-analytics-${dashboard.period}-${currency.toLowerCase()}.csv`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  if (!userId)
    return (
      <section className="finance-welcome">
        <p className="finance-kicker">SEE THE PATTERN</p>
        <h1>Analytics</h1>
        <p>Sign in to view finance records saved in this browser.</p>
        <Link className="finance-primary-link" href="/sign-in">
          Sign in <ArrowRight size={16} />
        </Link>
      </section>
    );

  return (
    <div
      className="finance-page finance-page--wide"
      style={{ display: 'grid', gap: 14, paddingBottom: 88 }}
    >
      <AnalyticsHeader onExport={downloadCsv} />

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
        canNavigate={Boolean(range)}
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

      <div
        role={rangeError || coreError || groupRangeError || auxiliaryError ? 'alert' : 'status'}
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
      >
        <Typography variant="caption">
          {rangeLoading
            ? 'Refreshing transactions…'
            : rangeError
              ? 'Showing saved data; this range may be incomplete.'
              : isConnected && loadedRange === rangeKey
                ? 'Selected server date range loaded.'
                : 'Showing browser-cached transactions for this period.'}
          {groupRangeLoading ? ' · Refreshing shared activity…' : ''}
          {groupRangeError ? ` · ${groupRangeError}` : ''}
        </Typography>
        {(rangeError || groupRangeError || coreError || auxiliaryError) && (
          <Button size="sm" variant="outline" onPress={() => window.location.reload()}>
            Retry
          </Button>
        )}
        {coreError && (
          <Typography variant="caption" style={{ color: tokens.destructive }}>
            Local finance data could not be loaded: {coreError}
          </Typography>
        )}
        {auxiliaryError && (
          <Typography variant="caption" style={{ color: tokens.destructive }}>
            Some additional finance records could not be loaded: {auxiliaryError}
          </Typography>
        )}
      </div>

      {loading ? (
        <Typography variant="heading">Loading analytics…</Typography>
      ) : coreError ? null : analytics ? (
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
            <FinanceEmptyState
              kind="analytics"
              title="No activity in this period"
              description="Record a transaction to start seeing trends from your local finance data."
              action={
                <Link className="finance-inline-link" href="/transaction/new">
                  Add transaction
                </Link>
              }
            />
          )}

          <section className="analytics-primary-charts">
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
                    router.push(`/activity?startAt=${bucket.startAt}&endAt=${bucket.endAt}`)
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
                <div style={{ display: 'grid', gap: 8 }}>
                  {analytics.categoryBreakdown.map((item) => (
                    <Link
                      key={item.id}
                      className="finance-inline-link"
                      href={breakdownHref('category', item.id)}
                    >
                      {item.label}: {formatMinor(item.amountMinor, currency)}
                    </Link>
                  ))}
                  <Typography variant="caption">
                    Negative amounts indicate refunds exceeded expenses in that category.
                  </Typography>
                </div>
              ) : dashboard.categoryChartType === 'donut' ? (
                <BreakdownDonut
                  items={analytics.categoryBreakdown}
                  totalMinor={analytics.spentMinor}
                  currency={currency}
                  iconForCategory={(id) => dashboard.categoryById.get(id)?.icon}
                  onSelectItem={(item) => router.push(breakdownHref('category', item.id))}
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
          </section>
          <section className="analytics-secondary-grid">
            <AnalyticsChartPanel
              title="Daily spending"
              description={`${dashboard.period === 'year' ? 'Monthly totals' : 'Posted expenses less refunds'} · ${currency}`}
              chartType={dashboard.dailyChartType}
              chartTypes={ANALYTICS_DAILY_CHART_TYPES}
              onChartTypeChange={dashboard.onDailyChartTypeChange}
            >
              {dailyChart.hasNegativeBucket ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  <Typography variant="caption">
                    Net spending includes refunds; negative periods are shown below.
                  </Typography>
                  {dailyChart.negativeFallbackBuckets.map((bucket) => (
                    <div
                      key={bucket.startAt}
                      style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}
                    >
                      <Typography variant="small">{bucket.label}</Typography>
                      <Typography variant="small">
                        {formatMinor(bucket.amountMinor, currency)}
                      </Typography>
                    </div>
                  ))}
                </div>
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
                <Typography variant="caption">No daily spending in this period.</Typography>
              )}
            </AnalyticsChartPanel>

            <Card style={{ display: 'grid', alignContent: 'start', gap: 12, padding: 15 }}>
              <div>
                <Typography variant="bodyLarge">Accounts & balances</Typography>
                <Typography variant="caption">
                  Current balances and net spending · {currency}
                </Typography>
              </div>
              {dashboard.activeAccounts.length ? (
                dashboard.activeAccounts.map((entry) => (
                  <Link
                    key={entry.id}
                    href={
                      entry.balanceMinor === undefined
                        ? breakdownHref('account', entry.id)
                        : `/account/${encodeURIComponent(routeIdFor(entry.id))}`
                    }
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr auto',
                      gap: 3,
                      color: 'inherit',
                      textDecoration: 'none',
                      padding: '7px 0',
                      borderBottom: `1px solid ${tokens.borderSubtle}`,
                    }}
                  >
                    <Typography variant="small">{entry.name}</Typography>
                    <Typography variant="small">
                      {formatMinor(entry.balanceMinor ?? entry.spentMinor, currency)}
                    </Typography>
                    <Typography variant="caption">
                      {entry.balanceMinor === undefined ? 'Net spending' : 'Balance'}
                    </Typography>
                    <Typography variant="caption" style={{ textAlign: 'right' }}>
                      {formatMinor(entry.spentMinor, currency)} spent
                    </Typography>
                  </Link>
                ))
              ) : (
                <FinanceEmptyState
                  kind="account"
                  compact
                  title="No account activity"
                  description="Accounts in this currency will appear here."
                />
              )}
              <Link className="finance-inline-link" href="/accounts">
                All accounts
              </Link>
            </Card>
          </section>

          <section className="analytics-planning-grid">
            <Card style={{ display: 'grid', alignContent: 'start', gap: 12, padding: 15 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <Typography variant="bodyLarge">Category limits</Typography>
                  <Typography variant="caption">Spent this month against each limit</Typography>
                </div>
                <Link className="finance-inline-link" href="/categories">
                  View all
                </Link>
              </div>
              {categoryState.loading ? (
                <Typography variant="small">Loading categories…</Typography>
              ) : dashboard.limitProgress.length ? (
                dashboard.limitProgress.slice(0, 4).map((item) => (
                  <Link
                    key={item.id}
                    href={`/category/${encodeURIComponent(routeIdFor(item.id))}`}
                    style={{ color: 'inherit', textDecoration: 'none' }}
                  >
                    <Meter
                      value={Number(item.spentMinor)}
                      max={Number(item.limitMinor)}
                      warnAt={item.alertPercent / 100}
                      label={`${item.icon ? `${item.icon} ` : ''}${item.name}`}
                      detail={`${formatMinor(item.spentMinor, currency)} of ${formatMinor(item.limitMinor, currency)}`}
                      decorative
                    />
                  </Link>
                ))
              ) : (
                <FinanceEmptyState
                  kind="budget"
                  compact
                  title="No category limits yet"
                  description="Set a monthly limit on a category to keep an eye on your plan."
                  action={
                    <Link className="finance-inline-link" href="/categories">
                      Set a category limit
                    </Link>
                  }
                />
              )}
            </Card>
            <Card style={{ display: 'grid', alignContent: 'start', gap: 12, padding: 15 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <Typography variant="bodyLarge">Recurring & subscriptions</Typography>
                  <Typography variant="caption">Saved recurring payments</Typography>
                </div>
                <Link className="finance-inline-link" href="/recurring">
                  View all
                </Link>
              </div>
              {recurringState.loading ? (
                <Typography variant="small">Loading recurring payments…</Typography>
              ) : recurringState.error ? (
                <Typography variant="small" role="alert">
                  Recurring records could not be loaded.
                </Typography>
              ) : dashboard.recurringItems.length ? (
                dashboard.recurringItems.map((rule) => (
                  <div
                    key={rule.id}
                    style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 4 }}
                  >
                    <Typography variant="small">{rule.name}</Typography>
                    <Typography variant="small">
                      {rule.amountMinor === undefined
                        ? '—'
                        : formatMinor(rule.amountMinor, rule.currency)}
                    </Typography>
                    <Typography variant="caption">{rule.frequency}</Typography>
                    <Typography variant="caption">{rule.nextOccurrenceLabel}</Typography>
                  </div>
                ))
              ) : (
                <FinanceEmptyState
                  kind="recurring"
                  compact
                  title="No recurring payments"
                  description="Enabled recurring records will be listed here."
                />
              )}
            </Card>
          </section>

          <section className="analytics-shared-grid">
            <Card style={{ display: 'grid', alignContent: 'start', gap: 12, padding: 15 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <Typography variant="bodyLarge">Groups, splits & settlements</Typography>
                  <Typography variant="caption">Shared records in this range</Typography>
                </div>
                <Link className="finance-inline-link" href="/groups">
                  View groups
                </Link>
              </div>
              {groupState.loading ? (
                <Typography variant="small">Loading groups…</Typography>
              ) : groupState.error ? (
                <Typography variant="small" role="alert">
                  Groups could not be loaded.
                </Typography>
              ) : dashboard.groupSummaries.length ? (
                dashboard.groupSummaries.map((entry) => (
                  <Link
                    key={entry.id}
                    href={`/group/${encodeURIComponent(entry.id)}`}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr auto',
                      gap: 4,
                      color: 'inherit',
                      textDecoration: 'none',
                    }}
                  >
                    <Typography variant="small">{entry.name}</Typography>
                    <Typography variant="small">
                      {formatMinor(entry.spentMinor, currency)}
                    </Typography>
                    <Typography variant="caption">Net shared expenses</Typography>
                    <Typography variant="caption" style={{ textAlign: 'right' }}>
                      Settled {formatMinor(entry.settledMinor, currency)}
                    </Typography>
                  </Link>
                ))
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
            </Card>
            <Card style={{ display: 'grid', alignContent: 'start', gap: 10, padding: 15 }}>
              <div>
                <Typography variant="bodyLarge">
                  {dashboard.typeFilter === 'income' ? 'Top income' : 'Top transactions'}
                </Typography>
                <Typography variant="caption">
                  {dashboard.typeFilter === 'income'
                    ? 'Highest posted income in this period'
                    : 'Highest posted expenses in this period'}
                </Typography>
              </div>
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
                      date={
                        record.occurredAt
                          ? formatTransactionDate(
                              record.occurredAt,
                              record.hasTime === true,
                              timeZone,
                            )
                          : undefined
                      }
                      status={record.status}
                      amountMinor={record.amountMinor}
                      currency={record.currency}
                      type={record.type}
                      semanticType={record.groupId ? 'split' : undefined}
                      onPress={
                        record.id
                          ? () => router.push(`/transaction/${encodeURIComponent(record.id)}`)
                          : undefined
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
            </Card>
          </section>
          <section className="analytics-bottom-grid">
            <Card style={{ display: 'grid', alignContent: 'start', gap: 10, padding: 15 }}>
              <div>
                <Typography variant="bodyLarge">Top merchants</Typography>
                <Typography variant="caption">Posted expenses less refunds · {currency}</Typography>
              </div>
              {analytics.merchantBreakdown.length ? (
                analytics.merchantBreakdown.slice(0, 7).map((item) => (
                  <Link
                    key={item.id}
                    href={breakdownHref('merchant', item.id)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      color: 'inherit',
                      textDecoration: 'none',
                    }}
                  >
                    <Typography variant="small">{item.label}</Typography>
                    <Typography variant="small">
                      {formatMinor(item.amountMinor, currency)}
                    </Typography>
                  </Link>
                ))
              ) : (
                <FinanceEmptyState
                  kind="transaction"
                  compact
                  title="No merchant totals"
                  description="Merchant totals will appear when expenses are recorded in this range."
                />
              )}
            </Card>
            <Card style={{ display: 'grid', alignContent: 'start', gap: 10, padding: 15 }}>
              <div>
                <Typography variant="bodyLarge">Category breakdown</Typography>
                <Typography variant="caption">Counts and share of selected-range spend</Typography>
              </div>
              {analytics.categoryBreakdown.length ? (
                <div style={{ display: 'grid', gap: 7 }}>
                  {analytics.categoryBreakdown.map((item, index) => {
                    const count = dashboard.categoryCounts.get(item.id) ?? 0;
                    const share =
                      !categoryChart.hasNegativeCategory && analytics.spentMinor > 0n
                        ? Number((item.amountMinor * 1000n) / analytics.spentMinor) / 10
                        : null;
                    return (
                      <Link
                        key={item.id}
                        href={breakdownHref('category', item.id)}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '24px 1fr auto',
                          alignItems: 'center',
                          gap: 8,
                          color: 'inherit',
                          textDecoration: 'none',
                          padding: '5px 0',
                          borderBottom: `1px solid ${tokens.borderSubtle}`,
                        }}
                      >
                        <Typography variant="caption" style={{ color: tokens.primary }}>
                          {String(index + 1).padStart(2, '0')}
                        </Typography>
                        <span>
                          <Typography variant="small">{item.label}</Typography>
                          <Typography variant="caption">
                            {count} transactions
                            {share !== null ? ` · ${share}%` : ''}
                          </Typography>
                        </span>
                        <Typography variant="small">
                          {formatMinor(item.amountMinor, currency)}
                        </Typography>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <FinanceEmptyState
                  kind="category"
                  compact
                  title="No category totals"
                  description="Category totals will appear when categorized expenses are recorded."
                />
              )}
            </Card>
          </section>
        </>
      ) : null}
    </div>
  );
}
