'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import {
  createTokens,
  darkTokens,
  lightTokens,
  withAlpha,
  type AccentValue,
  type ThemeMode,
  type ThemeTokens,
} from '../tokens';

type Appearance = ThemeMode | 'system';
type ThemeContextValue = {
  appearance: Appearance;
  setAppearance: (appearance: Appearance) => void;
  accent: AccentValue;
  setAccent: (accent: AccentValue) => void;
  tokens: ThemeTokens;
  isDark: boolean;
};

const APPEARANCE_KEY = 'finapp.appearance.mode.v1';
const THEME_COLORS: Record<ThemeMode, string> = {
  dark: darkTokens.background,
  light: lightTokens.background,
};
const ThemeContext = createContext<ThemeContextValue | null>(null);
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function readSavedAppearance(): Appearance {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem(APPEARANCE_KEY);
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'dark';
  } catch {
    return 'dark';
  }
}

function updateThemeColorMeta(color: string) {
  if (typeof document === 'undefined') return;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  if (metas.length > 0) {
    metas.forEach((meta) => meta.setAttribute('content', color));
    return;
  }
  if (!document.head) return;
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = color;
  document.head.appendChild(meta);
}

/**
 * Only emit dynamic accent overrides inline; base light and dark mode tokens come from CSS
 * selectors (`:root[data-theme='...']` and `.finapp-ui-root[data-theme='...']`) so pre-paint
 * theme styles apply before hydration without inline dark-palette overrides.
 */
function accentVariables(
  tokens: ThemeTokens,
  accent: AccentValue,
): React.CSSProperties | undefined {
  if (accent === 'volt') return undefined;
  return {
    '--finapp-primary': tokens.primary,
    '--finapp-primary-foreground': tokens.primaryForeground,
    '--finapp-accent': tokens.accent,
    '--finapp-accent-foreground': tokens.accentForeground,
    '--finapp-ring': tokens.ring,
    '--finapp-primary-soft': withAlpha(tokens.primary, 0.14),
  } as React.CSSProperties;
}

export function ThemeProvider({
  children,
  forcedMode,
  syncDocumentRoot = false,
}: {
  children: React.ReactNode;
  forcedMode?: ThemeMode;
  syncDocumentRoot?: boolean;
}) {
  // Keep the server and first client render identical; storage is read after hydration.
  const [appearance, updateAppearance] = useState<Appearance>('dark');
  const [accent, updateAccent] = useState<AccentValue>('volt');
  const [systemIsDark, setSystemIsDark] = useState(true);
  const [hydrated, setHydrated] = useState(false);

  useIsomorphicLayoutEffect(() => {
    updateAppearance(readSavedAppearance());
    const media =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    setSystemIsDark(media?.matches ?? true);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (
      appearance !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    )
      return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = (event: MediaQueryListEvent | MediaQueryList) => setSystemIsDark(event.matches);
    update(media);
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', update);
      return () => media.removeEventListener('change', update);
    }
    media.addListener(update);
    return () => media.removeListener(update);
  }, [appearance]);

  const setAppearance = useCallback((next: Appearance) => {
    updateAppearance(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(APPEARANCE_KEY, next);
      } catch {
        // Appearance still changes for this session when storage is unavailable.
      }
    }
  }, []);
  const setAccent = useCallback((next: AccentValue) => updateAccent(next), []);
  const isDark = forcedMode
    ? forcedMode === 'dark'
    : appearance === 'system'
      ? systemIsDark
      : appearance === 'dark';
  const mode: ThemeMode = isDark ? 'dark' : 'light';

  useIsomorphicLayoutEffect(() => {
    if (!syncDocumentRoot || typeof document === 'undefined') return;
    if (!forcedMode && !hydrated) return;
    const root = document.documentElement;
    root.setAttribute('data-theme', mode);
    root.setAttribute('data-appearance', forcedMode ?? appearance);
    root.style.colorScheme = mode;
    updateThemeColorMeta(THEME_COLORS[mode]);
  }, [syncDocumentRoot, forcedMode, hydrated, mode, appearance]);

  const tokens = useMemo(() => createTokens(mode, accent), [accent, mode]);
  const style = useMemo(() => accentVariables(tokens, accent), [tokens, accent]);
  const contextValue = useMemo(
    () => ({ appearance, setAppearance, accent, setAccent, tokens, isDark }),
    [appearance, setAppearance, accent, setAccent, tokens, isDark],
  );
  // When syncing document root without a forced mode, omit data-theme/data-appearance until
  // hydrated so SSR and first client render match and inherit pre-paint :root[data-theme].
  const rootTheme = forcedMode ?? (syncDocumentRoot && !hydrated ? undefined : mode);
  const rootAppearance = forcedMode ?? (syncDocumentRoot && !hydrated ? undefined : appearance);

  return (
    <ThemeContext.Provider value={contextValue}>
      <div
        className="finapp-ui-root"
        data-theme={rootTheme}
        data-appearance={rootAppearance}
        style={style}
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}
