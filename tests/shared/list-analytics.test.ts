import { describe, expect, it } from 'vitest';
import {
  listAnalyticsOptions,
  selectListAnalyticsItems,
  summarizeList,
  type ListAnalyticsData,
  type ListAnalyticsFilters,
} from '../../packages/ui/src/finance/listAnalytics';

const list: ListAnalyticsData = {
  name: 'Shared',
  showDateTime: true,
  showCategory: true,
  items: [
    {
      id: 'a',
      title: 'Zebra',
      type: 'expense',
      amountMinor: 300n,
      currency: 'USD',
      canRemove: false,
      occurredAt: Date.UTC(2025, 0, 2),
      categoryName: 'Food',
      contributor: 'Alex',
    },
    {
      id: 'b',
      title: 'Apple',
      type: 'income',
      amountMinor: 1000n,
      currency: 'USD',
      canRemove: false,
      occurredAt: Date.UTC(2025, 1, 2),
      categoryName: 'Work',
      contributor: 'Blair',
    },
    {
      id: 'c',
      title: 'Bread',
      type: 'expense',
      amountMinor: 200n,
      currency: 'USD',
      canRemove: false,
      occurredAt: Date.UTC(2024, 0, 2),
      categoryName: 'Food',
      contributor: 'Blair',
    },
    {
      id: 'd',
      title: 'Euro',
      type: 'expense',
      amountMinor: 900n,
      currency: 'EUR',
      canRemove: false,
      occurredAt: Date.UTC(2023, 0, 2),
      categoryName: 'Travel',
      contributor: 'Chris',
    },
    {
      id: 'e',
      title: 'Undated',
      type: 'expense',
      amountMinor: 50n,
      currency: 'USD',
      canRemove: false,
      occurredAt: NaN,
    },
  ],
};
const filters: ListAnalyticsFilters = {
  currency: 'USD',
  period: 'all',
  typeFilter: 'all',
  categoryFilter: 'all',
  contributorFilter: 'all',
  sort: 'date-desc',
};
const select = (overrides: Partial<ListAnalyticsFilters> = {}, data = list) =>
  selectListAnalyticsItems(data, { ...filters, ...overrides });

describe('list analytics selection', () => {
  it('provides currency-specific years and months and filters both periods', () => {
    const options = listAnalyticsOptions(list, 'USD');
    expect(options.periods.map((option) => option.value)).toEqual([
      'all',
      '2025',
      '2024',
      '2025-02',
      '2025-01',
      '2024-01',
    ]);
    expect(select({ period: '2025' }).map((item) => item.id)).toEqual(['b', 'a']);
    expect(select({ period: '2025-01' }).map((item) => item.id)).toEqual(['a']);
    expect(select({ currency: 'EUR' }).map((item) => item.id)).toEqual(['d']);
  });

  it('combines filters and summarizes only matching records', () => {
    const items = select({
      typeFilter: 'expense',
      categoryFilter: 'Food',
      contributorFilter: 'Blair',
    });
    expect(items.map((item) => item.id)).toEqual(['c']);
    const summary = summarizeList(items);
    expect(summary.expenseMinor).toBe(200n);
    expect(summary.incomeMinor).toBe(0n);
    expect(summary.people.map((person) => person.label)).toEqual(['Blair']);
    expect(summary.categories.map((category) => category.label)).toEqual(['Food']);
    expect(summary.buckets).toHaveLength(1);
    expect(select({ typeFilter: 'income', categoryFilter: 'Food' })).toEqual([]);
    expect(listAnalyticsOptions(list, 'USD').categories).toEqual(['Food', 'Work']);
  });

  it('never exposes or filters on hidden dates or categories', () => {
    const hidden = { ...list, showDateTime: false, showCategory: false };
    const options = listAnalyticsOptions(hidden, 'USD');
    expect(options.periods.map((option) => option.value)).toEqual(['all']);
    expect(options.categories).toEqual([]);
    const items = select({ period: '2025', categoryFilter: 'Food' }, hidden);
    expect(items.map((item) => item.title)).toEqual(['Apple', 'Bread', 'Undated', 'Zebra']);
    expect(
      items.every(
        (item) =>
          item.occurredAt === undefined &&
          item.categoryName === undefined &&
          item.categoryIcon === undefined,
      ),
    ).toBe(true);
    expect(summarizeList(items).buckets).toEqual([]);
  });

  it('sorts dates, amounts and names deterministically with missing dates last', () => {
    expect(select({ sort: 'date-asc' }).map((item) => item.id)).toEqual(['c', 'a', 'b', 'e']);
    expect(select({ sort: 'amount-desc' }).map((item) => item.id)).toEqual(['b', 'a', 'c', 'e']);
    expect(select({ sort: 'amount-asc' }).map((item) => item.id)).toEqual(['e', 'c', 'a', 'b']);
    expect(select({ sort: 'name' }).map((item) => item.id)).toEqual(['b', 'c', 'e', 'a']);
  });
});
