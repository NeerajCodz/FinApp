import React from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Device from 'expo-device';
import Storage from 'expo-sqlite/kv-store';
import { useConvexAuth, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { PRODUCT_VERSION } from '@convex/shared/version';
import { updateRequired } from '@finapp/ui/version';
import { updateDestination } from '@/components/updateDestination';
import { PREFS_KEY, checkForUpdate, readCache, type KeyValueStore } from '@/lib/updates/checker';
import {
  EMPTY_PREFS,
  parsePrefs,
  promptDecision,
  skipVersion,
  snooze,
  updateStatus,
  type LatestRelease,
  type PromptDecision,
  type PromptPrefs,
  type UpdateStatus,
} from '@/lib/updates/model';

const store: KeyValueStore = {
  getItem: (key) => Storage.getItem(key),
  setItem: (key, value) => Storage.setItem(key, value),
};

type UpdateContextValue = {
  currentVersion: string;
  release: LatestRelease | null;
  /** From the backend's minimum mobile version; null while unknown. */
  required: boolean | null;
  status: UpdateStatus;
  /** What the automatic prompt would show now (ignores whether the app is ready for it). */
  decision: PromptDecision;
  /** True after "Check for updates" found a newer version: show the sheet regardless of snooze. */
  sheetRequested: boolean;
  /** Runs a check; `force` ignores the six-hour throttle. `ok` is false offline or rate-limited. */
  check: (force?: boolean) => Promise<ManualCheck>;
  openUpdate: () => void;
  later: () => void;
  skip: () => void;
  requestSheet: () => void;
  closeSheet: () => void;
};

type ManualCheck = { release: LatestRelease | null; ok: boolean };

const UpdateContext = React.createContext<UpdateContextValue | null>(null);

export function useAppUpdate(): UpdateContextValue {
  const value = React.useContext(UpdateContext);
  if (!value) throw new Error('useAppUpdate must be used inside UpdateProvider.');
  return value;
}

function nativePlatform(): 'android' | 'ios' {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

function deviceAbis(): string[] {
  try {
    return Device.supportedCpuArchitectures ?? [];
  } catch {
    return [];
  }
}

/**
 * Knows whether a newer FinApp release exists (GitHub releases, checked at most every six
 * hours) and whether this build is still supported (the backend's minimum version).
 */
export function UpdateProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const backend = useQuery(api.system.info, isAuthenticated ? {} : 'skip');
  const required = updateRequired('mobile', backend);
  const [release, setRelease] = React.useState<LatestRelease | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [checkedOnce, setCheckedOnce] = React.useState(false);
  const [prefs, setPrefs] = React.useState<PromptPrefs>(EMPTY_PREFS);
  const [sheetRequested, setSheetRequested] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());
  const inFlight = React.useRef<Promise<ManualCheck> | null>(null);

  const check = React.useCallback((force = false) => {
    if (inFlight.current && !force) return inFlight.current;
    setChecking(true);
    const run = checkForUpdate({ store, fetch, now: Date.now(), force })
      .then((result) => {
        setRelease(result.cache.release);
        if (result.ok || result.cache.lastSuccessAt !== null) setCheckedOnce(true);
        return { release: result.cache.release, ok: result.ok };
      })
      .catch(() => ({ release: null, ok: false }))
      .finally(() => {
        setNow(Date.now());
        setChecking(false);
        if (inFlight.current === run) inFlight.current = null;
      });
    inFlight.current = run;
    return run;
  }, []);

  React.useEffect(() => {
    let active = true;
    void Promise.all([readCache(store), store.getItem(PREFS_KEY).catch(() => null)]).then(
      ([cache, storedPrefs]) => {
        if (!active) return;
        setRelease((current) => current ?? cache.release);
        if (cache.lastSuccessAt !== null) setCheckedOnce(true);
        setPrefs(parsePrefs(storedPrefs));
        void check();
      },
    );
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      setNow(Date.now());
      void check();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [check]);

  const savePrefs = React.useCallback((next: PromptPrefs) => {
    setPrefs(next);
    void store.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  const openUpdate = React.useCallback(() => {
    const url = updateDestination(nativePlatform(), {
      currentVersion: PRODUCT_VERSION,
      release,
      abis: deviceAbis(),
    });
    void Linking.openURL(url).catch(() => undefined);
  }, [release]);

  const value = React.useMemo<UpdateContextValue>(() => {
    const decision = promptDecision({
      currentVersion: PRODUCT_VERSION,
      release,
      required,
      prefs,
      now,
    });
    return {
      currentVersion: PRODUCT_VERSION,
      release,
      required,
      status: updateStatus({
        currentVersion: PRODUCT_VERSION,
        release,
        required,
        checking,
        checkedOnce,
      }),
      decision,
      sheetRequested,
      check,
      openUpdate,
      later: () => {
        setSheetRequested(false);
        savePrefs(snooze(prefs, Date.now()));
      },
      skip: () => {
        setSheetRequested(false);
        if (release) savePrefs(skipVersion(prefs, release.version));
      },
      requestSheet: () => setSheetRequested(true),
      closeSheet: () => setSheetRequested(false),
    };
  }, [
    check,
    checkedOnce,
    checking,
    now,
    openUpdate,
    prefs,
    release,
    required,
    savePrefs,
    sheetRequested,
  ]);

  return <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>;
}
