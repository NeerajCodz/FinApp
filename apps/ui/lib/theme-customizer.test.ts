import { describe, expect, it } from 'vitest';
import { createTokens, layoutTokens } from '@finapp/ui/tokens';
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
    expect(css).toMatch(/--finapp-control-height: \d+px;/);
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
