import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable } from '../../native/Pressable';
import {
  ArrowLeft,
  CalendarDays,
  ClockCounterClockwise as Clock3,
  ReceiptText,
  TrendUp as TrendingUp,
} from '@finapp/ui/icons/native';
import {
  Button,
  Empty,
  IconButton,
  Input,
  Sheet,
  Text,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { FinanceEmptyState } from './FinanceEmptyState';
import { formatMinor } from '../money';
import { CategoryIcon } from './CategoryIcon';
import { CategoryEmojiPicker } from './CategoryEmojiPicker';
import { ColumnChart, Meter, RingProgress, compactMoney, fullMoney } from '../../charts/native';
import { toMajor } from '../../analytics/chart-utils';
import { TransactionRow } from './TransactionRow';
import { formatTransactionDate } from '../datetime';
import { withAlpha } from '../../tokens';
import {
  useCategoryDetailViewModel,
  type CategoryDetailScreenProps,
} from '../useCategoryDetailViewModel';

export type {
  CategoryDetailProfile,
  CategoryDetailRecord,
  CategoryDetailScreenProps,
  CategoryDetailTransaction,
} from '../useCategoryDetailViewModel';

export function CategoryDetailScreen({
  category,
  profile,
  transactions,
  currency,
  loading = false,
  error,
  pending = false,
  formError,
  limitValue,
  alertValue = '',
  isDefaultExpense,
  isDefaultIncome,
  confirmingArchive,
  onBack,
  onAddTransaction,
  onOpenTransaction,
  onEditName,
  onIconChange,
  onLimitChange,
  onAlertChange,
  onSaveLimit,
  onClearLimit,
  onToggleDefault,
  onRequestArchive,
  onConfirmArchive,
  onCancelArchive,
}: CategoryDetailScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    period,
    setPeriod,
    chartType,
    setChartType,
    deleteWithTransactions,
    setDeleteWithTransactions,
    validTransactions: valid,
    inPeriod,
    spent,
    received,
    monthlySpent,
    monthlyIncome,
    monthlyLimit: limit,
    monthlySpendingTransactions,
    averageExpense,
    biggestExpense,
    remaining,
    remainingNote,
    limitUsed,
    alertPercent,
    limitToneKey,
    buckets,
    topMerchants,
    periodLabel,
    dateUpdated,
  } = useCategoryDetailViewModel({ category, transactions, currency });
  const limitTone = tokens[limitToneKey];
  const limitCurrency = category?.limitCurrency ?? currency;
  const active = category !== null && category.archivedAt === undefined;
  const canEdit = active && !category.isSystem;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <IconButton label="Back to categories" variant="ghost" onPress={onBack}>
          <ArrowLeft size={20} color={tokens.foreground} />
        </IconButton>
        {category ? <CategoryIcon label={category.name} icon={category.icon} /> : null}
        <View style={styles.identity}>
          <Text accessibilityRole="header" style={styles.title}>
            {category?.name ?? 'Category'}
          </Text>
          {category ? (
            <Typography variant="small">
              {category.kind === 'income' ? 'Income category' : 'Expense category'}
            </Typography>
          ) : null}
        </View>
      </View>
      {active ? (
        <View style={styles.actions}>
          <View style={styles.emojiAction}>
            <CategoryEmojiPicker value={category.icon} onChange={onIconChange} compact />
            <Typography variant="small" accessibilityElementsHidden importantForAccessibility="no">
              Emoji
            </Typography>
          </View>
          {canEdit ? (
            <Button variant="outline" onPress={onEditName} style={styles.button}>
              Edit
            </Button>
          ) : null}
          <Button onPress={onAddTransaction} style={[styles.button, styles.addAction]}>
            Add transaction
          </Button>
        </View>
      ) : null}
      {error ? (
        <Typography accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {error}
        </Typography>
      ) : null}
      {formError ? (
        <Typography accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {formError}
        </Typography>
      ) : null}
      {loading ? (
        <Typography
          variant="small"
          accessibilityLiveRegion="polite"
          style={{ color: tokens.foregroundMuted, paddingVertical: 24 }}
        >
          Loading category activity…
        </Typography>
      ) : !category ? (
        <Empty
          title="Category unavailable."
          description="This category could not be found or is no longer available."
        />
      ) : (
        <>
          {category.archivedAt !== undefined && (
            <View
              style={[
                styles.archived,
                { borderColor: tokens.warning, backgroundColor: withAlpha(tokens.warning, 0.07) },
              ]}
            >
              <Typography variant="small">
                Archived category · past transactions remain available.
              </Typography>
            </View>
          )}
          <View style={[styles.metrics, { backgroundColor: tokens.surfaceSubtle }]}>
            <Metric
              label="Spent this month"
              value={formatMinor(monthlySpent, currency)}
              color={tokens.expense}
            />
            <Metric
              label="Received this month"
              value={formatMinor(monthlyIncome, currency)}
              color={tokens.income}
            />
            <Metric
              label="Monthly limit"
              value={limit === undefined ? 'Not set' : formatMinor(limit, limitCurrency)}
              color={limit === undefined ? tokens.foregroundMuted : limitTone}
            />
            {remaining === undefined ? null : (
              <Metric
                label="Remaining"
                value={formatMinor(remaining, limitCurrency)}
                note={remainingNote}
                color={limitTone}
              />
            )}
          </View>
          <View style={[styles.section, { borderTopColor: tokens.borderSubtle }]}>
            <View style={styles.panelHeading}>
              <Typography variant="heading" accessibilityRole="header">
                Category analytics
              </Typography>
              <Typography variant="small">{periodLabel}</Typography>
            </View>
            <View style={styles.chartFilters}>
              <View style={[styles.switches, { backgroundColor: tokens.surfaceSubtle }]}>
                {(['week', 'month', 'year'] as const).map((item) => (
                  <Pressable
                    key={item}
                    accessibilityRole="button"
                    accessibilityState={{ selected: period === item }}
                    onPress={() => setPeriod(item)}
                    style={({ pressed }) => [
                      styles.switch,
                      {
                        backgroundColor: period === item ? tokens.primary : 'transparent',
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.switchLabel,
                        {
                          color: period === item ? tokens.primaryForeground : tokens.foreground,
                        },
                      ]}
                    >
                      {item[0]!.toUpperCase() + item.slice(1)}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.typeSwitch}>
                {(['expense', 'income'] as const).map((item) => (
                  <Pressable
                    key={item}
                    accessibilityRole="button"
                    accessibilityState={{ selected: chartType === item }}
                    onPress={() => setChartType(item)}
                    style={({ pressed }) => [
                      styles.switch,
                      styles.typeOption,
                      {
                        borderColor: chartType === item ? tokens.primary : tokens.borderSubtle,
                        backgroundColor:
                          chartType === item ? withAlpha(tokens.primary, 0.12) : 'transparent',
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.switchLabel,
                        { color: chartType === item ? tokens.primary : tokens.foregroundMuted },
                      ]}
                    >
                      {item === 'expense' ? 'Expenses' : 'Income'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
            {inPeriod.length ? (
              <ColumnChart
                caption={`${chartType} category activity in ${currency}`}
                height={164}
                labels={buckets.map((bucket) => bucket.label)}
                series={[
                  {
                    id: chartType,
                    label: chartType === 'income' ? 'Income' : 'Expenses',
                    values: buckets.map((bucket) => toMajor(bucket.value, currency)),
                    color: chartType === 'income' ? tokens.income : tokens.expense,
                  },
                ]}
                format={(value) => fullMoney(value, currency)}
                axisFormat={(value) => compactMoney(value, currency)}
              />
            ) : (
              <FinanceEmptyState
                kind="analytics"
                title="No activity in this range."
                description="Posted transactions will appear in this category chart when available."
                compact
              />
            )}
            <View style={styles.chartFooter}>
              <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                {periodLabel}
              </Typography>
              <Typography
                variant="bodyLarge"
                style={{ color: chartType === 'income' ? tokens.income : tokens.expense }}
              >
                {formatMinor(chartType === 'income' ? received : spent, currency)}
              </Typography>
            </View>
          </View>
          <View style={[styles.section, { borderTopColor: tokens.borderSubtle }]}>
            <View style={styles.panelHeading}>
              <Typography variant="heading" accessibilityRole="header">
                Limit usage
              </Typography>
              <Typography variant="small">This month</Typography>
            </View>
            {limit === undefined ? (
              <View style={[styles.noLimit, { backgroundColor: tokens.surfaceSubtle }]}>
                <Clock3 size={18} color={tokens.foregroundMuted} />
                <View style={styles.identity}>
                  <Text style={styles.statValue}>No monthly limit set</Text>
                  {active ? <Typography variant="small">Set an amount below.</Typography> : null}
                </View>
              </View>
            ) : (
              <View style={styles.limitSummary}>
                <RingProgress value={limitUsed / 100} size={70} stroke={7} color={limitTone}>
                  <Text style={[styles.ringText, { color: limitTone }]}>{limitUsed}%</Text>
                </RingProgress>
                <View style={styles.limitBody}>
                  <Text style={styles.statValue}>
                    {formatMinor(monthlySpent, limitCurrency)} spent
                  </Text>
                  <Typography variant="small">of {formatMinor(limit, limitCurrency)}</Typography>
                  <Meter
                    value={Math.max(0, Number(monthlySpent))}
                    max={Number(limit)}
                    warnAt={alertPercent / 100}
                    label={`Alert at ${alertPercent}%`}
                    thin
                  />
                  <Text style={[styles.limitStatus, { color: limitTone }]}>
                    {remaining !== undefined && remaining < 0n
                      ? `${formatMinor(-remaining, limitCurrency)} over`
                      : remaining === 0n
                        ? 'Limit reached'
                        : `${formatMinor(remaining ?? 0n, limitCurrency)} left`}
                  </Text>
                </View>
              </View>
            )}
            <View style={[styles.limitStats, { borderTopColor: tokens.borderSubtle }]}>
              <View style={[styles.limitStat, { borderBottomColor: tokens.borderSubtle }]}>
                <ReceiptText size={16} color={tokens.foregroundMuted} />
                <Typography
                  variant="caption"
                  style={[styles.limitStatLabel, { color: tokens.foregroundMuted }]}
                >
                  Average transaction
                </Typography>
                <Typography variant="caption">{formatMinor(averageExpense, currency)}</Typography>
              </View>
              <View style={[styles.limitStat, { borderBottomColor: tokens.borderSubtle }]}>
                <CalendarDays size={16} color={tokens.foregroundMuted} />
                <Typography
                  variant="caption"
                  style={[styles.limitStatLabel, { color: tokens.foregroundMuted }]}
                >
                  Total transactions
                </Typography>
                <Typography variant="caption">{monthlySpendingTransactions.length}</Typography>
              </View>
              <View style={styles.limitStat}>
                <TrendingUp size={16} color={tokens.foregroundMuted} />
                <Typography
                  variant="caption"
                  style={[styles.limitStatLabel, { color: tokens.foregroundMuted }]}
                >
                  Biggest expense
                </Typography>
                <Typography variant="caption">{formatMinor(biggestExpense, currency)}</Typography>
              </View>
            </View>
            {active ? (
              <View style={[styles.limitForm, { borderTopColor: tokens.borderSubtle }]}>
                <Text style={styles.statValue}>
                  {limit === undefined ? 'Set a monthly limit' : 'Change monthly limit'}
                </Text>
                <View style={styles.limitFields}>
                  <View style={styles.amountField}>
                    <Typography variant="label">Amount · {currency}</Typography>
                    <Input
                      accessibilityLabel={`Monthly limit in ${currency}`}
                      keyboardType="decimal-pad"
                      value={limitValue}
                      onChangeText={onLimitChange}
                      placeholder="0"
                      style={styles.input}
                    />
                  </View>
                  {onAlertChange ? (
                    <View style={styles.alertField}>
                      <Typography variant="label">Alert at (%)</Typography>
                      <Input
                        accessibilityLabel="Alert when this percent of the limit is spent"
                        keyboardType="number-pad"
                        value={alertValue}
                        onChangeText={onAlertChange}
                        placeholder={String(alertPercent)}
                        style={styles.input}
                      />
                    </View>
                  ) : null}
                </View>
                <View style={styles.actions}>
                  <Button
                    style={styles.button}
                    disabled={pending || !limitValue.trim()}
                    onPress={onSaveLimit}
                  >
                    Save limit
                  </Button>
                  {limit !== undefined ? (
                    <Button
                      style={styles.button}
                      variant="outline"
                      disabled={pending}
                      onPress={onClearLimit}
                    >
                      Remove limit
                    </Button>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>
          <View style={[styles.section, { borderTopColor: tokens.borderSubtle }]}>
            <Typography variant="heading" accessibilityRole="header">
              Category details
            </Typography>
            <DetailRow label="Kind" value={category.kind === 'income' ? 'Income' : 'Expense'} />
            <DetailRow
              label="Limit"
              value={limit === undefined ? 'Not set' : formatMinor(limit, limitCurrency)}
            />
            <DetailRow
              label="Default for expenses"
              value={profile ? (isDefaultExpense ? 'Yes' : 'No') : 'Unavailable'}
            />
            <DetailRow
              label="Default for income"
              value={profile ? (isDefaultIncome ? 'Yes' : 'No') : 'Unavailable'}
            />
            <DetailRow label="Emoji" value={category.icon ?? 'No emoji'} />
            <DetailRow label="Last updated" value={dateUpdated} />
            {profile ? (
              <View style={styles.actions}>
                <Button
                  style={styles.button}
                  variant={isDefaultExpense ? 'outline' : 'ghost'}
                  disabled={pending || category.archivedAt !== undefined}
                  onPress={() => onToggleDefault('expense')}
                >
                  {isDefaultExpense ? 'Remove expense default' : 'Set expense default'}
                </Button>
                <Button
                  style={styles.button}
                  variant={isDefaultIncome ? 'outline' : 'ghost'}
                  disabled={pending || category.archivedAt !== undefined}
                  onPress={() => onToggleDefault('income')}
                >
                  {isDefaultIncome ? 'Remove income default' : 'Set income default'}
                </Button>
              </View>
            ) : (
              <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                Default preferences are unavailable.
              </Typography>
            )}
          </View>
          <View style={[styles.section, { borderTopColor: tokens.borderSubtle }]}>
            <View style={styles.panelHeading}>
              <Typography variant="heading" accessibilityRole="header">
                Top merchants
              </Typography>
              <Typography variant="small">{periodLabel}</Typography>
            </View>
            {topMerchants.length ? (
              topMerchants.map((merchant, index) => (
                <View
                  key={merchant.name}
                  style={[styles.merchant, { borderBottomColor: tokens.borderSubtle }]}
                >
                  <Typography
                    variant="caption"
                    style={{ width: 24, color: tokens.foregroundMuted }}
                  >
                    {String(index + 1).padStart(2, '0')}
                  </Typography>
                  <View style={{ flex: 1 }}>
                    <Typography variant="bodyLarge" numberOfLines={1} style={{ fontSize: 13 }}>
                      {merchant.name}
                    </Typography>
                    <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                      {merchant.count} {merchant.count === 1 ? 'transaction' : 'transactions'}
                    </Typography>
                  </View>
                  <Typography variant="caption">
                    {formatMinor(merchant.amount, currency)}
                  </Typography>
                </View>
              ))
            ) : (
              <FinanceEmptyState
                kind="analytics"
                title="No merchant details this period."
                description="Merchant information will appear here when transactions include it."
                compact
              />
            )}
          </View>
          <View style={[styles.section, { borderTopColor: tokens.borderSubtle }]}>
            <View style={styles.panelHeading}>
              <Typography variant="heading" accessibilityRole="header">
                Recent transactions
              </Typography>
              <Typography variant="small">
                {inPeriod.length} {periodLabel.toLowerCase()}
              </Typography>
            </View>
            {valid.length ? (
              valid
                .slice(0, 10)
                .map((item) => (
                  <TransactionRow
                    key={item.id}
                    title={item.title}
                    merchant={item.merchant}
                    category={category.name}
                    categoryIcon={category.icon}
                    account={item.account}
                    amountMinor={item.amountMinor}
                    currency={item.currency}
                    type={item.type as 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment'}
                    date={formatTransactionDate(item.occurredAt, item.hasTime, profile?.timezone)}
                    semanticType={item.groupId ? 'split' : undefined}
                    onPress={() => onOpenTransaction(item.id)}
                  />
                ))
            ) : (
              <FinanceEmptyState
                kind="category"
                title="No transactions in this category."
                description="Choose this category when adding income or spending to see activity here."
                action={
                  <Button style={styles.button} onPress={onAddTransaction}>
                    Add transaction
                  </Button>
                }
                compact
              />
            )}
          </View>
          {canEdit ? (
            <Button variant="destructive" onPress={onRequestArchive}>
              Delete category
            </Button>
          ) : null}
        </>
      )}
      <Sheet visible={confirmingArchive} title="Delete category?" onClose={onCancelArchive}>
        <Typography variant="small" style={{ marginBottom: 12, color: tokens.foregroundMuted }}>
          {category?.name ?? 'This category'} moves to Trash, where you can restore it.
        </Typography>
        {[
          {
            value: false,
            label: 'Keep its transactions',
            note: 'They stay in your history, uncategorised',
          },
          {
            value: true,
            label: 'Move its transactions to Trash',
            note: 'Restored with the category',
          },
        ].map((option) => {
          const selected = deleteWithTransactions === option.value;
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => setDeleteWithTransactions(option.value)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 12,
                marginBottom: 8,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: selected ? tokens.primary : tokens.borderSubtle,
              }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  borderWidth: 2,
                  borderColor: selected ? tokens.primary : tokens.foregroundSubtle,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {selected ? (
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: tokens.primary,
                    }}
                  />
                ) : null}
              </View>
              <View style={{ flex: 1 }}>
                <Typography variant="bodyLarge" style={{ fontSize: 15 }}>
                  {option.label}
                </Typography>
                <Typography variant="caption">{option.note}</Typography>
              </View>
            </Pressable>
          );
        })}
        <Button
          variant="destructive"
          disabled={pending}
          onPress={() => onConfirmArchive(deleteWithTransactions)}
        >
          Delete {category?.name ?? 'category'}
        </Button>
        <Button variant="outline" onPress={onCancelArchive}>
          Keep category
        </Button>
      </Sheet>
    </ScrollView>
  );
}

function Metric({
  label,
  value,
  note,
  color,
}: {
  label: string;
  value: string;
  note?: string;
  color: string;
}) {
  return (
    <View style={styles.metric}>
      <Typography variant="small">{label}</Typography>
      <Text style={[styles.metricValue, { color }]}>{value}</Text>
      {note ? <Typography variant="small">{note}</Typography> : null}
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.detailRow, { borderBottomColor: tokens.borderSubtle }]}>
      <Text style={[styles.rowLabel, { color: tokens.foregroundMuted }]}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 14, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  identity: { flex: 1, minWidth: 0 },
  title: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 24, lineHeight: 28 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  emojiAction: { flexDirection: 'row', alignItems: 'center' },
  button: { height: 'auto', minHeight: 44, paddingHorizontal: 12, paddingVertical: 7 },
  addAction: { flexGrow: 1 },
  archived: { padding: 10, borderWidth: 1, borderRadius: 10 },
  metrics: {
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
  section: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 6 },
  panelHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  chartFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  switches: { flexGrow: 1, flexDirection: 'row', borderRadius: 10 },
  switch: {
    flexGrow: 1,
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
  },
  switchLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  typeSwitch: { flexGrow: 1, flexDirection: 'row', gap: 6 },
  typeOption: { borderWidth: 1 },
  chartFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  limitSummary: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  limitBody: { flex: 1, minWidth: 0, gap: 2 },
  ringText: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  limitStatus: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  noLimit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 10,
    padding: 10,
  },
  statValue: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  limitForm: { gap: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  limitFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amountField: { flexGrow: 2, flexBasis: 150, minWidth: 0, gap: 4 },
  alertField: { flexGrow: 1, flexBasis: 102, minWidth: 0, gap: 4 },
  input: { minHeight: 44, paddingHorizontal: 12 },
  limitStats: { paddingTop: 2 },
  limitStat: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  limitStatLabel: { flex: 1, fontSize: 13, lineHeight: 18 },
  detailRow: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { flex: 1, fontSize: 13, lineHeight: 18 },
  rowValue: { maxWidth: '52%', fontSize: 13, lineHeight: 18, textAlign: 'right' },
  merchant: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
