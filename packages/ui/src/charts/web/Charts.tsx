'use client';

/**
 * FinApp charts for the web: SVG marks, HTML tooltips, a legend for 2+ series and a
 * visually-hidden data table on every plot (the table view). Colours come from theme tokens and
 * the validated series palette, so charts follow light/dark and accents.
 */
import * as React from 'react';
import { useTheme } from '../../web/ThemeProvider';
import { DEFAULT_HOVER_CLOSE_DELAY_MS, useHoverFocusPopup } from '../../web/useHoverFocusPopup';
import { nearestIndex, neutralColor, sequentialColor, seriesColor } from '../core';
import {
  buildColumnChartModel,
  buildDonutChartModel,
  buildHeatmapModel,
  buildLineChartModel,
  buildMeterModel,
  buildRankedBarsModel,
  buildRingProgressModel,
  buildSegmentedBarModel,
  buildSparkBarsModel,
  buildSparklineModel,
  mapChartColors,
} from '../models';
import {
  plainFormat,
  type ChartFormat,
  type ChartPaletteColors,
  type ChartSeries,
  type ColumnChartProps,
  type DonutChartProps,
  type DonutItem,
  type HeatmapProps,
  type LegendItem,
  type LineChartProps,
  type RankedBarsProps,
  type RankedItem,
  type RingProgressProps,
  type SegmentedBarProps,
  type SparkBarsProps,
  type SparklineProps,
  type TooltipRow,
} from '../types';
import styles from './Charts.module.css';

// ---------- Shared pieces ----------

export type { ChartSeries, DonutItem, RankedItem };

function useWidth<T extends HTMLElement>(fallback = 320) {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(fallback);
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => setWidth(Math.max(120, Math.floor(node.getBoundingClientRect().width)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function useColors(): ChartPaletteColors {
  const { tokens, isDark } = useTheme();
  return mapChartColors(tokens, isDark);
}

export function ChartLegend({ items }: { items: readonly LegendItem[] }) {
  return (
    <ul className={styles.legend}>
      {items.map((item) => (
        <li key={item.label}>
          <span
            className={item.line ? styles.keyLine : styles.keyDot}
            style={{ background: item.color }}
            aria-hidden
          />
          <span>{item.label}</span>
          {item.value ? <strong>{item.value}</strong> : null}
        </li>
      ))}
    </ul>
  );
}

function DataTable({
  caption,
  rowHeader = 'Period',
  labels,
  series,
  format,
}: {
  caption: string;
  rowHeader?: string;
  labels: readonly string[];
  series: readonly { label: string; values: readonly (number | string)[] }[];
  format: ChartFormat;
}) {
  return (
    <div className={styles.srOnly}>
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{rowHeader}</th>
            {series.map((s, seriesIndex) => (
              <th key={`${s.label}-${seriesIndex}`} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((label, index) => (
            <tr key={`${label}-${index}`}>
              <th scope="row">{label}</th>
              {series.map((s, seriesIndex) => {
                const raw = s.values[index] ?? 0;
                return (
                  <td key={`${s.label}-${seriesIndex}`}>
                    {typeof raw === 'string' ? raw : format(raw, index)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tooltip({
  x,
  width,
  title,
  rows,
  onPointerEnter,
  onPointerLeave,
}: {
  x: number;
  width: number;
  title: string;
  rows: readonly TooltipRow[];
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  const left = Math.min(Math.max(x, 80), Math.max(80, width - 80));
  return (
    <div
      className={styles.tooltip}
      style={{ left }}
      aria-hidden="true"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <strong>{title}</strong>
      {rows.map((row) => (
        <span key={row.label} className={styles.tooltipRow}>
          <span className={styles.keyDot} style={{ background: row.color }} aria-hidden />
          <span>{row.label}</span>
          <b>{row.value}</b>
        </span>
      ))}
    </div>
  );
}

const PAD = { top: 12, right: 12, bottom: 26, left: 52 };
const WEB_PLOT = { pad: PAD, axisLabelSpacing: 56 } as const;
const WEB_HEAT = {
  minLabelWidth: 28,
  labelCharWidth: 7,
  headerHeight: 18,
  axisLabelSpacing: 44,
} as const;

const isSameIndex = (a: number, b: number) => a === b;
const isSameCell = (a: { r: number; c: number }, b: { r: number; c: number }) =>
  a.r === b.r && a.c === b.c;

function useChartTooltip<T>(isSameTarget: (a: T, b: T) => boolean) {
  const [target, setTarget] = React.useState<T | null>(null);
  const activeTargetRef = React.useRef<T | null>(null);
  const dismissedTargetRef = React.useRef<T | null>(null);
  const closingFromLeaveRef = React.useRef(false);
  const pointerOverTooltipRef = React.useRef(false);

  React.useEffect(() => {
    activeTargetRef.current = target;
  }, [target]);

  const { openNow, close, setOpen, containerProps } = useHoverFocusPopup({
    open: target !== null,
    closeDelayMs: DEFAULT_HOVER_CLOSE_DELAY_MS,
    onOpenChange: (next) => {
      if (!next) {
        if (!closingFromLeaveRef.current && activeTargetRef.current !== null) {
          dismissedTargetRef.current = activeTargetRef.current;
        }
        closingFromLeaveRef.current = false;
        pointerOverTooltipRef.current = false;
        activeTargetRef.current = null;
        setTarget(null);
      }
    },
  });
  const { onPointerEnter, onPointerLeave } = containerProps;

  const hoverTarget = React.useCallback(
    (next: T) => {
      if (dismissedTargetRef.current !== null) {
        if (isSameTarget(dismissedTargetRef.current, next)) {
          return;
        }
        dismissedTargetRef.current = null;
      }
      closingFromLeaveRef.current = false;
      activeTargetRef.current = next;
      setTarget(next);
      onPointerEnter();
    },
    [isSameTarget, onPointerEnter],
  );

  const leaveTarget = React.useCallback(() => {
    dismissedTargetRef.current = null;
    closingFromLeaveRef.current = true;
    onPointerLeave();
  }, [onPointerLeave]);

  const setFromKeyboard = React.useCallback(
    (updater: (current: T | null) => T) => {
      dismissedTargetRef.current = null;
      closingFromLeaveRef.current = false;
      setTarget((current) => {
        const next = updater(current);
        activeTargetRef.current = next;
        return next;
      });
      openNow();
    },
    [openNow],
  );

  const dismiss = React.useCallback(() => {
    if (activeTargetRef.current === null) return;
    closingFromLeaveRef.current = false;
    dismissedTargetRef.current = activeTargetRef.current;
    pointerOverTooltipRef.current = false;
    close();
  }, [close]);

  const clearOnBlur = React.useCallback(() => {
    if (pointerOverTooltipRef.current) return;
    dismissedTargetRef.current = null;
    closingFromLeaveRef.current = true;
    activeTargetRef.current = null;
    setTarget(null);
    setOpen(false);
  }, [setOpen]);

  const onTooltipPointerEnter = React.useCallback(() => {
    pointerOverTooltipRef.current = true;
    closingFromLeaveRef.current = false;
    onPointerEnter();
  }, [onPointerEnter]);

  const onTooltipPointerLeave = React.useCallback(() => {
    pointerOverTooltipRef.current = false;
    closingFromLeaveRef.current = true;
    onPointerLeave();
  }, [onPointerLeave]);

  return {
    target,
    hoverTarget,
    leaveTarget,
    setFromKeyboard,
    dismiss,
    clearOnBlur,
    tooltipProps: {
      onPointerEnter: onTooltipPointerEnter,
      onPointerLeave: onTooltipPointerLeave,
    },
  };
}

function useHover(count: number, plotWidth: number, onSelect?: (index: number) => void) {
  const tooltip = useChartTooltip<number>(isSameIndex);
  const index = tooltip.target;
  const onMove = (event: React.PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    tooltip.hoverTarget(nearestIndex(event.clientX - rect.left, count, plotWidth));
  };
  const onKey = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (count <= 0) return;
    if (event.key === 'ArrowRight') {
      tooltip.setFromKeyboard((i) => Math.min(count - 1, (i ?? -1) + 1));
    } else if (event.key === 'ArrowLeft') {
      tooltip.setFromKeyboard((i) => Math.max(0, (i ?? count) - 1));
    } else if (event.key === 'Home') {
      tooltip.setFromKeyboard(() => 0);
    } else if (event.key === 'End') {
      tooltip.setFromKeyboard(() => count - 1);
    } else if (event.key === 'Escape') {
      if (index === null) return;
      event.preventDefault();
      event.stopPropagation();
      tooltip.dismiss();
      return;
    } else if ((event.key === 'Enter' || event.key === ' ') && index !== null && onSelect) {
      onSelect(index);
    } else return;
    event.preventDefault();
  };
  return {
    index,
    onMove,
    onLeave: tooltip.leaveTarget,
    onBlur: tooltip.clearOnBlur,
    onKey,
    tooltipProps: tooltip.tooltipProps,
  };
}

function Axes({
  ticks,
  y,
  width,
  labels,
  x,
  stride,
  axisFormat,
  colors,
  height,
}: {
  ticks: readonly number[];
  y: (value: number) => number;
  width: number;
  labels: readonly string[];
  x: (index: number) => number;
  stride: number;
  axisFormat: ChartFormat;
  colors: ChartPaletteColors;
  height: number;
}) {
  return (
    <g aria-hidden>
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={0}
            x2={width}
            y1={y(tick)}
            y2={y(tick)}
            stroke={tick === 0 ? colors.axis : colors.grid}
            strokeWidth={1}
            shapeRendering="crispEdges"
          />
          <text
            x={-8}
            y={y(tick)}
            dy="0.32em"
            textAnchor="end"
            className={styles.axisText}
            fill={colors.muted}
          >
            {axisFormat(tick)}
          </text>
        </g>
      ))}
      {labels.map((label, index) =>
        index % stride === 0 ? (
          <text
            key={`${label}-${index}`}
            x={x(index)}
            y={height + 18}
            textAnchor="middle"
            className={styles.axisText}
            fill={colors.muted}
          >
            {label}
          </text>
        ) : null,
      )}
    </g>
  );
}

// ---------- Line / area ----------

export function LineChart(props: LineChartProps) {
  const {
    labels,
    height = 220,
    format = plainFormat,
    axisFormat = format,
    caption = 'Line chart',
    onSelect,
  } = props;
  const colors = useColors();
  const [ref, width] = useWidth<HTMLDivElement>();
  const model = buildLineChartModel({ ...props, ...WEB_PLOT, width, height, dark: colors.dark });
  const hover = useHover(model.count, model.plotW, onSelect);
  const gradientId = React.useId();
  const tooltip = hover.index !== null ? model.getTooltip(hover.index) : null;

  return (
    <div className={styles.chart} ref={ref}>
      {model.showLegend ? <ChartLegend items={model.legendItems} /> : null}
      <div className={styles.plot}>
        <svg
          width={width}
          height={height}
          role="group"
          aria-roledescription="interactive chart"
          aria-label={caption}
          tabIndex={0}
          onKeyDown={hover.onKey}
          onBlur={hover.onBlur}
          className={styles.svg}
        >
          <defs>
            {model.series.map((s, i) => (
              <linearGradient key={s.id} id={`${gradientId}-${i}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <g transform={`translate(${PAD.left},${PAD.top})`}>
            <Axes
              ticks={model.ticks}
              y={model.y}
              width={model.plotW}
              labels={labels}
              x={model.x}
              stride={model.stride}
              axisFormat={axisFormat}
              colors={colors}
              height={model.plotH}
            />
            {model.series.map((s, i) => (
              <g key={s.id}>
                {s.areaD ? <path d={s.areaD} fill={`url(#${gradientId}-${i})`} /> : null}
                <path
                  d={s.lineD}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {model.count <= 1 ? (
                  <circle
                    cx={s.points[0]?.x}
                    cy={s.points[0]?.y}
                    r={4}
                    fill={s.color}
                    stroke={colors.surface}
                    strokeWidth={2}
                  />
                ) : null}
              </g>
            ))}
            {tooltip ? (
              <g aria-hidden>
                <line
                  x1={tooltip.plotX}
                  x2={tooltip.plotX}
                  y1={0}
                  y2={model.plotH}
                  stroke={colors.axis}
                  strokeWidth={1}
                />
                {tooltip.points.map((point) => (
                  <circle
                    key={point.id}
                    cx={point.cx}
                    cy={point.cy}
                    r={4.5}
                    fill={point.color}
                    stroke={colors.surface}
                    strokeWidth={2}
                  />
                ))}
              </g>
            ) : null}
            <rect
              width={model.plotW}
              height={model.plotH}
              fill="transparent"
              onPointerMove={hover.onMove}
              onPointerLeave={hover.onLeave}
              onClick={() => hover.index !== null && onSelect?.(hover.index)}
              style={{ cursor: onSelect ? 'pointer' : 'crosshair' }}
            />
          </g>
        </svg>
        {tooltip ? (
          <Tooltip
            x={tooltip.x}
            width={width}
            title={tooltip.title}
            rows={tooltip.rows}
            {...hover.tooltipProps}
          />
        ) : null}
        <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
          {tooltip ? tooltip.statusText : ''}
        </span>
      </div>
      <DataTable caption={caption} labels={labels} series={model.series} format={format} />
    </div>
  );
}

// ---------- Columns (grouped / stacked / diverging, optional line) ----------

export function ColumnChart(props: ColumnChartProps) {
  const {
    labels,
    line,
    height = 240,
    format = plainFormat,
    axisFormat = format,
    highlightIndex,
    caption = 'Column chart',
    onSelect,
  } = props;
  const colors = useColors();
  const [ref, width] = useWidth<HTMLDivElement>();
  const model = buildColumnChartModel({
    ...props,
    ...WEB_PLOT,
    width,
    height,
    maxBar: 24,
    dark: colors.dark,
    textColor: colors.text,
  });
  const hover = useHover(model.count, model.plotW, onSelect);
  const tooltip = hover.index !== null ? model.getTooltip(hover.index) : null;

  return (
    <div className={styles.chart} ref={ref}>
      {model.showLegend ? <ChartLegend items={model.legendItems} /> : null}
      <div className={styles.plot}>
        <svg
          width={width}
          height={height}
          role="group"
          aria-roledescription="interactive chart"
          aria-label={caption}
          tabIndex={0}
          onKeyDown={hover.onKey}
          onBlur={hover.onBlur}
          className={styles.svg}
        >
          <g transform={`translate(${PAD.left},${PAD.top})`}>
            <Axes
              ticks={model.ticks}
              y={model.y}
              width={model.plotW}
              labels={labels}
              x={model.band.center}
              stride={model.stride}
              axisFormat={axisFormat}
              colors={colors}
              height={model.plotH}
            />
            {tooltip ? (
              <g aria-hidden>
                <rect
                  x={tooltip.bandStart - 4}
                  y={0}
                  width={tooltip.bandBar + 8}
                  height={model.plotH}
                  rx={6}
                  fill={colors.primary}
                  opacity={0.08}
                />
                <line
                  x1={tooltip.bandCenter}
                  x2={tooltip.bandCenter}
                  y1={0}
                  y2={model.plotH}
                  stroke={colors.primary}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                  opacity={0.7}
                />
              </g>
            ) : null}
            {model.columns.map((column) => {
              const dim =
                (highlightIndex !== undefined && highlightIndex !== column.index) ||
                (hover.index !== null && hover.index !== column.index);
              return (
                <g key={column.index} opacity={dim ? 0.45 : 1}>
                  {column.bars.map((bar) => (
                    <path key={bar.id} d={bar.d} fill={bar.fill} />
                  ))}
                </g>
              );
            })}
            {model.lineOverlay ? (
              <g>
                <path
                  d={model.lineOverlay.pathD}
                  fill="none"
                  stroke={model.lineOverlay.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
                {model.lineOverlay.points.map((point, index) => (
                  <circle
                    key={index}
                    cx={point.x}
                    cy={point.y}
                    r={model.lineOverlay!.showDots ? 3.5 : 0}
                    fill={model.lineOverlay!.color}
                    stroke={colors.surface}
                    strokeWidth={2}
                  />
                ))}
              </g>
            ) : null}
            <rect
              width={model.plotW}
              height={model.plotH}
              fill="transparent"
              onPointerMove={hover.onMove}
              onPointerLeave={hover.onLeave}
              onClick={() => hover.index !== null && onSelect?.(hover.index)}
              style={{ cursor: onSelect ? 'pointer' : 'default' }}
            />
          </g>
        </svg>
        {tooltip ? (
          <Tooltip
            x={tooltip.x}
            width={width}
            title={tooltip.title}
            rows={tooltip.rows}
            {...hover.tooltipProps}
          />
        ) : null}
        <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
          {tooltip ? tooltip.statusText : ''}
        </span>
      </div>
      <DataTable
        caption={caption}
        labels={labels}
        series={[...model.series, ...(line ? [line] : [])]}
        format={format}
      />
    </div>
  );
}

// ---------- Ranked horizontal bars ----------

export function RankedBars({
  items,
  max,
  onSelect,
  caption = 'Ranked list',
}: RankedBarsProps & { caption?: string }) {
  const colors = useColors();
  const model = buildRankedBarsModel({ items, max, dark: colors.dark });
  return (
    <ul className={styles.ranked} aria-label={caption}>
      {model.rows.map(({ item, widthPercent, color }) => {
        const Row = onSelect ? 'button' : 'div';
        return (
          <li key={item.id}>
            <Row
              type={onSelect ? 'button' : undefined}
              className={styles.rankedRow}
              onClick={onSelect ? () => onSelect(item) : undefined}
            >
              {item.icon ? (
                <span className={styles.rankedIcon} aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              <span className={styles.rankedLabel}>
                <span>{item.label}</span>
                {item.detail ? <small>{item.detail}</small> : null}
              </span>
              <span className={styles.rankedTrack} aria-hidden>
                <span
                  className={styles.rankedFill}
                  style={{ width: widthPercent, background: color }}
                />
              </span>
              <span className={styles.rankedValue}>{item.display}</span>
            </Row>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Donut ----------

export function DonutChart(props: DonutChartProps) {
  const { size = 200, legend = true, onSelect, caption = 'Breakdown' } = props;
  const colors = useColors();
  const [active, setActive] = React.useState<number | null>(null);
  const model = buildDonutChartModel({
    ...props,
    size,
    dark: colors.dark,
    activeIndex: active,
    activeGrow: 3,
  });
  const keyboardFocusable = !legend && Boolean(onSelect) && model.slices.length > 0;
  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (!keyboardFocusable) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      setActive((i) => (i === null ? 0 : (i + 1) % model.slices.length));
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      setActive((i) =>
        i === null ? model.slices.length - 1 : (i - 1 + model.slices.length) % model.slices.length,
      );
    } else if (event.key === 'Home') {
      setActive(0);
    } else if (event.key === 'End') {
      setActive(model.slices.length - 1);
    } else if (event.key === 'Escape') {
      setActive(null);
    } else if ((event.key === 'Enter' || event.key === ' ') && active !== null && onSelect) {
      const selected = model.slices[active]?.item;
      if (selected) onSelect(selected);
    } else {
      return;
    }
    event.preventDefault();
  };
  return (
    <div className={styles.donut}>
      <div className={styles.donutRing} style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          role={keyboardFocusable ? 'group' : 'img'}
          aria-roledescription={keyboardFocusable ? 'interactive chart' : undefined}
          aria-label={caption}
          tabIndex={keyboardFocusable ? 0 : undefined}
          onKeyDown={keyboardFocusable ? onKeyDown : undefined}
          onBlur={keyboardFocusable ? () => setActive(null) : undefined}
          className={keyboardFocusable ? styles.svg : undefined}
        >
          {model.total <= 0 ? (
            <circle
              cx={model.center}
              cy={model.center}
              r={model.emptyRingRadius}
              fill="none"
              stroke={colors.grid}
              strokeWidth={model.emptyRingStrokeWidth}
            />
          ) : null}
          {model.slices.map((slice, index) => {
            if (!slice.pathD) return null;
            return (
              <path
                key={slice.item.id}
                d={slice.pathD}
                fill={slice.color}
                opacity={slice.opacity}
                onPointerEnter={() => setActive(index)}
                onPointerLeave={() => setActive(null)}
                onClick={onSelect ? () => onSelect(slice.item) : undefined}
                style={{ cursor: onSelect ? 'pointer' : 'default', transition: 'opacity 120ms' }}
              />
            );
          })}
        </svg>
        <div className={styles.donutCenter} aria-hidden>
          <strong>{model.displayCenterValue}</strong>
          <span>{model.displayCenterLabel}</span>
        </div>
        <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
          {model.statusText}
        </span>
      </div>
      {legend ? (
        <ul className={styles.donutLegend}>
          {model.slices.map((slice, index) => {
            const Row = onSelect ? 'button' : 'div';
            return (
              <li key={slice.item.id}>
                <Row
                  type={onSelect ? 'button' : undefined}
                  className={styles.donutLegendRow}
                  data-active={slice.isActive || undefined}
                  onPointerEnter={() => setActive(index)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={onSelect ? () => setActive(index) : undefined}
                  onBlur={onSelect ? () => setActive(null) : undefined}
                  onClick={onSelect ? () => onSelect(slice.item) : undefined}
                >
                  <span className={styles.keyDot} style={{ background: slice.color }} aria-hidden />
                  {slice.item.icon ? (
                    <span className={styles.donutIcon}>{slice.item.icon}</span>
                  ) : null}
                  <span className={styles.donutName}>{slice.item.label}</span>
                  <span className={styles.donutShare}>{slice.shareLabel}</span>
                  <span className={styles.donutValue}>{slice.item.display}</span>
                </Row>
              </li>
            );
          })}
        </ul>
      ) : (
        <DataTable
          caption={caption}
          rowHeader="Category"
          labels={model.slices.map((slice) => slice.item.label)}
          series={[
            { label: 'Value', values: model.slices.map((slice) => slice.item.display) },
            { label: 'Share', values: model.slices.map((slice) => slice.shareLabel) },
          ]}
          format={plainFormat}
        />
      )}
    </div>
  );
}

// ---------- Sparklines ----------

export function Sparkline(props: SparklineProps & { label?: string }) {
  const { width = 120, height = 36, label } = props;
  const colors = useColors();
  const id = React.useId();
  const model = buildSparklineModel({ ...props, width, height, primaryColor: colors.primary });
  if (!model) return null;
  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label={label ?? 'Trend'}
      className={styles.inline}
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={model.stroke} stopOpacity={0.25} />
          <stop offset="100%" stopColor={model.stroke} stopOpacity={0} />
        </linearGradient>
      </defs>
      {model.areaD ? <path d={model.areaD} fill={`url(#${id})`} /> : null}
      <path
        d={model.lineD}
        fill="none"
        stroke={model.stroke}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <circle
        cx={model.last.x}
        cy={model.last.y}
        r={3}
        fill={model.stroke}
        stroke={colors.surface}
        strokeWidth={1.5}
      />
    </svg>
  );
}

export function SparkBars(props: SparkBarsProps & { label?: string }) {
  const { width = 84, height = 40, label } = props;
  const colors = useColors();
  const model = buildSparkBarsModel({ ...props, width, height, primaryColor: colors.primary });
  if (!model) return null;
  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label={label ?? 'Trend'}
      className={styles.inline}
    >
      {model.bars.map((bar, index) => (
        <path key={index} d={bar.d} fill={model.fill} opacity={bar.opacity} />
      ))}
    </svg>
  );
}

// ---------- Meters ----------

export type MeterProps = {
  value: number;
  max: number;
  detail?: string;
  thin?: boolean;
  /** Share of `max` (0–1) where the fill turns to the warning colour. Default 0.8. */
  warnAt?: number;
} & (
  | {
      /** Render the visual track with `aria-hidden="true"` (use inside buttons/links). */
      decorative: true;
      label?: string;
    }
  | {
      decorative?: false;
      /** Descriptive accessible name for the standalone `role="meter"`. */
      label: string;
    }
);

/** Limit usage: fill colour carries severity (under `warnAt` · `warnAt`–100% · over). */
export function Meter({
  value,
  max,
  label,
  detail,
  thin,
  warnAt = 0.8,
  decorative = false,
}: MeterProps) {
  const colors = useColors();
  const model = buildMeterModel({ value, max, warnAt, colors });
  return (
    <div className={styles.meter}>
      {label || detail ? (
        <div className={styles.meterText}>
          {label ? <span>{label}</span> : <span />}
          {detail ? <small>{detail}</small> : null}
        </div>
      ) : null}
      <div
        className={styles.meterTrack}
        style={{
          height: thin ? 4 : 8,
          background: `color-mix(in srgb, ${model.color} 18%, transparent)`,
        }}
        {...(decorative
          ? { 'aria-hidden': true }
          : {
              role: 'meter',
              'aria-valuemin': 0,
              'aria-valuemax': max,
              'aria-valuenow': value,
              'aria-label': label,
            })}
      >
        <span style={{ width: model.widthPercent, background: model.color }} />
      </div>
    </div>
  );
}

export function RingProgress(props: RingProgressProps & { label?: string }) {
  const { size = 64, stroke = 7, children, label } = props;
  const colors = useColors();
  const model = buildRingProgressModel({ ...props, size, stroke, primaryColor: colors.primary });
  return (
    <div className={styles.ring} style={{ width: size, height: size }}>
      <svg width={size} height={size} role="img" aria-label={label ?? `${model.percent}%`}>
        <circle
          cx={model.center}
          cy={model.center}
          r={model.radius}
          fill="none"
          stroke={`color-mix(in srgb, ${model.tone} 18%, transparent)`}
          strokeWidth={stroke}
        />
        <circle
          cx={model.center}
          cy={model.center}
          r={model.radius}
          fill="none"
          stroke={model.tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={model.dashArray}
          transform={`rotate(-90 ${model.center} ${model.center})`}
        />
      </svg>
      {children ? <div className={styles.ringCenter}>{children}</div> : null}
    </div>
  );
}

/** One whole split into parts (thin: 8px, no text; tall: 28px with shares inside). */
export function SegmentedBar({
  parts,
  tall,
  caption = 'Split',
}: SegmentedBarProps & { caption?: string }) {
  const colors = useColors();
  const model = buildSegmentedBarModel({ parts, tall, dark: colors.dark, caption });
  return (
    <div
      className={styles.segmented}
      style={{ height: model.height }}
      role="img"
      aria-label={model.accessibilityLabel}
    >
      {model.segments.map((segment) => (
        <span
          key={segment.label}
          style={{
            flexGrow: segment.value,
            background: segment.fill,
            color: segment.foreground,
            borderRadius: model.borderRadius,
          }}
          title={segment.title}
        >
          {segment.showLabel ? segment.percentLabel : null}
        </span>
      ))}
    </div>
  );
}

// ---------- Heatmap / matrix ----------

export function Heatmap(props: HeatmapProps & { caption?: string }) {
  const { rows, columns, format = plainFormat, cell = 18, caption = 'Heatmap', onSelect } = props;
  const colors = useColors();
  const tooltip = useChartTooltip<{ r: number; c: number }>(isSameCell);
  const hover = tooltip.target;
  const model = buildHeatmapModel({
    ...props,
    ...WEB_HEAT,
    cell,
    dark: colors.dark,
    gridColor: colors.grid,
  });
  const rowCount = rows.length;
  const colCount = columns.length;
  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (!model.hasCells) return;
    if (event.key === 'ArrowRight') {
      tooltip.setFromKeyboard((h) =>
        h ? { r: h.r, c: Math.min(colCount - 1, h.c + 1) } : { r: 0, c: 0 },
      );
    } else if (event.key === 'ArrowLeft') {
      tooltip.setFromKeyboard((h) =>
        h ? { r: h.r, c: Math.max(0, h.c - 1) } : { r: 0, c: colCount - 1 },
      );
    } else if (event.key === 'ArrowDown') {
      tooltip.setFromKeyboard((h) =>
        h ? { r: Math.min(rowCount - 1, h.r + 1), c: h.c } : { r: 0, c: 0 },
      );
    } else if (event.key === 'ArrowUp') {
      tooltip.setFromKeyboard((h) =>
        h ? { r: Math.max(0, h.r - 1), c: h.c } : { r: rowCount - 1, c: 0 },
      );
    } else if (event.key === 'Home') {
      tooltip.setFromKeyboard((h) => ({ r: h?.r ?? 0, c: 0 }));
    } else if (event.key === 'End') {
      tooltip.setFromKeyboard((h) => ({ r: h?.r ?? 0, c: colCount - 1 }));
    } else if (event.key === 'Escape') {
      if (hover === null) return;
      event.preventDefault();
      event.stopPropagation();
      tooltip.dismiss();
      return;
    } else if ((event.key === 'Enter' || event.key === ' ') && hover !== null && onSelect) {
      onSelect(hover.r, hover.c);
    } else {
      return;
    }
    event.preventDefault();
  };
  const activeValue = hover !== null ? (rows[hover.r]?.values[hover.c] ?? 0) : 0;
  return (
    <div className={styles.heatmapWrap}>
      <div className={styles.heatmap}>
        <svg
          width={model.width}
          height={model.height}
          role={model.hasCells ? 'group' : 'img'}
          aria-roledescription={model.hasCells ? 'interactive chart' : undefined}
          aria-label={caption}
          tabIndex={model.hasCells ? 0 : undefined}
          onKeyDown={model.hasCells ? onKeyDown : undefined}
          onBlur={tooltip.clearOnBlur}
          className={styles.svg}
        >
          {model.columnHeaders.map((header) =>
            header.visible ? (
              <text
                key={header.label + header.index}
                x={header.x}
                y={11}
                textAnchor="middle"
                className={styles.axisText}
                fill={colors.muted}
              >
                {header.label}
              </text>
            ) : null,
          )}
          {model.gridRows.map((row) => (
            <g key={row.label + row.index}>
              <text
                x={model.labelWidth - 6}
                y={row.labelY}
                dy="0.32em"
                textAnchor="end"
                className={styles.axisText}
                fill={colors.muted}
              >
                {row.label}
              </text>
              {row.cells.map((item) => {
                const isActive = hover?.r === item.row && hover.c === item.col;
                return (
                  <rect
                    key={item.col}
                    x={item.x}
                    y={item.y}
                    width={cell}
                    height={cell}
                    rx={4}
                    fill={item.fill}
                    stroke={isActive ? colors.primary : 'none'}
                    strokeWidth={isActive ? 2 : 0}
                    style={{ cursor: onSelect ? 'pointer' : 'default' }}
                    onPointerEnter={() => tooltip.hoverTarget({ r: item.row, c: item.col })}
                    onPointerLeave={tooltip.leaveTarget}
                    onClick={onSelect ? () => onSelect(item.row, item.col) : undefined}
                  >
                    <title>{`${row.label}, ${columns[item.col]}: ${format(item.value)}`}</title>
                  </rect>
                );
              })}
            </g>
          ))}
        </svg>
        <div className={styles.heatScale} aria-hidden>
          <span>Less</span>
          {[0.1, 0.35, 0.6, 0.85, 1].map((t) => (
            <i key={t} style={{ background: sequentialColor(t, colors.dark) }} />
          ))}
          <span>More</span>
        </div>
      </div>
      {hover !== null ? (
        <div
          className={styles.heatTooltip}
          style={{
            left: Math.min(
              Math.max(model.labelWidth + hover.c * (cell + model.gap) + cell / 2, 72),
              Math.max(72, model.width - 72),
            ),
          }}
          aria-hidden="true"
          {...tooltip.tooltipProps}
        >
          <span
            className={styles.keyDot}
            style={{ background: model.cellColor(activeValue) }}
            aria-hidden
          />
          <strong>{`${rows[hover.r]?.label ?? ''} · ${columns[hover.c] ?? ''}`}</strong>
          <b>{format(activeValue)}</b>
        </div>
      ) : null}
      <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
        {hover !== null
          ? `${rows[hover.r]?.label ?? ''}, ${columns[hover.c] ?? ''}: ${format(activeValue)}`
          : ''}
      </span>
      <DataTable
        caption={caption}
        rowHeader="Row"
        labels={rows.map((row) => row.label)}
        series={columns.map((column, c) => ({
          label: column,
          values: rows.map((row) => row.values[c] ?? 0),
        }))}
        format={format}
      />
    </div>
  );
}

export { neutralColor, seriesColor };
