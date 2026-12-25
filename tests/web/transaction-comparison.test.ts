import { describe, expect, it } from 'vitest';
import { compareTransactionAmounts } from '../../packages/ui/src/finance/transactionComparison';
import { getActivityComparisonRange } from '../../packages/ui/src/activity/comparison';

describe('transaction period comparisons', () => {
  it('reports rounded month-over-month change with expense and income polarity', () => {
    expect(compareTransactionAmounts(112n, 100n, true)).toEqual({
      label: '↑ 12% from last month',
      tone: 'negative',
    });
    expect(compareTransactionAmounts(85n, 100n, true)).toEqual({
      label: '↓ 15% from last month',
      tone: 'positive',
    });
    expect(compareTransactionAmounts(108n, 100n, false)).toEqual({
      label: '↑ 8% from last month',
      tone: 'positive',
    });
    expect(compareTransactionAmounts(92n, 100n, false)).toEqual({
      label: '↓ 8% from last month',
      tone: 'negative',
    });
  });

  it('distinguishes a new amount from an unchanged zero baseline', () => {
    expect(compareTransactionAmounts(0n, 0n, true)).toEqual({
      label: 'No change from last month',
      tone: 'neutral',
    });
    expect(compareTransactionAmounts(1n, 0n, true)).toEqual({
      label: 'New this month',
      tone: 'negative',
    });
    expect(compareTransactionAmounts(1n, 0n, false)).toEqual({
      label: 'New this month',
      tone: 'positive',
    });
    expect(compareTransactionAmounts(100n, undefined, true)).toBeNull();
  });

  it('supports week, year, prior month labels and negative prior baselines', () => {
    expect(compareTransactionAmounts(120n, 100n, false, 'week')).toEqual({
      label: '↑ 20% from last week',
      tone: 'positive',
    });
    expect(compareTransactionAmounts(80n, 100n, true, 'year')).toEqual({
      label: '↓ 20% from last year',
      tone: 'positive',
    });
    expect(compareTransactionAmounts(100n, 0n, false, 'prior month')).toEqual({
      label: 'New this period',
      tone: 'positive',
    });
    expect(compareTransactionAmounts(-50n, -100n, false, 'month')).toEqual({
      label: '↑ 50% from last month',
      tone: 'positive',
    });
  });
});

describe('getActivityComparisonRange', () => {
  const referenceAt = Date.UTC(2026, 4, 15, 12, 0, 0); // May 15, 2026 UTC

  it('returns prior bounds for week, month, year, and Last month presets', () => {
    const week = getActivityComparisonRange('week', null, referenceAt, 'UTC');
    expect(week).toEqual({
      startAt: Date.UTC(2026, 4, 4),
      endAt: Date.UTC(2026, 4, 11),
      periodLabel: 'week',
    });

    const month = getActivityComparisonRange('month', null, referenceAt, 'UTC');
    expect(month).toEqual({
      startAt: Date.UTC(2026, 3, 1),
      endAt: Date.UTC(2026, 4, 1),
      periodLabel: 'month',
    });

    const year = getActivityComparisonRange('year', null, referenceAt, 'UTC');
    expect(year).toEqual({
      startAt: Date.UTC(2025, 0, 1),
      endAt: Date.UTC(2026, 0, 1),
      periodLabel: 'year',
    });

    const lastMonth = getActivityComparisonRange(
      'month',
      { startAt: Date.UTC(2026, 3, 1), endAt: Date.UTC(2026, 4, 1), label: 'Last month' },
      referenceAt,
      'UTC',
    );
    expect(lastMonth).toEqual({
      startAt: Date.UTC(2026, 2, 1),
      endAt: Date.UTC(2026, 3, 1),
      periodLabel: 'prior month',
    });
  });

  it('returns null for All time, Today, and custom date ranges', () => {
    expect(getActivityComparisonRange('all', null, referenceAt, 'UTC')).toBeNull();
    expect(
      getActivityComparisonRange(
        'month',
        { startAt: Date.UTC(2026, 4, 15), endAt: Date.UTC(2026, 4, 16), label: 'Today' },
        referenceAt,
        'UTC',
      ),
    ).toBeNull();
    expect(
      getActivityComparisonRange(
        'month',
        { startAt: Date.UTC(2026, 4, 1), endAt: Date.UTC(2026, 4, 10), label: '' },
        referenceAt,
        'UTC',
      ),
    ).toBeNull();
  });
});
