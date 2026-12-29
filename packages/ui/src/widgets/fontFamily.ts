import { isAccentColor, type AccentValue, type ThemeMode } from '../tokens';
import { isOrdinaryRecord, readOwnData } from './data';

const SANS = "'Manrope', system-ui, sans-serif";
const BRAND = "'Space Grotesk', 'Avenir Next', sans-serif";
const generic = new Set([
  'serif', 'sans-serif', 'monospace', 'system-ui', 'ui-serif', 'ui-sans-serif',
  'ui-monospace', 'ui-rounded', 'cursive', 'fantasy', 'emoji', 'math', 'fangsong',
]);

/** FinApp supports named installed font families, not arbitrary CSS expressions or remote fonts. */
function fontFamily(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 240) return fallback;
  const entries = value.split(',');
  if (entries.length > 8) return fallback;
  const result: string[] = [];
  for (const entry of entries) {
    const trimmed = entry.trim();
    const quoted = trimmed.startsWith("'") || trimmed.startsWith('"');
    if (quoted && (trimmed.length < 3 || trimmed.at(-1) !== trimmed[0])) return fallback;
    const name = quoted ? trimmed.slice(1, -1) : trimmed;
    // Rebuild CSS from a bounded font name, not the caller's raw style text.
    if (name.trim() !== name || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u.test(name))
      return fallback;
    const lower = name.toLowerCase();
    result.push(!quoted && generic.has(lower) ? lower : `'${name}'`);
  }
  return result.join(', ');
}

export function resolveWidgetTheme(theme: unknown): {
  mode: ThemeMode;
  accent: AccentValue;
  fontFamily: string;
  brandFontFamily: string;
} {
  const value = isOrdinaryRecord(theme) ? theme : {};
  const accent = readOwnData(value, 'accent');
  return {
    mode: readOwnData(value, 'mode') === 'light' ? 'light' : 'dark',
    accent:
      typeof accent === 'string' &&
      (accent === 'volt' || accent === 'white' || accent === 'blue' || isAccentColor(accent))
        ? accent
        : 'volt',
    fontFamily: fontFamily(readOwnData(value, 'fontFamily'), SANS),
    brandFontFamily: fontFamily(readOwnData(value, 'brandFontFamily'), BRAND),
  };
}
