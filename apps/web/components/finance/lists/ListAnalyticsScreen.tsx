'use client';

import Link from 'next/link';
import { useQuery } from 'convex/react';
import { ArrowLeft, ChartNoAxesCombined } from 'lucide-react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  AnalyticsChartPanel,
  AnalyticsSummary,
  BreakdownDonut,
  CashFlowChart,
} from '@finapp/ui/analytics';
import { ColumnChart, compactMoney, fullMoney } from '@finapp/ui/charts';
import { listCashFlowAmounts, type ListAnalyticsData } from '@finapp/ui/finance/list-analytics';
import { useListAnalytics } from '@finapp/ui/finance/use-list-analytics';
import { formatMinor } from '@finapp/ui/finance/money';
import { Empty, Select, useTheme } from '@finapp/ui/web';
import { ListTransactionSection } from './ListScreens';
import s from './ListScreens.module.css';

type ListAnalyticsRoute =
  | { listId: string; linkToken?: string; token?: never }
  | { listId?: never; linkToken?: never; token: string };

export function ListAnalyticsScreen({ listId, linkToken, token }: ListAnalyticsRoute) {
  const signedInList = useQuery(
    api.lists.queries.get,
    listId
      ? { listId: listId as Id<'transactionLists'>, ...(linkToken ? { linkToken } : {}) }
      : 'skip',
  );
  const publicList = useQuery(api.lists.queries.getPublic, token ? { token } : 'skip');
  const list = token ? publicList : signedInList;
  const backHref = token
    ? `/list/shared/${encodeURIComponent(token)}`
    : `/lists/${encodeURIComponent(listId ?? '')}${linkToken ? `?linkToken=${encodeURIComponent(linkToken)}` : ''}`;

  return (
    <main className={`${s.page} ${s.analyticsPage}`}>
      <header className={s.analyticsHeader}>
        <Link href={backHref} className={s.backLink} aria-label="Back to list">
          <ArrowLeft size={19} />
        </Link>
        <div>
          <h1 className={s.title}>List analytics</h1>
          {list ? <p className={s.subtitle}>{list.name}</p> : null}
        </div>
      </header>
      {list === undefined ? (
        <p role="status" className={s.muted}>
          Loading analytics…
        </p>
      ) : list === null ? (
        <Empty
          title="List unavailable"
          description="You need access to the list to see its analytics."
        />
      ) : (
        <ListAnalyticsDashboard list={list} />
      )}
    </main>
  );
}

function ListAnalyticsDashboard({ list }: { list: ListAnalyticsData }) {
  const { tokens } = useTheme();
  const {
    currencies,
    currency,
    setCurrency,
    periods,
    period,
    setPeriod,
    types,
    typeFilter,
    setTypeFilter,
    categories,
    categoryFilter,
    setCategoryFilter,
    contributors,
    contributorFilter,
    setContributorFilter,
    sort,
    setSort,
    items,
    summary,
  } = useListAnalytics(list);
  const money = (minor: bigint) => formatMinor(minor, currency);

  if (!currencies.length) {
    return (
      <Empty
        icon={<ChartNoAxesCombined size={26} />}
        title="No transactions yet"
        description="Analytics will appear when transactions are added to this list."
      />
    );
  }

  return (
    <>
      <div className={s.analyticsFilters}>
        <Select
          label="Currency"
          value={currency}
          onChange={setCurrency}
          options={currencies.map((value) => ({ label: value, value }))}
        />
        {list.showDateTime ? (
          <Select label="Period" value={period} onChange={setPeriod} options={periods} />
        ) : null}
        <Select
          label="Type"
          value={typeFilter}
          onChange={setTypeFilter}
          options={[{ value: 'all', label: 'All types' }, ...types]}
        />
        {list.showCategory ? (
          <Select
            label="Category"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: 'all', label: 'All categories' },
              ...categories.map((value) => ({ value, label: value })),
            ]}
          />
        ) : null}
        <Select
          label="Contributor"
          value={contributorFilter}
          onChange={setContributorFilter}
          options={[
            { value: 'all', label: 'All contributors' },
            ...contributors.map((value) => ({ value, label: value })),
          ]}
        />
        <Select
          label="Sort"
          value={sort}
          onChange={setSort}
          options={[
            ...(list.showDateTime
              ? [
                  { value: 'date-desc', label: 'Newest first' },
                  { value: 'date-asc', label: 'Oldest first' },
                ]
              : []),
            { value: 'amount-desc', label: 'Amount · high to low' },
            { value: 'amount-asc', label: 'Amount · low to high' },
            { value: 'name', label: 'Name' },
          ]}
        />
      </div>
      <div className={s.analyticsSummary}>
        <AnalyticsSummary
          metrics={[
            {
              label: 'Income',
              value: money(summary.incomeMinor),
              icon: 'income',
              color: tokens.income,
            },
            {
              label: 'Expenses',
              value: money(summary.expenseMinor),
              icon: 'spent',
              color: tokens.expense,
            },
            { label: 'Net', value: money(summary.netMinor), icon: 'net', color: tokens.foreground },
            {
              label: 'Transactions',
              value: String(items.length),
              icon: 'transactions',
              color: tokens.primary,
            },
          ]}
        />
      </div>
      <div className={s.analyticsGrid}>
        <AnalyticsChartPanel
          title="Cash flow"
          description="Income includes refunds. Transfers and adjustments appear in transaction activity."
        >
          {summary.buckets.length ? (
            <CashFlowChart buckets={summary.buckets} currency={currency} />
          ) : (
            <ColumnChart
              labels={['Income', 'Expenses', 'Net']}
              series={[
                {
                  id: 'totals',
                  label: 'Cash flow',
                  color: tokens.primary,
                  values: listCashFlowAmounts(summary, currency),
                },
              ]}
              caption={`Cash flow totals in ${currency}`}
              format={(value) => fullMoney(value, currency)}
              axisFormat={(value) => compactMoney(value, currency)}
              showLegend={false}
            />
          )}
        </AnalyticsChartPanel>
        <AnalyticsChartPanel title="Transaction mix" description="Number of transactions by type">
          <ColumnChart
            labels={summary.types.map(({ label }) => label)}
            series={[
              {
                id: 'count',
                label: 'Transactions',
                color: tokens.primary,
                values: summary.types.map(({ count }) => count),
              },
            ]}
            caption="Transaction count by type"
          />
        </AnalyticsChartPanel>
        {list.showCategory ? (
          <AnalyticsChartPanel
            title="Expenses by category"
            description="Spending across the categories shown in this list"
          >
            {summary.categories.length ? (
              <BreakdownDonut
                items={summary.categories}
                totalMinor={summary.expenseMinor}
                currency={currency}
              />
            ) : (
              <p className={s.muted}>No expenses in this period.</p>
            )}
          </AnalyticsChartPanel>
        ) : null}
      </div>
      <AnalyticsChartPanel
        title="People"
        description="Transaction contributions with private names hidden"
      >
        {summary.people.length ? (
          <dl className={s.peopleRows}>
            {summary.people.map((person) => (
              <div key={person.label}>
                <dt>{person.label}</dt>
                <dd>
                  {person.count} {person.count === 1 ? 'transaction' : 'transactions'}
                </dd>
                <dd>{money(person.incomeMinor)} in</dd>
                <dd>{money(person.expenseMinor)} out</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className={s.muted}>No contributor details available.</p>
        )}
      </AnalyticsChartPanel>
      <ListTransactionSection
        items={items}
        sort={sort}
        showDateTime={list.showDateTime}
        showCategory={list.showCategory}
      />
    </>
  );
}
