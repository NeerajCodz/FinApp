'use client';

import React from 'react';
import { normalizeCurrencyCode } from './activeCurrency';

export type ActiveCurrencyContextValue = {
  activeCurrency: string | null;
  setActiveCurrency: (currency: string | null) => void;
};

const ActiveCurrencyContext = React.createContext<ActiveCurrencyContextValue | null>(null);

/**
 * Session-scoped active viewing currency shared across Home, Activity, and Transactions.
 * Resets automatically when `userId` changes and never mutates `profile.defaultCurrency`.
 */
export function ActiveCurrencyProvider({
  userId,
  children,
}: {
  userId?: string | null;
  children: React.ReactNode;
}) {
  const [activeCurrency, setActiveCurrencyState] = React.useState<string | null>(null);
  const previousUserId = React.useRef<string | null | undefined>(userId);

  React.useEffect(() => {
    if (previousUserId.current !== userId) {
      previousUserId.current = userId;
      setActiveCurrencyState(null);
    }
  }, [userId]);

  const setActiveCurrency = React.useCallback((currency: string | null) => {
    setActiveCurrencyState(currency === null ? null : (normalizeCurrencyCode(currency) ?? null));
  }, []);

  const value = React.useMemo(
    () => ({ activeCurrency, setActiveCurrency }),
    [activeCurrency, setActiveCurrency],
  );

  return <ActiveCurrencyContext.Provider value={value}>{children}</ActiveCurrencyContext.Provider>;
}

export function useActiveCurrency(): ActiveCurrencyContextValue {
  const context = React.useContext(ActiveCurrencyContext);
  const [fallbackCurrency, setFallbackCurrency] = React.useState<string | null>(null);

  const setFallback = React.useCallback((currency: string | null) => {
    setFallbackCurrency(currency === null ? null : (normalizeCurrencyCode(currency) ?? null));
  }, []);

  if (context) return context;
  return { activeCurrency: fallbackCurrency, setActiveCurrency: setFallback };
}
