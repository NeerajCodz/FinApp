import { describe, expect, it } from 'vitest';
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
  type ChartThemeTokens,
} from '../../packages/ui/src/charts/models';
import { plainFormat } from '../../packages/ui/src/charts/types';
import { SERIES_DARK, SERIES_LIGHT } from '../../packages/ui/src/charts/core';

const SAMPLE_TOKENS: ChartThemeTokens = {
  background: '#ffffff',
  borderSubtle: '#e5e7eb',
  foregroundSubtle: '#6b7280',
  foreground: '#111827',
  foregroundMuted: '#4b5563',
  popover: '#f9fafb',
  primary: '#2563eb',
  income: '#16a34a',
  expense: '#dc2626',
  warning: '#d97706',
};

const NATIVE_PAD = { top: 10, right: 8, bottom: 24, left: 46 } as const;
const WEB_PAD = { top: 12, right: 12, bottom: 26, left: 52 } as const;

describe('chart shared helpers', () => {
  it('formats rounded numbers with plainFormat', () => {
    expect(plainFormat(1234.6)).toBe(new Intl.NumberFormat().format(1235));
    expect(plainFormat(0)).toBe('0');
  });

  it('maps theme tokens and dark flag with mapChartColors including warning', () => {
    const light = mapChartColors(SAMPLE_TOKENS, false);
    expect(light).toEqual({
      dark: false,
      surface: '#ffffff',
      grid: '#e5e7eb',
      axis: '#6b7280',
      text: '#111827',
      muted: '#4b5563',
      popover: '#f9fafb',
      border: '#e5e7eb',
      primary: '#2563eb',
      income: '#16a34a',
      expense: '#dc2626',
      warning: '#d97706',
    });

    const dark = mapChartColors(SAMPLE_TOKENS, true);
    expect(dark.dark).toBe(true);
    expect(dark.warning).toBe('#d97706');
  });
});

describe('buildLineChartModel', () => {
  it('handles empty series and empty labels without throwing', () => {
    const model = buildLineChartModel({
      series: [],
      labels: [],
      width: 320,
      height: 200,
      pad: NATIVE_PAD,
      dark: false,
      axisLabelSpacing: 48,
    });

    expect(model.plotW).toBe(266);
    expect(model.plotH).toBe(166);
    expect(model.count).toBe(0);
    expect(model.series).toEqual([]);
    expect(model.showLegend).toBe(false);
    expect(model.summary).toBe('Line chart. ');
  });

  it('centers single-point lines horizontally and builds area/line paths', () => {
    const model = buildLineChartModel({
      series: [{ id: 's1', label: 'Balance', values: [500] }],
      labels: ['Jan'],
      width: 320,
      height: 220,
      pad: WEB_PAD,
      dark: false,
      axisLabelSpacing: 56,
    });

    expect(model.plotW).toBe(256);
    expect(model.plotH).toBe(182);
    expect(model.x(0)).toBe(128);
    expect(model.series).toHaveLength(1);
    expect(model.series[0]!.color).toBe(SERIES_LIGHT[0]);
    expect(model.series[0]!.points[0]!.x).toBe(128);
    expect(model.series[0]!.lineD).toMatch(/^M128 /);
    expect(model.series[0]!.areaD).not.toBeNull();
  });

  it('suppresses area wash for 3+ series and builds tooltip data', () => {
    const model = buildLineChartModel({
      series: [
        { id: 'a', label: 'A', values: [10, 20] },
        { id: 'b', label: 'B', values: [5, 15] },
        { id: 'c', label: 'C', values: [2, 8], color: '#123456' },
      ],
      labels: ['Jan', 'Feb'],
      titles: ['January 2026', 'February 2026'],
      width: 400,
      height: 220,
      pad: WEB_PAD,
      dark: true,
      format: (v) => `$${v}`,
    });

    expect(model.showLegend).toBe(true);
    expect(model.legendItems).toHaveLength(3);
    expect(model.series.every((s) => s.areaD === null)).toBe(true);
    expect(model.series[0]!.color).toBe(SERIES_DARK[0]);
    expect(model.series[2]!.color).toBe('#123456');

    const tip = model.getTooltip(1);
    expect(tip.title).toBe('February 2026');
    expect(tip.rows).toEqual([
      { label: 'A', value: '$20', color: SERIES_DARK[0] },
      { label: 'B', value: '$15', color: SERIES_DARK[1] },
      { label: 'C', value: '$8', color: '#123456' },
    ]);
    expect(tip.statusText).toBe('February 2026: A $20, B $15, C $8');
    expect(tip.x).toBe(WEB_PAD.left + model.plotW);
  });
});

describe('buildColumnChartModel', () => {
  it('handles empty series safely in grouped mode', () => {
    const model = buildColumnChartModel({
      series: [],
      labels: ['Jan', 'Feb'],
      mode: 'grouped',
      width: 320,
      height: 220,
      pad: NATIVE_PAD,
      maxBar: 20,
      dark: false,
      textColor: '#111827',
    });

    expect(model.columns).toHaveLength(2);
    expect(model.columns[0]!.bars).toEqual([]);
    expect(model.showLegend).toBe(false);
    expect(model.summary).toBe('Column chart. 2 periods.');
  });

  it('stacks positive and negative values independently with outer rounding', () => {
    const model = buildColumnChartModel({
      series: [
        { id: 'inc1', label: 'Salary', values: [100, 50] },
        { id: 'inc2', label: 'Bonus', values: [40, 0] },
        { id: 'exp1', label: 'Rent', values: [-60, -80] },
        { id: 'exp2', label: 'Food', values: [-20, -30] },
      ],
      labels: ['Jan', 'Feb'],
      mode: 'stacked',
      width: 360,
      height: 240,
      pad: WEB_PAD,
      maxBar: 24,
      dark: false,
      textColor: '#111827',
      axisLabelSpacing: 56,
    });

    // Domain must span stacked totals [-110, 140]
    expect(model.domain[0]).toBeLessThanOrEqual(-110);
    expect(model.domain[1]).toBeGreaterThanOrEqual(140);

    // Period 0: Salary (inner, r=0 square corners), Bonus (outer up, r=4 rounded),
    // Rent (inner down, r=0 square corners), Food (outer down, r=4 rounded)
    const janBars = model.columns[0]!.bars;
    expect(janBars).toHaveLength(4);
    expect(janBars[0]!.d).toContain('Q62 50.5 62 50.5');
    expect(janBars[1]!.d).toContain('66 ');
    expect(janBars[2]!.d).toContain('Q62 131.3 62 131.3');
    expect(janBars[3]!.d).toContain('66 ');
  });

  it('respects platform maxBar difference and builds line overlay with tooltip rows', () => {
    const nativeModel = buildColumnChartModel({
      series: [{ id: 's1', label: 'Cash', values: [100, 200] }],
      labels: ['Jan', 'Feb'],
      mode: 'diverging',
      line: { id: 'net', label: 'Net', values: [50, 150] },
      width: 320,
      height: 220,
      pad: NATIVE_PAD,
      maxBar: 20,
      dark: false,
      textColor: '#111827',
      format: (v) => `₹${v}`,
    });
    const webModel = buildColumnChartModel({
      series: [{ id: 's1', label: 'Cash', values: [100, 200] }],
      labels: ['Jan', 'Feb'],
      mode: 'diverging',
      line: { id: 'net', label: 'Net', values: [50, 150] },
      width: 320,
      height: 240,
      pad: WEB_PAD,
      maxBar: 24,
      dark: false,
      textColor: '#111827',
      format: (v) => `₹${v}`,
    });

    expect(nativeModel.band.bar).toBe(20);
    expect(webModel.band.bar).toBe(24);
    expect(nativeModel.lineOverlay).not.toBeNull();
    expect(nativeModel.lineOverlay!.showDots).toBe(true);
    expect(nativeModel.showLegend).toBe(true);
    expect(nativeModel.legendItems).toHaveLength(2);

    const tip = nativeModel.getTooltip(1);
    expect(tip.rows).toEqual([
      { label: 'Cash', value: '₹200', color: SERIES_LIGHT[0] },
      { label: 'Net', value: '₹150', color: '#111827' },
    ]);
  });
});

describe('buildRankedBarsModel', () => {
  it('computes shares against max or largest item and clamps negatives to 0', () => {
    const model = buildRankedBarsModel({
      items: [
        { id: '1', label: 'Rent', value: 1000, display: '$1,000' },
        { id: '2', label: 'Food', value: 250, display: '$250', color: '#ff0000' },
        { id: '3', label: 'Refund', value: -50, display: '-$50' },
      ],
      dark: false,
    });

    expect(model.top).toBe(1000);
    expect(model.rows[0]!.widthPercent).toBe('100%');
    expect(model.rows[0]!.color).toBe(SERIES_LIGHT[0]);
    expect(model.rows[1]!.widthPercent).toBe('25%');
    expect(model.rows[1]!.color).toBe('#ff0000');
    expect(model.rows[2]!.widthPercent).toBe('0%');

    const empty = buildRankedBarsModel({ items: [], dark: true });
    expect(empty.top).toBe(0);
    expect(empty.rows).toEqual([]);
  });
});

describe('buildDonutChartModel', () => {
  it('handles zero-total donuts with empty ring geometry and 0% shares', () => {
    const model = buildDonutChartModel({
      items: [
        { id: 'a', label: 'Food', value: 0, display: '$0' },
        { id: 'b', label: 'Travel', value: 0, display: '$0' },
      ],
      size: 180,
      dark: false,
      centerValue: '$0',
      centerLabel: 'Total',
      caption: 'Spending',
    });

    expect(model.total).toBe(0);
    expect(model.center).toBe(90);
    expect(model.outer).toBe(88);
    expect(model.inner).toBeCloseTo(88 - 21.6, 5);
    expect(model.slices.every((s) => s.pathD === null)).toBe(true);
    expect(model.slices.every((s) => s.shareLabel === '0%')).toBe(true);
    expect(model.displayCenterValue).toBe('$0');
    expect(model.displayCenterLabel).toBe('Total');
    expect(model.accessibilityLabel).toBe('Spending: Food 0%, Travel 0%');
  });

  it('applies activeGrow only to the active slice and updates center/status text', () => {
    const items = [
      { id: 'a', label: 'Emergency', value: 60, display: '$600' },
      { id: 'b', label: 'Trip', value: 40, display: '$400' },
    ];
    const nativeModel = buildDonutChartModel({
      items,
      size: 180,
      dark: false,
      activeIndex: 0,
      activeGrow: 0,
    });
    const webModel = buildDonutChartModel({
      items,
      size: 200,
      dark: false,
      activeIndex: 0,
      activeGrow: 3,
    });

    expect(nativeModel.slices[0]!.opacity).toBe(1);
    expect(nativeModel.slices[1]!.opacity).toBe(0.4);
    expect(nativeModel.displayCenterValue).toBe('$600');
    expect(nativeModel.displayCenterLabel).toBe('Emergency · 60%');
    expect(webModel.statusText).toBe('Emergency: $600, 60%');
    expect(webModel.slices[0]!.pathD).toContain(`A${webModel.outer + 3} ${webModel.outer + 3}`);
    expect(nativeModel.slices[0]!.pathD).toContain(`A${nativeModel.outer} ${nativeModel.outer}`);
  });
});

describe('buildSparklineModel', () => {
  it('returns null for empty values and centers single-point values', () => {
    expect(
      buildSparklineModel({ values: [], width: 120, height: 36, primaryColor: '#2563eb' }),
    ).toBeNull();

    const single = buildSparklineModel({
      values: [42],
      width: 120,
      height: 36,
      primaryColor: '#2563eb',
      area: false,
    });
    expect(single).not.toBeNull();
    expect(single!.last.x).toBe(60);
    expect(single!.areaD).toBeNull();
    expect(single!.stroke).toBe('#2563eb');
  });

  it('builds line and area paths for multi-point series', () => {
    const model = buildSparklineModel({
      values: [10, 20, 15],
      width: 110,
      height: 34,
      color: '#16a34a',
      primaryColor: '#2563eb',
      area: true,
    });
    expect(model).not.toBeNull();
    expect(model!.stroke).toBe('#16a34a');
    expect(model!.points).toHaveLength(3);
    expect(model!.lineD).toContain('C');
    expect(model!.areaD).toContain('Z');
  });
});

describe('buildSparkBarsModel', () => {
  it('returns null for empty values and computes opacity ramp with absolute heights', () => {
    expect(
      buildSparkBarsModel({ values: [], width: 80, height: 38, primaryColor: '#2563eb' }),
    ).toBeNull();

    const model = buildSparkBarsModel({
      values: [-10, 0, 20],
      width: 84,
      height: 40,
      primaryColor: '#2563eb',
    });
    expect(model).not.toBeNull();
    expect(model!.max).toBe(20);
    expect(model!.bars).toHaveLength(3);
    expect(model!.bars[0]!.opacity).toBeCloseTo(0.35, 5);
    expect(model!.bars[1]!.opacity).toBeCloseTo(0.575, 5);
    expect(model!.bars[2]!.opacity).toBe(1);
    expect(model!.bars.every((bar) => bar.d.length > 0)).toBe(true);
  });
});

describe('buildMeterModel', () => {
  const colors = { income: '#16a34a', warning: '#d97706', expense: '#dc2626' };

  it('clamps ratio width and selects severity color across thresholds and edge cases', () => {
    const normal = buildMeterModel({ value: 50, max: 100, colors });
    expect(normal).toEqual({
      ratio: 0.5,
      clampedRatio: 0.5,
      widthPercent: '50%',
      severity: 'normal',
      color: '#16a34a',
    });

    const warning = buildMeterModel({ value: 80, max: 100, warnAt: 0.8, colors });
    expect(warning.severity).toBe('warning');
    expect(warning.color).toBe('#d97706');
    expect(warning.widthPercent).toBe('80%');

    const over = buildMeterModel({ value: 150, max: 100, colors });
    expect(over.severity).toBe('over');
    expect(over.color).toBe('#dc2626');
    expect(over.clampedRatio).toBe(1);
    expect(over.widthPercent).toBe('100%');

    const negative = buildMeterModel({ value: -20, max: 100, colors });
    expect(negative.clampedRatio).toBe(0);
    expect(negative.widthPercent).toBe('0%');

    const zeroMax = buildMeterModel({ value: 50, max: 0, colors });
    expect(zeroMax.ratio).toBe(0);
    expect(zeroMax.widthPercent).toBe('0%');
    expect(zeroMax.severity).toBe('normal');
  });
});

describe('buildRingProgressModel', () => {
  it('clamps values to [0, 1] and computes circle circumference and dashArray', () => {
    const over = buildRingProgressModel({
      value: 1.4,
      size: 64,
      stroke: 7,
      primaryColor: '#2563eb',
    });
    expect(over.center).toBe(32);
    expect(over.radius).toBe(28.5);
    expect(over.clamped).toBe(1);
    expect(over.percent).toBe(100);
    expect(over.dashArray).toBe(`${over.circumference} ${over.circumference}`);

    const under = buildRingProgressModel({
      value: -0.2,
      size: 60,
      color: '#16a34a',
      primaryColor: '#2563eb',
    });
    expect(under.clamped).toBe(0);
    expect(under.percent).toBe(0);
    expect(under.tone).toBe('#16a34a');
  });
});

describe('buildSegmentedBarModel', () => {
  it('filters non-positive parts and toggles inline labels at 12% threshold when tall', () => {
    const model = buildSegmentedBarModel({
      parts: [
        { label: 'Needs', value: 50, color: '#000000' },
        { label: 'Wants', value: 40, color: '#ffffff' },
        { label: 'Tiny', value: 10 },
        { label: 'Zero', value: 0 },
      ],
      tall: true,
      dark: false,
      caption: 'Budget split',
    });

    expect(model.total).toBe(100);
    expect(model.height).toBe(28);
    expect(model.borderRadius).toBe(4);
    expect(model.segments).toHaveLength(3);
    expect(model.segments[0]!.showLabel).toBe(true);
    expect(model.segments[0]!.foreground).toBe('#FFFFFF');
    expect(model.segments[1]!.foreground).toBe('#000000');
    expect(model.segments[2]!.showLabel).toBe(false);
    expect(model.accessibilityLabel).toBe('Budget split: Needs 50%, Wants 40%, Tiny 10%, Zero 0%');
  });
});

describe('buildHeatmapModel', () => {
  it('computes platform-specific grid dimensions and cell fills', () => {
    const rows = [
      { label: 'Mon', values: [0, 50] },
      { label: 'Tuesday', values: [100, 25] },
    ];
    const columns = ['9a', '12p'];

    const nativeModel = buildHeatmapModel({
      rows,
      columns,
      cell: 16,
      dark: false,
      gridColor: '#e5e7eb',
      minLabelWidth: 26,
      labelCharWidth: 6.5,
      headerHeight: 16,
      axisLabelSpacing: 40,
    });
    const webModel = buildHeatmapModel({
      rows,
      columns,
      cell: 18,
      dark: false,
      gridColor: '#e5e7eb',
      minLabelWidth: 28,
      labelCharWidth: 7,
      headerHeight: 18,
      axisLabelSpacing: 44,
    });

    expect(nativeModel.labelWidth).toBe(45.5);
    expect(nativeModel.width).toBe(45.5 + 2 * 19);
    expect(nativeModel.height).toBe(16 + 2 * 19);
    expect(nativeModel.gridRows[0]!.cells[0]!.fill).toBe('#e5e7eb');
    expect(nativeModel.gridRows[1]!.cells[0]!.fill).not.toBe('#e5e7eb');

    expect(webModel.labelWidth).toBe(49);
    expect(webModel.width).toBe(49 + 2 * 21);
    expect(webModel.height).toBe(18 + 2 * 21);
    expect(webModel.hasCells).toBe(true);
  });

  it('handles empty rows and columns safely', () => {
    const empty = buildHeatmapModel({
      rows: [],
      columns: [],
      cell: 18,
      dark: true,
      gridColor: '#222222',
    });

    expect(empty.hasCells).toBe(false);
    expect(empty.max).toBe(0);
    expect(empty.labelWidth).toBe(28);
    expect(empty.width).toBe(28);
    expect(empty.height).toBe(18);
  });
});
