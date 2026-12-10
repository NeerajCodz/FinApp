import type { AnalyticsBreakdownItem, AnalyticsBucket } from '@convex/analytics/domain';
import { toMajor } from '../analytics/chart-utils';

export type ListAnalyticsItem = {
  id: string;
  title: string;
  type: string;
  amountMinor: bigint;
  currency: string;
  canRemove: boolean;
  occurredAt?: number;
  categoryName?: string;
  categoryIcon?: string;
  contributor?: string;
};

export type ListAnalyticsData = {
  name: string;
  showDateTime?: boolean;
  showCategory?: boolean;
  items: readonly ListAnalyticsItem[];
};

const typeLabels: Record<string, string> = {
  income: 'Income',
  expense: 'Expenses',
  refund: 'Refunds',
  transfer: 'Transfers',
  adjustment: 'Adjustments',
};

type MoneyTotals = { incomeMinor: bigint; expenseMinor: bigint };

function totals() {
  return { incomeMinor: 0n, expenseMinor: 0n };
}

function cashFlow(item: ListAnalyticsItem): MoneyTotals {
  const amount = item.amountMinor < 0n ? -item.amountMinor : item.amountMinor;
  return {
    incomeMinor: item.type === 'income' ? amount : 0n,
    expenseMinor: item.type === 'expense' ? amount : item.type === 'refund' ? -amount : 0n,
  };
}

function addFlow(target: MoneyTotals, flow: MoneyTotals) {
  target.incomeMinor += flow.incomeMinor;
  target.expenseMinor += flow.expenseMinor;
}

export type ListAnalyticsSort = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'name';

export type ListAnalyticsFilters = {
  currency: string;
  period: string;
  typeFilter: string;
  categoryFilter: string;
  contributorFilter: string;
  sort: ListAnalyticsSort;
};

function dateParts(timestamp: number | undefined) {
  if (timestamp === undefined || !Number.isFinite(timestamp)) return undefined;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return undefined;
  const year = String(date.getUTCFullYear());
  return { year, month: `${year}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`, date };
}

export function listAnalyticsOptions(list: ListAnalyticsData, currency: string) {
  const items = list.items.filter((item) => item.currency === currency);
  const dates = list.showDateTime
    ? items.map((item) => dateParts(item.occurredAt)).filter((date) => date !== undefined)
    : [];
  const years = [...new Set(dates.map((date) => date.year))].sort().reverse();
  const months = [...new Set(dates.map((date) => date.month))].sort().reverse();
  const formatter = new Intl.DateTimeFormat(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return {
    periods: [
      { value: 'all', label: 'All time' },
      ...years.map((year) => ({ value: year, label: year })),
      ...months.map((month) => ({
        value: month,
        label: formatter.format(dates.find((date) => date.month === month)!.date),
      })),
    ],
    types: [...new Set(items.map((item) => item.type))].sort().map((value) => ({
      value,
      label: typeLabels[value] ?? value,
    })),
    categories: list.showCategory
      ? [...new Set(items.flatMap((item) => (item.categoryName ? [item.categoryName] : [])))].sort()
      : [],
    contributors: [
      ...new Set(items.flatMap((item) => (item.contributor ? [item.contributor] : []))),
    ].sort(),
  };
}

export function selectListAnalyticsItems(list: ListAnalyticsData, filters: ListAnalyticsFilters) {
  const { currency, period, typeFilter, categoryFilter, contributorFilter, sort } = filters;
  const items = list.items
    .filter((item) => {
      const date = list.showDateTime ? dateParts(item.occurredAt) : undefined;
      return (
        item.currency === currency &&
        (period === 'all' ||
          !list.showDateTime ||
          date?.year === period ||
          date?.month === period) &&
        (typeFilter === 'all' || item.type === typeFilter) &&
        (categoryFilter === 'all' || !list.showCategory || item.categoryName === categoryFilter) &&
        (contributorFilter === 'all' || item.contributor === contributorFilter)
      );
    })
    .map(({ occurredAt, categoryName, categoryIcon, ...item }) => ({
      ...item,
      occurredAt: list.showDateTime && dateParts(occurredAt) ? occurredAt : undefined,
      categoryName: list.showCategory ? categoryName : undefined,
      categoryIcon: list.showCategory ? categoryIcon : undefined,
    }));
  const effectiveSort = !list.showDateTime && sort.startsWith('date-') ? 'name' : sort;
  items.sort((left, right) => {
    if (effectiveSort === 'name') return left.title.localeCompare(right.title);
    if (effectiveSort === 'amount-asc' || effectiveSort === 'amount-desc') {
      const comparison =
        left.amountMinor < right.amountMinor ? -1 : left.amountMinor > right.amountMinor ? 1 : 0;
      return effectiveSort === 'amount-asc' ? comparison : -comparison;
    }
    if (left.occurredAt === undefined) return right.occurredAt === undefined ? 0 : 1;
    if (right.occurredAt === undefined) return -1;
    return effectiveSort === 'date-asc'
      ? left.occurredAt - right.occurredAt
      : right.occurredAt - left.occurredAt;
  });
  return items;
}

export function summarizeList(items: readonly ListAnalyticsItem[]) {
  const summary = totals();
  const people = new Map<string, MoneyTotals & { label: string; count: number }>();
  const categories = new Map<string, AnalyticsBreakdownItem>();
  const types = new Map<string, number>();
  const timeline = new Map<number, MoneyTotals>();
  const years = new Set<number>();
  const monthFormatter = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  for (const item of items) {
    const flow = cashFlow(item);
    addFlow(summary, flow);
    types.set(item.type, (types.get(item.type) ?? 0) + 1);
    if (item.contributor) {
      const person = people.get(item.contributor) ?? {
        ...totals(),
        label: item.contributor,
        count: 0,
      };
      person.count++;
      addFlow(person, flow);
      people.set(item.contributor, person);
    }
    if (item.type === 'expense' || item.type === 'refund') {
      const label = item.categoryName ?? 'Uncategorized';
      const id =
        item.categoryName === undefined ? 'uncategorized' : `category:${item.categoryName}`;
      const category = categories.get(id) ?? { id, label, amountMinor: 0n };
      category.amountMinor += flow.expenseMinor;
      categories.set(id, category);
    }
    if (item.occurredAt !== undefined) {
      const date = new Date(item.occurredAt);
      const year = date.getUTCFullYear();
      years.add(year);
      const startAt = Date.UTC(year, date.getUTCMonth(), 1);
      const bucket = timeline.get(startAt) ?? totals();
      addFlow(bucket, flow);
      timeline.set(startAt, bucket);
    }
  }

  const annual = years.size > 1;
  const bucketsByStart = new Map<number, MoneyTotals>();
  for (const [month, flow] of timeline) {
    const start = annual ? Date.UTC(new Date(month).getUTCFullYear(), 0, 1) : month;
    const bucket = bucketsByStart.get(start) ?? totals();
    addFlow(bucket, flow);
    bucketsByStart.set(start, bucket);
  }
  // Fill gaps for a single year so months are spaced consistently.
  if (!annual && timeline.size > 0) {
    const start = new Date(Math.min(...timeline.keys()));
    const end = Math.max(...timeline.keys());
    while (start.getTime() <= end) {
      const at = start.getTime();
      if (!bucketsByStart.has(at)) bucketsByStart.set(at, totals());
      start.setUTCMonth(start.getUTCMonth() + 1);
    }
  }
  const buckets: AnalyticsBucket[] = [...bucketsByStart]
    .sort(([left], [right]) => left - right)
    .map(([startAt, flow]) => {
      const start = new Date(startAt);
      return {
        startAt,
        endAt: annual
          ? Date.UTC(start.getUTCFullYear() + 1, 0, 1)
          : Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
        label: annual ? String(start.getUTCFullYear()) : monthFormatter.format(start),
        amountMinor: flow.expenseMinor,
        incomeMinor: flow.incomeMinor,
      };
    });

  return {
    ...summary,
    netMinor: summary.incomeMinor - summary.expenseMinor,
    buckets,
    categories: [...categories.values()],
    people: [...people.values()].sort((left, right) => right.count - left.count),
    types: [...types].map(([type, count]) => ({ label: typeLabels[type] ?? type, count })),
  };
}

export function listCashFlowAmounts(summary: MoneyTotals & { netMinor: bigint }, currency: string) {
  return [summary.incomeMinor, summary.expenseMinor, summary.netMinor].map((amount) =>
    toMajor(amount, currency),
  );
}
