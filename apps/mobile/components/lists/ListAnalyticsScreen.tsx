import React from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from 'convex/react';
import { ArrowLeft, ChartNoAxesCombined } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { AnalyticsChartPanel, BreakdownDonut } from '@finapp/ui/analytics';
import { ColumnChart, compactMoney, fullMoney } from '@finapp/ui/charts';
import { listCashFlowAmounts, type ListAnalyticsData } from '@finapp/ui/finance/list-analytics';
import { useListAnalytics } from '@finapp/ui/finance/use-list-analytics';
import { formatMinor } from '@finapp/ui/finance/money';
import { OfflineStateNotice, resolveOnlineQueryState } from '@finapp/ui/finance';
import { Empty, FilterSheet, IconButton, Typography, useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { ListTransactionSection } from './ListCollaborationScreens';

type ListAnalyticsRoute =
  | { listId: string; linkToken?: string; token?: never }
  | { listId?: never; linkToken?: never; token: string };

export function ListAnalyticsScreen({ listId, linkToken, token }: ListAnalyticsRoute) {
  const insets = useSafeAreaInsets();
  const { tokens } = useTheme();
  const { isConnected, retryNow } = useLocalSync();
  const signedInList = useQuery(
    api.lists.queries.get,
    listId && isConnected
      ? { listId: listId as Id<'transactionLists'>, ...(linkToken ? { linkToken } : {}) }
      : 'skip',
  );
  const publicList = useQuery(
    api.lists.queries.getPublic,
    token && isConnected ? { token } : 'skip',
  );
  const list = token ? publicList : signedInList;
  const listState = resolveOnlineQueryState({ isConnected, data: list });

  function goBack() {
    if (router.canGoBack()) {
      router.back();
    } else if (token) {
      router.replace({ pathname: '/list/shared/[token]', params: { token } });
    } else if (listId) {
      router.replace({
        pathname: '/lists/[id]',
        params: { id: listId, ...(linkToken ? { linkToken } : {}) },
      });
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + 24,
        gap: 14,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <IconButton label="Back to list" variant="ghost" onPress={goBack}>
          <ArrowLeft size={20} color={tokens.foreground} />
        </IconButton>
        <View style={{ flex: 1 }}>
          <Typography variant="title">List analytics</Typography>
          {list ? <Typography variant="caption">{list.name}</Typography> : null}
        </View>
      </View>
      {listState === 'offline' ? (
        <OfflineStateNotice
          description="Connect to the internet to load list analytics."
          onRetry={retryNow}
        />
      ) : listState === 'loading' ? (
        <Typography variant="body" accessibilityLiveRegion="polite">
          Loading analytics…
        </Typography>
      ) : listState === 'empty' || !list ? (
        <Empty
          title="List unavailable"
          description="You need access to the list to see its analytics."
        />
      ) : (
        <ListAnalyticsDashboard list={list} />
      )}
    </ScrollView>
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
      <Empty
        icon={<ChartNoAxesCombined size={24} color={tokens.foregroundMuted} />}
        title="No transactions yet"
        description="Analytics will appear when transactions are added to this list."
      />
    );
  }

  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        {currencies.length > 1 ? (
          <FilterSheet
            label="Currency"
            value={currency}
            onChange={setCurrency}
            options={currencies.map((value) => ({ label: value, value }))}
          />
        ) : (
          <Typography variant="caption">{currency}</Typography>
        )}
        {list.showDateTime && periods.length > 1 ? (
          <FilterSheet label="Period" value={period} onChange={setPeriod} options={periods} />
        ) : null}
        <FilterSheet
          label="Type"
          value={typeFilter}
          onChange={setTypeFilter}
          options={[{ label: 'All types', value: 'all' }, ...types]}
        />
        {list.showCategory && categories.length ? (
          <FilterSheet
            label="Category"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { label: 'All categories', value: 'all' },
              ...categories.map((value) => ({ label: value, value })),
            ]}
          />
        ) : null}
        {contributors.length ? (
          <FilterSheet
            label="Contributor"
            value={contributorFilter}
            onChange={setContributorFilter}
            options={[
              { label: 'All contributors', value: 'all' },
              ...contributors.map((value) => ({ label: value, value })),
            ]}
          />
        ) : null}
        <FilterSheet
          label="Sort"
          value={sort}
          onChange={setSort}
          options={[
            ...(list.showDateTime
              ? [
                  { label: 'Newest', value: 'date-desc' },
                  { label: 'Oldest', value: 'date-asc' },
                ]
              : []),
            { label: 'Highest amount', value: 'amount-desc' },
            { label: 'Lowest amount', value: 'amount-asc' },
            { label: 'Name', value: 'name' },
          ]}
        />
      </View>
      <View accessibilityLabel="Analytics summary" style={{ gap: 8 }}>
        {[
          { label: 'Income', value: money(summary.incomeMinor), color: tokens.income },
          { label: 'Expenses', value: money(summary.expenseMinor), color: tokens.expense },
          { label: 'Net', value: money(summary.netMinor), color: tokens.foreground },
          { label: 'Transactions', value: String(items.length), color: tokens.primary },
        ].map((metric) => (
          <View
            key={metric.label}
            accessible
            accessibilityLabel={`${metric.label}, ${metric.value}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: 14,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.surfaceSubtle,
            }}
          >
            <Typography variant="caption" style={{ flexShrink: 0 }}>
              {metric.label}
            </Typography>
            <Typography
              variant="bodyLarge"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{ color: metric.color, flexShrink: 1, textAlign: 'right' }}
            >
              {metric.value}
            </Typography>
          </View>
        ))}
      </View>
      <AnalyticsChartPanel
        title="Cash flow"
        description="Refunds reduce expenses. Transfers and adjustments appear in transaction activity."
      >
        {summary.buckets.length ? (
          <ColumnChart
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
          description="Expenses less refunds in each category"
        >
          {summary.categories.some((category) => category.amountMinor <= 0n) ? (
            summary.categories.map((category) => (
              <View
                key={category.id}
                style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}
              >
                <Typography variant="caption">{category.label}</Typography>
                <Typography variant="caption">{money(category.amountMinor)}</Typography>
              </View>
            ))
          ) : summary.categories.length ? (
            <BreakdownDonut
              items={summary.categories}
              totalMinor={summary.expenseMinor}
              currency={currency}
            />
          ) : (
            <Typography variant="caption">No expenses or refunds in this period.</Typography>
          )}
        </AnalyticsChartPanel>
      ) : null}
      <AnalyticsChartPanel
        title="People"
        description="Transaction contributions with private names hidden"
      >
        {summary.people.length ? (
          summary.people.map((person) => (
            <View
              key={person.label}
              style={{ borderTopWidth: 1, borderColor: tokens.borderSubtle, paddingTop: 8, gap: 2 }}
            >
              <Typography variant="body">{person.label}</Typography>
              <Typography variant="caption">
                {person.count} {person.count === 1 ? 'transaction' : 'transactions'} ·{' '}
                {money(person.incomeMinor)} income · {money(person.expenseMinor)} net expenses
              </Typography>
            </View>
          ))
        ) : (
          <Typography variant="caption">No contributor details available.</Typography>
        )}
      </AnalyticsChartPanel>
      <View
        style={{
          padding: 14,
          borderColor: tokens.borderSubtle,
          borderWidth: 1,
          borderRadius: 14,
          backgroundColor: tokens.card,
        }}
      >
        <ListTransactionSection
          items={items}
          showDateTime={list.showDateTime}
          showCategory={list.showCategory}
          sort={sort}
        />
      </View>
    </>
  );
}
