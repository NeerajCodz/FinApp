'use client';

import React from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart3, Tag, AlertTriangle, Wallet } from 'lucide-react';
import {
  AccessibleTable,
  Heading,
  PageHeader,
  SearchField,
  Select,
  TableHead,
  TableHeaderCell,
  useTheme,
} from '@finapp/ui/web';
import { formatMinor } from '../money';
import { CategoryIcon } from './CategoryIcon';
import { FinanceEmptyState } from './FinanceEmptyState';
import styles from './CategoryAnalyticsScreen.module.css';
import {
  ColumnChart,
  DonutChart,
  Meter,
  RankedBars,
  compactMoney,
  fullMoney,
} from '../../charts/web';
import { toMajor } from '../../analytics/chart-utils';
import {
  categoryAnalyticsColor,
  categoryAnalyticsPercent,
  categoryAnalyticsPeriodOptions,
  categoryAnalyticsScopeOptions,
  useCategoryAnalyticsViewModel,
  type CategoryAnalyticsPeriod,
  type CategoryAnalyticsScreenProps,
} from '../useCategoryAnalyticsViewModel';

export type {
  AnalyticsAccount,
  AnalyticsCategory,
  AnalyticsTransaction,
  CategoryAnalyticsScreenProps,
} from '../useCategoryAnalyticsViewModel';

export function CategoryAnalyticsScreen({
  categories,
  accounts,
  transactions,
  defaultCurrency,
  loading = false,
  error,
  onOpenCategory,
}: CategoryAnalyticsScreenProps) {
  const { tokens } = useTheme();
  const {
    period,
    setPeriod,
    scope,
    setScope,
    accountId,
    setAccountId,
    categoryId,
    setCategoryId,
    currency,
    setCurrency,
    search,
    setSearch,
    currencyOptions,
    scopedCategories,
    current,
    expenseRows,
    incomeRows,
    limitsAtRisk,
    expenseCount: expenseCategoryCount,
    average,
    donutRows,
    donutTotal,
    donutLegendRows,
    donutOther,
    monthlyBuckets,
    monthlyCategories,
    monthlyOtherValues,
    growing,
    mostActive,
    inactive,
    highestIncome,
    periodLabel: periodName,
    periodRange,
    usageRows,
    performanceRows: allPerformance,
  } = useCategoryAnalyticsViewModel({ categories, transactions, defaultCurrency });
  const colorOf = (id: string) =>
    categoryAnalyticsColor(
      scopedCategories.findIndex((item) => item.id === id),
      tokens.primary,
      tokens.chart,
    );

  return (
    <div className={styles.page}>
      <PageHeader
        className={styles.header}
        title="Category analytics"
        subtitle="See how spending and income move across your categories."
        actionsClassName={styles.tools}
        actions={
          <>
            <SearchField
              className={styles.search}
              value={search}
              onChangeText={setSearch}
              placeholder="Search categories"
              accessibilityLabel="Search categories"
              iconSize={16}
            />
            <Select
              label="Period"
              className={styles.selectLabel}
              value={period}
              onChange={(value) => setPeriod(value as CategoryAnalyticsPeriod)}
              options={[...categoryAnalyticsPeriodOptions]}
            />
            <Select
              label="Account"
              className={styles.selectLabel}
              value={accountId}
              onChange={setAccountId}
              options={[
                { value: 'all', label: 'All accounts' },
                ...accounts.map((item) => ({ value: item.id, label: item.name })),
              ]}
            />
            <Select
              label="Category"
              className={styles.selectLabel}
              value={categoryId}
              onChange={setCategoryId}
              options={[
                { value: 'all', label: 'All categories' },
                ...categories.map((item) => ({ value: item.id, label: item.name })),
              ]}
            />
            <Select
              label="Currency"
              className={styles.selectLabel}
              value={currency}
              onChange={setCurrency}
              options={currencyOptions}
            />
          </>
        }
      />
      <div className={styles.toolbar} role="group" aria-label="Category type filter">
        {categoryAnalyticsScopeOptions.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={scope === item.value}
            className={scope === item.value ? styles.active : undefined}
            onClick={() => setScope(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <div className={styles.loading} role="status">
          Loading category activity…
        </div>
      ) : (
        <>
          <section className={styles.metrics} aria-label="Category analytics summary">
            <Metric
              icon={<Tag size={17} />}
              label={`Total spent ${periodName}`}
              value={formatMinor(current.spent, currency)}
              note={
                growing
                  ? `${growing.change! > 0 ? '↑' : '↓'} ${Math.abs(growing.change!)}% from previous period`
                  : 'Across selected categories'
              }
              tone="expense"
            />
            <Metric
              icon={<ArrowUpRight size={18} />}
              label={`Total received ${periodName}`}
              value={formatMinor(current.received, currency)}
              note={`${incomeRows.length} income ${incomeRows.length === 1 ? 'category' : 'categories'}`}
              tone="income"
            />
            <Metric
              icon={<BarChart3 size={18} />}
              label="Average category spend"
              value={formatMinor(average, currency)}
              note={`Across ${expenseCategoryCount} expense ${expenseCategoryCount === 1 ? 'category' : 'categories'}`}
              tone="violet"
            />
            <Metric
              icon={<AlertTriangle size={17} />}
              label="Limits at risk"
              value={String(limitsAtRisk)}
              note="Categories at or past their alert level"
              tone="warning"
            />
          </section>
          <section className={styles.chartGrid}>
            <article className={`${styles.panel} ${styles.donutPanel}`}>
              <PanelHeading
                title="Expense distribution"
                note={`Positive net spending by category · ${periodName}`}
              />
              {donutRows.length === 0 ? (
                <FinanceEmptyState
                  kind="analytics"
                  compact
                  title="No positive net spending in this range"
                  description="Expense distribution shows categories with positive net spending."
                />
              ) : (
                <DonutChart
                  caption={`Expense distribution totaling ${formatMinor(donutTotal, currency)}`}
                  centerValue={formatMinor(donutTotal, currency)}
                  centerLabel="Total expenses"
                  size={180}
                  items={[
                    ...donutLegendRows.map((item, index) => ({
                      id: item.id,
                      label: item.name,
                      value: toMajor(item.spent, currency),
                      display: formatMinor(item.spent, currency),
                      color: categoryAnalyticsColor(index, tokens.primary, tokens.chart),
                    })),
                    ...(donutOther > 0n
                      ? [
                          {
                            id: '__other__',
                            label: 'Other categories',
                            value: toMajor(donutOther, currency),
                            display: formatMinor(donutOther, currency),
                            color: tokens.foregroundSubtle,
                          },
                        ]
                      : []),
                  ]}
                  onSelect={(item) => item.id !== '__other__' && onOpenCategory(item.id)}
                />
              )}
            </article>
            <article className={styles.panel}>
              <PanelHeading title="Top categories by spend" note="Highest posted expenses" />
              <RankedBars
                caption="Top categories by spend"
                items={expenseRows.slice(0, 6).map((item, index) => ({
                  id: item.id,
                  label: item.name,
                  value: toMajor(item.spent, currency),
                  display: formatMinor(item.spent, currency),
                  color: categoryAnalyticsColor(index, tokens.primary, tokens.chart),
                  icon: <CategoryIcon label={item.name} icon={item.icon} />,
                }))}
                onSelect={(item) => onOpenCategory(item.id)}
              />
              {expenseRows.length === 0 && (
                <FinanceEmptyState
                  kind="analytics"
                  compact
                  title="No posted expenses in this range"
                  description="Category spending will appear when matching activity is recorded."
                />
              )}
            </article>
            <article className={`${styles.panel} ${styles.monthlyPanel}`}>
              <PanelHeading title="Monthly category spending" note="Last six calendar months" />
              <ColumnChart
                caption={`Posted monthly expenses by category for the last six months in ${currency}`}
                mode="stacked"
                height={220}
                labels={monthlyBuckets.map((bucket) => bucket.label)}
                titles={monthlyBuckets.map((bucket) => bucket.label)}
                series={[
                  ...monthlyCategories.map((category) => ({
                    id: category.id,
                    label: category.name,
                    color: colorOf(category.id),
                    values: monthlyBuckets.map((bucket) =>
                      toMajor(
                        bucket.values.find((total) => total.category.id === category.id)?.amount ??
                          0n,
                        currency,
                      ),
                    ),
                  })),
                  ...(monthlyOtherValues.some((value) => value !== 0n)
                    ? [
                        {
                          id: 'other',
                          label: 'Other',
                          color: 'var(--finapp-foreground-muted)',
                          values: monthlyOtherValues.map((value) => toMajor(value, currency)),
                        },
                      ]
                    : []),
                ]}
                format={(value) => fullMoney(value, currency)}
                axisFormat={(value) => compactMoney(value, currency)}
                showLegend
              />
            </article>
          </section>
          <section className={styles.panel}>
            <PanelHeading
              title="Category limit utilization"
              note="Spending against active monthly limits"
            />
            {usageRows.length ? (
              <div className={styles.usageGrid}>
                {usageRows.map((item) => {
                  const value = categoryAnalyticsPercent(item.monthSpent, item.limitMinor ?? 0n);
                  return (
                    <button type="button" key={item.id} onClick={() => onOpenCategory(item.id)}>
                      <CategoryIcon label={item.name} icon={item.icon} />
                      <strong>{item.name}</strong>
                      <span className={styles.usageTrack}>
                        <Meter
                          value={Number(item.monthSpent)}
                          max={Number(item.limitMinor ?? 0n)}
                          warnAt={(item.limitAlertPercent ?? 80) / 100}
                          label={`${value}% of ${formatMinor(item.limitMinor!, item.currency)}`}
                          detail={
                            item.monthSpent > item.limitMinor!
                              ? `${formatMinor(item.monthSpent - item.limitMinor!, item.currency)} over`
                              : `${formatMinor(item.limitMinor! - item.monthSpent, item.currency)} left`
                          }
                          decorative
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <FinanceEmptyState
                kind="category"
                compact
                title="No category limits set"
                description="Set a monthly limit to track category spending against a target."
              />
            )}
          </section>
          <section className={styles.panel}>
            <PanelHeading title="Key insights" note="Based on your selected filters and period" />
            <div className={styles.insights}>
              <Insight
                icon={<ArrowDownRight size={18} />}
                label="Fastest growing category"
                value={growing?.name ?? 'No increase to report'}
                note={
                  growing
                    ? `${growing.change}% more than the previous period`
                    : 'Not enough comparable activity'
                }
                tone="expense"
              />
              <Insight
                icon={<ArrowUpRight size={18} />}
                label="Highest income category"
                value={highestIncome?.name ?? 'No income this period'}
                note={
                  highestIncome
                    ? formatMinor(highestIncome.received, highestIncome.currency) + ' received'
                    : 'No posted income in this range'
                }
                tone="income"
              />
              <Insight
                icon={<Wallet size={18} />}
                label="Most active category"
                value={mostActive?.name ?? 'No activity yet'}
                note={
                  mostActive
                    ? `${mostActive.count} posted transactions`
                    : 'No category transactions in this range'
                }
                tone="blue"
              />
              <Insight
                icon={<span aria-hidden="true">—</span>}
                label="No activity"
                value={inactive?.name ?? 'All active'}
                note={
                  inactive ? `No posted transactions ${periodName}` : 'Every category has activity'
                }
                tone="neutral"
              />
            </div>
          </section>
          <section className={`${styles.panel} ${styles.performancePanel}`}>
            <PanelHeading title="Category performance" note={periodRange} />
            {allPerformance.length ? (
              <AccessibleTable
                caption="Category performance"
                captionHidden
                wrapperClassName={styles.performanceWrap}
                className={styles.performance}
              >
                <TableHead>
                  <tr>
                    <TableHeaderCell>Category</TableHeaderCell>
                    <TableHeaderCell>Transactions</TableHeaderCell>
                    <TableHeaderCell>Spent</TableHeaderCell>
                    <TableHeaderCell>Received</TableHeaderCell>
                    <TableHeaderCell>Limit use</TableHeaderCell>
                    <TableHeaderCell>Vs previous</TableHeaderCell>
                    <TableHeaderCell visuallyHidden>Actions</TableHeaderCell>
                  </tr>
                </TableHead>
                <tbody>
                  {allPerformance.map((item) => {
                    const usage = item.limitMinor
                      ? categoryAnalyticsPercent(item.monthSpent, item.limitMinor)
                      : null;
                    return (
                      <tr key={item.id}>
                        <td>
                          <button
                            type="button"
                            className={styles.performanceCategory}
                            onClick={() => onOpenCategory(item.id)}
                          >
                            <CategoryIcon label={item.name} icon={item.icon} />
                            <span>{item.name}</span>
                          </button>
                        </td>
                        <td>{item.count}</td>
                        <td className={styles.expenseText}>
                          {item.spent ? formatMinor(item.spent, currency) : '—'}
                        </td>
                        <td className={styles.incomeText}>
                          {item.received ? formatMinor(item.received, currency) : '—'}
                        </td>
                        <td>
                          {usage === null ? (
                            '—'
                          ) : (
                            <span className={styles.performanceLimit}>
                              <Meter
                                value={Number(item.monthSpent)}
                                max={Number(item.limitMinor ?? 0n)}
                                warnAt={(item.limitAlertPercent ?? 80) / 100}
                                label={`${usage}% of ${formatMinor(item.limitMinor ?? 0n, item.currency)}`}
                                thin
                              />
                            </span>
                          )}
                        </td>
                        <td
                          className={
                            item.change === null
                              ? ''
                              : item.change > 0
                                ? styles.expenseText
                                : styles.incomeText
                          }
                        >
                          {item.change === null
                            ? '—'
                            : `${item.change > 0 ? '↑' : item.change < 0 ? '↓' : '–'} ${Math.abs(item.change)}%`}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={styles.arrowButton}
                            aria-label={`Open ${item.name}`}
                            onClick={() => onOpenCategory(item.id)}
                          >
                            ›
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </AccessibleTable>
            ) : (
              <FinanceEmptyState
                kind="search"
                compact
                title="No matching categories"
                description="Try changing the account, currency, category, or search filters."
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Metric({
  icon,
  label,
  value,
  note,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note: string;
  tone: string;
}) {
  return (
    <article className={styles.metric} data-tone={tone}>
      <span className={styles.metricIcon}>{icon}</span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
        <span>{note}</span>
      </div>
    </article>
  );
}
function PanelHeading({ title, note }: { title: string; note: string }) {
  return (
    <div className={styles.panelHeading}>
      <div>
        <Heading level={2} variant="heading">
          {title}
        </Heading>
        <p>{note}</p>
      </div>
    </div>
  );
}
function Insight({
  icon,
  label,
  value,
  note,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note: string;
  tone: string;
}) {
  return (
    <article className={styles.insight} data-tone={tone}>
      <span>{icon}</span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
        <p>{note}</p>
      </div>
    </article>
  );
}
