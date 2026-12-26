'use client';

import Link from 'next/link';
import { useQuery } from 'convex/react';
import { ArrowLeft, ChartNoAxesCombined } from 'lucide-react';
import type { ReactNode } from 'react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { BreakdownDonut } from '@finapp/ui/analytics';
import { ColumnChart, compactMoney, fullMoney } from '@finapp/ui/charts';
import { listCashFlowAmounts, type ListAnalyticsData } from '@finapp/ui/finance/list-analytics';
import { useListAnalytics } from '@finapp/ui/finance/use-list-analytics';
import { formatMinor } from '@finapp/ui/finance/money';
import { Select, useTheme } from '@finapp/ui/web';
import { EmptyState, ListTransactionSection } from './SharedListScreen';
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
    <div className={`${s.page} ${s.analyticsPage}`}>
      <header className={s.analyticsHeader}>
        <Link href={backHref} className={s.backLink} aria-label="Back to list">
          <ArrowLeft size={19} />
        </Link>
        <div className={s.headingCopy}>
          <h1 className={s.title}>List analytics</h1>
          {list ? <p className={s.subtitle}>{list.name}</p> : null}
        </div>
      </header>
      {list === undefined ? (
        <p role="status" className={s.muted}>
          Loading analytics…
        </p>
      ) : list === null ? (
        <EmptyState
          title="List unavailable"
          detail="You need access to the list to see its analytics."
        />
      ) : (
        <ListAnalyticsDashboard list={list} />
      )}
    </div>
  );
}

function ChartSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className={s.analyticsChart}>
      <header>
        <h2 className={s.sectionTitle}>{title}</h2>
        <p className={s.muted}>{description}</p>
      </header>
      {children}
    </section>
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
  const bucketAmounts = summary.buckets.map((bucket) =>
    listCashFlowAmounts(
      {
        incomeMinor: bucket.incomeMinor,
        expenseMinor: bucket.amountMinor,
        netMinor: bucket.incomeMinor - bucket.amountMinor,
      },
      currency,
    ),
  );

  if (!currencies.length) {
    return (
      <section className={s.empty}>
        <ChartNoAxesCombined size={22} color={tokens.primary} aria-hidden />
        <strong>No transactions yet</strong>
        <span className={s.muted}>
          Analytics will appear when transactions are added to this list.
        </span>
      </section>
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
      <dl className={s.analyticsSummary} aria-label="Analytics summary">
        <div>
          <dt>Income</dt>
          <dd style={{ color: tokens.income }}>{money(summary.incomeMinor)}</dd>
        </div>
        <div>
          <dt>Expenses</dt>
          <dd style={{ color: tokens.expense }}>{money(summary.expenseMinor)}</dd>
        </div>
        <div>
          <dt>Net</dt>
          <dd>{money(summary.netMinor)}</dd>
        </div>
        <div>
          <dt>Transactions</dt>
          <dd>{items.length}</dd>
        </div>
      </dl>
      <div className={s.analyticsGrid}>
        <ChartSection
          title="Cash flow"
          description="Refunds reduce expenses. Transfers and adjustments appear in transaction activity."
        >
          {summary.buckets.length ? (
            <ColumnChart
              height={208}
              labels={summary.buckets.map((bucket) => bucket.label)}
              series={[
                {
                  id: 'income',
                  label: 'Income',
                  color: tokens.income,
                  values: bucketAmounts.map((amounts) => amounts[0]!),
                },
                {
                  id: 'expense',
                  label: 'Net expenses',
                  color: tokens.expense,
                  values: bucketAmounts.map((amounts) => amounts[1]!),
                },
              ]}
              line={{
                id: 'net',
                label: 'Net',
                color: tokens.foreground,
                values: bucketAmounts.map((amounts) => amounts[2]!),
              }}
              caption={`Income, net expenses and net cash flow in ${currency}`}
              format={(value) => fullMoney(value, currency)}
              axisFormat={(value) => compactMoney(value, currency)}
            />
          ) : (
            <ColumnChart
              height={208}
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
        </ChartSection>
        <ChartSection title="Transaction mix" description="Number of transactions by type">
          <ColumnChart
            height={208}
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
        </ChartSection>
        {list.showCategory ? (
          <ChartSection
            title="Expenses by category"
            description="Expenses less refunds in each category"
          >
            {summary.categories.some((category) => category.amountMinor <= 0n) ? (
              <dl className={s.categoryRows}>
                {summary.categories.map((category) => (
                  <div key={category.id}>
                    <dt>{category.label}</dt>
                    <dd>{money(category.amountMinor)}</dd>
                  </div>
                ))}
              </dl>
            ) : summary.categories.length ? (
              <div className={s.categoryBreakdown}>
                <BreakdownDonut
                  items={summary.categories}
                  totalMinor={summary.expenseMinor}
                  currency={currency}
                />
              </div>
            ) : (
              <p className={s.muted}>No expenses or refunds in this period.</p>
            )}
          </ChartSection>
        ) : null}
        <ChartSection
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
                  <dd>{money(person.incomeMinor)} income</dd>
                  <dd>{money(person.expenseMinor)} net expenses</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className={s.muted}>No contributor details available.</p>
          )}
        </ChartSection>
      </div>
      <ListTransactionSection
        items={items}
        sort={sort}
        showDateTime={list.showDateTime}
        showCategory={list.showCategory}
      />
    </>
  );
}
