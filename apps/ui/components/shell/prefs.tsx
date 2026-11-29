'use client';

import React from 'react';
import { useTheme } from '@finapp/ui/web';
import type { AccentValue } from '@finapp/ui/tokens';
import { isValidAccent, type Density } from '@/lib/theme-customizer';

const ACCENT_KEY = 'finapp-ui.accent.v1';
const DENSITY_KEY = 'finapp-ui.density.v1';

type Prefs = {
  density: Density;
  setDensity: (density: Density) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean | ((open: boolean) => boolean)) => void;
};

const PrefsContext = React.createContext<Prefs | null>(null);

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Preferences still apply for this visit when storage is blocked.
  }
}

/**
 * Showcase preferences on top of the real ThemeProvider: the accent and density persist across
 * visits (the ThemeProvider already persists light, dark or system).
 */
export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const { accent, setAccent } = useTheme();
  const [density, updateDensity] = React.useState<Density>('standard');
  const [searchOpen, setSearchOpen] = React.useState(false);
  const restored = React.useRef(false);

  React.useEffect(() => {
    const savedAccent = read(ACCENT_KEY);
    if (savedAccent && isValidAccent(savedAccent)) setAccent(savedAccent as AccentValue);
    const savedDensity = read(DENSITY_KEY);
    if (savedDensity === 'compact' || savedDensity === 'comfortable') updateDensity(savedDensity);
    restored.current = true;
  }, [setAccent]);

  React.useEffect(() => {
    if (restored.current) write(ACCENT_KEY, accent);
  }, [accent]);

  const setDensity = React.useCallback((next: Density) => {
    updateDensity(next);
    write(DENSITY_KEY, next);
  }, []);

  const value = React.useMemo(
    () => ({ density, setDensity, searchOpen, setSearchOpen }),
    [density, setDensity, searchOpen],
  );

  return (
    <PrefsContext.Provider value={value}>
      <div className="sc-app" data-density={density}>
        {children}
      </div>
    </PrefsContext.Provider>
  );
}

export function usePrefs(): Prefs {
  const value = React.useContext(PrefsContext);
  if (!value) throw new Error('usePrefs must be used inside PrefsProvider');
  return value;
}
