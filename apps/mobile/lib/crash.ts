/**
 * Mobile crash reporting: the global JS error handler, unhandled promise rejections (Hermes)
 * and error boundaries report through the shared reporter (convex/shared/crashReporter.ts),
 * queued in the kv-store until Convex is reachable. Diagnostics only; see apps/admin/PRIVACY.md.
 */
import { Platform } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { createCrashReporter } from '@convex/shared/crashReporter';
import { COMPONENT_VERSIONS, RELEASE_CHANNEL } from '@convex/shared/version';

/** Facts the reporter reads at capture time; `CrashReporting` keeps them current. */
export const crashLive: {
  route: string;
  online: boolean;
  backend: { version: string; apiVersion: number } | null;
} = { route: '', online: true, backend: null };

function deviceModel(): string {
  const constants = Platform.constants as Record<string, unknown> | undefined;
  if (Platform.OS === 'android') {
    const brand = typeof constants?.Brand === 'string' ? constants.Brand : '';
    const model = typeof constants?.Model === 'string' ? constants.Model : '';
    return `${brand} ${model}`.trim() || 'Android device';
  }
  const idiom = typeof constants?.interfaceIdiom === 'string' ? constants.interfaceIdiom : '';
  return idiom === 'pad' ? 'iPad' : Platform.OS === 'ios' ? 'iPhone' : Platform.OS;
}

const jsEngine =
  typeof (globalThis as { HermesInternal?: unknown }).HermesInternal === 'object'
    ? 'Hermes'
    : 'JSC';

export const crashReporter = createCrashReporter({
  storage: {
    get: (key) => Storage.getItem(key),
    set: (key, value) => Storage.setItem(key, value),
  },
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  appVersion: COMPONENT_VERSIONS.mobile,
  components: { mobile: COMPONENT_VERSIONS.mobile, ui: COMPONENT_VERSIONS.ui },
  environment: () => ({
    osVersion: `${Platform.OS === 'ios' ? 'iOS' : 'Android'} ${String(Platform.Version)}`,
    deviceModel: deviceModel(),
    jsEngine,
    channel: RELEASE_CHANNEL,
    online: crashLive.online,
    route: crashLive.route,
    ...(crashLive.backend
      ? { backendVersion: crashLive.backend.version, apiVersion: crashLive.backend.apiVersion }
      : {}),
  }),
});

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsShape = {
  getGlobalHandler: () => GlobalHandler;
  setGlobalHandler: (h: GlobalHandler) => void;
};

let installed = false;

/** Hooks the global JS error handler and Hermes promise-rejection tracking (once). */
export function installCrashHandlers() {
  if (installed) return;
  installed = true;
  const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsShape }).ErrorUtils;
  if (errorUtils) {
    const previous = errorUtils.getGlobalHandler();
    errorUtils.setGlobalHandler((error, isFatal) => {
      crashReporter.breadcrumb('error', isFatal ? 'fatal' : 'nonfatal');
      crashReporter.capture(error, { kind: 'global' });
      previous(error, isFatal);
    });
  }
  const hermes = (
    globalThis as {
      HermesInternal?: {
        enablePromiseRejectionTracker?: (options: {
          allRejections: boolean;
          onUnhandled: (id: number, error: unknown) => void;
          onHandled?: (id: number) => void;
        }) => void;
      };
    }
  ).HermesInternal;
  hermes?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (_id, error) => {
      if (__DEV__) console.warn('[unhandled promise rejection]', error);
      crashReporter.capture(error ?? 'Unhandled promise rejection', { kind: 'promise' });
    },
    onHandled: () => undefined,
  });
}
