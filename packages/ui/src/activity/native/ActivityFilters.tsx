import React from 'react';
import { View } from 'react-native';
import { QuickFiltersPopover } from '../../native/QuickFiltersPopover';
import { Pressable } from '../../native/Pressable';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';
import type { QuickFilterGroup } from '../../quickFilters';
import { DateRangePopover } from './DateRangePopover';
import type { DateRangePreset } from '../dateRangeCalendar';

type Choice = { value: string; label: string };
type Option = { id: string; label: string };

function SegmentRow({
  label,
  options,
  value,
  onSelect,
}: {
  label: string;
  options: readonly Choice[];
  value?: string;
  onSelect: (value: string) => void;
}) {
  const { tokens } = useTheme();
  return (
    <View
      accessibilityLabel={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 3, padding: 3 }}
    >
      <Text
        style={{
          marginRight: 10,
          color: tokens.foregroundMuted,
          fontSize: 13,
          lineHeight: 18,
        }}
      >
        {label}
      </Text>
      {options.map((option) => {
        const active = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(option.value)}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 32,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 7,
              paddingHorizontal: 4,
              backgroundColor: active ? tokens.foreground : 'transparent',
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={{
                fontSize: 12,
                lineHeight: 16,
                color: active ? tokens.background : tokens.foregroundMuted,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Native twin of the web Activity filter card: period and type segments, filter and date range. */
export function ActivityFilters({
  rangeLabel,
  rangeStartDate,
  rangeEndDate,
  presets,
  period,
  onPresetSelect,
  onRangeApply,
  filters,
  filter,
  onFilterChange,
  accounts,
  account,
  onAccountChange,
  categories,
  category,
  onCategoryChange,
  currencies,
  currency,
  onCurrencyChange,
}: {
  rangeLabel: string;
  rangeStartDate: string;
  rangeEndDate: string;
  presets: readonly DateRangePreset[];
  period?: string;
  onPresetSelect: (value: string) => void;
  onRangeApply: (startDate: string, endDate: string) => void;
  filters: readonly Choice[];
  filter: string;
  onFilterChange: (value: string) => void;
  accounts: readonly Option[];
  account: string;
  onAccountChange: (value: string) => void;
  categories: readonly Option[];
  category: string;
  onCategoryChange: (value: string) => void;
  currencies?: readonly string[];
  currency?: string;
  onCurrencyChange?: (value: string) => void;
}) {
  const { tokens } = useTheme();
  const showCurrencySwitcher = Boolean(
    currencies && currencies.length > 1 && currency && onCurrencyChange,
  );
  const groups: QuickFilterGroup[] = [
    {
      id: 'account',
      label: 'Account',
      options: [
        { value: 'all', label: 'All accounts' },
        ...accounts.map(({ id, label }) => ({ value: id, label })),
      ],
      value: account,
      onChange: onAccountChange,
    },
    {
      id: 'category',
      label: 'Category',
      options: [
        { value: 'all', label: 'All categories' },
        ...categories.map(({ id, label }) => ({ value: id, label })),
      ],
      value: category,
      onChange: onCategoryChange,
    },
  ];
  return (
    <View
      accessibilityLabel="Activity filters"
      style={{
        gap: 9,
        paddingVertical: 14,
        paddingHorizontal: 16,
        borderRadius: 18,
        backgroundColor: tokens.card,
      }}
    >
      <SegmentRow
        label="Period"
        options={presets
          .filter((preset) => preset.value.startsWith('period:'))
          .map((preset) => ({ value: preset.value, label: preset.label }))}
        value={period}
        onSelect={onPresetSelect}
      />
      <SegmentRow label="Type" options={filters} value={filter} onSelect={onFilterChange} />
      {showCurrencySwitcher ? (
        <SegmentRow
          label="Currency"
          options={currencies!.map((code) => ({ value: code, label: code }))}
          value={currency}
          onSelect={onCurrencyChange!}
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
        <QuickFiltersPopover groups={groups} />
        <DateRangePopover
          label={rangeLabel}
          startDate={rangeStartDate}
          endDate={rangeEndDate}
          presets={presets}
          onPresetSelect={onPresetSelect}
          onRangeApply={onRangeApply}
        />
      </View>
    </View>
  );
}
