import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SERIES_LIGHT } from '../../packages/ui/src/charts/core';
import { resolveWidgetTheme } from '../../packages/ui/src/widgets/fontFamily';
import {
  accentPalette,
  createTokens,
  darkChartPalette,
  darkTokens,
  lightChartPalette,
  lightTokens,
  type AccentName,
  typeScale,
  withAlpha,
} from '../../packages/ui/src/tokens';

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
  const r = fg.r * fg.a + bg.r * (1 - fg.a);
  const g = fg.g * fg.a + bg.g * (1 - fg.a);
  const b = fg.b * fg.a + bg.b * (1 - fg.a);
  return { r, g, b, a: 1 };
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

describe('design tokens', () => {
  it('applies alpha to opaque and translucent hex colours', () => {
    expect(withAlpha('#ff5c5c', 0.1)).toBe('#FF5C5C1A');
    expect(withAlpha('#FFFFFF80', 0.5)).toBe('#FFFFFF40');
    expect(withAlpha('rgb(0,0,0)', 0.5)).toBe('rgb(0,0,0)');
  });

  it('keeps every theme colour a hex value so tints can be derived', () => {
    for (const mode of ['light', 'dark'] as const) {
      const tokens = createTokens(mode, 'blue');
      for (const [name, value] of Object.entries(tokens)) {
        if (name === 'chart') continue;
        expect(value, name).toMatch(/^#[\da-f]{6}([\da-f]{2})?$/i);
      }
    }
  });

  it('defines a complete type scale', () => {
    for (const type of Object.values(typeScale)) {
      expect(type.lineHeight).toBeGreaterThanOrEqual(type.fontSize);
    }
  });

  it('meets WCAG 2.1 AA contrast (4.5:1) for primary, destructive, and subtle token pairs', () => {
    const namedAccents = Object.keys(accentPalette) as AccentName[];
    for (const mode of ['light', 'dark'] as const) {
      for (const accent of namedAccents) {
        const tokens = createTokens(mode, accent);
        const context = `${mode}/${accent}`;

        expect(
          contrastRatio(tokens.primaryForeground, tokens.primary),
          `${context} primaryForeground on primary`,
        ).toBeGreaterThanOrEqual(4.5);

        expect(
          contrastRatio(tokens.destructiveForeground, tokens.destructive),
          `${context} destructiveForeground on destructive`,
        ).toBeGreaterThanOrEqual(4.5);

        expect(
          contrastRatio(tokens.destructive, withAlpha(tokens.destructive, 0.16), tokens.background),
          `${context} destructive on 16% danger badge tint`,
        ).toBeGreaterThanOrEqual(4.5);

        expect(
          contrastRatio(tokens.destructive, withAlpha(tokens.destructive, 0.14), tokens.background),
          `${context} destructive on 14% soft destructive surface`,
        ).toBeGreaterThanOrEqual(4.5);

        for (const [fgName, fgValue] of [
          ['foregroundSubtle', tokens.foregroundSubtle],
          ['mutedForeground', tokens.mutedForeground],
        ] as const) {
          expect(
            contrastRatio(fgValue, tokens.background),
            `${context} ${fgName} on background`,
          ).toBeGreaterThanOrEqual(4.5);

          expect(
            contrastRatio(fgValue, tokens.popover),
            `${context} ${fgName} on popover`,
          ).toBeGreaterThanOrEqual(4.5);

          expect(
            contrastRatio(fgValue, tokens.surfaceRaised, tokens.background),
            `${context} ${fgName} on surfaceRaised`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('resolves exact normal-widget accent pairs while retaining semantic and neutral control tokens', () => {
    const cases = [
      ['light', 'blue', '#315DBB', '#FFFFFF'],
      ['dark', 'blue', '#5B8CFF', '#000000'],
      ['light', 'volt', '#365D00', '#FFFFFF'],
      ['dark', 'volt', '#B7FF4A', '#000000'],
      ['light', 'white', '#4B5563', '#FFFFFF'],
      ['dark', 'white', '#FFFFFF', '#000000'],
      ['light', '#14532d', '#14532D', '#FFFFFF'],
      ['dark', '#14532d', '#14532D', '#FFFFFF'],
      ['light', '#000000', '#000000', '#FFFFFF'],
      ['dark', '#000000', '#000000', '#FFFFFF'],
      ['light', '#FFFFFF', '#8C8C8C', '#000000'],
      ['dark', '#FFFFFF', '#FFFFFF', '#000000'],
      ['light', 'not-an-accent', '#365D00', '#FFFFFF'],
      ['dark', 'not-an-accent', '#B7FF4A', '#000000'],
    ] as const;
    const semanticAndNeutral = [
      'income', 'expense', 'positive', 'warning', 'transfer', 'split', 'settlement',
      'foreground', 'foregroundMuted', 'background', 'card', 'surfaceRaised', 'borderControl',
    ] as const;
    for (const [mode, accent, primary, foreground] of cases) {
      const appearance = resolveWidgetTheme({ mode, accent });
      const tokens = createTokens(appearance.mode, appearance.accent);
      const baseline = createTokens(mode, 'volt');
      const context = `${mode}/${accent}`;
      expect(tokens.primary, context).toBe(primary);
      expect(tokens.primaryForeground, context).toBe(foreground);
      expect(tokens.accent, context).toBe(primary);
      expect(tokens.accentForeground, context).toBe(foreground);
      expect(contrastRatio(tokens.primaryForeground, tokens.primary), context).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.borderControl, tokens.card, tokens.background), context).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(tokens.foreground, tokens.card, tokens.background), context).toBeGreaterThanOrEqual(3);
      for (const token of semanticAndNeutral) expect(tokens[token], `${context}/${token}`).toBe(baseline[token]);
    }
  });

  it('maps the enabled normal-widget primary action to the pair without replacing its neutral edge and focus', () => {
    const css = readFileSync(fileURLToPath(new URL(
      '../../packages/ui/src/widgets/transactions/web/TransactionListWidget.module.css', import.meta.url,
    )), 'utf8');
    // Source guard only; actual computed paint/focus still requires the browser gate.
    expect(css).toMatch(/\.widget button\.primaryAction:not\(:disabled\)\s*\{[^}]*background: var\(--finapp-primary\);[^}]*color: var\(--finapp-primary-foreground\);/);
    expect(css).toMatch(/\.header button,\s*\.more button\s*\{[^}]*min-width: 44px;[^}]*min-height: 44px;[^}]*border: 1px solid var\(--finapp-border-control\);/);
    expect(css).toMatch(/\.widget button:focus-visible\s*\{[^}]*outline: 2px solid var\(--finapp-foreground\);[^}]*outline-offset: 2px;/);
  });

  it('meets WCAG 2.2 SC 1.4.11 non-text contrast (3:1) for borderControl across surfaces', () => {
    const namedAccents = Object.keys(accentPalette) as AccentName[];
    for (const mode of ['light', 'dark'] as const) {
      for (const accent of namedAccents) {
        const tokens = createTokens(mode, accent);
        const context = `${mode}/${accent}`;

        for (const [surfaceName, surfaceValue] of [
          ['background', tokens.background],
          ['card', tokens.card],
          ['surfaceRaised', tokens.surfaceRaised],
          ['popover', tokens.popover],
          ['input', tokens.input],
          ['surfaceSubtle', tokens.surfaceSubtle],
        ] as const) {
          expect(
            contrastRatio(tokens.borderControl, surfaceValue, tokens.background),
            `${context} borderControl on ${surfaceName}`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it('returns mode-specific chart palettes and meets WCAG 2.2 SC 1.4.11 (3:1) contrast', () => {
    expect(createTokens('light').chart).toEqual(lightChartPalette);
    expect(createTokens('dark').chart).toEqual(darkChartPalette);

    for (const [name, color] of Object.entries(lightTokens.chart)) {
      for (const surface of ['#FFFFFF', '#F5F5F5', '#F0F0F0'] as const) {
        expect(
          contrastRatio(color, surface),
          `light chart.${name} (${color}) on ${surface}`,
        ).toBeGreaterThanOrEqual(3);
      }
      expect(
        contrastRatio(color, withAlpha(color, 0.14), '#F5F5F5'),
        `light chart.${name} (${color}) on 14% self-tint over #F5F5F5`,
      ).toBeGreaterThanOrEqual(3);
    }

    for (const [name, color] of Object.entries(darkTokens.chart)) {
      expect(
        contrastRatio(color, '#000000'),
        `dark chart.${name} (${color}) on #000000`,
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(color, withAlpha(color, 0.14), '#000000'),
        `dark chart.${name} (${color}) on 14% self-tint over #000000`,
      ).toBeGreaterThanOrEqual(3);
    }

    for (const [index, color] of SERIES_LIGHT.entries()) {
      expect(
        contrastRatio(color, '#FFFFFF'),
        `SERIES_LIGHT[${index}] (${color}) on #FFFFFF`,
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(color, '#F5F5F5'),
        `SERIES_LIGHT[${index}] (${color}) on #F5F5F5`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('defines --finapp-chart-* inside dark and light theme blocks in styles.css, not mode-invariant :root', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../../packages/ui/src/web/styles.css', import.meta.url)),
      'utf8',
    ).replaceAll('\r\n', '\n');

    const rootMatch = /^:root\s*\{([^}]*)\}/.exec(css);
    expect(rootMatch, 'mode-invariant :root block').not.toBeNull();
    expect(rootMatch![1]).not.toContain('--finapp-chart-');

    const darkMatch =
      /:root,\n:root\[data-theme='dark'\],\n\.finapp-ui-root\[data-theme='dark'\]\s*\{([^}]*)\}/.exec(
        css,
      );
    const lightMatch =
      /:root\[data-theme='light'\],\n\.finapp-ui-root\[data-theme='light'\]\s*\{([^}]*)\}/.exec(
        css,
      );
    expect(darkMatch, 'dark theme block').not.toBeNull();
    expect(lightMatch, 'light theme block').not.toBeNull();

    for (const [name, hex] of Object.entries(darkChartPalette)) {
      expect(darkMatch![1]).toContain(`--finapp-chart-${name}: ${hex.toLowerCase()};`);
    }
    for (const [name, hex] of Object.entries(lightChartPalette)) {
      expect(lightMatch![1]).toContain(`--finapp-chart-${name}: ${hex.toLowerCase()};`);
    }
  });
});
