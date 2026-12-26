import React from 'react';
import { ScrollView, View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, ChartBar, Plus } from '@finapp/ui/icons/native';
import { Button, Input, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import { withAlpha } from '../../tokens';
import { FinanceEmptyState } from './FinanceEmptyState';
import { formatMinor } from '../money';
import { CategoryIcon } from './CategoryIcon';
import { Meter } from '../../charts/native';
import {
  categoryActivityDateLabel,
  categoryOverviewFilters,
  useCategoriesOverviewViewModel,
  type CategoriesOverviewProps,
} from '../useCategoriesOverviewViewModel';

export type {
  CategoriesOverviewProps,
  CategoryOverviewItem,
} from '../useCategoriesOverviewViewModel';

export function CategoriesOverview({
  items,
  defaultCurrency,
  loading = false,
  error,
  onOpenCategory,
  onAddCategory,
  onOpenAnalytics,
}: CategoriesOverviewProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { filter, setFilter, query, setQuery, summary, visible, recentSpendLabel } =
    useCategoriesOverviewViewModel(items, defaultCurrency);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 },
      ]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <View style={styles.header}>
        <Typography variant="title" accessibilityRole="header">
          Categories
        </Typography>
        <Button onPress={onAddCategory} style={styles.action} accessibilityLabel="Add category">
          <Plus size={17} color={tokens.primaryForeground} />
          <Text style={[styles.actionLabel, { color: tokens.primaryForeground }]}>
            Add category
          </Text>
        </Button>
      </View>
      <View style={styles.toolbar}>
        <Input
          accessibilityLabel="Search categories"
          placeholder="Search categories"
          value={query}
          onChangeText={setQuery}
          style={styles.search}
          returnKeyType="search"
        />
        <Button
          variant="outline"
          onPress={onOpenAnalytics}
          style={styles.action}
          accessibilityLabel="Category analytics"
        >
          <ChartBar size={16} color={tokens.foreground} />
          <Text style={styles.actionLabel}>Analytics</Text>
        </Button>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {error}
        </Text>
      ) : null}
      {loading ? null : (
        <View style={[styles.summary, { backgroundColor: tokens.surfaceSubtle }]}>
          <Summary label="Active categories" value={summary.total} color={tokens.primary} />
          <Summary label="With limits" value={summary.limited} color={tokens.warning} />
          <Summary label="Spent · last 30 days" value={recentSpendLabel} color={tokens.expense} />
          <Summary label="Inactive · last 30 days" value={summary.inactive} />
        </View>
      )}
      <View style={styles.ledger}>
        <View style={[styles.ledgerHeader, { borderBottomColor: tokens.borderSubtle }]}>
          <View style={styles.header}>
            <Typography variant="heading" accessibilityRole="header">
              Your categories
            </Typography>
            <Typography variant="small">This month</Typography>
          </View>
          <View style={styles.filters} accessibilityLabel="Filter categories">
            {categoryOverviewFilters.map((item) => {
              const active = filter === item.value;
              return (
                <Pressable
                  key={item.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setFilter(item.value)}
                  style={({ pressed }) => [
                    styles.filter,
                    {
                      borderColor: active ? tokens.primary : tokens.borderSubtle,
                      backgroundColor: active ? tokens.primary : 'transparent',
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterLabel,
                      { color: active ? tokens.primaryForeground : tokens.foreground },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {loading ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.loading, { color: tokens.foregroundMuted }]}
          >
            Loading your categories
          </Text>
        ) : items.length === 0 ? (
          <FinanceEmptyState
            kind="category"
            compact
            title="No categories yet"
            description="Create a category to organize your spending and income."
            action={<Button onPress={onAddCategory}>Add category</Button>}
          />
        ) : visible.length === 0 ? (
          <FinanceEmptyState
            kind="search"
            compact
            title="No matching categories"
            description={
              query ? 'Try another search or category filter.' : 'No categories match this filter.'
            }
          />
        ) : (
          visible.map((item) => {
            const limit = item.monthlyLimitMinor;
            const used =
              limit !== undefined && limit > 0n ? Number((item.monthSpentMinor * 100n) / limit) : 0;
            const over = limit !== undefined && item.monthSpentMinor > limit;
            const limitLabel =
              limit === undefined
                ? 'No limit'
                : `${over ? 'Over · ' : ''}${used}% of ${formatMinor(limit, item.currency)}`;
            const income = item.kind === 'income';
            const kind = income ? 'Income' : 'Expense';
            const kindColor = income ? tokens.income : tokens.expense;
            const amount = formatMinor(
              income ? item.monthReceivedMinor : item.monthSpentMinor,
              item.currency,
            );
            const count = `${item.transactionCount} ${item.transactionCount === 1 ? 'transaction' : 'transactions'}`;
            const activity = categoryActivityDateLabel(item.lastActivityAt);
            const activityLabel =
              item.lastActivityAt === undefined ? activity : `Last activity ${activity}`;

            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${kind}, ${amount} this month, ${count}, ${activityLabel}, ${limitLabel}`}
                onPress={() => onOpenCategory(item.id)}
                style={({ pressed }) => [
                  styles.row,
                  { borderBottomColor: tokens.borderSubtle, opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <CategoryIcon label={item.name} icon={item.icon} />
                <View style={styles.rowBody}>
                  <View style={styles.rowHeading}>
                    <Text numberOfLines={2} style={styles.rowName}>
                      {item.name}
                    </Text>
                    <Text style={[styles.amount, { color: kindColor }]}>{amount}</Text>
                  </View>
                  <View style={styles.rowMeta}>
                    <Text
                      style={[
                        styles.kind,
                        { color: kindColor, backgroundColor: withAlpha(kindColor, 0.12) },
                      ]}
                    >
                      {kind}
                    </Text>
                    <Typography variant="small">{count}</Typography>
                  </View>
                  <Typography variant="small">
                    {activity}
                    {limit === undefined ? ' · No limit' : ''}
                  </Typography>
                  {limit !== undefined ? (
                    <View style={styles.limit}>
                      <Text
                        style={[
                          styles.meta,
                          { color: over ? tokens.expense : tokens.foregroundMuted },
                        ]}
                      >
                        {limitLabel}
                      </Text>
                      <Meter
                        value={Math.max(0, Number(item.monthSpentMinor))}
                        max={Number(limit)}
                        warnAt={(item.limitAlertPercent ?? 80) / 100}
                        thin
                      />
                    </View>
                  ) : null}
                </View>
                <ArrowRight size={16} color={tokens.foregroundSubtle} />
              </Pressable>
            );
          })
        )}
      </View>
      <Typography variant="small">
        Limits use the monthly amount and currency saved with each category.
      </Typography>
    </ScrollView>
  );
}

function Summary({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <View style={styles.metric}>
      <Typography variant="small">{label}</Typography>
      <Text style={[styles.metricValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 14, gap: 12 },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  action: { height: 'auto', minHeight: 48, paddingHorizontal: 11, paddingVertical: 6 },
  actionLabel: { marginLeft: 6, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  search: { flexGrow: 1, flexBasis: 156, minHeight: 48, paddingHorizontal: 12 },
  summary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: 12,
    padding: 10,
    columnGap: 8,
    rowGap: 6,
  },
  metric: { flexGrow: 1, flexBasis: '46%', minWidth: 0 },
  metricValue: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontSize: 20,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  ledger: { gap: 0 },
  ledgerHeader: { gap: 6, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: {
    flexGrow: 1,
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 10,
  },
  filterLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  loading: { paddingVertical: 16, fontSize: 13, lineHeight: 18 },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowBody: { flex: 1, minWidth: 0, gap: 3 },
  rowHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  rowName: { flex: 1, minWidth: 0, fontWeight: '700', lineHeight: 20 },
  rowMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  kind: { paddingHorizontal: 6, borderRadius: 6, fontSize: 12, lineHeight: 17 },
  limit: { gap: 2 },
  meta: { fontSize: 12, lineHeight: 17 },
  amount: {
    maxWidth: '55%',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
});
