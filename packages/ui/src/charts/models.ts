/**
 * Pure TypeScript chart view-model builders and theme color mapping shared by the native and web
 * chart renderers. Zero React runtime or platform-specific imports.
 */
import { contrastForeground, type ThemeTokens } from '../tokens';
import {
  areaPath,
  arcPath,
  bands,
  barPath,
  donutSegments,
  labelStride,
  linear,
  linePath,
  sequentialColor,
  seriesColor,
  valueDomain,
} from './core';
import {
  plainFormat,
  type ChartPadding,
  type ChartPaletteColors,
  type ChartSeries,
  type ColumnChartProps,
  type DonutChartProps,
  type HeatmapProps,
  type LegendItem,
  type LineChartProps,
  type RankedBarsProps,
  type RingProgressProps,
  type SegmentedBarProps,
  type SparkBarsProps,
  type SparklineProps,
  type TooltipRow,
} from './types';

export type ChartThemeTokens = Pick<
  ThemeTokens,
  | 'background'
  | 'borderSubtle'
  | 'foregroundSubtle'
  | 'foreground'
  | 'foregroundMuted'
  | 'popover'
  | 'primary'
  | 'income'
  | 'expense'
  | 'warning'
>;

export function mapChartColors(tokens: ChartThemeTokens, isDark: boolean): ChartPaletteColors {
  return {
    dark: isDark,
    surface: tokens.background,
    grid: tokens.borderSubtle,
    axis: tokens.foregroundSubtle,
    text: tokens.foreground,
    muted: tokens.foregroundMuted,
    popover: tokens.popover,
    border: tokens.borderSubtle,
    primary: tokens.primary,
    income: tokens.income,
    expense: tokens.expense,
    warning: tokens.warning,
  };
}

function plotMetrics(w: number, h: number, pad: ChartPadding, count: number, spacing: number) {
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  return { plotW, plotH, stride: labelStride(count, Math.max(2, Math.floor(plotW / spacing))) };
}

function colorSeries(series: readonly ChartSeries[], dark: boolean) {
  return series.map((s, i) => ({ ...s, color: s.color ?? seriesColor(i, dark) }));
}

function statusOf(title: string, rows: readonly TooltipRow[]) {
  return `${title}: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}`;
}

type PlotOpts = {
  width: number;
  height: number;
  pad: ChartPadding;
  dark: boolean;
  axisLabelSpacing?: number;
};

export function buildLineChartModel(opts: LineChartProps & PlotOpts) {
  const format = opts.format ?? plainFormat;
  const smooth = opts.smooth ?? true;
  const count = opts.labels.length;
  const { plotW, plotH, stride } = plotMetrics(
    opts.width,
    opts.height,
    opts.pad,
    count,
    opts.axisLabelSpacing ?? 56,
  );
  const { domain, ticks } = valueDomain(opts.series.flatMap((s) => s.values));
  const y = linear(domain, [plotH, 0]);
  const x = (i: number) => (count <= 1 ? plotW / 2 : (i / (count - 1)) * plotW);
  const baseY = y(Math.max(domain[0], 0));
  const showArea = (opts.area ?? true) && opts.series.length <= 2;

  const series = colorSeries(opts.series, opts.dark).map((s) => {
    const points = s.values.map((v, i) => ({ x: x(i), y: y(v) }));
    return {
      ...s,
      points,
      lineD: linePath(points, smooth),
      areaD: showArea ? areaPath(points, baseY, smooth) : null,
    };
  });

  const last = count - 1;
  const summary = `${opts.caption ?? 'Line chart'}. ${series
    .map((s) => `${s.label}: ${format(s.values[last] ?? 0, last)} at ${opts.labels[last] ?? ''}`)
    .join('; ')}`;

  const getTooltip = (i: number) => {
    const plotX = x(i);
    const title = opts.titles?.[i] ?? opts.labels[i] ?? '';
    const rows: TooltipRow[] = series.map((s) => ({
      label: s.label,
      value: format(s.values[i] ?? 0, i),
      color: s.color,
    }));
    const points = series.map((s) => ({
      id: s.id,
      cx: plotX,
      cy: y(s.values[i] ?? 0),
      color: s.color,
    }));
    return {
      x: opts.pad.left + plotX,
      plotX,
      title,
      rows,
      points,
      statusText: statusOf(title, rows),
    };
  };

  const legendItems: LegendItem[] = series.map((s) => ({
    label: s.label,
    color: s.color,
    line: true,
  }));
  return {
    plotW,
    plotH,
    count,
    domain,
    ticks,
    stride,
    x,
    y,
    series,
    legendItems,
    showLegend: opts.showLegend ?? series.length > 1,
    summary,
    getTooltip,
  };
}

export function buildColumnChartModel(
  opts: ColumnChartProps & PlotOpts & { maxBar: number; textColor: string },
) {
  const mode = opts.mode ?? 'grouped';
  const format = opts.format ?? plainFormat;
  const count = opts.labels.length;
  const { plotW, plotH, stride } = plotMetrics(
    opts.width,
    opts.height,
    opts.pad,
    count,
    opts.axisLabelSpacing ?? 56,
  );
  const series = colorSeries(opts.series, opts.dark);
  const lineColor = opts.line?.color ?? opts.textColor;

  const stackTotals = opts.labels.map((_, i) => {
    let up = 0;
    let down = 0;
    for (const s of series) {
      const v = s.values[i] ?? 0;
      if (v >= 0) up += v;
      else down += v;
    }
    return { up, down };
  });

  const { domain, ticks } = valueDomain(
    mode === 'stacked'
      ? stackTotals.flatMap((t) => [t.up, t.down])
      : [...series.flatMap((s) => s.values), ...(opts.line?.values ?? [])],
  );
  const y = linear(domain, [plotH, 0]);
  const zero = y(0);
  const n = Math.max(1, series.length);
  const band = bands(
    count,
    plotW,
    mode === 'grouped' ? opts.maxBar * n : opts.maxBar,
    mode === 'grouped' ? 0.72 : 0.6,
  );
  const groupBar = mode === 'grouped' ? Math.max(2, (band.bar - 2 * (n - 1)) / n) : band.bar;

  const columns = opts.labels.map((_, i) => {
    let up = 0;
    let down = 0;
    const bars = series.map((s, si) => {
      const v = s.values[i] ?? 0;
      if (mode !== 'stacked') {
        const left = mode === 'grouped' ? band.start(i) + si * (groupBar + 2) : band.start(i);
        return { id: s.id, d: barPath(left, groupBar, zero, y(v)), fill: s.color };
      }
      const from = v >= 0 ? up : down;
      const to = from + v;
      if (v >= 0) up = to;
      else down = to;
      const outer = v >= 0 ? to === stackTotals[i]!.up : to === stackTotals[i]!.down;
      const gap = from === 0 ? 0 : 1;
      const d = barPath(
        band.start(i),
        band.bar,
        v >= 0 ? y(from) - gap : y(from) + gap,
        y(to),
        outer ? 4 : 0,
      );
      return { id: s.id, d, fill: s.color };
    });
    return { index: i, bars };
  });

  const lineOverlay = opts.line
    ? (() => {
        const points = opts.line.values.map((v, i) => ({ x: band.center(i), y: y(v) }));
        return { color: lineColor, pathD: linePath(points, false), points, showDots: count <= 40 };
      })()
    : null;

  const getTooltip = (i: number) => {
    const title = opts.titles?.[i] ?? opts.labels[i] ?? '';
    const rows: TooltipRow[] = [
      ...series.map((s) => ({
        label: s.label,
        value: format(s.values[i] ?? 0, i),
        color: s.color,
      })),
      ...(opts.line
        ? [{ label: opts.line.label, value: format(opts.line.values[i] ?? 0, i), color: lineColor }]
        : []),
    ];
    return {
      x: opts.pad.left + band.center(i),
      bandStart: band.start(i),
      bandCenter: band.center(i),
      bandBar: band.bar,
      title,
      rows,
      statusText: statusOf(title, rows),
    };
  };

  const legendItems: LegendItem[] = [
    ...series.map((s) => ({ label: s.label, color: s.color })),
    ...(opts.line ? [{ label: opts.line.label, color: lineColor, line: true }] : []),
  ];
  return {
    plotW,
    plotH,
    count,
    domain,
    ticks,
    stride,
    y,
    band,
    series,
    columns,
    lineOverlay,
    legendItems,
    showLegend: opts.showLegend ?? series.length + (opts.line ? 1 : 0) > 1,
    summary: `${opts.caption ?? 'Column chart'}. ${count} periods.`,
    getTooltip,
  };
}

export function buildRankedBarsModel({ items, max, dark }: RankedBarsProps & { dark: boolean }) {
  const top = max ?? Math.max(0, ...items.map((item) => item.value));
  const rows = items.map((item, i) => {
    const share = top > 0 ? Math.max(0, item.value) / top : 0;
    return {
      item,
      share,
      widthPercent: `${share * 100}%`,
      color: item.color ?? seriesColor(i, dark),
    };
  });
  return { top, rows };
}

export function buildDonutChartModel(
  opts: DonutChartProps & {
    size: number;
    dark: boolean;
    activeIndex?: number | null;
    activeGrow?: number;
  },
) {
  const active = opts.activeIndex ?? null;
  const grow = opts.activeGrow ?? 0;
  const colored = opts.items.map((item, i) => ({
    ...item,
    color: item.color ?? seriesColor(i, opts.dark),
  }));
  const segments = donutSegments(colored.map((item) => item.value));
  const total = colored.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  const center = opts.size / 2;
  const outer = center - 2;
  const inner = outer - Math.max(14, opts.size * 0.12);

  const slices = colored.map((item, i) => {
    const seg = segments[i] ?? null;
    const isActive = active === i;
    const sharePercent = Math.round((Math.max(0, item.value) / (total || 1)) * 100);
    return {
      item,
      color: item.color,
      pathD: seg
        ? arcPath(center, center, outer + (isActive ? grow : 0), inner, seg.start, seg.end)
        : null,
      sharePercent,
      shareLabel: `${sharePercent}%`,
      isActive,
      opacity: active !== null && active !== i ? 0.4 : 1,
    };
  });

  const focus = active !== null ? (slices[active] ?? null) : null;
  return {
    total,
    center,
    outer,
    inner,
    emptyRingRadius: (outer + inner) / 2,
    emptyRingStrokeWidth: outer - inner,
    slices,
    focus,
    displayCenterValue: focus ? focus.item.display : opts.centerValue,
    displayCenterLabel: focus ? `${focus.item.label} · ${focus.shareLabel}` : opts.centerLabel,
    accessibilityLabel: `${opts.caption ?? 'Breakdown'}: ${slices.map((s) => `${s.item.label} ${s.shareLabel}`).join(', ')}`,
    statusText: focus ? `${focus.item.label}: ${focus.item.display}, ${focus.shareLabel}` : '',
  };
}

export function buildSparklineModel(
  opts: SparklineProps & { width: number; height: number; primaryColor: string },
) {
  if (!opts.values.length) return null;
  const stroke = opts.color ?? opts.primaryColor;
  const min = Math.min(...opts.values);
  const max = Math.max(...opts.values);
  const y = linear([min, max === min ? min + 1 : max], [opts.height - 4, 4]);
  const x = (i: number) =>
    opts.values.length <= 1
      ? opts.width / 2
      : (i / (opts.values.length - 1)) * (opts.width - 6) + 3;
  const points = opts.values.map((v, i) => ({ x: x(i), y: y(v) }));
  return {
    stroke,
    points,
    last: points[points.length - 1]!,
    lineD: linePath(points),
    areaD: (opts.area ?? true) ? areaPath(points, opts.height) : null,
  };
}

export function buildSparkBarsModel(
  opts: SparkBarsProps & { width: number; height: number; primaryColor: string },
) {
  if (!opts.values.length) return null;
  const fill = opts.color ?? opts.primaryColor;
  const max = Math.max(...opts.values.map(Math.abs), 1);
  const band = bands(opts.values.length, opts.width, 7, 0.62);
  const bars = opts.values.map((v, i) => {
    const h = Math.max(2, (Math.abs(v) / max) * (opts.height - 2));
    return {
      d: barPath(band.start(i), band.bar, opts.height, opts.height - h, 2),
      opacity:
        i === opts.values.length - 1 ? 1 : 0.35 + (0.45 * i) / Math.max(1, opts.values.length - 1),
    };
  });
  return { fill, max, bars };
}

export function buildMeterModel(opts: {
  value: number;
  max: number;
  warnAt?: number;
  colors: Pick<ChartPaletteColors, 'income' | 'warning' | 'expense'>;
}) {
  const ratio = opts.max > 0 ? opts.value / opts.max : 0;
  const clampedRatio = Math.min(1, Math.max(0, ratio));
  const severity: 'normal' | 'warning' | 'over' =
    ratio > 1 ? 'over' : ratio >= (opts.warnAt ?? 0.8) ? 'warning' : 'normal';
  const color =
    severity === 'over'
      ? opts.colors.expense
      : severity === 'warning'
        ? opts.colors.warning
        : opts.colors.income;
  return { ratio, clampedRatio, widthPercent: `${clampedRatio * 100}%`, severity, color };
}

export function buildRingProgressModel(
  opts: RingProgressProps & { size: number; primaryColor: string },
) {
  const stroke = opts.stroke ?? 7;
  const center = opts.size / 2;
  const radius = (opts.size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, opts.value));
  return {
    center,
    radius,
    circumference,
    clamped,
    percent: Math.round(clamped * 100),
    tone: opts.color ?? opts.primaryColor,
    dashArray: `${circumference * clamped} ${circumference}`,
  };
}

export function buildSegmentedBarModel({
  parts,
  tall = false,
  dark,
  caption = 'Split',
}: SegmentedBarProps & { dark: boolean; caption?: string }) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  const summary = parts
    .map((p) => `${p.label} ${Math.round((Math.max(0, p.value) / (total || 1)) * 100)}%`)
    .join(', ');
  const segments = parts.flatMap((part, i) => {
    if (part.value <= 0) return [];
    const fill = part.color ?? seriesColor(i, dark);
    const share = part.value / (total || 1);
    const percent = Math.round(share * 100);
    return [
      {
        label: part.label,
        value: part.value,
        fill,
        foreground: contrastForeground(fill),
        share,
        percent,
        percentLabel: `${percent}%`,
        showLabel: Boolean(tall && share >= 0.12),
        title: `${part.label}: ${percent}%`,
      },
    ];
  });
  return {
    total,
    height: tall ? 28 : 8,
    borderRadius: tall ? 4 : 999,
    summary,
    accessibilityLabel: `${caption}: ${summary}`,
    segments,
  };
}

export function buildHeatmapModel(
  opts: HeatmapProps & {
    cell: number;
    dark: boolean;
    gridColor: string;
    minLabelWidth?: number;
    labelCharWidth?: number;
    headerHeight?: number;
    axisLabelSpacing?: number;
    gap?: number;
  },
) {
  const gap = opts.gap ?? 3;
  const headerHeight = opts.headerHeight ?? 18;
  const max = Math.max(0, ...opts.rows.flatMap((r) => r.values));
  const labelWidth = Math.max(
    opts.minLabelWidth ?? 28,
    ...opts.rows.map((r) => r.label.length * (opts.labelCharWidth ?? 7)),
  );
  const step = opts.cell + gap;
  const width = labelWidth + opts.columns.length * step;
  const height = headerHeight + opts.rows.length * step;
  const stride = labelStride(
    opts.columns.length,
    Math.floor((opts.columns.length * step) / (opts.axisLabelSpacing ?? 44)),
  );
  const cellColor = (v: number) =>
    v > 0 ? sequentialColor(max > 0 ? v / max : 0, opts.dark) : opts.gridColor;
  return {
    max,
    labelWidth,
    gap,
    cell: opts.cell,
    headerHeight,
    width,
    height,
    stride,
    hasCells: opts.rows.length > 0 && opts.columns.length > 0,
    cellColor,
    columnHeaders: opts.columns.map((label, c) => ({
      label,
      index: c,
      visible: c % stride === 0,
      x: labelWidth + c * step + opts.cell / 2,
    })),
    gridRows: opts.rows.map((row, r) => {
      const y = headerHeight + r * step;
      return {
        label: row.label,
        index: r,
        y,
        labelY: y + opts.cell / 2,
        cells: row.values.map((value, c) => ({
          row: r,
          col: c,
          value,
          x: labelWidth + c * step,
          y,
          fill: cellColor(value),
        })),
      };
    }),
  };
}
