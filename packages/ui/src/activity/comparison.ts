import { getAnalyticsRange, type AnalyticsPeriod } from '@convex/analytics/domain';
import type { TransactionComparisonPeriod } from '../finance/transactionComparison';

export type ActivityComparisonRange = {
  startAt: number;
  endAt: number;
  periodLabel: TransactionComparisonPeriod;
};

/**
 * Returns the prior-period bounds for standard Activity presets (`week`, `month`, `year`,
 * and `Last month`). Returns `null` for `All time`, `Today`, or custom date ranges so
 * prior-period delta labels stay hidden when there is no standard comparison period.
 */
export function getActivityComparisonRange(
  period: AnalyticsPeriod | 'all',
  customRange: { startAt: number; endAt: number; label: string } | null,
  referenceAt: number | null,
  timeZone: string,
): ActivityComparisonRange | null {
  if (customRange) {
    if (customRange.label !== 'Last month') return null;
    const prior = getAnalyticsRange('month', customRange.startAt, timeZone);
    return {
      startAt: prior.previousStartAt,
      endAt: prior.startAt,
      periodLabel: 'prior month',
    };
  }
  if (period === 'all' || referenceAt === null) return null;
  const selected = getAnalyticsRange(period, referenceAt, timeZone);
  return {
    startAt: selected.previousStartAt,
    endAt: selected.startAt,
    periodLabel: period,
  };
}
