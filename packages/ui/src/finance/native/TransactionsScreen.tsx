import React from 'react';
import { Modal, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CaretRight,
  ChartBar,
  Info,
  MagnifyingGlass,
  Plus,
  Wallet,
} from '@finapp/ui/icons/native';
import { Pressable } from '../../native/Pressable';
import { FinanceEmptyState } from './FinanceEmptyState';
import { Button, IconButton, Text, useTheme } from '@finapp/ui/native';
import { CategoryIcon } from './CategoryIcon';
import { Money } from './Money';
import { formatMinor } from '@convex/shared/money';
import type { TransactionsScreenProps, TransactionTableItem } from '../web/TransactionsScreen';
import { compareTransactionAmounts } from '../transactionComparison';
export type { TransactionsScreenProps, TransactionTableItem } from '../web/TransactionsScreen';

const typeOptions = [
  { value: 'all', label: 'Filters · All types' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
  { value: 'refund', label: 'Refunds' },
  { value: 'adjustment', label: 'Adjustments' },
];
const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function TransactionCards({
  items,
  onSelect,
  selectedIds,
  onToggleSelect,
  selectableIds,
}: {
  items: readonly TransactionTableItem[];
  onSelect?: (id: string) => void;
  selectedIds?: readonly string[];
  onToggleSelect?: (id: string) => void;
  selectableIds?: ReadonlySet<string>;
}) {
  const { tokens } = useTheme();
  return items.length ? (
    <View>
      {items.map((item, index) => {
        const checked = selectedIds?.includes(item.id) ?? false;
        const selectable = selectableIds?.has(item.id) ?? false;
        return (
          <Pressable
            key={item.id}
            accessibilityRole={onSelect ? 'button' : undefined}
            accessibilityLabel={`${item.title}, ${item.category}, ${item.date}`}
            onPress={() => onSelect?.(item.id)}
            style={({ pressed }) => ({
              minHeight: 60,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingVertical: 10,
              borderBottomWidth: index === items.length - 1 ? 0 : 1,
              borderColor: tokens.borderSubtle,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            {!!onToggleSelect && (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={`Select ${item.title}`}
                accessibilityState={{ checked, disabled: !selectable }}
                disabled={!selectable}
                hitSlop={8}
                onPress={(event) => {
                  event.stopPropagation();
                  onToggleSelect(item.id);
                }}
                style={{
                  width: 20,
                  height: 20,
                  borderWidth: 1,
                  borderRadius: 5,
                  borderColor: checked ? tokens.primary : tokens.borderSubtle,
                  backgroundColor: checked ? tokens.primary : 'transparent',
                  opacity: selectable ? 1 : 0.4,
                }}
              />
            )}
            <CategoryIcon label={item.category} icon={item.categoryIcon} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text numberOfLines={1} style={{ fontFamily: 'Manrope_600SemiBold', fontSize: 14 }}>
                {item.title}
              </Text>
              <Text
                numberOfLines={1}
                style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}
              >
                {[item.note || item.merchant || item.category, item.date]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <Money amountMinor={item.amountMinor} currency={item.currency} type={item.type} />
            {!!onSelect && <CaretRight size={17} color={tokens.foregroundSubtle} />}
          </Pressable>
        );
      })}
    </View>
  ) : (
    <FinanceEmptyState
      kind="transaction"
      compact
      title="No transactions to show"
      description="Transactions will appear here once recorded."
    />
  );
}

function PickerSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 20 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: tokens.overlay,
          }}
        />
        <View
          accessibilityViewIsModal
          style={{
            gap: 12,
            padding: 16,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: tokens.border,
            backgroundColor: tokens.popover,
          }}
        >
          <Text style={{ fontFamily: 'Manrope_600SemiBold', fontSize: 15 }}>{title}</Text>
          {children}
        </View>
      </View>
    </Modal>
  );
}

function monthLabel(month: string) {
  const [year, monthNumber] = month.split('-').map(Number);
  return `${monthNames[(monthNumber ?? 1) - 1] ?? ''}, ${year ?? ''}`;
}

function MonthPicker({ month, onChange }: { month: string; onChange: (value: string) => void }) {
  const { tokens } = useTheme();
  const [open, setOpen] = React.useState(false);
  const [year, monthNumber] = month.split('-').map(Number);
  const [draftYear, setDraftYear] = React.useState(year ?? new Date().getFullYear());
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Transaction month: ${monthLabel(month)}`}
        onPress={() => {
          setDraftYear(year ?? new Date().getFullYear());
          setOpen(true);
        }}
        style={({ pressed }) => ({
          alignSelf: 'flex-start',
          minHeight: 46,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 18,
          paddingHorizontal: 14,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: pressed ? tokens.primary : tokens.borderSubtle,
          backgroundColor: tokens.surfaceSubtle,
        })}
      >
        <Text style={{ fontSize: 15 }}>{monthLabel(month)}</Text>
        <CalendarDays size={17} color={tokens.foreground} />
      </Pressable>
      <PickerSheet open={open} title="Choose month" onClose={() => setOpen(false)}>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <IconButton
            label="Previous year"
            variant="ghost"
            onPress={() => setDraftYear((y) => y - 1)}
          >
            <ArrowLeft size={18} color={tokens.foreground} />
          </IconButton>
          <Text style={{ fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 17 }}>{draftYear}</Text>
          <IconButton label="Next year" variant="ghost" onPress={() => setDraftYear((y) => y + 1)}>
            <ArrowRight size={18} color={tokens.foreground} />
          </IconButton>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {monthNames.map((name, index) => {
            const selected = draftYear === year && index + 1 === monthNumber;
            return (
              <Pressable
                key={name}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${name} ${draftYear}`}
                onPress={() => {
                  onChange(`${draftYear}-${String(index + 1).padStart(2, '0')}`);
                  setOpen(false);
                }}
                style={{
                  flexBasis: '30%',
                  flexGrow: 1,
                  minHeight: 40,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: selected ? tokens.primary : tokens.borderSubtle,
                  backgroundColor: selected ? tokens.primary : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    color: selected ? tokens.primaryForeground : tokens.foreground,
                  }}
                >
                  {name.slice(0, 3)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </PickerSheet>
    </>
  );
}

function TypeSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { tokens } = useTheme();
  const [open, setOpen] = React.useState(false);
  const selected = typeOptions.find((option) => option.value === value) ?? typeOptions[0]!;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Filter transactions by type: ${selected.label}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          minHeight: 46,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: pressed ? tokens.primary : tokens.borderSubtle,
          backgroundColor: tokens.surfaceSubtle,
        })}
      >
        <Text numberOfLines={1} style={{ fontSize: 15 }}>
          {selected.label}
        </Text>
        <Text style={{ color: tokens.foregroundMuted, fontSize: 10 }}>▼</Text>
      </Pressable>
      <PickerSheet open={open} title="Transaction type" onClose={() => setOpen(false)}>
        <View accessibilityRole="radiogroup" style={{ gap: 2 }}>
          {typeOptions.map((option) => {
            const checked = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                style={({ pressed }) => ({
                  minHeight: 44,
                  justifyContent: 'center',
                  paddingHorizontal: 12,
                  borderRadius: 8,
                  backgroundColor: pressed || checked ? tokens.surfaceRaised : 'transparent',
                })}
              >
                <Text style={{ color: checked ? tokens.primary : tokens.foreground }}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </PickerSheet>
    </>
  );
}

export function TransactionsScreen(p: TransactionsScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const isAllCurrencies = p.currencyScope === 'ALL';
  const showCurrencySwitcher = Boolean(
    p.currencies && p.currencies.length > 1 && p.onCurrencyChange,
  );
  const selectedScope = p.currencyScope ?? p.currency;
  const average = p.expenseCount ? p.totalExpense / BigInt(p.expenseCount) : 0n;
  const previousAverage =
    p.previousExpenseCount && p.previousExpenseCount > 0
      ? p.previousTotalExpense! / BigInt(p.previousExpenseCount)
      : undefined;
  const metrics = [
    {
      label: 'Total spending',
      value: isAllCurrencies ? '—' : formatMinor(p.totalExpense, p.currency),
      note: isAllCurrencies
        ? null
        : compareTransactionAmounts(p.totalExpense, p.previousTotalExpense, true),
      fallback: isAllCurrencies ? 'Totals stay separate' : `${p.currency} · selected month`,
      Icon: ArrowDownRight,
    },
    {
      label: 'Total income',
      value: isAllCurrencies ? '—' : formatMinor(p.totalIncome, p.currency),
      note: isAllCurrencies
        ? null
        : compareTransactionAmounts(p.totalIncome, p.previousTotalIncome, false),
      fallback: isAllCurrencies ? 'Totals stay separate' : `${p.currency} · selected month`,
      Icon: ArrowUpRight,
    },
    {
      label: 'Transactions',
      value: String(p.transactionCount),
      note: null,
      fallback: `${p.expenseCount} expenses · ${p.incomeCount} income`,
      Icon: Wallet,
    },
    {
      label: 'Average expense',
      value: isAllCurrencies ? '—' : formatMinor(average, p.currency),
      note: isAllCurrencies ? null : compareTransactionAmounts(average, previousAverage, true),
      fallback: isAllCurrencies ? 'Totals stay separate' : `${p.currency} expenses`,
      Icon: ChartBar,
    },
  ];
  const panel = {
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    borderRadius: 12,
    backgroundColor: tokens.surfaceRaised,
  };

  return (
    <View style={{ flex: 1, backgroundColor: tokens.background }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 96,
          gap: 16,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: 5 }}>
          {p.onBack && (
            <IconButton
              label="Go back"
              variant="ghost"
              onPress={p.onBack}
              style={{ marginLeft: -10 }}
            >
              <ArrowLeft size={21} color={tokens.foreground} />
            </IconButton>
          )}
          <Text
            accessibilityRole="header"
            style={{
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 32,
              lineHeight: 38,
              letterSpacing: -1,
            }}
          >
            Transactions
          </Text>
          <Text style={{ color: tokens.foregroundMuted, fontSize: 16, lineHeight: 22 }}>
            All your transactions in one place.
          </Text>
        </View>
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: 46,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingHorizontal: 14,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
                backgroundColor: tokens.surfaceSubtle,
              }}
            >
              <MagnifyingGlass size={19} color={tokens.foregroundMuted} />
              <TextInput
                accessibilityLabel="Search transactions"
                placeholder="Search transactions…"
                placeholderTextColor={tokens.foregroundSubtle}
                selectionColor={tokens.primary}
                cursorColor={tokens.primary}
                value={p.query}
                onChangeText={p.onQueryChange}
                style={{
                  flex: 1,
                  minWidth: 0,
                  paddingVertical: 10,
                  color: tokens.foreground,
                  fontFamily: 'Manrope_400Regular',
                  fontSize: 15,
                }}
              />
            </View>
            <TypeSelect value={p.typeFilter} onChange={p.onTypeFilterChange} />
          </View>
          <MonthPicker month={p.month} onChange={p.onMonthChange} />
          {showCurrencySwitcher ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ alignItems: 'center' }}
            >
              <View
                accessibilityLabel="Currency switcher"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 3,
                  padding: 3,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: tokens.borderSubtle,
                  backgroundColor: tokens.surfaceSubtle,
                }}
              >
                {[...p.currencies!, 'ALL'].map((option) => {
                  const active = selectedScope === option;
                  const label = option === 'ALL' ? 'All' : option;
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => p.onCurrencyChange!(option)}
                      style={{
                        minHeight: 34,
                        paddingHorizontal: 14,
                        borderRadius: 999,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: active ? tokens.primary : 'transparent',
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: active ? 'Manrope_600SemiBold' : 'Manrope_500Medium',
                          fontSize: 13,
                          lineHeight: 18,
                          color: active ? tokens.primaryForeground : tokens.foregroundMuted,
                        }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          ) : null}
        </View>
        {!!p.currencyNote && (
          <View
            accessibilityLiveRegion="polite"
            style={{
              ...panel,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
            }}
          >
            <Info size={16} color={tokens.foregroundMuted} />
            <Text style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
              {p.currencyNote}
            </Text>
          </View>
        )}
        <View
          accessibilityLabel="Transaction totals"
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
        >
          {metrics.map(({ label, value, note, fallback, Icon }) => (
            <View
              key={label}
              style={{
                ...panel,
                flexGrow: 1,
                flexBasis: '45%',
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 8,
                padding: 12,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    right: 0,
                    bottom: 0,
                    left: 0,
                    backgroundColor: tokens.primary,
                    opacity: 0.13,
                  }}
                />
                <Icon size={22} color={tokens.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}>
                  {label}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: 'SpaceGrotesk_600SemiBold',
                    fontSize: 21,
                    lineHeight: 27,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {value}
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    lineHeight: 16,
                    color:
                      note?.tone === 'positive'
                        ? tokens.income
                        : note?.tone === 'negative'
                          ? tokens.expense
                          : tokens.foregroundMuted,
                  }}
                >
                  {note?.label ?? fallback}
                </Text>
              </View>
            </View>
          ))}
        </View>
        {!!p.error && (
          <Text accessibilityRole="alert" style={{ color: tokens.expense }}>
            {p.error}
          </Text>
        )}
        {!!p.rangeError && (
          <Text style={{ color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
            {p.rangeError}
          </Text>
        )}
        {!!p.actionError && (
          <Text accessibilityRole="alert" style={{ color: tokens.expense }}>
            {p.actionError}
          </Text>
        )}
        {!!p.onToggleSelect && (p.selectedCount ?? 0) > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <Button size="sm" variant="ghost" onPress={p.onClearSelection}>
              Clear selection ({p.selectedCount})
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={p.deletePending}
              onPress={p.onDeleteSelected}
            >
              {p.deletePending ? 'Deleting…' : `Delete selected (${p.selectedCount})`}
            </Button>
          </View>
        )}
        <View
          accessibilityLabel="Transactions"
          style={{ ...panel, paddingVertical: 10, paddingHorizontal: 16 }}
        >
          {p.loading ? (
            <Text
              accessibilityRole="text"
              style={{
                paddingVertical: 36,
                textAlign: 'center',
                color: tokens.foregroundMuted,
              }}
            >
              Loading transactions…
            </Text>
          ) : (
            <TransactionCards
              items={p.items}
              onSelect={p.onSelect}
              selectedIds={p.selectedIds}
              onToggleSelect={p.onToggleSelect}
              selectableIds={p.selectableIds}
            />
          )}
        </View>
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add transaction"
        onPress={p.onCreate}
        style={({ pressed }) => ({
          position: 'absolute',
          right: 18,
          bottom: insets.bottom + 20,
          width: 52,
          height: 52,
          borderRadius: 26,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens.primary,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Plus size={26} color={tokens.primaryForeground} />
      </Pressable>
    </View>
  );
}
