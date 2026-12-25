/**
 * FinApp charts for native: react-native-svg marks, a touch tooltip (tap or drag across the
 * plot), a legend for 2+ series and accessible summaries. Same specs and palette as the web set.
 */
import React from 'react';
import { Text, View, type LayoutChangeEvent } from 'react-native';
import { Pressable } from '../../native/Pressable';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { useTheme } from '../../native/ThemeProvider';
import { nearestIndex } from '../core';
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

export type { ChartSeries, DonutItem, RankedItem };

function useColors() {
  const { tokens, isDark } = useTheme();
  return mapChartColors(tokens, isDark);
}

function useWidth(fallback = 320) {
  const [width, setWidth] = React.useState(fallback);
  const onLayout = (event: LayoutChangeEvent) =>
    setWidth(Math.max(120, Math.floor(event.nativeEvent.layout.width)));
  return [width, onLayout] as const;
}

export function ChartLegend({ items }: { items: readonly LegendItem[] }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 }}>
      {items.map((item) => (
        <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View
            style={
              item.line
                ? { width: 14, height: 2, borderRadius: 2, backgroundColor: item.color }
                : { width: 8, height: 8, borderRadius: 4, backgroundColor: item.color }
            }
          />
          <Text style={{ color: colors.muted, fontSize: 12 }}>{item.label}</Text>
          {item.value ? (
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>
              {item.value}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function TooltipCard({
  x,
  width,
  title,
  rows,
}: {
  x: number;
  width: number;
  title: string;
  rows: readonly TooltipRow[];
}) {
  const colors = useColors();
  const cardW = 156;
  const left = Math.min(Math.max(0, x - cardW / 2), Math.max(0, width - cardW));
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: -6,
        left,
        width: cardW,
        gap: 4,
        padding: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.popover,
        shadowColor: '#000000', // theme-exempt: elevation
        shadowOpacity: 0.25,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
        elevation: 6,
      }}
    >
      <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '600' }}>{title}</Text>
      {rows.map((row) => (
        <View key={row.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: row.color }} />
          <Text style={{ color: colors.text, fontSize: 12, flex: 1 }} numberOfLines={1}>
            {row.label}
          </Text>
          <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>{row.value}</Text>
        </View>
      ))}
    </View>
  );
}

const PAD = { top: 10, right: 8, bottom: 24, left: 46 };
const NATIVE_PLOT = { pad: PAD, axisLabelSpacing: 48 } as const;
const NATIVE_HEAT = {
  minLabelWidth: 26,
  labelCharWidth: 6.5,
  headerHeight: 16,
  axisLabelSpacing: 40,
} as const;

function useTouch(count: number, plotWidth: number) {
  const [index, setIndex] = React.useState<number | null>(null);
  const pick = (x: number) => setIndex(nearestIndex(x - PAD.left, count, plotWidth));
  const responder = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderGrant: (event: { nativeEvent: { locationX: number } }) =>
      pick(event.nativeEvent.locationX),
    onResponderMove: (event: { nativeEvent: { locationX: number } }) =>
      pick(event.nativeEvent.locationX),
    onResponderTerminationRequest: () => true,
  };
  return { index, setIndex, responder };
}

function Axes({
  ticks,
  y,
  width,
  labels,
  x,
  stride,
  axisFormat,
  height,
}: {
  ticks: readonly number[];
  y: (value: number) => number;
  width: number;
  labels: readonly string[];
  x: (index: number) => number;
  stride: number;
  axisFormat: ChartFormat;
  height: number;
}) {
  const colors = useColors();
  return (
    <G>
      {ticks.map((tick) => (
        <G key={tick}>
          <Line
            x1={0}
            x2={width}
            y1={y(tick)}
            y2={y(tick)}
            stroke={tick === 0 ? colors.axis : colors.grid}
            strokeWidth={1}
          />
          <SvgText x={-6} y={y(tick) + 4} textAnchor="end" fontSize={10} fill={colors.muted}>
            {axisFormat(tick)}
          </SvgText>
        </G>
      ))}
      {labels.map((label, index) =>
        index % stride === 0 ? (
          <SvgText
            key={`${label}-${index}`}
            x={x(index)}
            y={height + 16}
            textAnchor="middle"
            fontSize={10}
            fill={colors.muted}
          >
            {label}
          </SvgText>
        ) : null,
      )}
    </G>
  );
}

// ---------- Line / area ----------

export function LineChart(props: LineChartProps) {
  const { labels, height = 200, format = plainFormat, axisFormat = format, onSelect } = props;
  const colors = useColors();
  const [width, onLayout] = useWidth();
  const model = buildLineChartModel({ ...props, ...NATIVE_PLOT, width, height, dark: colors.dark });
  const touch = useTouch(model.count, model.plotW);
  const tooltip = touch.index !== null ? model.getTooltip(touch.index) : null;

  return (
    <View style={{ gap: 10 }} onLayout={onLayout}>
      {model.showLegend ? <ChartLegend items={model.legendItems} /> : null}
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={model.summary}
        {...touch.responder}
        onResponderRelease={() => {
          if (touch.index !== null) onSelect?.(touch.index);
          setTimeout(() => touch.setIndex(null), 1600);
        }}
      >
        <Svg width={width} height={height}>
          <Defs>
            {model.series.map((s, i) => (
              <LinearGradient key={s.id} id={`area-${i}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={s.color} stopOpacity={0.22} />
                <Stop offset="1" stopColor={s.color} stopOpacity={0} />
              </LinearGradient>
            ))}
          </Defs>
          <G x={PAD.left} y={PAD.top}>
            <Axes
              ticks={model.ticks}
              y={model.y}
              width={model.plotW}
              labels={labels}
              x={model.x}
              stride={model.stride}
              axisFormat={axisFormat}
              height={model.plotH}
            />
            {model.series.map((s, i) => (
              <G key={s.id}>
                {s.areaD ? <Path d={s.areaD} fill={`url(#area-${i})`} /> : null}
                <Path
                  d={s.lineD}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </G>
            ))}
            {tooltip ? (
              <G>
                <Line
                  x1={tooltip.plotX}
                  x2={tooltip.plotX}
                  y1={0}
                  y2={model.plotH}
                  stroke={colors.axis}
                  strokeWidth={1}
                />
                {tooltip.points.map((point) => (
                  <Circle
                    key={point.id}
                    cx={point.cx}
                    cy={point.cy}
                    r={4.5}
                    fill={point.color}
                    stroke={colors.surface}
                    strokeWidth={2}
                  />
                ))}
              </G>
            ) : null}
          </G>
        </Svg>
        {tooltip ? (
          <TooltipCard x={tooltip.x} width={width} title={tooltip.title} rows={tooltip.rows} />
        ) : null}
      </View>
    </View>
  );
}

// ---------- Columns ----------

export function ColumnChart(props: ColumnChartProps) {
  const {
    labels,
    height = 220,
    format = plainFormat,
    axisFormat = format,
    highlightIndex,
    onSelect,
  } = props;
  const colors = useColors();
  const [width, onLayout] = useWidth();
  const model = buildColumnChartModel({
    ...props,
    ...NATIVE_PLOT,
    width,
    height,
    maxBar: 20,
    dark: colors.dark,
    textColor: colors.text,
  });
  const touch = useTouch(model.count, model.plotW);
  const active = touch.index ?? highlightIndex;
  const tooltip = touch.index !== null ? model.getTooltip(touch.index) : null;

  return (
    <View style={{ gap: 10 }} onLayout={onLayout}>
      {model.showLegend ? <ChartLegend items={model.legendItems} /> : null}
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={model.summary}
        {...touch.responder}
        onResponderRelease={() => {
          if (touch.index !== null) onSelect?.(touch.index);
          setTimeout(() => touch.setIndex(null), 1600);
        }}
      >
        <Svg width={width} height={height}>
          <G x={PAD.left} y={PAD.top}>
            <Axes
              ticks={model.ticks}
              y={model.y}
              width={model.plotW}
              labels={labels}
              x={model.band.center}
              stride={model.stride}
              axisFormat={axisFormat}
              height={model.plotH}
            />
            {model.columns.map((column) => (
              <G
                key={column.index}
                opacity={
                  active !== undefined && active !== null && active !== column.index ? 0.45 : 1
                }
              >
                {column.bars.map((bar) =>
                  bar.d ? <Path key={bar.id} d={bar.d} fill={bar.fill} /> : null,
                )}
              </G>
            ))}
            {model.lineOverlay ? (
              <G>
                <Path
                  d={model.lineOverlay.pathD}
                  fill="none"
                  stroke={model.lineOverlay.color}
                  strokeWidth={2}
                />
                {model.lineOverlay.showDots
                  ? model.lineOverlay.points.map((point, index) => (
                      <Circle
                        key={index}
                        cx={point.x}
                        cy={point.y}
                        r={3.5}
                        fill={model.lineOverlay!.color}
                        stroke={colors.surface}
                        strokeWidth={2}
                      />
                    ))
                  : null}
              </G>
            ) : null}
          </G>
        </Svg>
        {tooltip ? (
          <TooltipCard x={tooltip.x} width={width} title={tooltip.title} rows={tooltip.rows} />
        ) : null}
      </View>
    </View>
  );
}

// ---------- Ranked bars ----------

export function RankedBars({ items, max, onSelect }: RankedBarsProps) {
  const colors = useColors();
  const model = buildRankedBarsModel({ items, max, dark: colors.dark });
  return (
    <View style={{ gap: 4 }}>
      {model.rows.map(({ item, widthPercent, color }) => (
        <Pressable
          key={item.id}
          disabled={!onSelect}
          onPress={() => onSelect?.(item)}
          accessibilityRole={onSelect ? 'button' : 'text'}
          accessibilityLabel={`${item.label}: ${item.display}`}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingVertical: 8,
            paddingHorizontal: 4,
            borderRadius: 10,
            backgroundColor: pressed ? colors.grid : 'transparent',
          })}
        >
          {item.icon ? <View style={{ width: 26, alignItems: 'center' }}>{item.icon}</View> : null}
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ color: colors.text, fontSize: 14, flexShrink: 1 }} numberOfLines={1}>
                {item.label}
              </Text>
              <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
                {item.display}
              </Text>
            </View>
            <View
              style={{
                height: 6,
                borderRadius: 999,
                backgroundColor: colors.grid,
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  width: widthPercent as `${number}%`,
                  height: '100%',
                  borderRadius: 999,
                  backgroundColor: color,
                }}
              />
            </View>
            {item.detail ? (
              <Text style={{ color: colors.muted, fontSize: 11 }}>{item.detail}</Text>
            ) : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

// ---------- Donut ----------

export function DonutChart(props: DonutChartProps) {
  const { size = 180, legend = true, onSelect } = props;
  const colors = useColors();
  const [active, setActive] = React.useState<number | null>(null);
  const model = buildDonutChartModel({
    ...props,
    size,
    dark: colors.dark,
    activeIndex: active,
    activeGrow: 0,
  });
  return (
    <View style={{ gap: 16 }}>
      <View
        style={{ width: size, height: size, alignSelf: 'center' }}
        accessible
        accessibilityRole="image"
        accessibilityLabel={model.accessibilityLabel}
      >
        <Svg width={size} height={size}>
          {model.total <= 0 ? (
            <Circle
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
              <Path
                key={slice.item.id}
                d={slice.pathD}
                fill={slice.color}
                opacity={slice.opacity}
                onPress={() => setActive((current) => (current === index ? null : index))}
              />
            );
          })}
        </Svg>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: size * 0.22,
          }}
        >
          <Text
            style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {model.displayCenterValue}
          </Text>
          <Text
            style={{ color: colors.muted, fontSize: 11, textAlign: 'center' }}
            numberOfLines={2}
          >
            {model.displayCenterLabel}
          </Text>
        </View>
      </View>
      {legend ? (
        <View style={{ gap: 2 }}>
          {model.slices.map((slice, index) => (
            <Pressable
              key={slice.item.id}
              onPress={() =>
                onSelect
                  ? onSelect(slice.item)
                  : setActive((current) => (current === index ? null : index))
              }
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingVertical: 7,
                paddingHorizontal: 6,
                borderRadius: 8,
                backgroundColor: pressed || slice.isActive ? colors.grid : 'transparent',
              })}
            >
              <View
                style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: slice.color }}
              />
              {slice.item.icon ? <View>{slice.item.icon}</View> : null}
              <Text style={{ color: colors.text, fontSize: 13, flex: 1 }} numberOfLines={1}>
                {slice.item.label}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{slice.shareLabel}</Text>
              <Text
                style={{
                  color: colors.text,
                  fontSize: 13,
                  fontWeight: '700',
                  minWidth: 70,
                  textAlign: 'right',
                }}
              >
                {slice.item.display}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

// ---------- Small figures ----------

export function Sparkline(props: SparklineProps) {
  const { width = 110, height = 34 } = props;
  const colors = useColors();
  const model = buildSparklineModel({ ...props, width, height, primaryColor: colors.primary });
  if (!model) return null;
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id="spark" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={model.stroke} stopOpacity={0.25} />
          <Stop offset="1" stopColor={model.stroke} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {model.areaD ? <Path d={model.areaD} fill="url(#spark)" /> : null}
      <Path
        d={model.lineD}
        fill="none"
        stroke={model.stroke}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Circle
        cx={model.last.x}
        cy={model.last.y}
        r={3}
        fill={model.stroke}
        stroke={colors.surface}
        strokeWidth={1.5}
      />
    </Svg>
  );
}

export function SparkBars(props: SparkBarsProps) {
  const { width = 80, height = 38 } = props;
  const colors = useColors();
  const model = buildSparkBarsModel({ ...props, width, height, primaryColor: colors.primary });
  if (!model) return null;
  return (
    <Svg width={width} height={height}>
      {model.bars.map((bar, index) =>
        bar.d ? <Path key={index} d={bar.d} fill={model.fill} opacity={bar.opacity} /> : null,
      )}
    </Svg>
  );
}

export function Meter({
  value,
  max,
  label,
  detail,
  thin,
  warnAt = 0.8,
}: {
  value: number;
  max: number;
  label?: string;
  detail?: string;
  thin?: boolean;
  /** Share of `max` (0–1) where the fill turns to the warning colour. Default 0.8. */
  warnAt?: number;
}) {
  const colors = useColors();
  const model = buildMeterModel({ value, max, warnAt, colors });
  return (
    <View
      style={{ gap: 6 }}
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max, now: value }}
      accessibilityLabel={label}
    >
      {label || detail ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text style={{ color: colors.text, fontSize: 12 }}>{label}</Text>
          {detail ? <Text style={{ color: colors.muted, fontSize: 12 }}>{detail}</Text> : null}
        </View>
      ) : null}
      <View
        style={{
          height: thin ? 4 : 8,
          borderRadius: 999,
          overflow: 'hidden',
          backgroundColor: `${model.color}2E`,
        }}
      >
        <View
          style={{
            width: model.widthPercent as `${number}%`,
            height: '100%',
            borderRadius: 999,
            backgroundColor: model.color,
          }}
        />
      </View>
    </View>
  );
}

export function RingProgress({ value, size = 60, stroke = 7, color, children }: RingProgressProps) {
  const colors = useColors();
  const model = buildRingProgressModel({
    value,
    size,
    stroke,
    color,
    primaryColor: colors.primary,
  });
  return (
    <View
      style={{ width: size, height: size }}
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: model.percent }}
    >
      <Svg width={size} height={size}>
        <Circle
          cx={model.center}
          cy={model.center}
          r={model.radius}
          fill="none"
          stroke={model.tone}
          strokeOpacity={0.18}
          strokeWidth={stroke}
        />
        <Circle
          cx={model.center}
          cy={model.center}
          r={model.radius}
          fill="none"
          stroke={model.tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={model.dashArray}
          rotation={-90}
          origin={`${model.center}, ${model.center}`}
        />
      </Svg>
      {children ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}

export function SegmentedBar({ parts, tall }: SegmentedBarProps) {
  const colors = useColors();
  const model = buildSegmentedBarModel({ parts, tall, dark: colors.dark });
  return (
    <View
      style={{ flexDirection: 'row', gap: 2, height: model.height }}
      accessible
      accessibilityLabel={model.summary}
    >
      {model.segments.map((segment) => (
        <View
          key={segment.label}
          style={{
            flexGrow: segment.value,
            borderRadius: model.borderRadius,
            backgroundColor: segment.fill,
            justifyContent: 'center',
            paddingLeft: 6,
          }}
        >
          {segment.showLabel ? (
            <Text
              style={{
                color: segment.foreground,
                fontSize: 11,
                fontWeight: '700',
              }}
            >
              {segment.percentLabel}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export function Heatmap(props: HeatmapProps) {
  const { rows, columns, format = plainFormat, cell = 16, onSelect } = props;
  const colors = useColors();
  const [picked, setPicked] = React.useState<{ r: number; c: number } | null>(null);
  const model = buildHeatmapModel({
    ...props,
    ...NATIVE_HEAT,
    cell,
    dark: colors.dark,
    gridColor: colors.grid,
  });
  return (
    <View style={{ gap: 8 }}>
      <Svg width={model.width} height={model.height}>
        {model.columnHeaders.map((header) =>
          header.visible ? (
            <SvgText
              key={header.label + header.index}
              x={header.x}
              y={10}
              textAnchor="middle"
              fontSize={10}
              fill={colors.muted}
            >
              {header.label}
            </SvgText>
          ) : null,
        )}
        {model.gridRows.map((row) => (
          <G key={row.label + row.index}>
            <SvgText
              x={model.labelWidth - 5}
              y={row.labelY + 3}
              textAnchor="end"
              fontSize={10}
              fill={colors.muted}
            >
              {row.label}
            </SvgText>
            {row.cells.map((item) => (
              <Rect
                key={item.col}
                x={item.x}
                y={item.y}
                width={cell}
                height={cell}
                rx={4}
                fill={item.fill}
                stroke={picked?.r === item.row && picked.c === item.col ? colors.text : 'none'}
                onPress={() => {
                  setPicked({ r: item.row, c: item.col });
                  onSelect?.(item.row, item.col);
                }}
              />
            ))}
          </G>
        ))}
      </Svg>
      {picked ? (
        <Text style={{ color: colors.muted, fontSize: 12 }}>
          {rows[picked.r]?.label}, {columns[picked.c]}:{' '}
          {format(rows[picked.r]?.values[picked.c] ?? 0)}
        </Text>
      ) : null}
    </View>
  );
}
