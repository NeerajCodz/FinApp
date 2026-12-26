import React, { useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { Pressable, Sheet, Typography, useTheme } from '@finapp/ui/native';
import { DateRangePopover } from '../../activity/native/DateRangePopover';

export type AnalyticsFilterOption = {
  value: string;
  label: string;
};

type AnalyticsFiltersProps = {
  periods: AnalyticsFilterOption[];
  period?: string;
  rangeLabel: string;
  rangeStartDate: string;
  rangeEndDate: string;
  onPeriodChange: (period: string) => void;
  onRangeApply: (startDate: string, endDate: string) => void;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
  canNavigate: boolean;
  currency: string;
  currencies: string[];
  onCurrencyChange: (currency: string) => void;
  account: string;
  accounts: AnalyticsFilterOption[];
  onAccountChange: (account: string) => void;
  category: string;
  categories: AnalyticsFilterOption[];
  onCategoryChange: (category: string) => void;
  type: string;
  onTypeChange: (type: string) => void;
};

const typeOptions: AnalyticsFilterOption[] = [
  { value: 'all', label: 'All types' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
  { value: 'refund', label: 'Refunds' },
  { value: 'adjustment', label: 'Adjustments' },
];

export function AnalyticsFilters({
  periods,
  period,
  rangeLabel,
  rangeStartDate,
  rangeEndDate,
  onPeriodChange,
  onRangeApply,
  onPrevious,
  onNext,
  onToday,
  canNavigate,
  currency,
  currencies,
  onCurrencyChange,
  account,
  accounts,
  onAccountChange,
  category,
  categories,
  onCategoryChange,
  type,
  onTypeChange,
}: AnalyticsFiltersProps) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
        {periods.map((option) => (
          <PeriodButton
            key={option.value}
            label={option.label}
            selected={period === option.value}
            onPress={() => onPeriodChange(option.value)}
          />
        ))}
        <PeriodButton label="Today" onPress={onToday} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: 4 }}>
        <PeriodButton label="Previous period" disabled={!canNavigate} onPress={onPrevious}>
          <ChevronLeft size={18} color={tokens.foreground} />
        </PeriodButton>
        <DateRangePopover
          label={rangeLabel}
          startDate={rangeStartDate}
          endDate={rangeEndDate}
          presets={periods}
          onPresetSelect={onPeriodChange}
          onRangeApply={onRangeApply}
        />
        <PeriodButton label="Next period" disabled={!canNavigate} onPress={onNext}>
          <ChevronRight size={18} color={tokens.foreground} />
        </PeriodButton>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <SelectSheet
          label="Account"
          value={account}
          options={[{ value: 'all', label: 'All accounts' }, ...accounts]}
          onChange={onAccountChange}
        />
        <SelectSheet
          label="Category"
          value={category}
          options={[{ value: 'all', label: 'All categories' }, ...categories]}
          onChange={onCategoryChange}
        />
        <SelectSheet label="Type" value={type} options={typeOptions} onChange={onTypeChange} />
        <SelectSheet
          label="Currency"
          value={currency}
          options={currencies.map((value) => ({ value, label: value }))}
          onChange={onCurrencyChange}
        />
      </View>
    </View>
  );
}

function PeriodButton({
  label,
  selected,
  disabled = false,
  onPress,
  children,
}: {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children?: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: children ? 0 : 1,
        flexShrink: children ? 0 : 1,
        minHeight: 48,
        minWidth: 48,
        maxWidth: '100%',
        paddingHorizontal: children ? 0 : 8,
        paddingVertical: 3,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 8,
        backgroundColor: selected
          ? tokens.primary
          : pressed
            ? tokens.surfaceRaised
            : tokens.surfaceSubtle,
        opacity: disabled ? 0.45 : 1,
      })}
    >
      {children ?? (
        <Typography
          variant="small"
          style={{
            textAlign: 'center',
            color: selected ? tokens.primaryForeground : tokens.foreground,
          }}
        >
          {label}
        </Typography>
      )}
    </Pressable>
  );
}

function SelectSheet({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly AnalyticsFilterOption[];
  onChange: (value: string) => void;
}) {
  const { tokens } = useTheme();
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? value}`}
        accessibilityHint="Opens the available options"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          flexGrow: 1,
          flexBasis: '46%',
          minWidth: 0,
          minHeight: 48,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 8,
          backgroundColor: pressed ? tokens.surfaceRaised : tokens.surfaceSubtle,
        })}
      >
        <Typography variant="small" style={{ flex: 1, minWidth: 0 }}>
          {selected?.label ?? value}
        </Typography>
        <ChevronDown size={14} color={tokens.foregroundMuted} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <ScrollView style={{ maxHeight: height * 0.55 }} keyboardShouldPersistTaps="handled">
          {options.map((option) => {
            const active = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                style={({ pressed }) => ({
                  minHeight: 48,
                  justifyContent: 'center',
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                  backgroundColor: active
                    ? tokens.primary
                    : pressed
                      ? tokens.surfaceRaised
                      : 'transparent',
                })}
              >
                <Typography
                  variant="small"
                  style={{ color: active ? tokens.primaryForeground : tokens.foreground }}
                >
                  {option.label}
                </Typography>
              </Pressable>
            );
          })}
        </ScrollView>
      </Sheet>
    </>
  );
}
