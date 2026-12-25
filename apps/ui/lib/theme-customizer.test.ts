import { describe, expect, it } from 'vitest';
import {
  createTokens,
  darkChartPalette,
  darkTokens,
  layoutTokens,
  lightChartPalette,
  lightTokens,
} from '@finapp/ui/tokens';
import {
  DEFAULT_CUSTOM_THEME,
  contrastRatio,
  densityLayout,
  densityScale,
  generateCustomThemeCss,
  generateCustomTokensJson,
  generateThemeProviderSnippet,
  getAccentContrastReport,
  isValidAccent,
  tokenCssVariables,
  tokensFor,
} from './theme-customizer';

describe('theme customizer', () => {
  it('computes WCAG contrast ratios', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 1);
  });

  it('accepts the named accents and #RRGGBB only', () => {
    expect(isValidAccent('volt')).toBe(true);
    expect(isValidAccent('#9d7bff')).toBe(true);
    expect(isValidAccent('red')).toBe(false);
    expect(isValidAccent('#abc')).toBe(false);
  });

  it('uses the same tokens as the app', () => {
    expect(tokensFor({ mode: 'light', accent: 'blue', density: 'standard' })).toEqual(
      createTokens('light', 'blue'),
    );
    // Invalid input falls back to volt instead of producing broken colours.
    expect(tokensFor({ mode: 'dark', accent: '#zz' as `#${string}`, density: 'standard' })).toEqual(
      createTokens('dark', 'volt'),
    );
  });

  it('scales spacing and control sizes with density but keeps 44px touch targets', () => {
    expect(densityScale('standard')).toBe(1);
    expect(densityLayout('standard')).toEqual(layoutTokens);
    const compact = densityLayout('compact');
    expect(compact.rowGap).toBeLessThan(layoutTokens.rowGap);
    expect(compact.controlHeight).toBeGreaterThanOrEqual(44);
    expect(compact.radiusCard).toBe(layoutTokens.radiusCard);
    expect(densityLayout('comfortable').sectionGap).toBeGreaterThan(layoutTokens.sectionGap);
  });

  it('reports accent contrast for the resolved primary', () => {
    const dark = getAccentContrastReport(DEFAULT_CUSTOM_THEME);
    expect(dark.primary).toBe('#B7FF4A');
    expect(dark.meetsUiContrast).toBe(true);
    expect(dark.meetsTextContrast).toBe(true);
    const light = getAccentContrastReport({ ...DEFAULT_CUSTOM_THEME, mode: 'light' });
    expect(light.primary).toBe('#365D00');
  });

  it('exports CSS variables matching the ThemeProvider names', () => {
    const vars = tokenCssVariables(createTokens('dark', 'volt'));
    expect(vars['--finapp-primary']).toBe('#B7FF4A');
    expect(vars['--finapp-foreground-muted']).toBe('#FFFFFFA3');
    expect(vars['--finapp-primary-soft']).toMatch(/^#B7FF4A/);
    expect(vars['--finapp-chart-volt']).toBe('#B7FF4A');
    const css = generateCustomThemeCss({ mode: 'light', accent: '#9D7BFF', density: 'compact' });
    expect(css).toContain(".finapp-ui-root[data-theme='light']");
    expect(css).toContain('--finapp-background: #FFFFFF;');
    expect(css).toContain(`--finapp-chart-volt: ${lightChartPalette.volt};`);
    expect(css).toMatch(/--finapp-control-height: \d+px;/);

    const lightVars = tokenCssVariables(createTokens('light', 'volt'));
    for (const [name, hex] of Object.entries(lightChartPalette)) {
      expect(lightVars[`--finapp-chart-${name}`]).toBe(hex);
      expect(css).toContain(`--finapp-chart-${name}: ${hex};`);
    }
  });

  it('meets WCAG 2.2 SC 1.4.11 (3:1) contrast for light and dark chart palettes', () => {
    const blend = (fgHex: string, alpha: number, bgHex: string): string => {
      const parse = (hex: string) =>
        hex
          .replace('#', '')
          .match(/[\da-f]{2}/gi)!
          .map((c) => Number.parseInt(c, 16));
      const fg = parse(fgHex);
      const bg = parse(bgHex);
      const mixed = fg.map((channel, i) => Math.round(channel * alpha + bg[i]! * (1 - alpha)));
      return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
    };

    expect(lightTokens.chart).toEqual(lightChartPalette);
    expect(darkTokens.chart).toEqual(darkChartPalette);

    for (const [name, color] of Object.entries(lightTokens.chart)) {
      expect(
        contrastRatio(color, '#FFFFFF'),
        `light chart.${name} on #FFFFFF`,
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(color, '#F5F5F5'),
        `light chart.${name} on #F5F5F5`,
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(color, '#F0F0F0'),
        `light chart.${name} on #F0F0F0`,
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(color, blend(color, 0.14, '#F5F5F5')),
        `light chart.${name} on 14% tint over #F5F5F5`,
      ).toBeGreaterThanOrEqual(3);
    }

    for (const [name, color] of Object.entries(darkTokens.chart)) {
      expect(
        contrastRatio(color, '#000000'),
        `dark chart.${name} on #000000`,
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(color, blend(color, 0.14, '#000000')),
        `dark chart.${name} on 14% tint over #000000`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('exports JSON and a ThemeProvider snippet', () => {
    const json = JSON.parse(generateCustomTokensJson(DEFAULT_CUSTOM_THEME));
    expect(json.package).toBe('@finapp/ui');
    expect(json.colors.primary).toBe('#B7FF4A');
    expect(json.chart.volt).toBe('#B7FF4A');
    expect(json.layout.controlHeight).toBe(layoutTokens.controlHeight);
    expect(generateThemeProviderSnippet({ ...DEFAULT_CUSTOM_THEME, accent: 'blue' })).toContain(
      "setAccent('blue')",
    );
  });
});
