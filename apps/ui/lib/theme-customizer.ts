import {
  accentPalette,
  contrastForeground,
  createTokens,
  isAccentColor,
  layoutTokens,
  withAlpha,
  type AccentName,
  type ThemeMode,
  type ThemeTokens,
} from '@finapp/ui/tokens';

export type Density = 'compact' | 'standard' | 'comfortable';

export interface CustomThemeConfig {
  mode: ThemeMode;
  /** A named accent (volt, white, blue) or any #RRGGBB colour, like the app's accent setting. */
  accent: AccentName | `#${string}`;
  density: Density;
}

export const DEFAULT_CUSTOM_THEME: CustomThemeConfig = {
  mode: 'dark',
  accent: 'volt',
  density: 'standard',
};

/** The three accents the app offers, plus a few custom examples. */
export const ACCENT_PRESETS: readonly {
  id: string;
  label: string;
  value: AccentName | `#${string}`;
}[] = [
  { id: 'volt', label: 'Volt', value: 'volt' },
  { id: 'white', label: 'White', value: 'white' },
  { id: 'blue', label: 'Blue', value: 'blue' },
  { id: 'violet', label: 'Violet', value: '#9D7BFF' },
  { id: 'orange', label: 'Orange', value: '#FF9A51' },
  { id: 'cyan', label: 'Cyan', value: '#4EDDD0' },
];

export const DENSITY_PROFILES: readonly { value: Density; label: string; scale: number }[] = [
  { value: 'compact', label: 'Compact', scale: 0.85 },
  { value: 'standard', label: 'Standard', scale: 1 },
  { value: 'comfortable', label: 'Comfortable', scale: 1.15 },
];

export function isValidAccent(value: string): value is AccentName | `#${string}` {
  return Object.prototype.hasOwnProperty.call(accentPalette, value) || isAccentColor(value);
}

export function densityScale(density: Density): number {
  return DENSITY_PROFILES.find((profile) => profile.value === density)?.scale ?? 1;
}

/** Layout tokens scaled for a density (radii stay put; spacing and control sizes move). */
export function densityLayout(density: Density) {
  const scale = densityScale(density);
  const scaled = (value: number) => Math.round(value * scale);
  return {
    ...layoutTokens,
    screenX: scaled(layoutTokens.screenX),
    sectionGap: scaled(layoutTokens.sectionGap),
    sectionGapLarge: scaled(layoutTokens.sectionGapLarge),
    rowGap: scaled(layoutTokens.rowGap),
    controlHeight: Math.max(44, scaled(layoutTokens.controlHeight)),
    inputHeight: Math.max(44, scaled(layoutTokens.inputHeight)),
  };
}

export function tokensFor(config: CustomThemeConfig): ThemeTokens {
  return createTokens(config.mode, isValidAccent(config.accent) ? config.accent : 'volt');
}

function luminance(hex: string): number {
  const channels = hex
    .replace('#', '')
    .slice(0, 6)
    .match(/[\da-f]{2}/gi)
    ?.map((channel) => Number.parseInt(channel, 16) / 255);
  if (!channels || channels.length !== 3) return 0;
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG 2.x contrast ratio between two #RRGGBB colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export function getAccentContrastReport(config: CustomThemeConfig) {
  const tokens = tokensFor(config);
  const primary = tokens.primary;
  const onBackground = Number(contrastRatio(primary, tokens.background).toFixed(2));
  const foregroundOnPrimary = Number(contrastRatio(tokens.primaryForeground, primary).toFixed(2));
  return {
    primary,
    primaryForeground: tokens.primaryForeground,
    onBackground,
    foregroundOnPrimary,
    /** Non-text UI (focus rings, chart lines) needs 3:1 against the page. */
    meetsUiContrast: onBackground >= 3,
    /** Button labels on the accent need 4.5:1. */
    meetsTextContrast: foregroundOnPrimary >= 4.5,
    recommendedForeground: contrastForeground(primary),
  };
}

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The `--finapp-*` variables the ThemeProvider writes, for use without React. */
export function tokenCssVariables(tokens: ThemeTokens): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [name, value] of Object.entries(tokens)) {
    if (typeof value === 'string') vars[`--finapp-${kebab(name)}`] = value;
  }
  for (const name of [
    'primary',
    'income',
    'expense',
    'positive',
    'warning',
    'split',
    'settlement',
    'destructive',
  ] as const) {
    vars[`--finapp-${name}-soft`] = withAlpha(tokens[name], 0.14);
  }
  for (const [name, color] of Object.entries(tokens.chart)) vars[`--finapp-chart-${name}`] = color;
  return vars;
}

export function generateCustomThemeCss(config: CustomThemeConfig): string {
  const tokens = tokensFor(config);
  const layout = densityLayout(config.density);
  const lines = Object.entries(tokenCssVariables(tokens)).map(
    ([name, value]) => `  ${name}: ${value};`,
  );
  return `/* FinApp theme: ${config.mode}, accent ${config.accent}, ${config.density} density */
.finapp-ui-root[data-theme='${config.mode}'] {
${lines.join('\n')}
  --finapp-screen-x: ${layout.screenX}px;
  --finapp-row-gap: ${layout.rowGap}px;
  --finapp-section-gap: ${layout.sectionGap}px;
  --finapp-control-height: ${layout.controlHeight}px;
  --finapp-input-height: ${layout.inputHeight}px;
  --finapp-radius-control: ${layout.radiusControl}px;
  --finapp-radius-card: ${layout.radiusCard}px;
}
`;
}

export function generateCustomTokensJson(config: CustomThemeConfig): string {
  const { chart, ...colors } = tokensFor(config);
  return JSON.stringify(
    {
      package: '@finapp/ui',
      mode: config.mode,
      accent: config.accent,
      density: config.density,
      colors,
      chart,
      layout: densityLayout(config.density),
    },
    null,
    2,
  );
}

/** How to apply the same theme in an app with the real ThemeProvider. */
export function generateThemeProviderSnippet(config: CustomThemeConfig): string {
  return `import { ThemeProvider, useTheme } from '@finapp/ui/web';

function ApplyTheme() {
  const { setAppearance, setAccent } = useTheme();
  React.useEffect(() => {
    setAppearance('${config.mode}');
    setAccent('${config.accent}');
  }, [setAppearance, setAccent]);
  return null;
}

export function App({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ApplyTheme />
      {children}
    </ThemeProvider>
  );
}`;
}
