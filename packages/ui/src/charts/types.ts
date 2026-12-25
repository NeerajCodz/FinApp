import type { ReactNode } from 'react';

export type ChartSeries = {
  id: string;
  label: string;
  values: readonly number[];
  /** Defaults to the series palette in order. */
  color?: string;
};

export type ChartFormat = (value: number, index?: number) => string;

export const plainFormat: ChartFormat = (value) =>
  new Intl.NumberFormat().format(Math.round(value));

export type RankedItem = {
  id: string;
  label: string;
  value: number;
  /** Shown at the end of the row (e.g. "₹6,000"). */
  display: string;
  color?: string;
  icon?: ReactNode;
  detail?: string;
};

export type DonutItem = {
  id: string;
  label: string;
  value: number;
  display: string;
  color?: string;
  icon?: ReactNode;
};

export type LegendItem = { label: string; color: string; value?: string; line?: boolean };
export type TooltipRow = { label: string; value: string; color: string };
export type ChartPadding = {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
};
export type ColumnChartMode = 'grouped' | 'stacked' | 'diverging';
export type SegmentedBarPart = { label: string; value: number; color?: string };
export type HeatmapRow = { label: string; values: readonly number[] };

export type ChartPaletteColors = {
  dark: boolean;
  surface: string;
  grid: string;
  axis: string;
  text: string;
  muted: string;
  popover: string;
  border: string;
  primary: string;
  income: string;
  expense: string;
  warning: string;
};

export type LineChartProps = {
  series: readonly ChartSeries[];
  labels: readonly string[];
  height?: number;
  area?: boolean;
  smooth?: boolean;
  format?: ChartFormat;
  axisFormat?: ChartFormat;
  /** Tooltip heading per point (defaults to the axis label). */
  titles?: readonly string[];
  caption?: string;
  onSelect?: (index: number) => void;
  showLegend?: boolean;
};

export type ColumnChartProps = {
  series: readonly ChartSeries[];
  labels: readonly string[];
  /** grouped: side by side · stacked: one column · diverging: negatives below zero. */
  mode?: ColumnChartMode;
  /** A line on the same axis (e.g. net cash flow). */
  line?: ChartSeries;
  height?: number;
  format?: ChartFormat;
  axisFormat?: ChartFormat;
  titles?: readonly string[];
  highlightIndex?: number;
  caption?: string;
  onSelect?: (index: number) => void;
  showLegend?: boolean;
};

export type RankedBarsProps = {
  items: readonly RankedItem[];
  /** Full-width value (defaults to the largest item). */
  max?: number;
  onSelect?: (item: RankedItem) => void;
};

export type DonutChartProps = {
  items: readonly DonutItem[];
  centerValue?: string;
  centerLabel?: string;
  size?: number;
  legend?: boolean;
  onSelect?: (item: DonutItem) => void;
  caption?: string;
};

export type SparklineProps = {
  values: readonly number[];
  color?: string;
  width?: number;
  height?: number;
  area?: boolean;
};

export type SparkBarsProps = {
  values: readonly number[];
  color?: string;
  width?: number;
  height?: number;
};

export type RingProgressProps = {
  /** 0–1 (values over 1 show a full ring). */
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: ReactNode;
};

export type SegmentedBarProps = {
  parts: readonly SegmentedBarPart[];
  tall?: boolean;
};

export type HeatmapProps = {
  rows: readonly HeatmapRow[];
  columns: readonly string[];
  format?: ChartFormat;
  cell?: number;
  onSelect?: (row: number, column: number) => void;
};
