import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, View, type ListRenderItemInfo } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check } from '@finapp/ui/icons/native';
import { Button, Pressable, Text, useTheme } from '@finapp/ui/native';
import { FinanceEmptyState } from '../../finance/native/FinanceEmptyState';
import { TransactionListRow } from '../../finance/native/TransactionListRow';
import type { TransactionTableItem } from '../../finance/types';

export type ActivityTransactionItem = TransactionTableItem & {
  day?: string;
  subtitle?: string;
  status?: string;
};

const itemKey = (item: ActivityTransactionItem) => item.id;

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
  header,
  footer,
  empty,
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
  header?: React.ReactNode;
  footer?: React.ReactNode;
  empty?: React.ReactElement;
}) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [selecting, setSelecting] = useState(false);
  const selected = React.useMemo(() => new Set(selectedIds), [selectedIds]);
  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<ActivityTransactionItem>) => {
      const checked = selected.has(item.id);
      const selectable = selectableIds?.has(item.id);
      return (
        <View style={{ borderBottomWidth: 1, borderBottomColor: tokens.borderSubtle }}>
          {item.day && item.day !== items[index - 1]?.day ? (
            <Text
              accessibilityRole="header"
              style={{
                color: tokens.foregroundMuted,
                backgroundColor: tokens.surfaceSubtle,
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 7,
                marginTop: index ? 10 : 0,
                fontSize: 13,
                lineHeight: 18,
              }}
            >
              {item.day}
            </Text>
          ) : null}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: checked ? tokens.surfaceSubtle : 'transparent',
            }}
          >
            {selecting ? (
              selectable ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`Select ${item.title}`}
                  accessibilityState={{ checked, disabled: deletePending }}
                  disabled={deletePending}
                  onPress={() => onToggleSelect?.(item.id)}
                  style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: 5,
                      borderWidth: 1,
                      borderColor: checked ? tokens.primary : tokens.borderControl,
                      backgroundColor: checked ? tokens.primary : tokens.surfaceRaised,
                    }}
                  >
                    {checked ? <Check size={14} color={tokens.primaryForeground} /> : null}
                  </View>
                </Pressable>
              ) : (
                <View style={{ width: 48 }} />
              )
            ) : null}
            <TransactionListRow
              item={item}
              subtitle={item.subtitle}
              status={item.status}
              onSelect={onSelect}
            />
          </View>
        </View>
      );
    },
    [deletePending, items, onSelect, onToggleSelect, selectableIds, selected, selecting, tokens],
  );

  return (
    <View style={{ flex: 1, backgroundColor: tokens.background }}>
      <FlatList
        data={items}
        keyExtractor={itemKey}
        renderItem={renderItem}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: insets.top + 12,
          paddingBottom: 24,
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={
          <View style={{ gap: 16, paddingBottom: 10 }}>
            {header}
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
              <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
                <Text
                  accessibilityRole="header"
                  style={{ fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 22, lineHeight: 27 }}
                >
                  Timeline
                </Text>
                {!loading && items.length > 0 ? (
                  <Text style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
                    {items.length} {items.length === 1 ? 'transaction' : 'transactions'}
                  </Text>
                ) : null}
              </View>
              {!selecting && onToggleSelect && selectableIds?.size ? (
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => setSelecting(true)}
                  style={{ minHeight: 48 }}
                >
                  Select
                </Button>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View
              accessibilityLiveRegion="polite"
              style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}
            >
              <ActivityIndicator color={tokens.primary} />
              <Text style={{ color: tokens.foregroundMuted }}>Loading activity…</Text>
            </View>
          ) : (
            (empty ?? (
              <FinanceEmptyState
                compact
                kind={query ? 'search' : 'activity'}
                title={query ? 'No search matches' : 'No activity in this period'}
                description={
                  query
                    ? 'Try another merchant, category, account, or amount.'
                    : 'Choose another date range or change the filters.'
                }
              />
            ))
          )
        }
        ListFooterComponent={footer ? <View style={{ paddingTop: 20 }}>{footer}</View> : null}
      />
      {selecting || actionError ? (
        <View
          style={{
            paddingHorizontal: 20,
            paddingVertical: 8,
            borderTopWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.surfaceRaised,
            gap: 6,
          }}
        >
          {actionError ? (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={{ color: tokens.expense }}
            >
              {actionError}
            </Text>
          ) : null}
          {selecting ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <Text accessibilityLiveRegion="polite" style={{ flexGrow: 1 }}>
                {selected.size} selected
              </Text>
              <Button
                size="sm"
                variant="ghost"
                disabled={deletePending}
                onPress={() => {
                  onClearSelection?.();
                  setSelecting(false);
                }}
                style={{ minHeight: 48 }}
              >
                Done
              </Button>
              {onDeleteSelected ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!selected.size || deletePending}
                  onPress={onDeleteSelected}
                  style={{ minHeight: 48 }}
                >
                  {deletePending ? 'Moving…' : 'Move to Trash'}
                </Button>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
