import { useMemo, useState } from 'react';
import {
  listAnalyticsOptions,
  selectListAnalyticsItems,
  summarizeList,
  type ListAnalyticsData,
  type ListAnalyticsSort,
} from './listAnalytics';

const sorts: ListAnalyticsSort[] = ['date-desc', 'date-asc', 'amount-desc', 'amount-asc', 'name'];

export function useListAnalytics(list: ListAnalyticsData) {
  const currencies = useMemo(
    () => [...new Set(list.items.map((item) => item.currency))].sort(),
    [list.items],
  );
  const [selectedCurrency, setCurrency] = useState('');
  const [selectedPeriod, setPeriod] = useState('all');
  const [selectedType, setTypeFilter] = useState('all');
  const [selectedCategory, setCategoryFilter] = useState('all');
  const [selectedContributor, setContributorFilter] = useState('all');
  const [selectedSort, setSelectedSort] = useState<ListAnalyticsSort | undefined>();
  const currency = currencies.includes(selectedCurrency) ? selectedCurrency : (currencies[0] ?? '');
  const { periods, types, categories, contributors } = useMemo(
    () => listAnalyticsOptions(list, currency),
    [list, currency],
  );
  const period = periods.some((option) => option.value === selectedPeriod) ? selectedPeriod : 'all';
  const typeFilter = types.some((option) => option.value === selectedType) ? selectedType : 'all';
  const categoryFilter = categories.includes(selectedCategory) ? selectedCategory : 'all';
  const contributorFilter = contributors.includes(selectedContributor)
    ? selectedContributor
    : 'all';
  const defaultSort = list.showDateTime ? 'date-desc' : 'name';
  const sort =
    selectedSort && (list.showDateTime || !selectedSort.startsWith('date-'))
      ? selectedSort
      : defaultSort;
  const items = useMemo(
    () =>
      selectListAnalyticsItems(list, {
        currency,
        period,
        typeFilter,
        categoryFilter,
        contributorFilter,
        sort,
      }),
    [list, currency, period, typeFilter, categoryFilter, contributorFilter, sort],
  );
  const summary = useMemo(() => summarizeList(items), [items]);

  return {
    currencies,
    currency,
    setCurrency,
    periods,
    period,
    setPeriod,
    types,
    typeFilter,
    setTypeFilter,
    categories,
    categoryFilter,
    setCategoryFilter,
    contributors,
    contributorFilter,
    setContributorFilter,
    sort,
    setSort(value: string) {
      if (sorts.includes(value as ListAnalyticsSort)) setSelectedSort(value as ListAnalyticsSort);
    },
    items,
    summary,
  };
}
