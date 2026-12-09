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
    incomeMinor: item.type === 'income' || item.type === 'refund' ? amount : 0n,
    expenseMinor: item.type === 'expense' ? amount : 0n,
  };
}

function addFlow(target: MoneyTotals, flow: MoneyTotals) {
  target.incomeMinor += flow.incomeMinor;
  target.expenseMinor += flow.expenseMinor;
}

export function selectListAnalyticsItems(list: ListAnalyticsData, currency: string, year: string) {
  return list.items
    .filter(
      (item) =>
        item.currency === currency &&
        (year === 'all' ||
          (list.showDateTime &&
            item.occurredAt !== undefined &&
            String(new Date(item.occurredAt).getUTCFullYear()) === year)),
    )
    .map(({ occurredAt, categoryName, categoryIcon, ...item }) => ({
      ...item,
      occurredAt: list.showDateTime ? occurredAt : undefined,
      categoryName: list.showCategory ? categoryName : undefined,
      categoryIcon: list.showCategory ? categoryIcon : undefined,
    }));
}

export function listAnalyticsYears(list: ListAnalyticsData, currency: string) {
  if (!list.showDateTime) return [];
  return [
    ...new Set(
      list.items
        .filter((item) => item.currency === currency && item.occurredAt !== undefined)
        .map((item) => new Date(item.occurredAt!).getUTCFullYear()),
    ),
  ].sort((left, right) => right - left);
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
    if (flow.expenseMinor > 0n) {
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
