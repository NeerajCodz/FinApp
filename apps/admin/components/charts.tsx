'use client';

import { useCallback, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  DefaultTooltipContent,
  type DefaultTooltipContentProps,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DEFAULT_HOVER_CLOSE_DELAY_MS, useHoverFocusPopup, useTheme } from '@finapp/ui/web';
import { formatDay, formatNumber, formatPercent } from '../lib/format';

export const SERIES_COLORS = [
  'blue',
  'volt',
  'violet',
  'orange',
  'cyan',
  'pink',
  'yellow',
] as const;

export function useChartTheme() {
  const { tokens } = useTheme();
  return {
    grid: tokens.borderSubtle,
    axis: tokens.foregroundMuted,
    tooltip: {
      contentStyle: {
        background: tokens.popover,
        border: `1px solid ${tokens.border}`,
        borderRadius: 12,
        color: tokens.foreground,
      },
      labelStyle: { color: tokens.foregroundMuted },
    },
    color: (index: number) => tokens.chart[SERIES_COLORS[index % SERIES_COLORS.length]!],
  };
}

export function useAccessibleRechartsTooltip() {
  const [pinned, setPinned] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const activeKeyRef = useRef<string | null>(null);
  const dismissedKeyRef = useRef<string | null>(null);
  const closingFromLeaveRef = useRef(false);

  const { containerProps } = useHoverFocusPopup({
    open: pinned && !dismissed,
    closeDelayMs: DEFAULT_HOVER_CLOSE_DELAY_MS,
    onOpenChange: (next) => {
      if (next) {
        setPinned(true);
        return;
      }
      if (!closingFromLeaveRef.current && activeKeyRef.current !== null) {
        dismissedKeyRef.current = activeKeyRef.current;
        setDismissed(true);
      }
      closingFromLeaveRef.current = false;
      setPinned(false);
    },
  });
  const { onPointerEnter, onPointerLeave } = containerProps;

  const handleChartMove = useCallback(
    (key: string | null) => {
      if (key === null) {
        closingFromLeaveRef.current = true;
        onPointerLeave();
        return;
      }
      activeKeyRef.current = key;
      if (dismissedKeyRef.current !== null) {
        if (dismissedKeyRef.current === key) return;
        dismissedKeyRef.current = null;
        setDismissed(false);
      }
      closingFromLeaveRef.current = false;
      setPinned(true);
      onPointerEnter();
    },
    [onPointerEnter, onPointerLeave],
  );

  const handleChartLeave = useCallback(() => {
    dismissedKeyRef.current = null;
    setDismissed(false);
    closingFromLeaveRef.current = true;
    onPointerLeave();
  }, [onPointerLeave]);

  const handleTooltipPointerEnter = useCallback(() => {
    if (dismissedKeyRef.current !== null) return;
    closingFromLeaveRef.current = false;
    setPinned(true);
    onPointerEnter();
  }, [onPointerEnter]);

  const handleTooltipPointerLeave = useCallback(() => {
    closingFromLeaveRef.current = true;
    onPointerLeave();
  }, [onPointerLeave]);

  const active = dismissed ? false : pinned ? true : undefined;

  const renderContent = useCallback(
    (props: DefaultTooltipContentProps<number | string, string> & { active?: boolean }) => {
      if (!props.active || !props.payload?.length) return null;
      return (
        <div onPointerEnter={handleTooltipPointerEnter} onPointerLeave={handleTooltipPointerLeave}>
          <DefaultTooltipContent {...props} />
        </div>
      );
    },
    [handleTooltipPointerEnter, handleTooltipPointerLeave],
  );

  return {
    handleChartMove,
    handleChartLeave,
    tooltipProps: {
      active,
      wrapperStyle: { pointerEvents: 'auto' as const },
      content: renderContent,
    },
  };
}

export const SERIES_DASHES = [undefined, '6 3', '2 3', '8 3 2 3', '12 4', '4 2 2 2 2 2'] as const;

export const SERIES_MARKERS = ['circle', 'square', 'triangle', 'diamond', 'cross', 'plus'] as const;
export type MarkerKind = (typeof SERIES_MARKERS)[number];

export const SERIES_PATTERNS = [
  'solid',
  'diagonal',
  'crosshatch',
  'horizontal',
  'dots',
  'vertical',
] as const;
export type PatternKind = (typeof SERIES_PATTERNS)[number];

function sanitizeSvgId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '');
}

function seriesDash(index: number): string | undefined {
  return SERIES_DASHES[index % SERIES_DASHES.length];
}

function seriesMarker(index: number): MarkerKind {
  return SERIES_MARKERS[index % SERIES_MARKERS.length]!;
}

function seriesPattern(index: number): PatternKind {
  return SERIES_PATTERNS[index % SERIES_PATTERNS.length]!;
}

function PatternDef({ id, kind, color }: { id: string; kind: PatternKind; color: string }) {
  if (kind === 'solid') return null;
  if (kind === 'diagonal') {
    return (
      <pattern id={id} width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill={color} fillOpacity={0.26} />
        <path
          d="M-2,2 l4,-4 M0,8 l8,-8 M6,10 l4,-4"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="square"
        />
      </pattern>
    );
  }
  if (kind === 'crosshatch') {
    return (
      <pattern id={id} width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill={color} fillOpacity={0.2} />
        <path d="M0,0 l8,8 M8,0 l-8,8" stroke={color} strokeWidth={1.6} strokeLinecap="square" />
      </pattern>
    );
  }
  if (kind === 'horizontal') {
    return (
      <pattern id={id} width="8" height="6" patternUnits="userSpaceOnUse">
        <rect width="8" height="6" fill={color} fillOpacity={0.24} />
        <line x1="0" y1="3" x2="8" y2="3" stroke={color} strokeWidth={2} />
      </pattern>
    );
  }
  if (kind === 'dots') {
    return (
      <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse">
        <rect width="7" height="7" fill={color} fillOpacity={0.22} />
        <circle cx="3.5" cy="3.5" r="1.6" fill={color} />
      </pattern>
    );
  }
  return (
    <pattern id={id} width="6" height="8" patternUnits="userSpaceOnUse">
      <rect width="6" height="8" fill={color} fillOpacity={0.24} />
      <line x1="3" y1="0" x2="3" y2="8" stroke={color} strokeWidth={2} />
    </pattern>
  );
}

function MarkerShape({
  kind,
  cx,
  cy,
  size,
  color,
}: {
  kind: MarkerKind;
  cx: number;
  cy: number;
  size: number;
  color: string;
}) {
  if (kind === 'circle') {
    return (
      <circle cx={cx} cy={cy} r={size} fill={color} stroke="var(--finapp-card)" strokeWidth={1} />
    );
  }
  if (kind === 'square') {
    return (
      <rect
        x={cx - size}
        y={cy - size}
        width={size * 2}
        height={size * 2}
        fill={color}
        stroke="var(--finapp-card)"
        strokeWidth={1}
      />
    );
  }
  if (kind === 'triangle') {
    const h = size * 1.25;
    const points = `${cx},${cy - h} ${cx + h},${cy + h * 0.85} ${cx - h},${cy + h * 0.85}`;
    return <polygon points={points} fill={color} stroke="var(--finapp-card)" strokeWidth={1} />;
  }
  if (kind === 'diamond') {
    const d = size * 1.25;
    const points = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
    return <polygon points={points} fill={color} stroke="var(--finapp-card)" strokeWidth={1} />;
  }
  if (kind === 'cross') {
    return (
      <path
        d={`M${cx - size},${cy - size} L${cx + size},${cy + size} M${cx + size},${cy - size} L${cx - size},${cy + size}`}
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
    );
  }
  return (
    <path
      d={`M${cx},${cy - size} L${cx},${cy + size} M${cx - size},${cy} L${cx + size},${cy}`}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
    />
  );
}

function SeriesLineSwatch({
  color,
  dash,
  marker,
}: {
  color: string;
  dash: string | undefined;
  marker: MarkerKind;
}) {
  return (
    <svg width={28} height={14} viewBox="0 0 28 14" aria-hidden="true" focusable="false">
      <line x1={1} y1={7} x2={27} y2={7} stroke={color} strokeWidth={2} strokeDasharray={dash} />
      <MarkerShape kind={marker} cx={14} cy={7} size={3.2} color={color} />
    </svg>
  );
}

function SeriesPatternSwatch({
  id,
  color,
  pattern,
}: {
  id: string;
  color: string;
  pattern: PatternKind;
}) {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {pattern !== 'solid' ? (
        <defs>
          <PatternDef id={id} kind={pattern} color={color} />
        </defs>
      ) : null}
      <rect
        x={1}
        y={1}
        width={14}
        height={14}
        rx={3}
        fill={pattern === 'solid' ? color : `url(#${id})`}
        stroke={color}
        strokeWidth={1.25}
      />
    </svg>
  );
}

function createSeriesDotRenderer(marker: MarkerKind, color: string, totalPoints: number) {
  const step = totalPoints > 24 ? Math.max(1, Math.ceil(totalPoints / 12)) : 1;
  return function renderDot(props: {
    cx?: number;
    cy?: number;
    index?: number;
    key?: string | number;
  }): ReactElement<SVGElement> {
    const idx = props.index ?? 0;
    const key = props.key ?? `dot-${idx}`;
    const show = idx === 0 || idx === totalPoints - 1 || idx % step === 0;
    if (
      !show ||
      typeof props.cx !== 'number' ||
      typeof props.cy !== 'number' ||
      Number.isNaN(props.cx) ||
      Number.isNaN(props.cy)
    ) {
      return <g key={key} />;
    }
    return (
      <g key={key}>
        <MarkerShape kind={marker} cx={props.cx} cy={props.cy} size={3.2} color={color} />
      </g>
    );
  };
}

function createSeriesActiveDotRenderer(marker: MarkerKind, color: string) {
  return function renderActiveDot(rawProps: unknown): ReactElement<SVGElement> {
    const props = (rawProps ?? {}) as {
      cx?: number;
      cy?: number;
      index?: number;
      key?: string | number;
    };
    const key = props.key ?? `active-dot-${props.index ?? 0}`;
    if (
      typeof props.cx !== 'number' ||
      typeof props.cy !== 'number' ||
      Number.isNaN(props.cx) ||
      Number.isNaN(props.cy)
    ) {
      return <g key={key} />;
    }
    return (
      <g key={key}>
        <MarkerShape kind={marker} cx={props.cx} cy={props.cy} size={4.5} color={color} />
      </g>
    );
  };
}

export type ChartTableRow = {
  id: string;
  label: string;
  cells: string[];
};

export function AccessibleChart({
  caption,
  rowHeader,
  columns,
  rows,
  legend,
  children,
}: {
  caption: string;
  rowHeader: string;
  columns: string[];
  rows: ChartTableRow[];
  legend?: ReactNode;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  const tableId = `chart-table-${sanitizeSvgId(useId())}`;
  return (
    <figure className="admin-chart-figure">
      <div className="admin-chart" role="img" aria-label={caption}>
        <div className="admin-chart__visual" aria-hidden="true">
          {children}
        </div>
      </div>
      {legend}
      <div className="admin-chart-controls">
        <button
          type="button"
          className="admin-chart-toggle"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((prev) => !prev)}
        >
          {showTable ? 'Hide data table' : 'Show data table'}
        </button>
      </div>
      <div
        id={tableId}
        className={showTable ? 'admin-table-wrap admin-chart-table-wrap' : 'admin-sr-only'}
      >
        <table className="admin-table">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{rowHeader}</th>
              {columns.map((column, index) => (
                <th key={`${column}-${index}`} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                {row.cells.map((cell, index) => (
                  <td key={`${row.id}-${index}`}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

type Series = { key: string; label: string };
type Point = Record<string, number>;

export function TimeChart({
  caption,
  data,
  series,
  kind = 'area',
  format = (value: number) => formatNumber(value, true),
}: {
  caption: string;
  data: Point[];
  series: Series[];
  kind?: 'area' | 'line' | 'bar';
  format?: (value: number) => string;
}) {
  const theme = useChartTheme();
  const tooltip = useAccessibleRechartsTooltip();
  const chartId = sanitizeSvgId(useId());
  const isMultiSeries = series.length > 1;
  const common = {
    data,
    margin: { top: 8, right: 8, bottom: 0, left: 0 },
    onMouseMove: (state: {
      isTooltipActive?: boolean;
      activeTooltipIndex?: number;
      activeLabel?: string | number;
    }) => {
      const key =
        state?.isTooltipActive &&
        (state.activeTooltipIndex !== undefined || state.activeLabel !== undefined)
          ? String(state.activeTooltipIndex ?? state.activeLabel)
          : null;
      tooltip.handleChartMove(key);
    },
    onMouseLeave: tooltip.handleChartLeave,
  };
  const axes = (
    <>
      <CartesianGrid stroke={theme.grid} vertical={false} />
      <XAxis
        dataKey="day"
        tickFormatter={(value: number) => formatDay(value)}
        stroke={theme.axis}
        tick={{ fontSize: 12 }}
        minTickGap={24}
      />
      <YAxis
        stroke={theme.axis}
        tick={{ fontSize: 12 }}
        tickFormatter={(value: number) => format(value)}
        width={56}
        allowDecimals={false}
      />
      <Tooltip
        {...theme.tooltip}
        {...tooltip.tooltipProps}
        labelFormatter={(value) => formatDay(Number(value))}
        formatter={(value, name) => [format(Number(value)), String(name)]}
      />
    </>
  );

  const tableRows: ChartTableRow[] = data.map((point, index) => ({
    id: `${point.day ?? index}-${index}`,
    label: typeof point.day === 'number' ? formatDay(point.day) : String(index + 1),
    cells: series.map((item) => format(point[item.key] ?? 0)),
  }));

  const legend = isMultiSeries ? (
    <ul className="admin-chart-legend" aria-label="Chart series">
      {series.map((item, index) => {
        const color = theme.color(index);
        const pattern = seriesPattern(index);
        return (
          <li key={item.key}>
            {kind === 'bar' ? (
              <SeriesPatternSwatch
                id={`legend-bar-${chartId}-${index}`}
                color={color}
                pattern={pattern}
              />
            ) : (
              <SeriesLineSwatch
                color={color}
                dash={seriesDash(index)}
                marker={seriesMarker(index)}
              />
            )}
            <span>{item.label}</span>
          </li>
        );
      })}
    </ul>
  ) : null;

  return (
    <AccessibleChart
      caption={caption}
      rowHeader="Date"
      columns={series.map((item) => item.label)}
      rows={tableRows}
      legend={legend}
    >
      <ResponsiveContainer width="100%" height="100%">
        {kind === 'bar' ? (
          <BarChart {...common}>
            {isMultiSeries ? (
              <defs>
                {series.map((item, index) => (
                  <PatternDef
                    key={item.key}
                    id={`bar-pattern-${chartId}-${index}`}
                    kind={seriesPattern(index)}
                    color={theme.color(index)}
                  />
                ))}
              </defs>
            ) : null}
            {axes}
            {series.map((item, index) => {
              const color = theme.color(index);
              const pattern = isMultiSeries ? seriesPattern(index) : 'solid';
              const fill = pattern === 'solid' ? color : `url(#bar-pattern-${chartId}-${index})`;
              return (
                <Bar
                  key={item.key}
                  dataKey={item.key}
                  name={item.label}
                  fill={fill}
                  stroke={pattern === 'solid' ? undefined : color}
                  strokeWidth={pattern === 'solid' ? undefined : 1}
                  radius={[4, 4, 0, 0]}
                  stackId={isMultiSeries ? 'stack' : undefined}
                />
              );
            })}
          </BarChart>
        ) : kind === 'line' ? (
          <LineChart {...common}>
            {axes}
            {series.map((item, index) => {
              const color = theme.color(index);
              const marker = seriesMarker(index);
              return (
                <Line
                  key={item.key}
                  dataKey={item.key}
                  name={item.label}
                  stroke={color}
                  strokeWidth={2}
                  strokeDasharray={isMultiSeries ? seriesDash(index) : undefined}
                  dot={isMultiSeries ? createSeriesDotRenderer(marker, color, data.length) : false}
                  activeDot={
                    isMultiSeries ? createSeriesActiveDotRenderer(marker, color) : undefined
                  }
                />
              );
            })}
          </LineChart>
        ) : (
          <AreaChart {...common}>
            {axes}
            {series.map((item, index) => {
              const color = theme.color(index);
              const marker = seriesMarker(index);
              return (
                <Area
                  key={item.key}
                  dataKey={item.key}
                  name={item.label}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.18}
                  strokeWidth={2}
                  strokeDasharray={isMultiSeries ? seriesDash(index) : undefined}
                  dot={isMultiSeries ? createSeriesDotRenderer(marker, color, data.length) : false}
                  activeDot={
                    isMultiSeries ? createSeriesActiveDotRenderer(marker, color) : undefined
                  }
                />
              );
            })}
          </AreaChart>
        )}
      </ResponsiveContainer>
    </AccessibleChart>
  );
}

export function SplitChart({
  caption,
  data,
  format = (value: number) => formatNumber(value),
}: {
  caption: string;
  data: { label: string; value: number }[];
  format?: (value: number) => string;
}) {
  const theme = useChartTheme();
  const tooltip = useAccessibleRechartsTooltip();
  const chartId = sanitizeSvgId(useId());
  if (!data.length) return <div className="admin-empty">No data yet.</div>;
  const total = data.reduce((sum, entry) => sum + Math.max(0, entry.value), 0);
  const rows: ChartTableRow[] = data.map((entry, index) => {
    const share = total > 0 ? Math.max(0, entry.value) / total : 0;
    return {
      id: `${entry.label}-${index}`,
      label: entry.label,
      cells: [format(entry.value), formatPercent(share)],
    };
  });
  const legend = (
    <ul className="admin-chart-legend admin-chart-legend--split" aria-label="Chart breakdown">
      {data.map((entry, index) => {
        const color = theme.color(index);
        const pattern = seriesPattern(index);
        const share = total > 0 ? Math.max(0, entry.value) / total : 0;
        return (
          <li key={`${entry.label}-${index}`}>
            <span className="admin-chart-legend__label">
              <SeriesPatternSwatch
                id={`legend-pie-${chartId}-${index}`}
                color={color}
                pattern={pattern}
              />
              <span>{entry.label}</span>
            </span>
            <span className="admin-chart-legend__meta">
              {format(entry.value)} ({formatPercent(share)})
            </span>
          </li>
        );
      })}
    </ul>
  );
  return (
    <AccessibleChart
      caption={caption}
      rowHeader="Category"
      columns={['Value', 'Share']}
      rows={rows}
      legend={legend}
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart onMouseLeave={tooltip.handleChartLeave}>
          <defs>
            {data.map((entry, index) => (
              <PatternDef
                key={`${entry.label}-${index}`}
                id={`pie-pattern-${chartId}-${index}`}
                kind={seriesPattern(index)}
                color={theme.color(index)}
              />
            ))}
          </defs>
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            innerRadius="55%"
            outerRadius="85%"
            onMouseEnter={(_entry, index) => tooltip.handleChartMove(String(index))}
            onMouseLeave={tooltip.handleChartLeave}
          >
            {data.map((entry, index) => {
              const color = theme.color(index);
              const pattern = seriesPattern(index);
              const fill = pattern === 'solid' ? color : `url(#pie-pattern-${chartId}-${index})`;
              return (
                <Cell key={entry.label} fill={fill} stroke="var(--finapp-card)" strokeWidth={2} />
              );
            })}
          </Pie>
          <Tooltip
            {...theme.tooltip}
            {...tooltip.tooltipProps}
            formatter={(value, name) => {
              const numeric = Number(value);
              const share = total > 0 ? Math.max(0, numeric) / total : 0;
              return [`${format(numeric)} (${formatPercent(share)})`, String(name)];
            }}
          />
        </PieChart>
      </ResponsiveContainer>
    </AccessibleChart>
  );
}

/** Compact 7-day trend bar sparkline with an accessible text alternative. */
export function Sparkline({ values, label }: { values: readonly number[]; label?: string }) {
  const max = Math.max(1, ...values);
  const accessibleLabel =
    label ??
    (values.length ? `Last ${values.length} days: ${values.join(', ')}` : 'No recent activity');
  return (
    <span role="img" aria-label={accessibleLabel} className="admin-sparkline">
      {values.map((value, index) => (
        <span
          key={index}
          aria-hidden="true"
          style={{
            width: 5,
            height: Math.max(2, (value / max) * 22),
            borderRadius: 2,
            background: value ? 'var(--finapp-destructive)' : 'var(--finapp-border-subtle)',
          }}
        />
      ))}
    </span>
  );
}

/** Horizontal bars for ranked lists (features, groups). */
export function RankBars({
  rows,
  format = (value: number) => formatNumber(value),
}: {
  rows: { label: string; value: number; hint?: string }[];
  format?: (value: number) => string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  if (!rows.length) return <div className="admin-empty">No data yet.</div>;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {rows.map((row) => (
        <div key={row.label} style={{ display: 'grid', gap: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 14 }}>
            <span>{row.label}</span>
            <span className="admin-muted">
              {format(row.value)}
              {row.hint ? ` · ${row.hint}` : ''}
            </span>
          </div>
          <div className="admin-bar">
            <span style={{ width: `${(row.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
