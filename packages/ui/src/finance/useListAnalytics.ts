import { useMemo, useState } from 'react';
import {
  listAnalyticsYears,
  selectListAnalyticsItems,
  summarizeList,
  type ListAnalyticsData,
} from './listAnalytics';

export function useListAnalytics(list: ListAnalyticsData) {
  const currencies = useMemo(
    () => [...new Set(list.items.map((item) => item.currency))].sort(),
    [list.items],
  );
  const [selectedCurrency, setCurrency] = useState('');
  const [selectedYear, setYear] = useState('all');
  const currency = currencies.includes(selectedCurrency) ? selectedCurrency : (currencies[0] ?? '');
  const years = useMemo(() => listAnalyticsYears(list, currency), [list, currency]);
  const year = years.some((value) => String(value) === selectedYear) ? selectedYear : 'all';
  const items = useMemo(
    () => selectListAnalyticsItems(list, currency, year),
    [list, currency, year],
  );
  const summary = useMemo(() => summarizeList(items), [items]);

  return {
    currencies,
    currency,
    setCurrency(value: string) {
      setCurrency(value);
      setYear('all');
    },
    years,
    year,
    setYear,
    items,
    summary,
  };
}
