import { createRequire } from 'node:module';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RecurringScheduleDirectory, type RecurringScheduleDirectoryProps } from '@finapp/ui/widgets/recurring/web';
import type { FinanceRecurringContext, FinanceRecurringSnapshot } from '@finapp/ui/widgets/recurring/model';
import { RecurringIndexView } from '@finapp/ui/finance';
import { ThemeProvider } from '@finapp/ui/web';
import { formatMinor } from '../../convex/shared/money';
import { RecurringRowIdentity } from '../../packages/ui/src/finance/web/RecurringRowIdentity';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as { createWindow: (html: string) => Window };
const now = Date.UTC(2027, 0, 1, 0, 30);
const stamp = { scopeKey: 'synthetic-scope', generation: 'read-one' };
const context: FinanceRecurringContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  providerSubjectId: 'provider-private-id', grantReceiptId: 'private-grant-receipt',
  checkedAtMs: now - 60, validUntilMs: now + 100,
  scope: { kind: 'all-accounts', accountLabel: 'Synthetic profile' },
  displayStamp: stamp, scopes: ['recurring:read'],
};
const rule = {
  id: 'PRIVATE_RULE_ID', name: 'Monthly example', frequency: 'monthly', interval: 2,
  nextOccurrence: Date.UTC(2026, 11, 31, 23, 50), endDate: Date.UTC(2027, 0, 2, 5),
  enabled: true, autoCreate: false,
};
type Page = Extract<FinanceRecurringSnapshot, { status: 'ready' | 'partial' }>;
const page: Page = {
  source: 'finapp-rest-get-recurring', connection: 'connected', scope: 'all-accounts',
  providerSubjectId: context.providerSubjectId, grantReceiptId: context.grantReceiptId,
  displayStamp: stamp, status: 'ready', coverage: 'all-returned-pages', hasMore: false,
  freshness: { status: 'fresh', asOfMs: now - 10, validUntilMs: now + 50 },
  rows: [{ displayStamp: stamp, data: rule }],
};
const props: RecurringScheduleDirectoryProps = {
  displayContext: context, snapshot: page, nowMs: now,
  theme: { mode: 'light', accent: 'blue', fontFamily: 'Local Body', brandFontFamily: 'Local Brand' },
};
function render(overrides: Partial<RecurringScheduleDirectoryProps> = {}) {
  return renderToStaticMarkup(React.createElement(RecurringScheduleDirectory, { ...props, ...overrides }));
}

describe('read-only recurring schedule directory', () => {
  it('renders actual shared identity/cadence with exact reported metadata and no action or id', () => {
    const html = render();
    const identity = renderToStaticMarkup(React.createElement(RecurringRowIdentity, { title: rule.name }));
    expect(identity).toContain(rule.name);
    const svg = identity.match(/<svg[\s\S]*?<\/svg>/)?.[0];
    expect(svg).toBeTruthy();
    expect(html).toContain(svg!);
    for (const text of [rule.name, 'Every 2 months', 'Reported next: 2026-12-31 23:50:00.000 UTC',
      'Reported end: 2027-01-02 05:00:00.000 UTC', 'Enabled flag: Yes', 'Auto-create flag: No',
      'Lifecycle status is not returned', 'All accounts grant', 'Synthetic profile']) expect(html).toContain(text);
    for (const text of ['PRIVATE_RULE_ID', 'provider-private-id', 'private-grant-receipt',
      'synthetic-scope', 'read-one', 'Monthly expenses', 'Open Monthly example', 'Pause', 'Resume',
      'Create reminder', 'Add reminder', '<button', '<a ', '<input']) expect(html).not.toContain(text);
    expect(html).toContain('--finapp-primary:');
    expect(html).toContain('Local Body');
    expect(html).toContain('Local Brand');
  });

  it('keeps original operational identity, amount, cadence and control wrapper in the actual normal screen', () => {
    const onOpen = vi.fn(), onToggle = vi.fn(), onCreate = vi.fn(async () => false);
    const original = renderToStaticMarkup(React.createElement(
      ThemeProvider, { forcedMode: 'light' },
      React.createElement(RecurringIndexView, {
        rules: [{
          ...rule, nextOccurrence: now + 86400000,
          template: { type: 'expense', amountMinor: '1000', currency: 'USD', accountId: 'a', categoryId: 'c' },
        }],
        accounts: [{ id: 'a', name: 'Synthetic account', currency: 'USD' }],
        categories: [{ id: 'c', name: 'Synthetic category' }],
        onOpen, onToggle, onCreate,
      }),
    ));
    for (const text of [rule.name, 'Recurring expense', 'Synthetic category', 'Synthetic account',
      'Every 2 months', 'Open Monthly example', 'Pause Monthly example', 'Add recurring reminder',
      'Monthly expenses']) expect(original).toContain(text);
    const originalDocument = createWindow('<!doctype html><html><body>' + original + '</body></html>').document;
    const originalRow = originalDocument.querySelector('button[aria-label="Open Monthly example"]');
    expect(originalRow?.textContent).toContain('−' + formatMinor(1000n, 'USD'));
    expect(onOpen).not.toHaveBeenCalled();
    expect(onToggle).not.toHaveBeenCalled();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('preserves partial/empty/loading/denied states and prevents earlier row rendering', () => {
    const partial = render({ snapshot: { ...page, coverage: 'page', status: 'partial', hasMore: true } });
    expect(partial).toContain('More returned pages are not loaded');
    expect(partial).toContain(rule.name);
    const empty = render({ snapshot: { ...page, rows: [] } });
    expect(empty).toContain('No schedule metadata returned in the complete response');
    expect(empty).not.toContain(rule.name);
    const loading = render({ snapshot: { ...page, status: 'loading' } });
    expect(loading).toContain('aria-busy="true"');
    expect(loading).not.toContain(rule.name);
    const denied = render({ displayContext: { ...context, scope: {
      kind: 'selected-account', accountIds: ['selected-id'], accountLabel: 'wrong-scope',
    } } });
    expect(denied).toContain('not supported for the selected account');
    expect(denied).not.toContain(rule.name);
    expect(denied).not.toContain('wrong-scope');
  });

  it('mounted updates change only scoped presentation and hide stale observations', async () => {
    const win = createWindow('<!doctype html><html data-theme="host"><body><main></main><aside>Host</aside></body></html>');
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const root = createRoot(main);
    const mount = (overrides: Partial<RecurringScheduleDirectoryProps> = {}) => React.act(() =>
      root.render(React.createElement(RecurringScheduleDirectory, { ...props, ...overrides })));
    try {
      await mount();
      const initial = main.querySelector('section')!;
      const light = initial.getAttribute('style')!;
      expect(light).toMatch(/color-scheme:\s*light/);
      expect(main.querySelectorAll('li')).toHaveLength(1);
      await mount({ theme: { mode: 'dark', accent: '#B558EF', fontFamily: 'Other Body' } });
      const dark = main.querySelector('section')!.getAttribute('style')!;
      expect(dark).not.toBe(light);
      expect(dark).toMatch(/color-scheme:\s*dark/);
      expect(dark).toContain('Other Body');
      expect(main.querySelectorAll('button, a, input')).toHaveLength(0);
      await mount({ nowMs: now + 50 });
      expect(main.textContent).not.toContain(rule.name);
      expect(main.querySelectorAll('li')).toHaveLength(0);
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
