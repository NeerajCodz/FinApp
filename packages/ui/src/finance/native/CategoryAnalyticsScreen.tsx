import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Wallet,
} from '@finapp/ui/icons/native';
import {
  IconButton,
  Input,
  NativeSelect,
  Pressable,
  Text,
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
import { withAlpha } from '../../tokens';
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
  const [filtersExpanded, setFiltersExpanded] = useState(false);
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
  const activeExtraFilters = Number(accountId !== 'all') + Number(categoryId !== 'all');
  const section = [styles.section, { borderTopColor: tokens.borderSubtle }];
  const donutItems = donutLegendRows.map((item, index) => ({
    id: item.id,
    label: item.name,
    value: toMajor(item.spent, currency),
    display: formatMinor(item.spent, currency),
    color: categoryAnalyticsColor(index, tokens.primary, tokens.chart),
  }));
  if (donutOther > 0n) {
    donutItems.push({
      id: '__other__',
      label: 'Other categories',
      value: toMajor(donutOther, currency),
      display: formatMinor(donutOther, currency),
      color: tokens.foregroundSubtle,
    });
  }
  const donutTotalMajor = toMajor(donutTotal, currency);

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
      <View style={styles.headingRow}>
        {onBack ? (
          <IconButton label="Back" variant="ghost" onPress={onBack}>
            <ArrowLeft size={20} color={tokens.foreground} />
          </IconButton>
        ) : null}
        <Text accessibilityRole="header" style={styles.heading}>
          Category analytics
        </Text>
      </View>
      <View style={styles.searchRow}>
        <Input
          accessibilityLabel="Search categories"
          placeholder="Search categories"
          value={search}
          onChangeText={setSearch}
          style={styles.searchInput}
          returnKeyType="search"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: filtersExpanded }}
          accessibilityLabel={`Account and category filters${activeExtraFilters ? `, ${activeExtraFilters} active` : ''}`}
          onPress={() => setFiltersExpanded((expanded) => !expanded)}
          style={({ pressed }) => [
            styles.filterToggle,
            {
              borderColor: filtersExpanded || activeExtraFilters ? tokens.primary : tokens.border,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <Text style={styles.filterLabel}>
            Filters{activeExtraFilters ? ` (${activeExtraFilters})` : ''}
          </Text>
          <ChevronDown
            size={14}
            color={tokens.foregroundMuted}
            style={filtersExpanded ? styles.expandedCaret : undefined}
          />
        </Pressable>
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
          label="Currency"
          style={styles.selectCell}
          value={currency}
          onChange={setCurrency}
          options={currencyOptions.map((value) => ({ value, label: value }))}
        />
        {filtersExpanded ? (
          <>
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
          </>
        ) : null}
      </View>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Category type filter"
        style={styles.toolbar}
      >
        {categoryAnalyticsScopeOptions.map((item) => {
          const active = scope === item.value;
          return (
            <Pressable
              key={item.value}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setScope(item.value)}
              style={({ pressed }) => [
                styles.toolbarItem,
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
          <View style={[styles.metrics, { backgroundColor: tokens.surfaceSubtle }]}>
            <Metric
              label="Total spent"
              value={formatMinor(current.spent, currency)}
              note={
                growing
                  ? `${growing.change! > 0 ? '↑' : '↓'} ${Math.abs(growing.change!)}% vs previous`
                  : periodLabel
              }
              tone={tokens.expense}
            />
            <Metric
              label="Total received"
              value={formatMinor(current.received, currency)}
              note={`${incomeRows.length} income ${incomeRows.length === 1 ? 'category' : 'categories'}`}
              tone={tokens.income}
            />
            <Metric
              label="Average category spend"
              value={formatMinor(average, currency)}
              note={`${expenseCount} expense ${expenseCount === 1 ? 'category' : 'categories'}`}
              tone={tokens.chart.violet}
            />
            <Metric
              label="Limits at risk"
              value={String(limitsAtRisk)}
              note="At or past alert level"
              tone={tokens.warning}
            />
          </View>
          <View style={section}>
            <Section
              title="Expense distribution"
              note={`Positive net spending by category · ${periodLabel}`}
            />
            {donutRows.length ? (
              <>
                <DonutChart
                  caption={`Expense distribution totaling ${formatMinor(donutTotal, currency)}`}
                  centerValue={formatMinor(donutTotal, currency)}
                  centerLabel="Positive spend"
                  size={164}
                  items={donutItems}
                  legend={false}
                />
                <View>
                  {donutItems.map((item) => {
                    const share = `${Math.round((item.value / donutTotalMajor) * 100)}%`;
                    const style = [styles.legendRow, { borderBottomColor: tokens.borderSubtle }];
                    const content = (
                      <>
                        <View style={[styles.dot, { backgroundColor: item.color }]} />
                        <Text style={styles.legendLabel}>{item.label}</Text>
                        <Typography variant="small">{share}</Typography>
                        <Text style={styles.legendAmount}>{item.display}</Text>
                      </>
                    );
                    return item.id === '__other__' ? (
                      <View key={item.id} style={style}>
                        {content}
                      </View>
                    ) : (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityLabel={`${item.label}, ${share}, ${item.display}`}
                        onPress={() => onOpenCategory(item.id)}
                        style={({ pressed }) => [style, { opacity: pressed ? 0.72 : 1 }]}
                      >
                        {content}
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : (
              <FinanceEmptyState
                kind="analytics"
                title="No positive net spending in this range"
                description="Categories with positive net spending will appear in the distribution."
                compact
              />
            )}
          </View>
          <View style={section}>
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
          <View style={section}>
            <Section title="Monthly category spending" note="Last six calendar months" />
            <ColumnChart
              caption={`Posted monthly expenses by category for the last six months in ${currency}`}
              mode="stacked"
              height={184}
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
          <View style={section}>
            <Section
              title="Category limit utilization"
              note="Spending against active monthly limits"
            />
            {usageRows.length ? (
              usageRows.map((item) => {
                const limit = item.limitMinor ?? 0n;
                const used = categoryAnalyticsPercent(item.monthSpent, limit);
                const usageLabel = `${used}% of ${formatMinor(limit, item.currency)}`;
                const remaining = limit - item.monthSpent;
                const detail =
                  remaining < 0n
                    ? `${formatMinor(-remaining, item.currency)} over`
                    : `${formatMinor(remaining, item.currency)} left`;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, ${usageLabel}, ${detail}`}
                    onPress={() => onOpenCategory(item.id)}
                    style={({ pressed }) => [
                      styles.usageRow,
                      { borderTopColor: tokens.borderSubtle, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <CategoryIcon label={item.name} icon={item.icon} />
                    <View style={styles.rowBody}>
                      <Text style={styles.rowName}>{item.name}</Text>
                      <View style={styles.usageLabels}>
                        <Typography variant="small">{usageLabel}</Typography>
                        <Typography variant="small">{detail}</Typography>
                      </View>
                      <Meter
                        value={Math.max(0, Number(item.monthSpent))}
                        max={Number(limit)}
                        warnAt={(item.limitAlertPercent ?? 80) / 100}
                        thin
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
          <View style={section}>
            <Section title="Key insights" note="Based on your selected filters and period" />
            <Insight
              icon={<ArrowDownRight size={18} color={tokens.expense} />}
              tone={tokens.expense}
              label="Fastest growing category"
              value={growing?.name ?? 'No increase to report'}
              note={
                growing
                  ? `${growing.change}% more than the previous period`
                  : 'Not enough comparable activity'
              }
            />
            <Insight
              icon={<ArrowUpRight size={18} color={tokens.income} />}
              tone={tokens.income}
              label="Highest income category"
              value={highestIncome?.name ?? 'No income this period'}
              note={
                highestIncome
                  ? `${formatMinor(highestIncome.received, highestIncome.currency)} received`
                  : 'No posted income in this range'
              }
            />
            <Insight
              icon={<Wallet size={18} color={tokens.chart.blue} />}
              tone={tokens.chart.blue}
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
          <View style={section}>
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
                    accessibilityHint="Opens category details"
                    onPress={() => onOpenCategory(item.id)}
                    style={({ pressed }) => [
                      styles.performanceRow,
                      { borderTopColor: tokens.borderSubtle, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <CategoryIcon label={item.name} icon={item.icon} />
                    <View style={styles.rowBody}>
                      <View style={styles.usageLabels}>
                        <Text style={styles.rowName}>{item.name}</Text>
                        <Typography variant="small">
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
                      {limitUse !== null ? (
                        <View style={styles.rowMeter}>
                          <Typography variant="small">
                            {limitUse}% of {formatMinor(item.limitMinor!, item.currency)}
                          </Typography>
                          <Meter
                            value={Math.max(0, Number(item.monthSpent))}
                            max={Number(item.limitMinor ?? 0n)}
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
  return (
    <View>
      <Typography variant="small">{label}</Typography>
      {children}
    </View>
  );
}

function Section({ title, note }: { title: string; note: string }) {
  return (
    <View style={styles.sectionHeader}>
      <Typography variant="heading" accessibilityRole="header">
        {title}
      </Typography>
      <Typography variant="small">{note}</Typography>
    </View>
  );
}

function Metric({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone: string;
}) {
  return (
    <View style={styles.metric}>
      <Typography variant="small">{label}</Typography>
      <Text style={[styles.metricValue, { color: tone }]}>{value}</Text>
      <Typography variant="small">{note}</Typography>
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
    <View style={[styles.insight, { borderTopColor: tokens.borderSubtle }]}>
      <View style={[styles.insightIcon, { backgroundColor: withAlpha(tone, 0.12) }]}>{icon}</View>
      <View style={styles.rowBody}>
        <Typography variant="small">{label}</Typography>
        <Text style={styles.rowName}>{value}</Text>
        <Typography variant="small">{note}</Typography>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 14, gap: 10 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heading: {
    flex: 1,
    minWidth: 0,
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontSize: 24,
    lineHeight: 28,
  },
  searchRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  searchInput: { flexGrow: 1, flexBasis: 156, minHeight: 44, paddingHorizontal: 12 },
  filterToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 10,
  },
  expandedCaret: { transform: [{ rotate: '180deg' }] },
  filterLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  selectGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 },
  selectCell: { flexGrow: 1, flexBasis: '46%', minWidth: 0 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  toolbarItem: {
    flexGrow: 1,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 10,
  },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: 12,
    padding: 10,
    rowGap: 6,
    columnGap: 8,
  },
  metric: { flexGrow: 1, flexBasis: '46%', minWidth: 0 },
  metricValue: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontSize: 20,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  section: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 6 },
  sectionHeader: { gap: 2, paddingBottom: 2 },
  legendRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18 },
  legendAmount: {
    maxWidth: '44%',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  usageRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rowBody: { flex: 1, minWidth: 0, gap: 3 },
  rowMeter: { gap: 3 },
  rowName: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
  usageLabels: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  insight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  insightIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  performanceRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  performanceAmounts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
});
