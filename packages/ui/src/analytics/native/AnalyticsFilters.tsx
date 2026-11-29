import React, { useState } from 'react';
import { View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { Button, Pressable, Sheet, Text, useTheme } from '@finapp/ui/native';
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

/** Native twin of the web analytics toolbar: periods, range, navigation and four selects. */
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
  return (
    <View accessibilityLabel="Analytics filters" style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <Segmented label="Period">
          {periods.map((option) => (
            <SegmentButton
              key={option.value}
              label={option.label}
              selected={period === option.value}
              onPress={() => onPeriodChange(option.value)}
            />
          ))}
        </Segmented>
        <DateRangePopover
          label={rangeLabel}
          startDate={rangeStartDate}
          endDate={rangeEndDate}
          presets={periods}
          onPresetSelect={onPeriodChange}
          onRangeApply={onRangeApply}
        />
        <Segmented label="Navigate periods">
          <SegmentButton
            label="‹"
            accessibilityLabel="Previous period"
            disabled={!canNavigate}
            onPress={onPrevious}
          />
          <SegmentButton
            label="›"
            accessibilityLabel="Next period"
            disabled={!canNavigate}
            onPress={onNext}
          />
          <SegmentButton label="Today" onPress={onToday} />
        </Segmented>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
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

function Segmented({ label, children }: { label: string; children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        padding: 3,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        borderRadius: 9,
      }}
    >
      {children}
    </View>
  );
}

function SegmentButton({
  label,
  selected = false,
  disabled = false,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 34,
        minWidth: 34,
        paddingHorizontal: 12,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 7,
        backgroundColor: selected
          ? tokens.foreground
          : pressed
            ? tokens.surfaceRaised
            : 'transparent',
        opacity: disabled ? 0.45 : 1,
      })}
    >
      <Text
        style={{
          color: selected ? tokens.background : tokens.foreground,
          fontFamily: selected ? 'Manrope_600SemiBold' : 'Manrope_500Medium',
          fontSize: 13,
        }}
      >
        {label}
      </Text>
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
          flexBasis: '45%',
          minWidth: 0,
          minHeight: 46,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 13,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: pressed ? tokens.primary : tokens.borderSubtle,
          backgroundColor: tokens.surfaceSubtle,
        })}
      >
        <Text numberOfLines={1} style={{ flex: 1, color: tokens.foreground, fontSize: 15 }}>
          {selected?.label ?? value}
        </Text>
        <ChevronDown size={15} color={tokens.foregroundMuted} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <View style={{ gap: 8 }}>
          {options.map((option) => (
            <Button
              key={option.value}
              variant={option.value === value ? 'primary' : 'ghost'}
              accessibilityState={{ selected: option.value === value }}
              onPress={() => {
                onChange(option.value);
                setOpen(false);
              }}
              style={{ justifyContent: 'flex-start', minHeight: 50 }}
            >
              {option.label}
            </Button>
          ))}
        </View>
      </Sheet>
    </>
  );
}
