import React, { useMemo } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft } from '@finapp/ui/icons/native';
import {
  buildAliasMap,
  normalizeAnalyticsAccounts,
  normalizeAnalyticsCategories,
  normalizeAnalyticsTransactions,
  parseBreakdownQuery,
} from '@finapp/ui/analytics/model';
import { useAnalyticsBreakdown } from '@finapp/ui/analytics/use-analytics';
import {
  CategoryIcon,
  FinanceEmptyState,
  TransactionRow,
  formatTransactionDate,
} from '@finapp/ui/finance';
import { Button, Empty, IconButton, Typography, useTheme } from '@finapp/ui/native';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import type { LocalRecord } from '@/local/repository';
import { displayAccountName } from '@/lib/ledger';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { formatMinor } from '@/lib/money';

export default function AnalyticsBreakdownScreen() {
  const params = useLocalSearchParams<{
    dimension: string | string[];
    key: string | string[];
    period: string | string[];
    startAt: string | string[];
    endAt: string | string[];
    account?: string | string[];
    category?: string | string[];
    type?: string | string[];
    currency?: string | string[];
  }>();
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId, fetchTransactionRange } = useLocalSync();
  const profileState = useLocalRecords<LocalRecord>(userId, 'profile');
  const categoryState = useLocalRecords<LocalRecord>(userId, 'category');
  const accountState = useLocalRecords<LocalRecord>(userId, 'account');
  const profile = profileState.data?.[0];
  const timeZone = typeof profile?.timezone === 'string' ? profile.timezone : 'UTC';
  const defaultCurrency =
    typeof profile?.defaultCurrency === 'string' ? profile.defaultCurrency : 'INR';

  const parsedQuery = useMemo(
    () => parseBreakdownQuery(params, defaultCurrency),
    [params, defaultCurrency],
  );
  const rangeState = useLocalTransactionRange<LocalRecord>(
    parsedQuery.valid ? userId : null,
    parsedQuery.valid ? parsedQuery.startAt : 0,
    parsedQuery.valid ? parsedQuery.endAt : 1,
    fetchTransactionRange,
  );

  const normalizedTransactions = useMemo(
    () => normalizeAnalyticsTransactions(rangeState.data ?? []),
    [rangeState.data],
  );
  const normalizedCategories = useMemo(
    () => normalizeAnalyticsCategories(categoryState.data ?? []),
    [categoryState.data],
  );
  const normalizedAccounts = useMemo(
    () => normalizeAnalyticsAccounts(accountState.data ?? [], { formatName: displayAccountName }),
    [accountState.data],
  );
  const categoryById = useMemo(() => buildAliasMap(normalizedCategories), [normalizedCategories]);
  const accountById = useMemo(() => buildAliasMap(normalizedAccounts), [normalizedAccounts]);

  const { query, result } = useAnalyticsBreakdown({
    rawQuery: params,
    defaultCurrency,
    timeZone,
    transactions: normalizedTransactions,
    categories: normalizedCategories,
    accounts: normalizedAccounts,
    ready: Boolean(rangeState.data && accountState.data && categoryState.data),
  });

  const error = profileState.error || categoryState.error || accountState.error || rangeState.error;
  const recover = (
    <View style={{ gap: 12 }}>
      <Empty
        title="Breakdown unavailable"
        description="This selection or date range is no longer available."
      />
      <Button onPress={() => router.replace('/analytics')}>Back to analytics</Button>
    </View>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 48,
        gap: 24,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <IconButton
          label="Go back"
          variant="ghost"
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace('/analytics' as never)
          }
        >
          <ArrowLeft size={21} color={tokens.foreground} />
        </IconButton>
        <Typography variant="title">{query.dimensionTitle}</Typography>
      </View>
      {!query.valid ||
      (profileState.data && !profile) ||
      (result && !result.item && rangeState.covered) ? (
        recover
      ) : (
        <>
          {!!error && (
            <View style={{ gap: 10 }} accessibilityRole="alert">
              <Typography variant="small">
                {result?.item
                  ? 'Showing saved data. Refresh failed; share may be incomplete.'
                  : 'Breakdown data is unavailable.'}
              </Typography>
              <Button
                onPress={() => {
                  profileState.retry();
                  categoryState.retry();
                  accountState.retry();
                  rangeState.retry();
                }}
              >
                Retry
              </Button>
            </View>
          )}
          {!!rangeState.refreshing && (
            <Typography variant="caption">Refreshing transactions…</Typography>
          )}
          {(!result || (!result.item && !rangeState.covered)) && !error ? (
            <Typography variant="heading">Loading breakdown…</Typography>
          ) : (
            result &&
            result.item && (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  {query.dimension === 'category' && (
                    <CategoryIcon label={result.item.label} icon={result.categoryIcon} />
                  )}
                  <Typography variant="heading" style={{ flex: 1 }}>
                    {result.item.label}
                  </Typography>
                </View>
                <Typography variant="heading">
                  {formatMinor(result.item.amountMinor, query.currency)}
                </Typography>
                <Typography variant="caption">
                  {result.sharePercent === null
                    ? 'Net spending'
                    : `${result.sharePercent}% of spending`}{' '}
                  · {query.period}
                </Typography>
                {result.rows.length === 0 ? (
                  <FinanceEmptyState
                    kind="transaction"
                    title="No matching transactions"
                    description={
                      rangeState.covered
                        ? 'No posted expenses or refunds match this breakdown.'
                        : 'No matching saved rows. Refresh to confirm the full period.'
                    }
                    compact
                  />
                ) : (
                  result.rows.map((record) => {
                    const category = categoryById.get(record.categoryId ?? '');
                    const account = accountById.get(record.accountId ?? '');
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
                )}
              </>
            )
          )}
        </>
      )}
    </ScrollView>
  );
}
