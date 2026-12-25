import React from 'react';
import { View } from 'react-native';
import { QuickFiltersPopover } from '../../native/QuickFiltersPopover';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';
import type { QuickFilterGroup } from '../../quickFilters';
import { DateRangePopover } from './DateRangePopover';
import type { DateRangePreset } from '../dateRangeCalendar';

type Choice = { value: string; label: string };
type Option = { id: string; label: string };

export function ActivityFilters({
  rangeLabel,
  rangeStartDate,
  rangeEndDate,
  presets,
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
  currencies: readonly string[];
  currency: string;
  onCurrencyChange: (value: string) => void;
}) {
  const { tokens } = useTheme();
  const groups: QuickFilterGroup[] = [
    { id: 'type', label: 'Type', options: filters, value: filter, onChange: onFilterChange },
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
  if (currencies.length > 1) {
    groups.push({
      id: 'currency',
      label: 'Currency',
      options: currencies.map((code) => ({ value: code, label: code })),
      value: currency,
      onChange: onCurrencyChange,
    });
  }
  const applied = [
    filter !== filters[0]?.value
      ? filters.find((option) => option.value === filter)?.label
      : undefined,
    account !== 'all' ? accounts.find((option) => option.id === account)?.label : undefined,
    category !== 'all' ? categories.find((option) => option.id === category)?.label : undefined,
  ].filter((label): label is string => Boolean(label));

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <DateRangePopover
          label={rangeLabel}
          startDate={rangeStartDate}
          endDate={rangeEndDate}
          presets={presets}
          onPresetSelect={onPresetSelect}
          onRangeApply={onRangeApply}
        />
        <QuickFiltersPopover groups={groups} activeCount={applied.length} />
      </View>
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}
      >
        {[currency, ...applied].join(' · ')}
      </Text>
    </View>
  );
}
