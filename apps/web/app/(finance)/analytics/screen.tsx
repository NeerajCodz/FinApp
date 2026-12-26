'use client';

import React, { useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Download } from 'lucide-react';
import { Button, CardListSkeleton, ListSkeleton, Typography, useTheme } from '@finapp/ui/web';
import {
  AnalyticsChartPanel,
  AnalyticsFilters,
  AnalyticsStatusNotice,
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
import {
  accountBalanceUnavailable,
  EntityIcon,
  FinanceEmptyState,
  formatTransactionDate,
  projectAccountBalance,
  projectAccountBalanceDeltas,
  TransactionRow,
} from '@finapp/ui/finance';
import { formatMinor } from '@convex/shared/money';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import type { LocalRecord } from '@/lib/offline/repository';
import { idOf, routeIdFor } from '../_personal';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import styles from '../../../../../packages/ui/src/analytics/web/Dashboard.module.css';

type Profile = LocalRecord & { defaultCurrency?: string; timezone?: string };

function LedgerSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  action?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <section className={styles.ledger}>
      <header className={styles.ledgerHeading}>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        {action && (
          <Link className={styles.textLink} href={action.href}>
            {action.label} <ArrowRight size={14} aria-hidden="true" />
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function LedgerRow({
  label,
  detail,
  amount,
  amountDetail,
  amountPending,
  mark,
  href,
}: {
  label: string;
  detail?: string;
  amount: string;
  amountDetail?: string;
  amountPending?: boolean;
  mark?: ReactNode;
  href?: string;
}) {
  const content = (
    <>
      <span className={styles.rowName}>
        {mark}
        <span>
          <strong>{label}</strong>
          {detail && <small>{detail}</small>}
        </span>
      </span>
      <span className={styles.rowAmount} data-pending={amountPending || undefined}>
        <strong>{amount}</strong>
        {amountDetail && <small>{amountDetail}</small>}
      </span>
    </>
  );
  return href ? (
    <Link className={styles.ledgerRow} href={href}>
      {content}
    </Link>
  ) : (
    <div className={styles.ledgerRow}>{content}</div>
  );
}

function EntityMark({ entity, fallback }: { entity?: LocalRecord; fallback: string }) {
  const icon = typeof entity?.icon === 'string' && entity.icon ? entity.icon : fallback;
  const color = typeof entity?.color === 'string' ? entity.color : undefined;
  return (
    <span className={styles.entityMark} style={{ color }} aria-hidden="true">
      <EntityIcon value={icon} color="currentColor" size={18} />
    </span>
  );
}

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
  const [groupRangeLoading, setGroupRangeLoading] = React.useState(false);
  const [groupRangeError, setGroupRangeError] = React.useState('');

  const profile = profileState.records[0];
  const timeZone = profile?.timezone ?? 'UTC';
  const defaultCurrency = profile?.defaultCurrency ?? 'INR';

  const balanceDeltas = useMemo(
    () => projectAccountBalanceDeltas(transactionState.records),
    [transactionState.records],
  );
  const accounts = useMemo(
    () =>
      normalizeAnalyticsAccounts(accountState.records, {
        balanceFor: (record) => projectAccountBalance(record, balanceDeltas) ?? undefined,
      }),
    [accountState.records, balanceDeltas],
  );
  const accountEntities = useMemo(
    () => new Map(accountState.records.map((record) => [idOf(record), record])),
    [accountState.records],
  );
  const groupEntities = useMemo(
    () => new Map(groupState.records.map((record) => [idOf(record), record])),
    [groupState.records],
  );
  const normalized = useMemo(
    () => ({
      categories: normalizeAnalyticsCategories(categoryState.records),
      transactions: normalizeAnalyticsTransactions(transactionState.records, defaultCurrency),
      groups: normalizeAnalyticsGroups(groupState.records),
      settlements: normalizeAnalyticsSettlements(settlementState.records),
      recurringRules: normalizeAnalyticsRecurringRules(recurringState.records),
    }),
    [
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
    accounts,
    deferInitialTimestamp: true,
  });

  const { analytics, currency, dailyChart, categoryChart, range } = dashboard;
  const queryRange = useMemo(
    () => (range ? { startAt: range.previousStartAt, endAt: range.endAt } : null),
    [range],
  );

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
  }, [fetchTransactionRange, isConnected, queryRange, userId]);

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
    // The underlying preset determines bucket size; the timestamps determine the selection.
    const params = new URLSearchParams({
      key,
      period: dashboard.period,
      startAt: String(range.startAt),
      endAt: String(range.endAt),
      currency,
      account: dashboard.accountFilter,
      category: dashboard.categoryFilter,
      type: dashboard.typeFilter,
    });
    if (dashboard.customRange) params.set('range', 'custom');
    return `/analytics/breakdown/${dimension}?${params}`;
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
    <div className={`finance-page finance-page--wide ${styles.dashboard}`}>
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <h1 className={styles.title}>Analytics</h1>
          <p className={styles.description}>Cash flow, spending and account activity.</p>
        </div>
        <Button className={styles.export} variant="outline" onPress={downloadCsv}>
          <Download size={16} aria-hidden="true" /> Export CSV
        </Button>
      </header>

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

      <AnalyticsStatusNotice
        isConnected={isConnected}
        rangeLoading={rangeLoading}
        groupRangeLoading={groupRangeLoading}
        hasCoreError={Boolean(coreError)}
        hasRangeError={Boolean(rangeError)}
        hasGroupRangeError={Boolean(groupRangeError)}
        hasAuxiliaryError={Boolean(auxiliaryError)}
        onRetry={() => window.location.reload()}
      />

      {loading ? (
        <CardListSkeleton cards={3} rows={3} label="Loading analytics" />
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
              compact
              title="No activity in this period"
              description="Record a transaction to start seeing trends from your local finance data."
              action={
                <Link className={styles.textLink} href="/transaction/new">
                  Add transaction
                </Link>
              }
            />
          )}

          <div className={styles.chartGrid}>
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
                <div>
                  <p className={styles.muted}>
                    Negative amounts indicate refunds exceeded expenses in that category.
                  </p>
                  {analytics.categoryBreakdown.map((item) => (
                    <LedgerRow
                      key={item.id}
                      label={item.label}
                      amount={formatMinor(item.amountMinor, currency)}
                      href={breakdownHref('category', item.id)}
                    />
                  ))}
                </div>
              ) : !analytics.categoryBreakdown.length ? (
                <FinanceEmptyState
                  kind="analytics"
                  compact
                  title="No posted expenses"
                  description="Posted expenses in this period will appear here."
                />
              ) : dashboard.categoryChartType === 'donut' ? (
                <BreakdownDonut
                  items={analytics.categoryBreakdown}
                  totalMinor={analytics.spentMinor}
                  currency={currency}
                  iconForCategory={(id) => dashboard.categoryById.get(id)?.icon}
                  onSelectItem={(item) => router.push(breakdownHref('category', item.id))}
                />
              ) : (
                <div className={styles.rankedChart}>
                  <BarChart
                    values={categoryChart.values}
                    labels={categoryChart.labels}
                    details={categoryChart.details}
                    amounts={categoryChart.amounts}
                    orientation="horizontal"
                  />
                </div>
              )}
            </AnalyticsChartPanel>
          </div>

          <div className={styles.ledgerGrid}>
            <AnalyticsChartPanel
              title={dashboard.period === 'year' ? 'Monthly spending' : 'Daily spending'}
              description={`Posted expenses less refunds · ${currency}`}
              chartType={dashboard.dailyChartType}
              chartTypes={ANALYTICS_DAILY_CHART_TYPES}
              onChartTypeChange={dashboard.onDailyChartTypeChange}
            >
              {dailyChart.hasNegativeBucket ? (
                <div>
                  <p className={styles.muted}>
                    Net spending includes refunds; negative periods are shown below.
                  </p>
                  {dailyChart.negativeFallbackBuckets.map((bucket) => (
                    <LedgerRow
                      key={bucket.startAt}
                      label={bucket.label}
                      amount={formatMinor(bucket.amountMinor, currency)}
                    />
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
                <p className={styles.muted}>No spending in this period.</p>
              )}
            </AnalyticsChartPanel>

            <LedgerSection
              title="Accounts & balances"
              description={`Current balance · Net spending in this period · ${currency}`}
              action={{ href: '/accounts', label: 'All accounts' }}
            >
              {dashboard.activeAccounts.length ? (
                dashboard.activeAccounts.map((entry) => {
                  const pending = entry.balanceMinor === undefined;
                  return (
                    <LedgerRow
                      key={entry.id}
                      label={entry.name}
                      amount={
                        entry.balanceMinor === undefined
                          ? accountBalanceUnavailable
                          : formatMinor(entry.balanceMinor, currency)
                      }
                      amountPending={pending}
                      amountDetail={`${formatMinor(entry.spentMinor, currency)} spent`}
                      mark={
                        <EntityMark
                          entity={accountEntities.get(entry.id)}
                          fallback="lucide:Wallet"
                        />
                      }
                      href={
                        pending && entry.breakdown
                          ? breakdownHref('account', entry.breakdown.id)
                          : `/account/${encodeURIComponent(routeIdFor(entry.id))}`
                      }
                    />
                  );
                })
              ) : (
                <FinanceEmptyState
                  kind="account"
                  compact
                  title="No account activity"
                  description="Accounts in this currency will appear here."
                />
              )}
            </LedgerSection>
          </div>

          <div className={styles.ledgerGrid}>
            <LedgerSection
              title="Category breakdown"
              description="Counts and share of spending in this period"
            >
              {analytics.categoryBreakdown.length ? (
                analytics.categoryBreakdown.map((item) => {
                  const category = dashboard.categoryById.get(item.id);
                  const count = dashboard.categoryCounts.get(item.id) ?? 0;
                  const share =
                    !categoryChart.hasNegativeCategory && analytics.spentMinor > 0n
                      ? Number((item.amountMinor * 1000n) / analytics.spentMinor) / 10
                      : null;
                  return (
                    <LedgerRow
                      key={item.id}
                      label={item.label}
                      detail={`${count} ${count === 1 ? 'transaction' : 'transactions'}${share === null ? '' : ` · ${share}%`}`}
                      amount={formatMinor(item.amountMinor, currency)}
                      mark={<EntityMark entity={category} fallback="lucide:Tag" />}
                      href={breakdownHref('category', item.id)}
                    />
                  );
                })
              ) : (
                <FinanceEmptyState
                  kind="category"
                  compact
                  title="No category totals"
                  description="Category totals will appear when categorized expenses are recorded."
                />
              )}
            </LedgerSection>
            <LedgerSection
              title="Top merchants"
              description={`Posted expenses less refunds · ${currency}`}
            >
              {analytics.merchantBreakdown.length ? (
                analytics.merchantBreakdown
                  .slice(0, 7)
                  .map((item) => (
                    <LedgerRow
                      key={item.id}
                      label={item.label}
                      amount={formatMinor(item.amountMinor, currency)}
                      href={breakdownHref('merchant', item.id)}
                    />
                  ))
              ) : (
                <FinanceEmptyState
                  kind="transaction"
                  compact
                  title="No merchant totals"
                  description="Merchant totals appear when expenses are recorded in this period."
                />
              )}
            </LedgerSection>
          </div>

          <div className={styles.ledgerGrid}>
            <LedgerSection
              title="Category limits"
              description="Spending this month against each limit"
              action={{ href: '/categories', label: 'Categories' }}
            >
              {dashboard.limitProgress.length ? (
                dashboard.limitProgress.slice(0, 4).map((item) => (
                  <Link
                    key={item.id}
                    className={styles.meterLink}
                    href={`/category/${encodeURIComponent(routeIdFor(item.id))}`}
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
                  description="Set a monthly limit to keep an eye on your plan."
                  action={
                    <Link className={styles.textLink} href="/categories">
                      Set a category limit
                    </Link>
                  }
                />
              )}
            </LedgerSection>
            <LedgerSection
              title="Recurring & subscriptions"
              description="Saved recurring payments"
              action={{ href: '/recurring', label: 'View recurring' }}
            >
              {recurringState.loading ? (
                <ListSkeleton rows={3} avatar={false} label="Loading recurring payments" />
              ) : recurringState.error ? (
                <Typography variant="small" role="alert">
                  Recurring records could not be loaded.
                </Typography>
              ) : dashboard.recurringItems.length ? (
                dashboard.recurringItems.map((rule) => (
                  <LedgerRow
                    key={rule.id}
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
                <FinanceEmptyState
                  kind="recurring"
                  compact
                  title="No recurring payments"
                  description="Enabled recurring records will be listed here."
                />
              )}
            </LedgerSection>
          </div>

          <div className={styles.ledgerGrid}>
            <LedgerSection
              title="Groups, splits & settlements"
              description="Shared records in this period"
              action={{ href: '/groups', label: 'View groups' }}
            >
              {groupState.loading ? (
                <ListSkeleton rows={3} avatar={false} label="Loading groups" />
              ) : groupState.error ? (
                <Typography variant="small" role="alert">
                  Groups could not be loaded.
                </Typography>
              ) : dashboard.groupSummaries.length ? (
                <>
                  {dashboard.groupSummaries.map((entry) => (
                    <LedgerRow
                      key={entry.id}
                      label={entry.name}
                      detail="Net shared expenses"
                      amount={formatMinor(entry.spentMinor, currency)}
                      amountDetail={`${formatMinor(entry.settledMinor, currency)} settled`}
                      mark={
                        <EntityMark entity={groupEntities.get(entry.id)} fallback="lucide:Users" />
                      }
                      href={`/group/${encodeURIComponent(entry.id)}`}
                    />
                  ))}
                  <p className={styles.ledgerFootnote}>
                    Shared expenses {formatMinor(dashboard.sharedExpenseMinor, currency)} ·
                    Settlements {formatMinor(dashboard.settlementsMinor, currency)}
                  </p>
                </>
              ) : (
                <FinanceEmptyState
                  kind="group"
                  compact
                  title="No shared groups"
                  description="Group activity appears after you join or create a group."
                />
              )}
            </LedgerSection>
            <LedgerSection
              title={dashboard.typeFilter === 'income' ? 'Top income' : 'Top transactions'}
              description="Highest posted amounts in this period"
            >
              {dashboard.topTransactions.length ? (
                <div className={styles.transactions}>
                  {dashboard.topTransactions.map((record) => {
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
                  })}
                </div>
              ) : (
                <FinanceEmptyState
                  kind="transaction"
                  compact
                  title="No matching transactions"
                  description="Posted transactions matching these filters will appear here."
                />
              )}
            </LedgerSection>
          </div>
        </>
      ) : null}
    </div>
  );
}
