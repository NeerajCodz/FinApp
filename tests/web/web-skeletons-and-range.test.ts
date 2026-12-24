import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CardListSkeleton,
  DashboardSkeleton,
  ListSkeleton,
  ShellSkeleton,
  ThemeProvider,
} from '@finapp/ui/web';
import {
  isTransactionRangeCovered,
  recordTransactionRangeCoverage,
} from '../../apps/web/lib/offline/repository';

const { useBrowserSync } = vi.hoisted(() => ({
  useBrowserSync: vi.fn(),
}));

vi.mock('../../apps/web/lib/offline/BrowserSyncProvider', () => ({
  useBrowserSync,
}));

import {
  isRangeWithinSyncWindow,
  useWebTransactionRange,
  type WebTransactionRangeState,
} from '../../apps/web/lib/offline/hooks';

const repoRoot = resolve(process.cwd(), '../..');
const DAY_MS = 86_400_000;

function renderWithTheme(element: React.ReactElement) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

function createHookHarness<T>(useHook: () => T) {
  const states: unknown[] = [];
  let stateIndex = 0;
  let effectCallbacks: (() => void | (() => void))[] = [];
  let cleanups: (() => void)[] = [];
  let latest!: T;

  function render() {
    stateIndex = 0;
    effectCallbacks = [];
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      const idx = stateIndex++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      const setter = (next: unknown) => {
        states[idx] =
          typeof next === 'function' ? (next as (prev: unknown) => unknown)(states[idx]) : next;
      };
      return [states[idx], setter];
    }) as typeof React.useState);
    const useEffectSpy = vi.spyOn(React, 'useEffect').mockImplementation((callback) => {
      effectCallbacks.push(callback);
    });
    const useCallbackSpy = vi
      .spyOn(React, 'useCallback')
      .mockImplementation(((fn: unknown) => fn) as typeof React.useCallback);
    try {
      function Host() {
        latest = useHook();
        return null;
      }
      renderToStaticMarkup(React.createElement(Host));
    } finally {
      useStateSpy.mockRestore();
      useEffectSpy.mockRestore();
      useCallbackSpy.mockRestore();
    }
    return latest;
  }

  function runEffects() {
    for (const cleanup of cleanups) cleanup();
    cleanups = [];
    for (const callback of effectCallbacks) {
      const cleanup = callback();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
  }

  function unmount() {
    for (const cleanup of cleanups) cleanup();
    cleanups = [];
  }

  return {
    render,
    runEffects,
    unmount,
    get current() {
      return latest;
    },
  };
}

async function flushAsync() {
  for (let i = 0; i < 8; i += 1) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
  }
}

describe('shared web skeleton primitives', () => {
  it('renders ShellSkeleton with accessible status role and label', () => {
    const markup = renderWithTheme(React.createElement(ShellSkeleton));
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-label="Loading workspace"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('finapp-skeleton');
  });

  it('renders DashboardSkeleton matching Home sections and optional status strip', () => {
    const markup = renderWithTheme(
      React.createElement(DashboardSkeleton, {
        status: React.createElement('div', { role: 'status' }, 'Syncing transactions for Aug 27…'),
      }),
    );
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-label="Loading dashboard"');
    expect(markup).toContain('Total balance');
    expect(markup).toContain('Spent this period');
    expect(markup).toContain('Income this period');
    expect(markup).toContain('Net cash flow');
    expect(markup).toContain('Recent transactions');
    expect(markup).toContain('Recurring');
    expect(markup).toContain('Category limits');
    expect(markup).toContain('Syncing transactions for Aug 27…');
  });

  it('renders CardListSkeleton and ListSkeleton with progressbar role and custom labels', () => {
    const cardMarkup = renderWithTheme(
      React.createElement(CardListSkeleton, { cards: 2, rows: 3, label: 'Loading analytics' }),
    );
    expect(cardMarkup).toContain('role="progressbar"');
    expect(cardMarkup).toContain('aria-label="Loading analytics"');
    expect(cardMarkup).toContain('aria-busy="true"');

    const listMarkup = renderWithTheme(
      React.createElement(ListSkeleton, { rows: 3, avatar: false, label: 'Loading deleted items' }),
    );
    expect(listMarkup).toContain('role="progressbar"');
    expect(listMarkup).toContain('aria-label="Loading deleted items"');
    expect(listMarkup).toContain('aria-busy="true"');
  });
});

describe('useWebTransactionRange', () => {
  const now = Date.UTC(2026, 7, 27, 12, 0, 0);

  it('identifies ranges inside vs outside the local syncWindow', () => {
    expect(isRangeWithinSyncWindow(now - 5 * DAY_MS, 30, now)).toBe(true);
    expect(isRangeWithinSyncWindow(now - 31 * DAY_MS, 30, now)).toBe(false);
    expect(isRangeWithinSyncWindow(now - 500 * DAY_MS, 'all', now)).toBe(true);
  });

  it('does not call fetchTransactionRange for ranges within the 30-day syncWindow', async () => {
    const fetchTransactionRange = vi.fn().mockResolvedValue(undefined);
    useBrowserSync.mockReturnValue({
      userId: 'user-1',
      isConnected: true,
      syncWindow: 30,
      fetchTransactionRange,
    });
    const startAt = now - 10 * DAY_MS;
    const endAt = now - 9 * DAY_MS;

    const harness = createHookHarness<WebTransactionRangeState>(() =>
      useWebTransactionRange(startAt, endAt, { now }),
    );
    const initial = harness.render();
    expect(initial.covered).toBe(true);
    expect(initial.offlineTruncated).toBe(false);
    harness.runEffects();
    await flushAsync();
    const after = harness.render();
    expect(fetchTransactionRange).not.toHaveBeenCalled();
    expect(after.covered).toBe(true);
    expect(after.refreshing).toBe(false);
    harness.unmount();
  });

  it('fetches older custom ranges when online, records coverage, and avoids refetching', async () => {
    const fetchTransactionRange = vi.fn().mockResolvedValue(undefined);
    useBrowserSync.mockReturnValue({
      userId: 'user-range-1',
      isConnected: true,
      syncWindow: 30,
      fetchTransactionRange,
    });
    const startAt = now - 60 * DAY_MS;
    const endAt = now - 59 * DAY_MS;

    const harness = createHookHarness<WebTransactionRangeState>(() =>
      useWebTransactionRange(startAt, endAt, { now }),
    );
    harness.render();
    harness.runEffects();
    await flushAsync();
    const loaded = harness.render();
    expect(fetchTransactionRange).toHaveBeenCalledTimes(1);
    expect(fetchTransactionRange).toHaveBeenCalledWith(startAt, endAt);
    expect(loaded.covered).toBe(true);
    expect(loaded.refreshing).toBe(false);
    expect(loaded.offlineTruncated).toBe(false);
    expect(await isTransactionRangeCovered('user-range-1', startAt, endAt)).toBe(true);
    harness.unmount();

    // A second mount for the same covered window must not refetch.
    const second = createHookHarness<WebTransactionRangeState>(() =>
      useWebTransactionRange(startAt, endAt, { now }),
    );
    second.render();
    second.runEffects();
    await flushAsync();
    const secondState = second.render();
    expect(fetchTransactionRange).toHaveBeenCalledTimes(1);
    expect(secondState.covered).toBe(true);
    second.unmount();
  });

  it('flags offlineTruncated when an older range is not covered and the browser is offline', async () => {
    const fetchTransactionRange = vi.fn().mockResolvedValue(undefined);
    useBrowserSync.mockReturnValue({
      userId: 'user-offline',
      isConnected: false,
      syncWindow: 30,
      fetchTransactionRange,
    });
    const startAt = now - 90 * DAY_MS;
    const endAt = now - 89 * DAY_MS;

    const harness = createHookHarness<WebTransactionRangeState>(() =>
      useWebTransactionRange(startAt, endAt, { now }),
    );
    harness.render();
    harness.runEffects();
    await flushAsync();
    const state = harness.render();
    expect(fetchTransactionRange).not.toHaveBeenCalled();
    expect(state.offlineTruncated).toBe(true);
    expect(state.covered).toBe(false);
    expect(state.error).toBeNull();
    harness.unmount();
  });

  it('treats previously cached older ranges as covered even while offline', async () => {
    const startAt = now - 90 * DAY_MS;
    const endAt = now - 89 * DAY_MS;
    await recordTransactionRangeCoverage('user-cached-offline', startAt, endAt);
    const fetchTransactionRange = vi.fn().mockResolvedValue(undefined);
    useBrowserSync.mockReturnValue({
      userId: 'user-cached-offline',
      isConnected: false,
      syncWindow: 30,
      fetchTransactionRange,
    });

    const harness = createHookHarness<WebTransactionRangeState>(() =>
      useWebTransactionRange(startAt, endAt, { now }),
    );
    harness.render();
    harness.runEffects();
    await flushAsync();
    const state = harness.render();
    expect(fetchTransactionRange).not.toHaveBeenCalled();
    expect(state.covered).toBe(true);
    expect(state.offlineTruncated).toBe(false);
    harness.unmount();
  });

  it('surfaces fetch errors and recovers when retry() is called', async () => {
    const fetchTransactionRange = vi
      .fn()
      .mockRejectedValueOnce(new Error('NETWORK_ERROR'))
      .mockResolvedValueOnce(undefined);
    useBrowserSync.mockReturnValue({
      userId: 'user-retry',
      isConnected: true,
      syncWindow: 30,
      fetchTransactionRange,
    });
    const startAt = now - 75 * DAY_MS;
    const endAt = now - 74 * DAY_MS;

    const harness = createHookHarness<WebTransactionRangeState>(() =>
      useWebTransactionRange(startAt, endAt, { now }),
    );
    harness.render();
    harness.runEffects();
    await flushAsync();
    const failed = harness.render();
    expect(failed.error).toBeTruthy();
    expect(failed.covered).toBe(false);

    failed.retry();
    harness.render();
    harness.runEffects();
    await flushAsync();
    const recovered = harness.render();
    expect(fetchTransactionRange).toHaveBeenCalledTimes(2);
    expect(recovered.error).toBeNull();
    expect(recovered.covered).toBe(true);
    harness.unmount();
  });
});

describe('finance routes replace bare loading text with shared skeletons', () => {
  it('uses shared skeletons instead of bare text loaders across analytics, breakdown, account, and trash', () => {
    const analytics = readFileSync(
      join(repoRoot, 'apps/web/app/(finance)/analytics/screen.tsx'),
      'utf8',
    );
    expect(analytics).not.toContain('Loading analytics…');
    expect(analytics).not.toContain('Loading categories…');
    expect(analytics).not.toContain('Loading recurring payments…');
    expect(analytics).not.toContain('Loading groups…');
    expect(analytics).toContain('<CardListSkeleton');
    expect(analytics).toContain('<ListSkeleton');

    const breakdown = readFileSync(
      join(repoRoot, 'apps/web/app/(finance)/analytics/breakdown/[dimension]/screen.tsx'),
      'utf8',
    );
    expect(breakdown).not.toContain('Loading breakdown…');
    expect(breakdown).toContain('<CardListSkeleton');

    const account = readFileSync(
      join(repoRoot, 'apps/web/app/(finance)/account/[id]/screen.tsx'),
      'utf8',
    );
    expect(account).not.toContain('Loading account…');
    expect(account).toContain('<CardListSkeleton');

    const trash = readFileSync(join(repoRoot, 'apps/web/app/(finance)/trash/screen.tsx'), 'utf8');
    expect(trash).not.toContain('>Loading…<');
    expect(trash).toContain('<ListSkeleton');
  });
});
