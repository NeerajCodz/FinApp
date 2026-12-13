import React from 'react';
import { View } from 'react-native';
import { Check } from 'lucide-react-native';
import { Button } from '@finapp/ui/native';
import { Pressable } from '../../native/Pressable';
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
  selectableIds,
  selectedIds,
  onToggleSelect,
  onClearSelection,
  onDeleteSelected,
  deletePending = false,
  actionError,
}: {
  items: readonly ActivityTransactionItem[];
  loading: boolean;
  query: string;
  onSelect: (id: string) => void;
  selectableIds?: ReadonlySet<string>;
  selectedIds?: readonly string[];
  onToggleSelect?: (id: string) => void;
  onClearSelection?: () => void;
  onDeleteSelected?: () => void;
  deletePending?: boolean;
  actionError?: string | null;
}) {
  const { tokens } = useTheme();
  const selected = new Set(selectedIds ?? []);
  const selectedCount = selected.size;
  return (
    <View style={activityCardStyle(tokens)}>
      <ActivitySectionHeading
        title="Transactions"
        caption="Your latest activity"
        aside={`${items.length} records`}
      />
      {!!onToggleSelect && selectedCount > 0 && (
        <View
          accessibilityLabel="Selected transactions"
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingVertical: 8,
            paddingHorizontal: 10,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.surfaceRaised,
          }}
        >
          <Text
            style={{
              color: tokens.primary,
              fontFamily: 'Manrope_600SemiBold',
              fontSize: 12,
              lineHeight: 16,
            }}
          >
            {selectedCount} selected
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear selection"
              disabled={deletePending}
              onPress={onClearSelection}
              style={({ pressed }) => ({
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
                opacity: deletePending ? 0.5 : pressed ? 0.72 : 1,
              })}
            >
              <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}>
                Clear selection
              </Text>
            </Pressable>
            <Button variant="outline" size="sm" disabled={deletePending} onPress={onDeleteSelected}>
              {deletePending ? 'Deleting…' : `Delete selected (${selectedCount})`}
            </Button>
          </View>
        </View>
      )}
      {!!actionError && (
        <Text
          accessibilityRole="alert"
          style={{ color: tokens.expense, fontSize: 12, lineHeight: 17 }}
        >
          {actionError}
        </Text>
      )}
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
        items.map((item) => {
          const selectable = selectableIds?.has(item.id) ?? false;
          const checked = selected.has(item.id);
          return (
            <View
              key={item.id}
              style={{
                borderTopWidth: 1,
                borderTopColor: tokens.borderSubtle,
                paddingVertical: 6,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: checked ? tokens.surfaceRaised : 'transparent',
                borderRadius: checked ? 8 : 0,
                paddingHorizontal: checked ? 4 : 0,
              }}
            >
              {!!onToggleSelect && (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={
                    selectable ? `Select ${item.title}` : `${item.title} cannot be selected`
                  }
                  accessibilityState={{ checked, disabled: !selectable }}
                  disabled={!selectable}
                  hitSlop={8}
                  onPress={() => onToggleSelect(item.id)}
                  style={{
                    width: 20,
                    height: 20,
                    borderWidth: 1,
                    borderRadius: 5,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderColor: checked ? tokens.primary : tokens.borderSubtle,
                    backgroundColor: checked ? tokens.primary : 'transparent',
                    opacity: selectable ? 1 : 0.4,
                  }}
                >
                  {checked && (
                    <Check size={13} color={tokens.primaryForeground} strokeWidth={2.5} />
                  )}
                </Pressable>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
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
            </View>
          );
        })
      )}
    </View>
  );
}
