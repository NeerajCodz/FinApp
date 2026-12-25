import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SERIES_DARK, SERIES_LIGHT } from '../../packages/ui/src/charts/core';
import { buildSegmentedBarModel } from '../../packages/ui/src/charts/models';
import { contrastForeground, createTokens } from '../../packages/ui/src/tokens';

type Rgba = { r: number; g: number; b: number; a: number };

function parseHex(hex: string): Rgba {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})([\da-f]{2})?$/i.exec(hex);
  if (!match) throw new Error(`Expected hex colour, received "${hex}"`);
  return {
    r: Number.parseInt(match[1]!, 16),
    g: Number.parseInt(match[2]!, 16),
    b: Number.parseInt(match[3]!, 16),
    a: match[4] ? Number.parseInt(match[4], 16) / 255 : 1,
  };
}

function compositeOver(fg: Rgba, bg: Rgba): Rgba {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

function relativeLuminance(color: Rgba): number {
  const linearize = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(color.r) + 0.7152 * linearize(color.g) + 0.0722 * linearize(color.b);
}

function contrastRatio(foregroundHex: string, backgroundHex: string, baseHex?: string): number {
  const rawBg = parseHex(backgroundHex);
  const bg = baseHex && rawBg.a < 1 ? compositeOver(rawBg, parseHex(baseHex)) : rawBg;
  const rawFg = parseHex(foregroundHex);
  const fg = rawFg.a < 1 ? compositeOver(rawFg, bg) : rawFg;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function readRepoFile(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)), 'utf8');
}

describe('WCAG 2.2 AA contrast regressions (Technique G18)', () => {
  it('maps SearchField placeholders to --finapp-foreground-subtle and meets 4.5:1 across surfaces', () => {
    const css = readRepoFile('packages/ui/src/web/styles.css');
    const blockMatch = /\.finapp-search-field__input::placeholder\s*\{([^}]*)\}/.exec(css);
    expect(blockMatch, '.finapp-search-field__input::placeholder rule').not.toBeNull();
    expect(blockMatch![1]).toContain('color: var(--finapp-foreground-subtle);');
    expect(blockMatch![1]).toContain('opacity: 1;');
    expect(blockMatch![1]).not.toContain('--finapp-foreground-disabled');

    for (const mode of ['light', 'dark'] as const) {
      const tokens = createTokens(mode);
      for (const [surfaceName, surface] of [
        ['background', tokens.background],
        ['card', tokens.card],
        ['input', tokens.input],
        ['surfaceSubtle', tokens.surfaceSubtle],
      ] as const) {
        expect(
          contrastRatio(tokens.foregroundSubtle, surface, tokens.background),
          `${mode} foregroundSubtle on ${surfaceName}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('uses --finapp-foreground-muted for Message system labels and meets 4.5:1 in both themes', () => {
    const source = readRepoFile('packages/ui/src/web/Message.tsx');
    expect(source).toMatch(/typeBorderColors[\s\S]*system:\s*'var\(--finapp-border\)'/);
    expect(source).toMatch(/typeLabelColors[\s\S]*system:\s*'var\(--finapp-foreground-muted\)'/);
    expect(source).toContain('color: typeLabelColors[type]');

    for (const mode of ['light', 'dark'] as const) {
      const tokens = createTokens(mode);
      expect(
        contrastRatio(tokens.foregroundMuted, tokens.surfaceSubtle, tokens.background),
        `${mode} system label foregroundMuted on surfaceSubtle`,
      ).toBeGreaterThanOrEqual(4.5);

      for (const [toneName, toneColor] of [
        ['positive', tokens.positive],
        ['warning', tokens.warning],
        ['destructive', tokens.destructive],
      ] as const) {
        expect(
          contrastRatio(toneColor, tokens.surfaceRaised, tokens.background),
          `${mode} ${toneName} message label on surfaceRaised`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('computes SegmentedBar label contrast dynamically across all SERIES_LIGHT and SERIES_DARK fills', () => {
    const chartCss = readRepoFile('packages/ui/src/charts/web/Charts.module.css');
    const segmentedSpan = /\.segmented span\s*\{([^}]*)\}/.exec(chartCss);
    expect(segmentedSpan, '.segmented span rule').not.toBeNull();
    expect(segmentedSpan![1]).not.toMatch(/#0b0b0b/i);

    const chartModels = readRepoFile('packages/ui/src/charts/models.ts');
    const webCharts = readRepoFile('packages/ui/src/charts/web/Charts.tsx');
    const nativeCharts = readRepoFile('packages/ui/src/charts/native/Charts.tsx');
    expect(chartModels).toContain('foreground: contrastForeground(fill)');
    expect(webCharts).toContain('buildSegmentedBarModel(');
    expect(webCharts).toContain('color: segment.foreground');
    expect(nativeCharts).toContain('buildSegmentedBarModel(');
    expect(nativeCharts).toContain('color: segment.foreground');
    expect(nativeCharts).not.toMatch(/color:\s*'#0b0b0b'/i);

    for (const [paletteName, palette, dark] of [
      ['SERIES_LIGHT', SERIES_LIGHT, false],
      ['SERIES_DARK', SERIES_DARK, true],
    ] as const) {
      const model = buildSegmentedBarModel({
        parts: palette.map((_, index) => ({ label: `Series ${index}`, value: 1 })),
        tall: true,
        dark,
      });
      expect(model.segments).toHaveLength(palette.length);
      for (const [index, fill] of palette.entries()) {
        const fg = contrastForeground(fill);
        expect(model.segments[index]?.fill).toBe(fill);
        expect(model.segments[index]?.foreground).toBe(fg);
        expect(contrastRatio(fg, fill), `${paletteName} ${fg} on ${fill}`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });

  it('renders Admin RoleChip with high-contrast neutral text and a colored swatch dot', () => {
    const adminUi = readRepoFile('apps/admin/components/ui.tsx');
    const adminCss = readRepoFile('apps/admin/app/admin.css');

    expect(adminUi).not.toContain('style={{ color: role.color }}');
    expect(adminUi).toContain('className="admin-role__dot"');
    expect(adminUi).toContain('backgroundColor: role.color');

    const roleRule = /\.admin-role\s*\{([^}]*)\}/.exec(adminCss);
    expect(roleRule, '.admin-role rule').not.toBeNull();
    expect(roleRule![1]).toContain('color: var(--finapp-foreground);');
    expect(roleRule![1]).toContain('border: 1px solid var(--finapp-border-control);');

    for (const mode of ['light', 'dark'] as const) {
      const tokens = createTokens(mode);
      expect(
        contrastRatio(tokens.foreground, tokens.surfaceSubtle, tokens.background),
        `${mode} RoleChip foreground on surfaceSubtle`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
