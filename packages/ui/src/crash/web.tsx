'use client';

/**
 * Browser crash reporting for the web app and the admin console: window errors, unhandled
 * promise rejections and error boundaries go through the shared reporter
 * (convex/shared/crashReporter.ts), which scrubs, rate-limits and queues offline in
 * localStorage. `CrashBridge` connects it to Convex once the app's providers are up.
 */
import { useEffect } from 'react';
import {
  createCrashReporter,
  type CrashPayload,
  type CrashReporter,
} from '@convex/shared/crashReporter';

type BackendInfo = { version: string; apiVersion: number } | null | undefined;

const live: { route: string; backend: BackendInfo } = { route: '', backend: undefined };

function browserFacts() {
  if (typeof navigator === 'undefined') return {};
  const ua = navigator.userAgent;
  const os = /Windows NT ([\d.]+)/.exec(ua)
    ? `Windows ${/Windows NT ([\d.]+)/.exec(ua)![1]}`
    : /Android ([\d.]+)/.exec(ua)
      ? `Android ${/Android ([\d.]+)/.exec(ua)![1]}`
      : /(iPhone|iPad); CPU (?:iPhone )?OS ([\d_]+)/.exec(ua)
        ? `iOS ${/OS ([\d_]+)/.exec(ua)![1]!.replace(/_/g, '.')}`
        : /Mac OS X ([\d_]+)/.exec(ua)
          ? `macOS ${/Mac OS X ([\d_]+)/.exec(ua)![1]!.replace(/_/g, '.')}`
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Unknown OS';
  const browser = /Edg\/(\d+)/.exec(ua)
    ? `Edge ${/Edg\/(\d+)/.exec(ua)![1]}`
    : /Firefox\/(\d+)/.exec(ua)
      ? `Firefox ${/Firefox\/(\d+)/.exec(ua)![1]}`
      : /Chrome\/(\d+)/.exec(ua)
        ? `Chrome ${/Chrome\/(\d+)/.exec(ua)![1]}`
        : /Version\/(\d+).*Safari/.exec(ua)
          ? `Safari ${/Version\/(\d+)/.exec(ua)![1]}`
          : 'Browser';
  const engine = /Firefox\//.test(ua)
    ? 'SpiderMonkey'
    : /Chrome\/|Edg\//.test(ua)
      ? 'V8'
      : /Safari\//.test(ua)
        ? 'JavaScriptCore'
        : 'unknown';
  const mobile = /Mobi|Android|iPhone|iPad/.test(ua);
  return {
    osVersion: os,
    deviceModel: `${browser} (${mobile ? 'mobile' : 'desktop'})`,
    jsEngine: engine,
  };
}

const localStorageAdapter = {
  get(key: string) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Private mode or full storage: reports for this session only.
    }
  },
};

/**
 * Creates the reporter and installs `window.onerror` / `unhandledrejection` handlers (once,
 * in the browser). Call at module scope in the app.
 */
export function createWebCrashReporter(options: {
  platform: 'web' | 'admin';
  appVersion: string;
  components?: Record<string, string>;
  channel?: string;
}): CrashReporter {
  const facts = browserFacts();
  const reporter = createCrashReporter({
    storage: localStorageAdapter,
    platform: options.platform,
    appVersion: options.appVersion,
    ...(options.components ? { components: options.components } : {}),
    environment: () => ({
      ...facts,
      ...(options.channel ? { channel: options.channel } : {}),
      online: typeof navigator === 'undefined' ? true : navigator.onLine,
      route: live.route || (typeof window === 'undefined' ? '' : window.location.pathname),
      ...(live.backend
        ? { backendVersion: live.backend.version, apiVersion: live.backend.apiVersion }
        : {}),
    }),
  });
  if (typeof window !== 'undefined') {
    const marker = '__finappCrashHandlers';
    const target = window as unknown as Record<string, boolean>;
    if (!target[marker]) {
      target[marker] = true;
      window.addEventListener('error', (event) => {
        // Resource load errors (img/script) have no `error`; skip them.
        if (event.error) reporter.capture(event.error, { kind: 'global' });
      });
      window.addEventListener('unhandledrejection', (event) => {
        reporter.capture(event.reason ?? 'Unhandled promise rejection', { kind: 'promise' });
      });
      window.addEventListener('online', () => {
        reporter.breadcrumb('net', 'online');
        void reporter.flush();
      });
      window.addEventListener('offline', () => reporter.breadcrumb('net', 'offline'));
    }
  }
  return reporter;
}

/**
 * Connects the reporter to Convex (flushing anything queued), records navigation breadcrumbs
 * and keeps the backend version for skew detection. Render it inside the Convex provider.
 */
export function CrashBridge({
  reporter,
  send,
  route,
  backend,
}: {
  reporter: CrashReporter;
  send: (payload: CrashPayload) => Promise<unknown>;
  route: string;
  backend: BackendInfo;
}) {
  useEffect(() => {
    reporter.setSender(send);
    return () => reporter.setSender(null);
  }, [reporter, send]);
  useEffect(() => {
    live.route = route;
    reporter.breadcrumb('nav', route);
  }, [reporter, route]);
  useEffect(() => {
    live.backend = backend;
  }, [backend]);
  return null;
}
