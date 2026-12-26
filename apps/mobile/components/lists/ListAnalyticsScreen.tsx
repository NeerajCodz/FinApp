import React from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from 'convex/react';
import { ArrowLeft, ChartNoAxesCombined, SlidersHorizontal } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { BreakdownDonut } from '@finapp/ui/analytics';
import { ColumnChart, compactMoney, fullMoney } from '@finapp/ui/charts';
import { listCashFlowAmounts, type ListAnalyticsData } from '@finapp/ui/finance/list-analytics';
import { useListAnalytics } from '@finapp/ui/finance/use-list-analytics';
import { formatMinor } from '@finapp/ui/finance/money';
import { OfflineStateNotice, resolveOnlineQueryState } from '@finapp/ui/finance';
import { Button, Empty, IconButton, NativeSelect, Typography, useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { ListTransactionSection } from './ListCollaborationScreens';

type ListAnalyticsRoute =
  | { listId: string; linkToken?: string; token?: never }
  | { listId?: never; linkToken?: never; token: string };

const filterField = { flexBasis: 128, flexGrow: 1, minWidth: 0 } as const;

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
        paddingTop: insets.top + 6,
        paddingBottom: insets.bottom + 24,
        gap: 12,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <IconButton label="Back to list" variant="ghost" onPress={goBack}>
          <ArrowLeft size={20} color={tokens.foreground} />
        </IconButton>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Typography accessibilityRole="header" variant="title">
            List analytics
          </Typography>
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

function AnalyticsSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: tokens.borderSubtle }}>
      <View style={{ gap: 2 }}>
        <Typography accessibilityRole="header" variant="heading">
          {title}
        </Typography>
        {description ? <Typography variant="caption">{description}</Typography> : null}
      </View>
      {children}
    </View>
  );
}

function AnalyticsValueRow({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${value}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderColor: tokens.borderSubtle,
      }}
    >
      <Typography variant="caption" style={{ flex: 1, minWidth: 0 }}>
        {label}
      </Typography>
      <Typography
        variant="body"
        style={{
          color: color ?? tokens.foreground,
          maxWidth: '62%',
          textAlign: 'right',
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Typography>
    </View>
  );
}

function ListAnalyticsDashboard({ list }: { list: ListAnalyticsData }) {
  const { tokens } = useTheme();
  const [filtersOpen, setFiltersOpen] = React.useState(false);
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

  if (!currencies.length) {
    return (
      <Empty
        icon={<ChartNoAxesCombined size={24} color={tokens.foregroundMuted} />}
        title="No transactions yet"
        description="Analytics will appear when transactions are added to this list."
      />
    );
  }

  const money = (minor: bigint) => formatMinor(minor, currency);
  const selectedFilters = [
    types.find((option) => option.value === typeFilter)?.label,
    categoryFilter !== 'all' ? categoryFilter : undefined,
    contributorFilter !== 'all' ? contributorFilter : undefined,
  ].filter(Boolean);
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

  return (
    <>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 }}>
          {currencies.length > 1 ? (
            <NativeSelect
              label="Currency"
              value={currency}
              onChange={setCurrency}
              options={currencies.map((value) => ({ label: value, value }))}
              style={filterField}
            />
          ) : (
            <View style={{ flexBasis: 74, gap: 4 }}>
              <Typography variant="caption">Currency</Typography>
              <Typography variant="small">{currency}</Typography>
            </View>
          )}
          {list.showDateTime && periods.length > 1 ? (
            <NativeSelect
              label="Period"
              value={period}
              onChange={setPeriod}
              options={periods}
              style={filterField}
            />
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Button
            size="sm"
            variant="outline"
            accessibilityState={{ expanded: filtersOpen }}
            style={{ height: 'auto', minHeight: 44, paddingVertical: 7 }}
            onPress={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={15} color={tokens.foregroundMuted} /> Filters
          </Button>
          <Typography variant="caption" style={{ flexBasis: 144, flexGrow: 1, minWidth: 0 }}>
            {selectedFilters.length ? selectedFilters.join(' · ') : 'All transactions'}
          </Typography>
        </View>
        {filtersOpen ? (
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 }}
          >
            <NativeSelect
              label="Type"
              value={typeFilter}
              onChange={setTypeFilter}
              options={[{ label: 'All types', value: 'all' }, ...types]}
              style={filterField}
            />
            {list.showCategory && categories.length ? (
              <NativeSelect
                label="Category"
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={[
                  { label: 'All categories', value: 'all' },
                  ...categories.map((value) => ({ label: value, value })),
                ]}
                style={filterField}
              />
            ) : null}
            {contributors.length ? (
              <NativeSelect
                label="Contributor"
                value={contributorFilter}
                onChange={setContributorFilter}
                options={[
                  { label: 'All contributors', value: 'all' },
                  ...contributors.map((value) => ({ label: value, value })),
                ]}
                style={filterField}
              />
            ) : null}
          </View>
        ) : null}
      </View>
      <AnalyticsSection
        title="Cash flow"
        description="Refunds reduce expenses. Transfers and adjustments appear in transaction activity."
      >
        <View>
          <AnalyticsValueRow
            label="Income"
            value={money(summary.incomeMinor)}
            color={tokens.income}
          />
          <AnalyticsValueRow
            label="Net expenses"
            value={money(summary.expenseMinor)}
            color={tokens.expense}
          />
          <AnalyticsValueRow label="Net cash flow" value={money(summary.netMinor)} />
        </View>
        {bucketAmounts.length ? (
          <ColumnChart
            height={176}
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
        ) : items.length ? (
          <ColumnChart
            height={156}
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
        ) : null}
      </AnalyticsSection>
      {items.length ? (
        <>
          <AnalyticsSection title="Transaction mix" description="Number of transactions by type">
            <ColumnChart
              height={144}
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
              showLegend={false}
            />
          </AnalyticsSection>
          {list.showCategory ? (
            <AnalyticsSection
              title="Expenses by category"
              description="Expenses less refunds in each category"
            >
              {summary.categories.some((category) => category.amountMinor <= 0n) ? (
                <View>
                  {summary.categories.map((category) => (
                    <AnalyticsValueRow
                      key={category.id}
                      label={category.label}
                      value={money(category.amountMinor)}
                    />
                  ))}
                </View>
              ) : summary.categories.length ? (
                <BreakdownDonut
                  items={summary.categories}
                  totalMinor={summary.expenseMinor}
                  currency={currency}
                />
              ) : (
                <Typography variant="caption">No expenses or refunds in this period.</Typography>
              )}
            </AnalyticsSection>
          ) : null}
          <AnalyticsSection
            title="People"
            description="Transaction contributions with private names hidden"
          >
            {summary.people.length ? (
              summary.people.map((person) => (
                <View key={person.label} style={{ gap: 2 }}>
                  <Typography variant="small">
                    {person.label} · {person.count}{' '}
                    {person.count === 1 ? 'transaction' : 'transactions'}
                  </Typography>
                  <AnalyticsValueRow
                    label="Income"
                    value={money(person.incomeMinor)}
                    color={tokens.income}
                  />
                  <AnalyticsValueRow
                    label="Net expenses"
                    value={money(person.expenseMinor)}
                    color={tokens.expense}
                  />
                </View>
              ))
            ) : (
              <Typography variant="caption">No contributor details available.</Typography>
            )}
          </AnalyticsSection>
        </>
      ) : null}
      <ListTransactionSection
        items={items}
        showDateTime={list.showDateTime}
        showCategory={list.showCategory}
        sortControl={
          <NativeSelect
            label="Sort transactions"
            hideLabel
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
        }
      />
    </>
  );
}
