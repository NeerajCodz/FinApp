import React, { useMemo, useState } from 'react';
import { ScrollView, View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BarChart3, Tag } from 'lucide-react-native';
import { ArrowRight, Plus, MagnifyingGlass as Search } from '@finapp/ui/icons/native';
import { Button, Input, Pressable, Typography, useTheme } from '@finapp/ui/native';
import { FinanceEmptyState } from './FinanceEmptyState';
import { formatMinor } from '../money';
import { formatTransactionDate } from '../datetime';
import { CategoryIcon } from './CategoryIcon';
import { Meter } from '../../charts/native';

export type CategoryOverviewItem = {
  id: string;
  name: string;
  icon?: string;
  kind: 'expense' | 'income';
  currency: string;
  monthSpentMinor: bigint;
  monthReceivedMinor: bigint;
  recentSpendMinor: bigint;
  monthlyLimitMinor?: bigint;
  /** Alert level for the limit, in percent (default 80). */
  limitAlertPercent?: number;
  transactionCount: number;
  lastActivityAt?: number;
};
export type CategoriesOverviewProps = {
  items: readonly CategoryOverviewItem[];
  defaultCurrency: string;
  loading?: boolean;
  error?: string;
  onOpenCategory: (id: string) => void;
  onAddCategory: () => void;
  onOpenAnalytics: () => void;
};
type Filter = 'all' | 'expense' | 'income' | 'with-limit';
const filters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'with-limit', label: 'With limit' },
];

function dateLabel(timestamp?: number) {
  if (timestamp === undefined) return 'No activity in last 30 days';
  return formatTransactionDate(timestamp, false, 'UTC');
}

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
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const summary = useMemo(
    () => ({
      total: items.length,
      limited: items.filter((item) => item.monthlyLimitMinor !== undefined).length,
      recentSpendMinor: items
        .filter((item) => item.currency === defaultCurrency)
        .reduce((total, item) => total + item.recentSpendMinor, 0n),
      inactive: items.filter((item) => item.lastActivityAt === undefined).length,
    }),
    [defaultCurrency, items],
  );
  const visible = items.filter((item) => {
    if (filter === 'expense' && item.kind !== 'expense') return false;
    if (filter === 'income' && item.kind !== 'income') return false;
    if (filter === 'with-limit' && item.monthlyLimitMinor === undefined) return false;
    return item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  });
  const recentSpendLabel = formatMinor(summary.recentSpendMinor, defaultCurrency);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 36 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Typography variant="title">Categories</Typography>
        <Typography variant="body" style={{ color: tokens.foregroundMuted }}>
          Organize your spending and income, one clear view at a time.
        </Typography>
      </View>
      <View style={[styles.search, { borderColor: tokens.border, backgroundColor: tokens.card }]}>
        <Search size={17} color={tokens.foregroundMuted} />
        <Input
          accessibilityLabel="Search categories"
          placeholder="Search categories"
          value={query}
          onChangeText={setQuery}
          style={styles.searchInput}
        />
      </View>
      <View style={styles.actions}>
        <Button onPress={onAddCategory} style={{ flex: 1 }}>
          <Plus size={17} color={tokens.primaryForeground} />
          <Typography
            numberOfLines={1}
            style={[styles.buttonLabel, { color: tokens.primaryForeground }]}
          >
            Add category
          </Typography>
        </Button>
        <Button variant="outline" onPress={onOpenAnalytics} style={{ flex: 1 }}>
          <BarChart3 size={16} color={tokens.foreground} />
          <Typography numberOfLines={1} style={[styles.buttonLabel, { color: tokens.foreground }]}>
            Category analytics
          </Typography>
        </Button>
      </View>
      {error ? (
        <Typography accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {error}
        </Typography>
      ) : null}
      <View style={styles.summary} accessibilityLabel="Category totals">
        <Summary label="Active categories" value={summary.total} hint="Available now" tone="lime" />
        <Summary
          label="Categories with limits"
          value={summary.limited}
          hint="Monthly limits set"
          tone="warning"
        />
        <Summary
          label="Spent in last 30 days"
          value={recentSpendLabel}
          hint={defaultCurrency}
          tone="expense"
        />
        <Summary
          label="No recent activity"
          value={summary.inactive}
          hint="In the last 30 days"
          tone="income"
        />
      </View>
      <View
        style={[styles.panel, { borderColor: tokens.borderSubtle, backgroundColor: tokens.card }]}
      >
        <View style={{ gap: 5 }}>
          <Typography variant="heading">Your categories</Typography>
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            Track this month’s activity, set limits, and open a category for more detail.
          </Typography>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
          accessibilityLabel="Filter categories"
        >
          {filters.map((item) => {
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
                    borderColor: active ? tokens.foreground : tokens.borderSubtle,
                    backgroundColor: active ? tokens.foreground : 'transparent',
                    opacity: pressed ? 0.2 : 1,
                  },
                ]}
              >
                <Typography
                  variant="caption"
                  style={{
                    color: active ? tokens.background : tokens.foreground,
                    fontFamily: active ? 'Manrope_700Bold' : 'Manrope_500Medium',
                  }}
                >
                  {item.label}
                </Typography>
              </Pressable>
            );
          })}
        </ScrollView>
        {loading ? (
          <Typography
            variant="small"
            accessibilityLiveRegion="polite"
            style={{ paddingVertical: 24, color: tokens.foregroundMuted }}
          >
            Loading your categories…
          </Typography>
        ) : items.length === 0 ? (
          <FinanceEmptyState
            kind="category"
            title="No categories yet"
            description="Give income and spending a clear place to land. Create a category to make your activity easier to understand."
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
          <View>
            {visible.map((item, index) => {
              const used =
                item.monthlyLimitMinor && item.monthlyLimitMinor > 0n
                  ? Number((item.monthSpentMinor * 100n) / item.monthlyLimitMinor)
                  : 0;
              const isOver =
                item.monthlyLimitMinor !== undefined &&
                item.monthSpentMinor > item.monthlyLimitMinor;
              const value = item.kind === 'income' ? item.monthReceivedMinor : item.monthSpentMinor;
              const kindColor = item.kind === 'income' ? tokens.income : tokens.expense;
              return (
                <React.Fragment key={item.id}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${item.name} category`}
                    onPress={() => onOpenCategory(item.id)}
                    style={({ pressed }) => [styles.row, { opacity: pressed ? 0.72 : 1 }]}
                  >
                    <CategoryIcon label={item.name} icon={item.icon} />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                        <Typography
                          variant="bodyLarge"
                          numberOfLines={1}
                          style={{ flexShrink: 1, fontSize: 15 }}
                        >
                          {item.name}
                        </Typography>
                        <View style={[styles.kind, { backgroundColor: `${kindColor}1f` }]}>
                          <Typography
                            variant="caption"
                            style={{ color: kindColor, fontSize: 10, lineHeight: 13 }}
                          >
                            {item.kind}
                          </Typography>
                        </View>
                      </View>
                      <Typography
                        variant="caption"
                        numberOfLines={1}
                        style={{ color: tokens.foregroundMuted }}
                      >
                        {item.transactionCount}{' '}
                        {item.transactionCount === 1 ? 'transaction' : 'transactions'} this month ·{' '}
                        {dateLabel(item.lastActivityAt)}
                      </Typography>
                      {item.monthlyLimitMinor === undefined ? (
                        <Typography variant="caption" style={{ color: tokens.foregroundSubtle }}>
                          No limit
                        </Typography>
                      ) : (
                        <View style={{ gap: 3, maxWidth: 220 }}>
                          <Meter
                            value={Math.max(0, Number(item.monthSpentMinor))}
                            max={Number(item.monthlyLimitMinor)}
                            warnAt={(item.limitAlertPercent ?? 80) / 100}
                            thin
                          />
                          <Typography
                            variant="caption"
                            style={{ color: tokens.foregroundMuted, fontSize: 10 }}
                          >
                            {isOver ? 'Over · ' : ''}
                            {used}% of {formatMinor(item.monthlyLimitMinor, item.currency)}
                          </Typography>
                        </View>
                      )}
                    </View>
                    <Typography
                      variant="small"
                      style={{
                        color: kindColor,
                        fontFamily: 'Manrope_700Bold',
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {formatMinor(value, item.currency)}
                    </Typography>
                    <ArrowRight size={17} color={tokens.foregroundSubtle} />
                  </Pressable>
                  {index < visible.length - 1 && (
                    <View style={[styles.separator, { backgroundColor: tokens.borderSubtle }]} />
                  )}
                </React.Fragment>
              );
            })}
          </View>
        )}
      </View>
      <View
        style={[styles.note, { borderColor: tokens.borderSubtle, backgroundColor: tokens.card }]}
      >
        <View style={{ flexDirection: 'row', gap: 14 }}>
          <View style={[styles.noteIcon, { backgroundColor: `${tokens.primary}1f` }]}>
            <Tag size={17} color={tokens.primary} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Typography style={{ fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 15 }}>
              Keep limits close to your habits
            </Typography>
            <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
              Category limits use the currency and monthly amount saved with each category.
            </Typography>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={onOpenAnalytics}
          style={({ pressed }) => [styles.noteAction, { opacity: pressed ? 0.2 : 1 }]}
        >
          <Typography
            variant="small"
            style={{ color: tokens.primary, fontFamily: 'SpaceGrotesk_600SemiBold' }}
          >
            Explore activity
          </Typography>
          <ArrowRight size={15} color={tokens.primary} />
        </Pressable>
      </View>
    </ScrollView>
  );
}

function Summary({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string | number;
  hint: string;
  tone: string;
}) {
  const { tokens } = useTheme();
  const color =
    tone === 'expense'
      ? tokens.expense
      : tone === 'income'
        ? tokens.income
        : tone === 'warning'
          ? tokens.warning
          : tokens.primary;
  return (
    <View
      style={[styles.metric, { backgroundColor: tokens.card, borderColor: tokens.borderSubtle }]}
    >
      <View style={[styles.metricIcon, { backgroundColor: `${color}21` }]}>
        <Tag size={17} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Typography variant="small" numberOfLines={1} style={{ color: tokens.foregroundMuted }}>
          {label}
        </Typography>
        <Typography
          variant="title"
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{ fontSize: 28, lineHeight: 32, fontVariant: ['tabular-nums'] }}
        >
          {value}
        </Typography>
        <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
          {hint}
        </Typography>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 20, gap: 14 },
  header: { gap: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  buttonLabel: { marginLeft: 7, fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 15 },
  search: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 12,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 0,
    paddingHorizontal: 0,
    backgroundColor: 'transparent',
  },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 11 },
  metric: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 116,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 11,
  },
  metricIcon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
  },
  panel: {
    padding: 16,
    borderWidth: 1,
    borderRadius: 11,
    gap: 16,
  },
  filters: { flexDirection: 'row', gap: 9 },
  filter: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderWidth: 1,
    borderRadius: 10,
  },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  kind: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  separator: { height: StyleSheet.hairlineWidth },
  note: {
    gap: 14,
    padding: 20,
    borderWidth: 1,
    borderRadius: 11,
  },
  noteIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
  },
  noteAction: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 58 },
});
