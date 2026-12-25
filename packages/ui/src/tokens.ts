export type ThemeMode = 'light' | 'dark';
export type AccentName = 'volt' | 'white' | 'blue';
export type AccentValue = AccentName | `#${string}`;

export const neutralOpacity = {
  white100: '#FFFFFF',
  white80: '#FFFFFFCC',
  white64: '#FFFFFFA3',
  white48: '#FFFFFF7A',
  white32: '#FFFFFF52',
  white20: '#FFFFFF33',
  white12: '#FFFFFF1F',
  white8: '#FFFFFF14',
  white6: '#FFFFFF0F',
  white4: '#FFFFFF0A',
} as const;

export const darkChartPalette = {
  volt: '#B7FF4A',
  blue: '#5B8CFF',
  violet: '#9D7BFF',
  orange: '#FF9A51',
  pink: '#FF6E9C',
  cyan: '#4EDDD0',
  yellow: '#FFD75A',
} as const;

export const lightChartPalette = {
  volt: '#3D6B00',
  blue: '#2563EB',
  violet: '#6D4AFF',
  orange: '#C2510A',
  pink: '#C21E56',
  cyan: '#0E7470',
  yellow: '#8A6500',
} as const;

/** @deprecated Use `tokens.chart` (or `darkChartPalette` / `lightChartPalette`) instead. */
export const chartPalette = darkChartPalette;

export const accentPalette: Record<AccentName, string> = {
  volt: darkChartPalette.volt,
  white: '#FFFFFF',
  blue: darkChartPalette.blue,
};

export function isAccentColor(value: string): value is `#${string}` {
  return /^#[\da-f]{6}$/i.test(value);
}

export function contrastForeground(color: string): string {
  const channels = color
    .match(/[\da-f]{2}/gi)
    ?.map((channel) => Number.parseInt(channel, 16) / 255);
  if (!channels || channels.length !== 3) return '#000000';
  const luminance = channels
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
  return luminance > 0.179 ? '#000000' : '#FFFFFF';
}

function lightThemeAccent(color: string): string {
  if (contrastForeground(color) === '#FFFFFF') return color;
  const channels = color.match(/[\da-f]{2}/gi);
  if (!channels || channels.length !== 3) return color;
  return `#${channels
    .map((channel) =>
      Math.round(Number.parseInt(channel, 16) * 0.55)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();
}

export const layoutTokens = {
  screenX: 20,
  sectionGap: 32,
  sectionGapLarge: 40,
  rowGap: 12,
  controlHeight: 54,
  inputHeight: 56,
  radiusSmall: 10,
  radiusControl: 14,
  radiusCard: 18,
  radiusSheet: 28,
} as const;

export const motionTokens = {
  micro: 120,
  standard: 180,
  sheet: 260,
  screen: 280,
  spring: { damping: 24, stiffness: 280 },
} as const;

export type ThemeTokens = {
  background: string;
  foreground: string;
  foregroundStrong: string;
  foregroundMuted: string;
  foregroundSubtle: string;
  foregroundDisabled: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  primary: string;
  primaryForeground: string;
  controlDisabledBackground: string;
  controlDisabledForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  border: string;
  borderSubtle: string;
  borderControl: string;
  input: string;
  ring: string;
  surfaceRaised: string;
  surfaceSubtle: string;
  overlay: string;
  income: string;
  expense: string;
  positive: string;
  warning: string;
  transfer: string;
  split: string;
  settlement: string;
  chart: Record<keyof typeof darkChartPalette, string>;
};

export function createTokens(mode: ThemeMode = 'dark', accentValue: string = 'volt'): ThemeTokens {
  const isDark = mode === 'dark';
  const background = isDark ? '#000000' : '#FFFFFF';
  const accentName = Object.prototype.hasOwnProperty.call(accentPalette, accentValue)
    ? (accentValue as AccentName)
    : null;
  const savedAccent = accentName
    ? accentPalette[accentName]
    : isAccentColor(accentValue)
      ? accentValue.toUpperCase()
      : accentPalette.volt;
  const lightAccent = !accentName
    ? lightThemeAccent(savedAccent)
    : accentName === 'volt'
      ? '#365D00'
      : accentName === 'blue'
        ? '#315DBB'
        : '#4B5563';
  const primary = isDark ? savedAccent : lightAccent;
  const primaryForeground = contrastForeground(primary);
  const destructive = isDark ? '#FF5C5C' : '#B42318';
  const destructiveForeground = contrastForeground(destructive);
  const foreground = isDark ? '#FFFFFF' : '#000000';
  const inverseOpacity = {
    strong: isDark ? neutralOpacity.white80 : '#000000CC',
    muted: isDark ? neutralOpacity.white64 : '#000000A3',
    subtle: isDark ? neutralOpacity.white48 : '#000000A6',
    disabled: isDark ? neutralOpacity.white32 : '#00000052',
    border: isDark ? neutralOpacity.white12 : '#0000001F',
    borderSubtle: isDark ? neutralOpacity.white8 : '#00000014',
    surfaceRaised: isDark ? neutralOpacity.white6 : '#0000000F',
    surfaceSubtle: isDark ? neutralOpacity.white4 : '#0000000A',
  };

  return {
    background,
    foreground,
    foregroundStrong: inverseOpacity.strong,
    foregroundMuted: inverseOpacity.muted,
    foregroundSubtle: inverseOpacity.subtle,
    foregroundDisabled: inverseOpacity.disabled,
    card: inverseOpacity.surfaceSubtle,
    cardForeground: foreground,
    popover: isDark ? '#111316' : '#F7F7F7',
    popoverForeground: foreground,
    primary,
    primaryForeground,
    controlDisabledBackground: isDark ? '#191919' : '#E4E4E4',
    controlDisabledForeground: isDark ? '#FFFFFFA3' : '#0000007A',
    secondary: foreground,
    secondaryForeground: background,
    muted: inverseOpacity.surfaceRaised,
    mutedForeground: inverseOpacity.subtle,
    accent: primary,
    accentForeground: primaryForeground,
    destructive,
    destructiveForeground,
    border: inverseOpacity.border,
    borderSubtle: inverseOpacity.borderSubtle,
    borderControl: isDark ? '#757575' : '#767676',
    input: inverseOpacity.surfaceSubtle,
    ring: primary,
    surfaceRaised: inverseOpacity.surfaceRaised,
    surfaceSubtle: inverseOpacity.surfaceSubtle,
    overlay: isDark ? '#000000C7' : '#FFFFFFD9',
    income: isDark ? '#4ED37A' : '#116A37',
    expense: isDark ? '#FF6868' : '#B42318',
    positive: isDark ? '#4ED37A' : '#116A37',
    warning: isDark ? darkChartPalette.yellow : '#7A5B00',
    transfer: isDark ? darkChartPalette.yellow : '#7A5B00',
    split: isDark ? '#78A1FF' : '#2B5BB0',
    settlement: isDark ? darkChartPalette.orange : '#9E4912',
    chart: isDark ? darkChartPalette : lightChartPalette,
  };
}

export const lightTokens = createTokens('light');
export const darkTokens = createTokens('dark');

export type TypeVariant =
  | 'hero'
  | 'display'
  | 'title'
  | 'heading'
  | 'bodyLarge'
  | 'body'
  | 'small'
  | 'caption'
  | 'label'
  | 'overline';

export type TypeStyle = {
  fontFamily: string;
  fontWeight: '400' | '500' | '600' | '700';
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
  textTransform?: 'uppercase';
  tone?: 'muted' | 'subtle';
};

/** Shared type scale; native maps it to Text styles, web exposes it as CSS variables. */
/**
 * Font roles. Space Grotesk is the brand face (display, headings, buttons, the logo); Manrope
 * is the reading face for body copy; Source Serif 4 is FinAI's voice in replies.
 * Native family names (expo-google-fonts); the web maps the same roles to CSS variables.
 */
export const fontFamilies = {
  brand: {
    regular: 'SpaceGrotesk_400Regular',
    medium: 'SpaceGrotesk_500Medium',
    semibold: 'SpaceGrotesk_600SemiBold',
    bold: 'SpaceGrotesk_700Bold',
  },
  text: {
    regular: 'Manrope_400Regular',
    medium: 'Manrope_500Medium',
    semibold: 'Manrope_600SemiBold',
    bold: 'Manrope_700Bold',
  },
  ai: {
    regular: 'SourceSerif4_400Regular',
    italic: 'SourceSerif4_400Regular_Italic',
    semibold: 'SourceSerif4_600SemiBold',
  },
} as const;

export const typeScale: Record<TypeVariant, TypeStyle> = {
  hero: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontWeight: '600',
    fontSize: 48,
    lineHeight: 52,
    letterSpacing: -2,
  },
  display: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontWeight: '600',
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -1.3,
  },
  title: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontWeight: '600',
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.9,
  },
  heading: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontWeight: '600',
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.3,
  },
  bodyLarge: {
    fontFamily: 'Manrope_500Medium',
    fontWeight: '500',
    fontSize: 17,
    lineHeight: 24,
  },
  body: { fontFamily: 'Manrope_400Regular', fontWeight: '400', fontSize: 15, lineHeight: 22 },
  small: {
    fontFamily: 'Manrope_400Regular',
    fontWeight: '400',
    fontSize: 13,
    lineHeight: 18,
    tone: 'muted',
  },
  caption: {
    fontFamily: 'Manrope_500Medium',
    fontWeight: '500',
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.2,
    tone: 'subtle',
  },
  label: {
    fontFamily: 'Manrope_600SemiBold',
    fontWeight: '500',
    fontSize: 13,
    lineHeight: 18,
    tone: 'muted',
  },
  overline: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontWeight: '600',
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    tone: 'subtle',
  },
};

/** Spacing steps (4pt grid) for gaps and padding. */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

/**
 * Applies an alpha (0–1) to a #RRGGBB or #RRGGBBAA token colour, for tinted surfaces such as
 * icon tiles and status pills. Non-hex input is returned unchanged.
 */
export function withAlpha(color: string, alpha: number): string {
  const match = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(color);
  if (!match) return color;
  const base = match[2] ? Number.parseInt(match[2], 16) / 255 : 1;
  const value = Math.round(Math.min(1, Math.max(0, alpha * base)) * 255);
  return `#${match[1]!.toUpperCase()}${value.toString(16).padStart(2, '0').toUpperCase()}`;
}
