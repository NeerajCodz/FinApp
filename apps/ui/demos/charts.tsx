'use client';

import React from 'react';
import {
  ChartLegend,
  ColumnChart,
  DonutChart,
  Heatmap,
  LineChart,
  Meter,
  RankedBars,
  RingProgress,
  SegmentedBar,
  SparkBars,
  Sparkline,
  compactMoney,
  fullMoney,
  type ChartSeries,
} from '@finapp/ui/charts';
import { useTheme } from '@finapp/ui/web';
import {
  BarChart,
  BreakdownDonut,
  CashFlowChart,
  InsightBars,
  SpendingLineChart,
} from '@finapp/ui/analytics';
import {
  CURRENCY,
  cashFlowBuckets,
  categories,
  cumulative,
  dailySpend,
  formatInr,
  heatmapColumns,
  heatmapRows,
  incomeByMonth,
  inr,
  monthLabels,
  spendByMonth,
  spendByWeekday,
  weekLabels,
} from './data';
import { bool, num, pick, str, type Demo } from './types';

const money = (value: number) => fullMoney(value, CURRENCY, 'en-IN');
const axisMoney = (value: number) => compactMoney(value, CURRENCY, 'en-IN');

/** SVG gradients need real colours, so series read the resolved theme tokens. */
function useMonthSeries(): ChartSeries[] {
  const { tokens } = useTheme();
  return [
    { id: 'income', label: 'Income', values: incomeByMonth, color: tokens.income },
    { id: 'spent', label: 'Spent', values: spendByMonth, color: tokens.expense },
  ];
}

const donutItems = categories.map((category) => ({
  id: category.id,
  label: category.name,
  value: category.spent,
  display: formatInr(category.spent),
  icon: category.icon,
}));
const totalSpent = categories.reduce((sum, category) => sum + category.spent, 0);

export const chartDemos: Record<string, Demo> = {
  'line-chart': {
    code: `import { LineChart, compactMoney, fullMoney } from '@finapp/ui/charts';

<LineChart
  labels={['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May']}
  series={[
    { id: 'income', label: 'Income', values: income },
    { id: 'spent', label: 'Spent', values: spent },
  ]}
  format={(v) => fullMoney(v, 'INR')}
  axisFormat={(v) => compactMoney(v, 'INR')}
  showLegend
/>`,
    stretch: true,
    Preview: () => (
      <LineChart
        labels={monthLabels}
        series={useMonthSeries()}
        format={money}
        axisFormat={axisMoney}
        caption="Income and spending by month"
        showLegend
      />
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-wide">
        <LineChart
          labels={monthLabels}
          series={useMonthSeries()}
          format={money}
          axisFormat={axisMoney}
          height={num(state, 'height', 220)}
          area={bool(state, 'area', true)}
          smooth={bool(state, 'smooth', true)}
          showLegend={bool(state, 'showLegend')}
        />
      </div>
    ),
  },
  'column-chart': {
    code: `import { ColumnChart } from '@finapp/ui/charts';

<ColumnChart
  labels={months}
  mode="grouped"
  series={[
    { id: 'income', label: 'Income', values: income, 
    { id: 'spent', label: 'Spent', values: spent, color: 'var(--finapp-expense)' },
  ]}
  line={{ id: 'net', label: 'Net', values: net }}
  showLegend
/>`,
    stretch: true,
    Preview: () => (
      <ColumnChart
        labels={monthLabels}
        series={useMonthSeries()}
        line={{
          id: 'net',
          label: 'Net',
          values: incomeByMonth.map((value, i) => value - spendByMonth[i]!),
          color: useTheme().tokens.primary,
        }}
        format={money}
        axisFormat={axisMoney}
        caption="Cash flow by month"
        showLegend
      />
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-wide">
        <ColumnChart
          labels={monthLabels}
          series={useMonthSeries()}
          mode={pick(state, 'mode', 'grouped')}
          height={num(state, 'height', 240)}
          highlightIndex={num(state, 'highlightIndex', 5)}
          showLegend={bool(state, 'showLegend')}
          format={money}
          axisFormat={axisMoney}
        />
      </div>
    ),
  },
  'donut-chart': {
    code: `import { DonutChart } from '@finapp/ui/charts';

<DonutChart
  items={categories.map((c) => ({ id: c.id, label: c.name, value: c.spent, display: formatInr(c.spent), icon: c.icon }))}
  centerValue="₹36k"
  centerLabel="Spent"
/>`,
    Preview: () => (
      <DonutChart
        items={donutItems}
        centerValue={axisMoney(totalSpent)}
        centerLabel="Spent"
        caption="Spending by category"
      />
    ),
    Playground: ({ state }) => (
      <DonutChart
        items={donutItems}
        size={num(state, 'size', 200)}
        legend={bool(state, 'legend', true)}
        centerValue={str(state, 'centerValue') || undefined}
        centerLabel={str(state, 'centerLabel') || undefined}
      />
    ),
  },
  'ranked-bars': {
    code: `import { RankedBars } from '@finapp/ui/charts';

<RankedBars items={categories.map((c) => ({ id: c.id, label: c.name, value: c.spent, display: formatInr(c.spent), icon: c.icon }))} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <RankedBars items={donutItems} caption="Top categories" />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <RankedBars
          items={donutItems}
          max={num(state, 'max', 0) || undefined}
          caption={str(state, 'caption') || undefined}
        />
      </div>
    ),
  },
  'chart-sparkline': {
    code: `import { SparkBars, Sparkline } from '@finapp/ui/charts';

<Sparkline values={daily} label="Daily spending, last 15 days" />
<SparkBars values={weekday} color={tokens.split} label="Spending by weekday" />`,
    Preview: () => {
      const { tokens } = useTheme();
      return (
        <div className="sc-row" style={{ gap: 28 }}>
          <Sparkline values={dailySpend} label="Daily spending, last 15 days" />
          <SparkBars values={spendByWeekday} color={tokens.split} label="By weekday" />
          <Sparkline values={incomeByMonth} color={tokens.income} area={false} label="Income" />
        </div>
      );
    },
    Playground: ({ state }) => (
      <Sparkline
        values={dailySpend}
        width={num(state, 'width', 120)}
        height={num(state, 'height', 36)}
        color={str(state, 'color') || undefined}
        label={str(state, 'label') || undefined}
      />
    ),
  },
  meter: {
    code: `import { Meter } from '@finapp/ui/charts';

<Meter label="Dining" value={8400} max={10000} detail="₹8,400 of ₹10,000" />`,
    Preview: () => (
      <div className="sc-demo-col">
        {categories
          .filter((category) => category.limit)
          .map((category) => (
            <Meter
              key={category.id}
              label={`${category.icon} ${category.name}`}
              value={category.spent}
              max={category.limit!}
              detail={`${formatInr(category.spent)} of ${formatInr(category.limit!)}`}
            />
          ))}
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Meter
          value={num(state, 'value', 8400)}
          max={num(state, 'max', 10000)}
          label={str(state, 'label') || undefined}
          detail={str(state, 'detail') || undefined}
          thin={bool(state, 'thin')}
          warnAt={num(state, 'warnAt', 0.8)}
        />
      </div>
    ),
  },
  'ring-progress': {
    code: `import { RingProgress } from '@finapp/ui/charts';

<RingProgress value={0.64} size={96} label="Japan trip, 64% saved">
  <strong>64%</strong>
</RingProgress>`,
    Preview: () => {
      const { tokens } = useTheme();
      return (
        <div className="sc-row" style={{ gap: 24 }}>
          {[0.26, 0.64, 1].map((value) => (
            <RingProgress
              key={value}
              value={value}
              size={96}
              stroke={9}
              label={`${Math.round(value * 100)}% saved`}
              color={value >= 1 ? tokens.income : undefined}
            >
              <strong>{Math.round(value * 100)}%</strong>
            </RingProgress>
          ))}
        </div>
      );
    },
    Playground: ({ state }) => (
      <RingProgress
        value={num(state, 'value', 0.64)}
        size={num(state, 'size', 64)}
        stroke={num(state, 'stroke', 7)}
        color={str(state, 'color') || undefined}
        label={str(state, 'label') || undefined}
      >
        <strong>{Math.round(num(state, 'value', 0.64) * 100)}%</strong>
      </RingProgress>
    ),
  },
  'segmented-bar': {
    code: `import { SegmentedBar } from '@finapp/ui/charts';

<SegmentedBar caption="Dinner split" tall parts={[
  { label: 'You', value: 1800 },
  { label: 'Priya', value: 1200 },
  { label: 'Sam', value: 1200 },
]} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <SegmentedBar
          caption="Dinner split"
          tall
          parts={[
            { label: 'You', value: 1800 },
            { label: 'Priya', value: 1200 },
            { label: 'Sam', value: 1200 },
          ]}
        />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <SegmentedBar
          tall={bool(state, 'tall')}
          caption={str(state, 'caption') || undefined}
          parts={[
            { label: 'Rent', value: 32000 },
            { label: 'Food', value: 9800 },
            { label: 'Other', value: 6400 },
          ]}
        />
      </div>
    ),
  },
  heatmap: {
    code: `import { Heatmap } from '@finapp/ui/charts';

<Heatmap rows={byWeekdayAndHour} columns={['6a', '9a', '12p', '3p', '6p', '9p', '12a', '3a']} format={formatInr} />`,
    Preview: () => (
      <Heatmap
        rows={heatmapRows}
        columns={heatmapColumns}
        format={formatInr}
        caption="Spending by weekday and time"
      />
    ),
    Playground: ({ state }) => (
      <Heatmap
        rows={heatmapRows}
        columns={heatmapColumns}
        format={formatInr}
        cell={num(state, 'cell', 18)}
      />
    ),
  },
  'chart-legend': {
    code: `import { ChartLegend } from '@finapp/ui/charts';

<ChartLegend items={[
  { label: 'Income', color: tokens.income, line: true },
  { label: 'Spent', color: tokens.expense, value: '₹42,180' },
]} />`,
    Preview: () => (
      <ChartLegend
        items={useMonthSeries().map((series) => ({
          label: series.label,
          color: series.color!,
          line: true,
        }))}
      />
    ),
  },
  'spending-line-chart': {
    code: `import { SpendingLineChart } from '@finapp/ui/analytics';

<SpendingLineChart values={cumulativeSpend} labels={['1 May', 'Today']} xLabels={days} amounts={formatted} />`,
    stretch: true,
    Preview: () => {
      const values = cumulative(dailySpend);
      return (
        <SpendingLineChart
          values={values}
          labels={['1 May', 'Today']}
          xLabels={values.map((_, i) => `${i + 1} May`)}
          amounts={values.map((value) => formatInr(value))}
        />
      );
    },
  },
  'cash-flow-chart': {
    code: `import { CashFlowChart } from '@finapp/ui/analytics';

<CashFlowChart buckets={buckets} currency="INR" />`,
    stretch: true,
    Preview: () => <CashFlowChart buckets={cashFlowBuckets} currency={CURRENCY} />,
    Playground: ({ state }) => (
      <div className="sc-demo-wide">
        <CashFlowChart
          buckets={cashFlowBuckets}
          currency={str(state, 'currency', 'INR') || 'INR'}
          timeZone={str(state, 'timeZone') || undefined}
        />
      </div>
    ),
  },
  'breakdown-donut': {
    code: `import { BreakdownDonut } from '@finapp/ui/analytics';

<BreakdownDonut items={breakdown} totalMinor={totalMinor} currency="INR" iconForCategory={iconFor} />`,
    Preview: () => (
      <BreakdownDonut
        items={categories.map((category) => ({
          id: category.id,
          label: category.name,
          amountMinor: inr(category.spent),
        }))}
        totalMinor={inr(totalSpent)}
        currency={CURRENCY}
        iconForCategory={(id) => categories.find((category) => category.id === id)?.icon}
      />
    ),
    Playground: ({ state }) => (
      <BreakdownDonut
        items={categories.map((category) => ({
          id: category.id,
          label: category.name,
          amountMinor: inr(category.spent),
        }))}
        totalMinor={inr(totalSpent)}
        currency={str(state, 'currency', 'INR') || 'INR'}
      />
    ),
  },
  'insight-bars': {
    code: `import { InsightBars } from '@finapp/ui/analytics';

<InsightBars items={[{ label: 'Dining', value: 8400, amount: '₹8,400' }, …]} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <InsightBars
          items={categories.slice(0, 4).map((category) => ({
            label: `${category.icon} ${category.name}`,
            value: category.spent,
            amount: formatInr(category.spent),
          }))}
        />
      </div>
    ),
  },
  'analytics-bar-chart': {
    code: `import { BarChart } from '@finapp/ui/analytics';

<BarChart values={byWeekday} highlightIndex={5} amounts={byWeekday.map(formatInr)} />`,
    stretch: true,
    Preview: () => (
      <BarChart
        values={spendByWeekday}
        labels={weekLabels}
        highlightIndex={5}
        amounts={spendByWeekday.map((value) => formatInr(value))}
      />
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-wide">
        <BarChart
          values={spendByWeekday}
          labels={weekLabels}
          highlightIndex={num(state, 'highlightIndex', 5)}
          amounts={spendByWeekday.map((value) => formatInr(value))}
          orientation={pick(state, 'orientation', 'vertical')}
        />
      </div>
    ),
  },
};
