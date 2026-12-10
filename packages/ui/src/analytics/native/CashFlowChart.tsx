import React from 'react';
import { Typography } from '@finapp/ui/native';
import type { AnalyticsBucket } from '@convex/analytics/domain';
import { ColumnChart, compactMoney, fullMoney } from '../../charts/native';
import { useTheme } from '../../native/ThemeProvider';
import { formatBucketAxisLabel, formatBucketDate, toMajor } from '../chart-utils';

/** Income, net spending (expenses less refunds), and net cash flow on one axis. */
export function CashFlowChart({
  buckets,
  currency,
  onSelectBucket,
  timeZone = 'UTC',
}: {
  buckets: readonly AnalyticsBucket[];
  currency: string;
  onSelectBucket?: (bucket: AnalyticsBucket) => void;
  timeZone?: string;
}) {
  const { tokens } = useTheme();
  if (!buckets.length) return <Typography variant="small">No cash flow in this period.</Typography>;
  const income = buckets.map((bucket) => toMajor(bucket.incomeMinor, currency));
  const expense = buckets.map((bucket) => -toMajor(bucket.amountMinor, currency));
  const net = buckets.map((bucket) => toMajor(bucket.incomeMinor - bucket.amountMinor, currency));
  return (
    <ColumnChart
      caption={`Cash flow in ${currency}: income, net spending as an outflow, and net as a line`}
      mode="grouped"
      labels={buckets.map((bucket) => formatBucketAxisLabel(bucket, timeZone))}
      titles={buckets.map((bucket) => formatBucketDate(bucket, timeZone))}
      series={[
        { id: 'income', label: 'Income', values: income, color: tokens.income },
        { id: 'expense', label: 'Net spending outflow', values: expense, color: tokens.expense },
      ]}
      line={{ id: 'net', label: 'Net', values: net, color: tokens.foreground }}
      format={(value) => fullMoney(value, currency)}
      axisFormat={(value) => compactMoney(value, currency)}
      onSelect={onSelectBucket ? (index) => onSelectBucket(buckets[index]!) : undefined}
    />
  );
}
