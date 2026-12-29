import { createRequire } from 'node:module';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GoalTargetDirectory, type GoalTargetDirectoryProps } from '@finapp/ui/widgets/goals/web';
import type { GoalWidgetContext, GoalWidgetSnapshot } from '@finapp/ui/widgets/goals/model';
import { ThemeProvider } from '@finapp/ui/web';
import { GoalsOverviewScreen } from '../../packages/ui/src/finance/web/GoalsOverviewScreen';
import { GoalRowBalance, GoalRowIdentity } from '../../packages/ui/src/finance/web/GoalRowContent';
import { formatTransactionDate } from '../../packages/ui/src/finance/datetime';
import { formatMinor } from '../../convex/shared/money';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as { createWindow: (html: string) => Window };
const now = Date.UTC(2027, 0, 7, 12);
const day = 86_400_000;
const displayStamp = { scopeKey: 'synthetic-goal-profile-grant', generation: 'request-one' };
const scope = {
  kind: 'all-accounts', accountLabel: 'Synthetic profile', currency: { kind: 'mixed' },
  contributionWindow: { startAt: now - 10 * day, endAt: now - day },
} as const;
const context: GoalWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', scope, displayStamp,
  scopes: ['goals:read'],
};
const exact = 9_007_199_254_740_993n;
const first = {
  id: 'RAW_GOAL_ID', name: 'Example travel', currency: 'INR',
  targetAmountMinor: exact.toString(), monthlyContributionMinor: '0', targetDate: 0,
};
const second = {
  id: 'RAW_OTHER_GOAL_ID', name: 'Example books', currency: 'USD',
  targetAmountMinor: '1255', completedAt: now - day,
};
const page: GoalWidgetSnapshot = {
  connection: 'connected', resource: 'goals', scope, displayStamp,
  status: 'ready', freshness: { status: 'fresh', asOfMs: now - 5 },
  coverage: 'complete', hasMore: false, items: [first, second].map(data => ({ displayStamp, data })),
};
const props: GoalTargetDirectoryProps = {
  displayContext: context, goalsSnapshot: page, nowMs: now,
  theme: { mode: 'light', accent: 'blue', fontFamily: 'Local Body', brandFontFamily: 'Local Brand' },
};
function render(overrides: Partial<GoalTargetDirectoryProps> = {}) {
  return renderToStaticMarkup(React.createElement(GoalTargetDirectory, { ...props, ...overrides }));
}

describe('controlled goal targets using original FinApp row components', () => {
  it('renders the genuine identity and balance cells, exact targets, zero plan, no private IDs, icons or actions', () => {
    const html = render();
    const identity = renderToStaticMarkup(React.createElement(GoalRowIdentity, {
      name: first.name, status: 'Completion not reported', dateSuffix: ' · Target date: 1970-01-01 UTC',
    }));
    const balance = renderToStaticMarkup(React.createElement(GoalRowBalance, {
      primary: 'Target (INR): ' + formatMinor(exact, 'INR'), secondary: 'Monthly plan (INR): ' + formatMinor(0n, 'INR'),
    }));
    expect(html).toContain(identity);
    expect(html).toContain(balance);
    for (const text of [first.name, second.name, 'Completion recorded: 2027-01-06 UTC',
      'Monthly plan (USD): Unavailable', 'All returned goal metadata pages received.', 'Synthetic profile',
      'Local Body', 'Local Brand', 'Goal metadata and monthly plans only']) expect(html).toContain(text);
    for (const text of [first.id, second.id, displayStamp.scopeKey, displayStamp.generation, 'Achieved', 'Past target date',
      'Total saved', 'Milestones reached', 'Add goal', '<button', '<a ', '<input', '<svg']) expect(html).not.toContain(text);
    expect(html).toContain('--finapp-primary:');
  });

  it('keeps original actionable overview goal row, status, note, amount copy, progress, icons and controls', () => {
    const onOpen = vi.fn(), onAdd = vi.fn(), onRetry = vi.fn(), onSetCurrency = vi.fn(), onAnalytics = vi.fn();
    const date = now - day;
    const timeSpy = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const original = renderToStaticMarkup(React.createElement(
        ThemeProvider, { forcedMode: 'light' }, React.createElement(GoalsOverviewScreen, {
          goals: [{
            id: 'synthetic-original-goal', name: first.name, saved: 250n, target: 1000n, currency: 'INR',
            percent: 25, completed: false, targetDate: date, monthlyContributionMinor: 100n,
            notes: 'Original goal note', goalType: 'Original goal type',
          }],
          totalSaved: 250n, currencyCount: 1, loading: false, connected: true, defaultCurrency: 'INR',
          onOpen, onAdd, onRetry, onSetCurrency, onAnalytics,
        }),
      ));
      const doc = createWindow('<!doctype html><html><body>' + original + '</body></html>').document;
      const row = Array.from(doc.querySelectorAll('button')).find(button => button.textContent?.includes(first.name));
      expect(row).toBeTruthy();
      expect(row?.querySelector('svg')).toBeTruthy();
      for (const text of [first.name, 'Past target date · ' + formatTransactionDate(date, false, 'UTC'),
        'Original goal note', formatMinor(250n, 'INR'), 'of ' + formatMinor(1000n, 'INR'),
        '25% saved', formatMinor(750n, 'INR') + ' left']) expect(row?.textContent).toContain(text);
      expect(row?.textContent).not.toContain('Original goal type');
      for (const text of ['Add goal', 'Goal analytics', 'Total saved', 'Planned contributions', 'Milestones reached']) {
        expect(original).toContain(text);
      }
      for (const fn of [onOpen, onAdd, onRetry, onSetCurrency, onAnalytics]) expect(fn).not.toHaveBeenCalled();
    } finally {
      timeSpy.mockRestore();
    }
  });

  it('renders honest paging, complete empty, pending and withheld states', () => {
    const partial = render({ goalsSnapshot: { ...page, status: 'partial', coverage: 'page', hasMore: true } });
    expect(partial).toContain('More returned goal pages are not loaded');
    expect(partial).toContain(first.name);
    const empty = render({ goalsSnapshot: { ...page, items: [] } });
    expect(empty).toContain('No goal metadata returned in the complete response');
    expect(empty).not.toContain(first.name);
    const pending = render({ goalsSnapshot: { ...page, status: 'loading' } });
    expect(pending).toContain('aria-busy="true"');
    expect(pending).not.toContain(first.name);
    const denied = render({ displayContext: { ...context, scope: {
      ...scope, kind: 'selected-account', accountId: 'private-selected', currency: { kind: 'single', code: 'INR' },
    } } });
    expect(denied).toContain('not supported for the selected account');
    expect(denied).not.toContain(first.name);
    const duplicate = render({ goalsSnapshot: { ...page, items: [...page.items, { displayStamp, data: { ...first, name: 'Conflict' } }] } });
    expect(duplicate).not.toContain(first.name);
    expect(duplicate).not.toContain('Conflict');
    expect(duplicate).toContain(second.name);
    expect(duplicate).toContain('may be incomplete');
  });

  it('mounted theme changes stay local and stale context removes prior rows', async () => {
    const win = createWindow('<!doctype html><html data-theme="host"><body><main></main><aside>Host</aside></body></html>');
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const root = createRoot(main);
    const mount = (overrides: Partial<GoalTargetDirectoryProps> = {}) => React.act(() =>
      root.render(React.createElement(GoalTargetDirectory, { ...props, ...overrides })));
    try {
      await mount();
      const light = main.querySelector('section')!.getAttribute('style')!;
      expect(light).toMatch(/color-scheme:\s*light/);
      expect(main.querySelectorAll('li')).toHaveLength(2);
      await mount({ theme: { mode: 'dark', accent: '#B558EF', fontFamily: 'Other Body' } });
      const dark = main.querySelector('section')!.getAttribute('style')!;
      expect(dark).not.toBe(light);
      expect(dark).toMatch(/color-scheme:\s*dark/);
      expect(dark).toContain('Other Body');
      expect(main.querySelectorAll('button, a, input')).toHaveLength(0);
      await mount({ goalsSnapshot: { ...page, freshness: { status: 'stale' } } });
      expect(main.querySelectorAll('li')).toHaveLength(0);
      expect(main.textContent).not.toContain(first.name);
      expect(main.textContent).toContain('earlier rows are hidden');
      expect(win.document.documentElement.getAttribute('data-theme')).toBe('host');
      expect(win.document.querySelector('aside')?.textContent).toBe('Host');
      for (const fn of Object.values(storage)) expect(fn).not.toHaveBeenCalled();
    } finally {
      await React.act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
