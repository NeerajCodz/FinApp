export type TransactionComparisonPeriod = 'week' | 'month' | 'year' | 'prior month';

export type TransactionComparison = {
  label: string;
  tone: 'positive' | 'negative' | 'neutral';
};

const comparisonPhrases: Record<TransactionComparisonPeriod, { from: string; current: string }> = {
  week: { from: 'from last week', current: 'this week' },
  month: { from: 'from last month', current: 'this month' },
  year: { from: 'from last year', current: 'this year' },
  'prior month': { from: 'from prior month', current: 'this period' },
};

export function compareTransactionAmounts(
  current: bigint,
  previous: bigint | undefined,
  lowerIsBetter: boolean,
  periodLabel: TransactionComparisonPeriod = 'month',
): TransactionComparison | null {
  if (previous === undefined) return null;
  const phrase = comparisonPhrases[periodLabel];
  if (previous === 0n)
    return current === 0n
      ? { label: `No change ${phrase.from}`, tone: 'neutral' }
      : { label: `New ${phrase.current}`, tone: lowerIsBetter ? 'negative' : 'positive' };

  const difference = current - previous;
  if (difference === 0n) return { label: `No change ${phrase.from}`, tone: 'neutral' };
  const magnitude = difference < 0n ? -difference : difference;
  const baseline = previous < 0n ? -previous : previous;
  const percent = (magnitude * 100n + baseline / 2n) / baseline;
  return {
    label: `${difference > 0n ? '↑' : '↓'} ${percent}% ${phrase.from}`,
    tone: difference > 0n === lowerIsBetter ? 'negative' : 'positive',
  };
}
