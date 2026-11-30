import React from 'react';
import { View } from 'react-native';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';
import { TransactionRow } from '../../finance/native/TransactionRow';
import { FinanceEmptyState } from '../../finance/native/FinanceEmptyState';
import type { TransactionType } from '../../finance/types';
import { ActivitySectionHeading, activityCardStyle } from './ActivityCard';

export type ActivityTransactionItem = {
  id: string;
  title: string;
  category: string;
  categoryIcon?: string;
  account?: string;
  merchant?: string;
  date: string;
  amountMinor: bigint;
  currency: string;
  type: TransactionType;
};

/** Native twin of the web Activity transactions card. */
export function ActivityTransactionList({
  items,
  loading,
  query,
  onSelect,
}: {
  items: readonly ActivityTransactionItem[];
  loading: boolean;
  query: string;
  onSelect: (id: string) => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={activityCardStyle(tokens)}>
      <ActivitySectionHeading
        title="Transactions"
        caption="Your latest activity"
        aside={`${items.length} records`}
      />
      {loading ? (
        <Text style={{ color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
          Loading activity…
        </Text>
      ) : items.length === 0 ? (
        <FinanceEmptyState
          kind={query ? 'search' : 'activity'}
          compact
          title={query ? 'No search matches' : 'No activity in this period'}
          description={
            query
              ? 'Try another merchant, title, category, account, or amount.'
              : 'Transactions matching this date range and filters will appear here.'
          }
        />
      ) : (
        items.map((item) => (
          <View
            key={item.id}
            style={{ borderTopWidth: 1, borderTopColor: tokens.borderSubtle, paddingVertical: 6 }}
          >
            <TransactionRow
              title={item.title}
              category={item.category}
              categoryIcon={item.categoryIcon}
              merchant={item.merchant}
              account={item.account}
              date={item.date}
              amountMinor={item.amountMinor}
              currency={item.currency}
              type={item.type}
              onPress={() => onSelect(item.id)}
            />
          </View>
        ))
      )}
    </View>
  );
}
