'use client';

import React from 'react';
import { ThemeProvider, useTheme } from '@finapp/ui/web';
import type { AccentValue, ThemeMode } from '@finapp/ui/tokens';

function AccentSync({ accent }: { accent: AccentValue }) {
  const { setAccent } = useTheme();
  React.useEffect(() => setAccent(accent), [accent, setAccent]);
  return null;
}

/**
 * Renders children in a nested ThemeProvider pinned to a mode, carrying over the site accent, so
 * a demo can be previewed in light or dark without changing the whole site.
 */
export function ThemedFrame({
  mode,
  accent,
  children,
}: {
  mode: ThemeMode | 'inherit';
  accent?: AccentValue;
  children: React.ReactNode;
}) {
  const outer = useTheme();
  if (mode === 'inherit') return <>{children}</>;
  return (
    <ThemeProvider forcedMode={mode}>
      <AccentSync accent={accent ?? outer.accent} />
      {children}
    </ThemeProvider>
  );
}
