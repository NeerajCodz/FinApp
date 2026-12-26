import React, { useCallback, useMemo } from 'react';
import { FlatList, View, type ListRenderItem } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnalyticsHeader } from '@finapp/ui/analytics';
import {
  buildAliasMap,
  formatCustomRangeTitle,
  normalizeAnalyticsAccounts,
  normalizeAnalyticsCategories,
  normalizeAnalyticsTransactions,
  parseBreakdownQuery,
  type AnalyticsTransactionRecord,
} from '@finapp/ui/analytics/model';
import { useAnalyticsBreakdown } from '@finapp/ui/analytics/use-analytics';
import { CategoryIcon, TransactionRow, formatTransactionDate } from '@finapp/ui/finance';
import { Button, Typography, useTheme } from '@finapp/ui/native';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import type { LocalRecord } from '@/local/repository';
import { displayAccountName } from '@/lib/ledger';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { formatMinor } from '@/lib/money';

const transactionKey = (record: AnalyticsTransactionRecord) => record.id;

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
    () =>
      normalizeAnalyticsAccounts(accountState.data ?? [], {
        formatName: displayAccountName,
        balanceFor: () => undefined,
      }),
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
    ready: Boolean(profile && rangeState.data && accountState.data && categoryState.data),
  });

  const renderTransaction = useCallback<ListRenderItem<AnalyticsTransactionRecord>>(
    ({ item: record }) => {
      const category = categoryById.get(record.categoryId ?? '');
      const account = accountById.get(record.accountId ?? '');
      return (
        <View style={{ borderTopWidth: 1, borderTopColor: tokens.borderSubtle }}>
          <TransactionRow
            title={record.title || record.merchant || 'Transaction'}
            merchant={record.merchant}
            category={category?.name}
            categoryIcon={category?.icon}
            account={account?.name}
            date={formatTransactionDate(record.occurredAt, record.hasTime === true, timeZone)}
            status={record.status}
            amountMinor={record.amountMinor}
            currency={record.currency}
            type={record.type}
            semanticType={record.groupId ? 'split' : undefined}
            onPress={() =>
              router.push({ pathname: '/transaction/[id]', params: { id: record.id } })
            }
          />
        </View>
      );
    },
    [accountById, categoryById, timeZone, tokens.borderSubtle],
  );

  const error = profileState.error || categoryState.error || accountState.error || rangeState.error;
  const unavailable =
    !userId ||
    !query.valid ||
    (profileState.data && !profile) ||
    (result && !result.item && rangeState.covered);
  const visibleResult = unavailable ? null : result;
  const item = visibleResult?.item;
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
        title={query.valid ? query.dimensionTitle : 'Breakdown'}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/analytics'))}
      />
      <FlatList
        data={item ? visibleResult?.rows : null}
        keyExtractor={transactionKey}
        renderItem={renderTransaction}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 16 }}
        contentInsetAdjustmentBehavior="never"
        scrollIndicatorInsets={{ bottom: insets.bottom }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={
          <View style={{ gap: 8 }}>
            {unavailable ? (
              <>
                <Typography variant="heading">Breakdown unavailable</Typography>
                <Typography variant="small">
                  This selection or date range is no longer available.
                </Typography>
                <Button
                  onPress={() => router.replace('/analytics')}
                  style={{ alignSelf: 'flex-start' }}
                >
                  Back to analytics
                </Button>
              </>
            ) : (
              <>
                {error ? (
                  <View
                    style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
                  >
                    <Typography
                      variant="small"
                      accessibilityRole="alert"
                      style={{ flexGrow: 1, flexBasis: 160, color: tokens.destructive }}
                    >
                      {item
                        ? 'Showing saved data. Refresh failed; share may be incomplete.'
                        : 'Breakdown data is unavailable.'}
                    </Typography>
                    <Button
                      variant="outline"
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
                ) : null}
                {rangeState.refreshing ? (
                  <Typography variant="caption" accessibilityLiveRegion="polite">
                    {'Refreshing transactions\u2026'}
                  </Typography>
                ) : null}
                {item ? (
                  <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {query.dimension === 'category' ? (
                        <CategoryIcon label={item.label} icon={visibleResult?.categoryIcon} />
                      ) : null}
                      <Typography
                        variant="heading"
                        accessibilityRole="header"
                        style={{ flex: 1, minWidth: 0 }}
                      >
                        {item.label}
                      </Typography>
                    </View>
                    <Typography variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
                      {formatMinor(item.amountMinor, query.currency)}
                    </Typography>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 }}>
                      <Typography variant="caption">
                        {visibleResult?.sharePercent == null
                          ? 'Net spending'
                          : `${visibleResult.sharePercent}% of spending`}
                      </Typography>
                      <Typography variant="caption" style={{ flexShrink: 1 }}>
                        {formatCustomRangeTitle(query.startAt, query.endAt, timeZone)}
                      </Typography>
                    </View>
                    <Typography variant="bodyLarge" accessibilityRole="header">
                      Transactions
                    </Typography>
                    {visibleResult?.rows.length === 0 ? (
                      <Typography variant="small">
                        {rangeState.covered
                          ? 'No posted expenses or refunds match this breakdown.'
                          : 'No matching saved rows. Refresh to confirm the full period.'}
                      </Typography>
                    ) : null}
                  </>
                ) : !error ? (
                  <Typography variant="small" accessibilityLiveRegion="polite">
                    Loading breakdown…
                  </Typography>
                ) : null}
              </>
            )}
          </View>
        }
      />
    </View>
  );
}
