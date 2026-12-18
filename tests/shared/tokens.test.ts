import { describe, expect, it } from 'vitest';
import {
  accentPalette,
  createTokens,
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
});
