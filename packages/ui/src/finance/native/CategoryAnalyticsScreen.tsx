import React from 'react';
import { ScrollView, View, StyleSheet } from 'react-native';
import { Tag } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChartBar,
  MagnifyingGlass as Search,
  TriangleAlert,
  Wallet,
} from '@finapp/ui/icons/native';
import {
  IconButton,
  Input,
  NativeSelect,
  Pressable,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { FinanceEmptyState } from './FinanceEmptyState';
import { formatMinor } from '../money';
import { CategoryIcon } from './CategoryIcon';
import {
  ColumnChart,
  DonutChart,
  Meter,
  RankedBars,
  compactMoney,
  fullMoney,
} from '../../charts/native';
import { toMajor } from '../../analytics/chart-utils';
import {
  categoryAnalyticsColor,
  categoryAnalyticsPercent,
  categoryAnalyticsPeriodOptions,
  categoryAnalyticsScopeOptions,
  useCategoryAnalyticsViewModel,
  type CategoryAnalyticsPeriod,
  type CategoryAnalyticsScreenProps,
} from '../useCategoryAnalyticsViewModel';

export type {
  AnalyticsAccount,
  AnalyticsCategory,
  AnalyticsTransaction,
  CategoryAnalyticsScreenProps,
} from '../useCategoryAnalyticsViewModel';

export function CategoryAnalyticsScreen({
  categories,
  accounts,
  transactions,
  defaultCurrency,
  loading = false,
  error,
  onOpenCategory,
  onBack,
}: CategoryAnalyticsScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    period,
    setPeriod,
    scope,
    setScope,
    accountId,
    setAccountId,
    categoryId,
    setCategoryId,
    currency,
    setCurrency,
    search,
    setSearch,
    currencyOptions,
    scopedCategories,
    current,
    expenseRows,
    incomeRows,
    limitsAtRisk,
    expenseCount,
    average,
    donutRows,
    donutTotal,
    donutLegendRows,
    donutOther,
    monthlyBuckets: monthly,
    monthlyCategories,
    monthlyOtherValues,
    growing,
    mostActive,
    inactive,
    highestIncome,
    periodLabel,
    periodRange,
    usageRows,
    performanceRows,
  } = useCategoryAnalyticsViewModel({ categories, transactions, defaultCurrency });
  const tone = {
    expense: tokens.expense,
    income: tokens.income,
    accent: tokens.primary,
    violet: tokens.chart.violet,
    warning: tokens.warning,
    blue: tokens.chart.blue,
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 40 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headingRow}>
        {onBack ? (
          <IconButton label="Back" variant="ghost" onPress={onBack}>
            <ArrowLeft size={20} color={tokens.foreground} />
          </IconButton>
        ) : null}
        <View style={styles.heading}>
          <Typography variant="title">Category analytics</Typography>
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            See how spending and income move across your categories.
          </Typography>
        </View>
      </View>
      <View
        style={[
          styles.search,
          { borderColor: tokens.border, backgroundColor: tokens.surfaceSubtle },
        ]}
      >
        <Search size={16} color={tokens.foregroundMuted} />
        <Input
          accessibilityLabel="Search categories"
          placeholder="Search categories"
          value={search}
          onChangeText={setSearch}
          style={styles.searchInput}
        />
      </View>
      <View style={styles.selectGrid}>
        <NativeSelect
          label="Period"
          style={styles.selectCell}
          value={period}
          onChange={(value) => setPeriod(value as CategoryAnalyticsPeriod)}
          options={[...categoryAnalyticsPeriodOptions]}
        />
        <NativeSelect
          label="Account"
          style={styles.selectCell}
          value={accountId}
          onChange={setAccountId}
          options={[
            { value: 'all', label: 'All accounts' },
            ...accounts.map((item) => ({ value: item.id, label: item.name })),
          ]}
        />
        <NativeSelect
          label="Category"
          style={styles.selectCell}
          value={categoryId}
          onChange={setCategoryId}
          options={[
            { value: 'all', label: 'All categories' },
            ...categories.map((item) => ({ value: item.id, label: item.name })),
          ]}
        />
        <NativeSelect
          label="Currency"
          style={styles.selectCell}
          value={currency}
          onChange={setCurrency}
          options={currencyOptions.map((value) => ({ value, label: value }))}
        />
      </View>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Category type filter"
        style={[
          styles.toolbar,
          { borderColor: tokens.borderSubtle, backgroundColor: tokens.surfaceSubtle },
        ]}
      >
        {categoryAnalyticsScopeOptions.map((item) => {
          const active = scope === item.value;
          return (
            <Pressable
              key={item.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setScope(item.value)}
              style={({ pressed }) => [
                styles.toolbarItem,
                active && { backgroundColor: tokens.foreground },
                { opacity: pressed ? 0.2 : 1 },
              ]}
            >
              <Typography
                variant="caption"
                numberOfLines={1}
                style={{
                  fontSize: 12,
                  color: active ? tokens.background : tokens.foregroundMuted,
                }}
              >
                {item.label}
              </Typography>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <Typography accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {error}
        </Typography>
      ) : null}
      {loading ? (
        <Typography
          variant="small"
          accessibilityLiveRegion="polite"
          style={{ color: tokens.foregroundMuted, paddingVertical: 28 }}
        >
          Loading category activity…
        </Typography>
      ) : (
        <>
          <View style={styles.metrics}>
            <Metric
              icon={<Tag size={16} color={tone.expense} />}
              label={`Total spent ${periodLabel}`}
              value={formatMinor(current.spent, currency)}
              note={
                growing
                  ? `${growing.change! > 0 ? '↑' : '↓'} ${Math.abs(growing.change!)}% from previous period`
                  : 'Across selected categories'
              }
              tone={tone.expense}
            />
            <Metric
              icon={<ArrowUpRight size={17} color={tone.income} />}
              label={`Total received ${periodLabel}`}
              value={formatMinor(current.received, currency)}
              note={`${incomeRows.length} income ${incomeRows.length === 1 ? 'category' : 'categories'}`}
              tone={tone.income}
            />
            <Metric
              icon={<ChartBar size={17} color={tone.violet} />}
              label="Average category spend"
              value={formatMinor(average, currency)}
              note={`Across ${expenseCount} expense ${expenseCount === 1 ? 'category' : 'categories'}`}
              tone={tone.violet}
            />
            <Metric
              icon={<TriangleAlert size={16} color={tone.warning} />}
              label="Limits at risk"
              value={String(limitsAtRisk)}
              note="Categories at or past their alert level"
              tone={tone.warning}
            />
          </View>
          <View
            style={[
              styles.card,
              { borderColor: tokens.borderSubtle, backgroundColor: tokens.card },
            ]}
          >
            <Section
              title="Expense distribution"
              note={`Positive net spending by category · ${periodLabel}`}
            />
            {donutRows.length ? (
              <DonutChart
                caption={`Expense distribution totaling ${formatMinor(donutTotal, currency)}`}
                centerValue={formatMinor(donutTotal, currency)}
                centerLabel="Positive spend"
                size={180}
                items={[
                  ...donutLegendRows.map((item, index) => ({
                    id: item.id,
                    label: item.name,
                    value: toMajor(item.spent, currency),
                    display: formatMinor(item.spent, currency),
                    color: categoryAnalyticsColor(index, tokens.primary, tokens.chart),
                  })),
                  ...(donutOther > 0n
                    ? [
                        {
                          id: '__other__',
                          label: 'Other categories',
                          value: toMajor(donutOther, currency),
                          display: formatMinor(donutOther, currency),
                          color: tokens.foregroundSubtle,
                        },
                      ]
                    : []),
                ]}
                onSelect={(item) => item.id !== '__other__' && onOpenCategory(item.id)}
              />
            ) : (
              <FinanceEmptyState
                kind="analytics"
                title="No positive net spending in this range"
                description="Categories with positive net spending will appear in the distribution."
                compact
              />
            )}
          </View>
          <View
            style={[
              styles.card,
              { borderColor: tokens.borderSubtle, backgroundColor: tokens.card },
            ]}
          >
            <Section title="Top categories by spend" note="Highest posted expenses" />
            <RankedBars
              items={expenseRows.slice(0, 6).map((item, index) => ({
                id: item.id,
                label: item.name,
                value: toMajor(item.spent, currency),
                display: formatMinor(item.spent, currency),
                color: categoryAnalyticsColor(index, tokens.primary, tokens.chart),
                icon: <CategoryIcon label={item.name} icon={item.icon} />,
              }))}
              onSelect={(item) => onOpenCategory(item.id)}
            />
            {expenseRows.length === 0 && (
              <FinanceEmptyState
                kind="analytics"
                title="No posted expenses in this range"
                description="Category spending will appear when matching activity is recorded."
                compact
              />
            )}
          </View>
          <View
            style={[
              styles.card,
              { borderColor: tokens.borderSubtle, backgroundColor: tokens.card },
            ]}
          >
            <Section title="Monthly category spending" note="Last six calendar months" />
            <ColumnChart
              caption={`Posted monthly expenses by category for the last six months in ${currency}`}
              mode="stacked"
              height={220}
              labels={monthly.map((bucket) => bucket.label)}
              titles={monthly.map((bucket) => bucket.label)}
              series={[
                ...monthlyCategories.map((category) => ({
                  id: category.id,
                  label: category.name,
                  color: categoryAnalyticsColor(
                    scopedCategories.findIndex((item) => item.id === category.id),
                    tokens.primary,
                    tokens.chart,
                  ),
                  values: monthly.map((bucket) =>
                    toMajor(
                      bucket.values.find((value) => value.category.id === category.id)?.amount ??
                        0n,
                      currency,
                    ),
                  ),
                })),
                ...(monthlyOtherValues.some((value) => value !== 0n)
                  ? [
                      {
                        id: 'other',
                        label: 'Other',
                        color: tokens.foregroundMuted,
                        values: monthlyOtherValues.map((value) => toMajor(value, currency)),
                      },
                    ]
                  : []),
              ]}
              format={(value) => fullMoney(value, currency)}
              axisFormat={(value) => compactMoney(value, currency)}
              showLegend
            />
          </View>
          <View
            style={[
              styles.card,
              { borderColor: tokens.borderSubtle, backgroundColor: tokens.card },
            ]}
          >
            <Section
              title="Category limit utilization"
              note="Spending against active monthly limits"
            />
            {usageRows.length ? (
              usageRows.map((item) => {
                const used = categoryAnalyticsPercent(item.monthSpent, item.limitMinor ?? 0n);
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => onOpenCategory(item.id)}
                    style={({ pressed }) => [styles.usageRow, { opacity: pressed ? 0.2 : 1 }]}
                  >
                    <CategoryIcon label={item.name} icon={item.icon} />
                    <View style={{ flex: 1, gap: 4 }}>
                      <Typography variant="bodyLarge" numberOfLines={1} style={{ fontSize: 14 }}>
                        {item.name}
                      </Typography>
                      <Meter
                        value={Math.max(0, Number(item.monthSpent))}
                        max={Number(item.limitMinor ?? 0n)}
                        warnAt={(item.limitAlertPercent ?? 80) / 100}
                        label={`${used}% of ${formatMinor(item.limitMinor!, item.currency)}`}
                        detail={
                          item.monthSpent > item.limitMinor!
                            ? `${formatMinor(item.monthSpent - item.limitMinor!, item.currency)} over`
                            : `${formatMinor(item.limitMinor! - item.monthSpent, item.currency)} left`
                        }
                      />
                    </View>
                  </Pressable>
                );
              })
            ) : (
              <FinanceEmptyState
                kind="category"
                title="No category limits set"
                description="Set a monthly limit to track category spending against a target."
                compact
              />
            )}
          </View>
          <View
            style={[
              styles.card,
              { borderColor: tokens.borderSubtle, backgroundColor: tokens.card },
            ]}
          >
            <Section title="Key insights" note="Based on your selected filters and period" />
            <Insight
              icon={<ArrowDownRight size={18} color={tone.expense} />}
              tone={tone.expense}
              label="Fastest growing category"
              value={growing?.name ?? 'No increase to report'}
              note={
                growing
                  ? `${growing.change}% more than the previous period`
                  : 'Not enough comparable activity'
              }
            />
            <Insight
              icon={<ArrowUpRight size={18} color={tone.income} />}
              tone={tone.income}
              label="Highest income category"
              value={highestIncome?.name ?? 'No income this period'}
              note={
                highestIncome
                  ? `${formatMinor(highestIncome.received, highestIncome.currency)} received`
                  : 'No posted income in this range'
              }
            />
            <Insight
              icon={<Wallet size={18} color={tone.blue} />}
              tone={tone.blue}
              label="Most active category"
              value={mostActive?.name ?? 'No activity yet'}
              note={
                mostActive
                  ? `${mostActive.count} posted transactions`
                  : 'No category transactions in this range'
              }
            />
            <Insight
              icon={
                <Typography style={{ color: tokens.foregroundMuted, fontSize: 16 }}>—</Typography>
              }
              tone={tokens.foregroundMuted}
              label="No activity"
              value={inactive?.name ?? 'All active'}
              note={
                inactive ? `No posted transactions ${periodLabel}` : 'Every category has activity'
              }
            />
          </View>
          <View
            style={[
              styles.card,
              { borderColor: tokens.borderSubtle, backgroundColor: tokens.card },
            ]}
          >
            <Section title="Category performance" note={periodRange} />
            {performanceRows.length ? (
              performanceRows.map((item) => {
                const limitUse =
                  item.limitMinor && item.limitMinor > 0n
                    ? categoryAnalyticsPercent(item.monthSpent, item.limitMinor)
                    : null;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${item.name}`}
                    onPress={() => onOpenCategory(item.id)}
                    style={({ pressed }) => [
                      styles.performanceRow,
                      { borderTopColor: tokens.borderSubtle, opacity: pressed ? 0.2 : 1 },
                    ]}
                  >
                    <CategoryIcon label={item.name} icon={item.icon} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={styles.performanceTitle}>
                        <Typography
                          variant="bodyLarge"
                          numberOfLines={1}
                          style={{ flex: 1, fontSize: 14 }}
                        >
                          {item.name}
                        </Typography>
                        <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                          {item.count} {item.count === 1 ? 'transaction' : 'transactions'}
                        </Typography>
                      </View>
                      <View style={styles.performanceAmounts}>
                        <PerfCell label="Spent">
                          <Typography variant="caption" style={{ color: tokens.expense }}>
                            {item.spent ? formatMinor(item.spent, currency) : '—'}
                          </Typography>
                        </PerfCell>
                        <PerfCell label="Received">
                          <Typography variant="caption" style={{ color: tokens.income }}>
                            {item.received ? formatMinor(item.received, currency) : '—'}
                          </Typography>
                        </PerfCell>
                        <PerfCell label="Vs previous">
                          <Typography
                            variant="caption"
                            style={{
                              color:
                                item.change === null
                                  ? tokens.foregroundMuted
                                  : item.change > 0
                                    ? tokens.expense
                                    : tokens.income,
                            }}
                          >
                            {item.change === null
                              ? '—'
                              : `${item.change > 0 ? '↑' : item.change < 0 ? '↓' : '–'} ${Math.abs(item.change)}%`}
                          </Typography>
                        </PerfCell>
                      </View>
                      {limitUse !== null && (
                        <Meter
                          value={Math.max(0, Number(item.monthSpent))}
                          max={Number(item.limitMinor ?? 0n)}
                          warnAt={(item.limitAlertPercent ?? 80) / 100}
                          label={`${limitUse}% of ${formatMinor(item.limitMinor!, item.currency)}`}
                          thin
                        />
                      )}
                    </View>
                    <ArrowRight size={16} color={tokens.foregroundSubtle} />
                  </Pressable>
                );
              })
            ) : (
              <FinanceEmptyState
                kind="search"
                title="No matching categories"
                description="Try changing the account, currency, category, or search filters."
                compact
              />
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function PerfCell({ label, children }: { label: string; children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: 1 }}>
      <Typography variant="caption" style={{ color: tokens.foregroundSubtle, fontSize: 10 }}>
        {label}
      </Typography>
      {children}
    </View>
  );
}
function Section({ title, note }: { title: string; note: string }) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: 4, marginBottom: 10 }}>
      <Typography variant="heading">{title}</Typography>
      <Typography variant="caption" style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
        {note}
      </Typography>
    </View>
  );
}
function Metric({
  icon,
  label,
  value,
  note,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note: string;
  tone: string;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[styles.metric, { borderColor: tokens.borderSubtle, backgroundColor: tokens.card }]}
    >
      <View style={[styles.metricIcon, { backgroundColor: `${tone}1f` }]}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Typography variant="caption" numberOfLines={2} style={{ color: tokens.foregroundMuted }}>
          {label}
        </Typography>
        <Typography
          variant="heading"
          numberOfLines={1}
          style={{ fontSize: 17, lineHeight: 22, fontVariant: ['tabular-nums'] }}
        >
          {value}
        </Typography>
        <Typography variant="caption" style={{ color: tokens.foregroundMuted, fontSize: 10 }}>
          {note}
        </Typography>
      </View>
    </View>
  );
}
function Insight({
  icon,
  tone,
  label,
  value,
  note,
}: {
  icon: React.ReactNode;
  tone: string;
  label: string;
  value: string;
  note: string;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.insight,
        { borderColor: tokens.borderSubtle, backgroundColor: tokens.surfaceSubtle },
      ]}
    >
      <View style={[styles.insightIcon, { backgroundColor: `${tone}1f` }]}>{icon}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
          {label}
        </Typography>
        <Typography
          variant="bodyLarge"
          numberOfLines={1}
          style={{ fontSize: 14, fontFamily: 'Manrope_700Bold' }}
        >
          {value}
        </Typography>
        <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
          {note}
        </Typography>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 18, gap: 10 },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 4 },
  heading: { flex: 1, minWidth: 0, gap: 4 },
  search: {
    minHeight: 45,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 12,
  },
  searchInput: {
    flex: 1,
    minHeight: 40,
    borderWidth: 0,
    paddingHorizontal: 0,
    backgroundColor: 'transparent',
  },
  selectGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectCell: { flexGrow: 1, flexBasis: '46%', minWidth: 0 },
  toolbar: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderRadius: 12,
  },
  toolbarItem: {
    flex: 1,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderRadius: 9,
  },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 0,
    minHeight: 92,
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 10,
    borderWidth: 1,
    borderRadius: 13,
    gap: 8,
  },
  metricIcon: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
  },
  card: {
    padding: 15,
    borderWidth: 1,
    borderRadius: 16,
    gap: 8,
  },
  usageRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 4 },
  insight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: 4,
  },
  insightIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  performanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  performanceTitle: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  performanceAmounts: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
    marginBottom: 5,
  },
});
