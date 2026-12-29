import { createRequire } from 'node:module';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CategoryDirectory, type CategoryDirectoryProps } from '@finapp/ui/widgets/categories/web';
import type { CategoryBudgetDisplayContext, CategoryBudgetSnapshot } from '@finapp/ui/widgets/categories/model';
import { CategoriesOverview } from '@finapp/ui/finance';
import { ThemeProvider } from '@finapp/ui/web';
import { createTokens } from '@finapp/ui/tokens';
import { CategoryIconView } from '../../packages/ui/src/finance/web/CategoryIconView';
import { formatMinor } from '../../convex/shared/money';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as { createWindow: (html: string) => Window };
const now = Date.UTC(2026, 11, 28, 12);
const displayStamp = { scopeKey: 'synthetic-profile-grant', generation: 'request-one' };
const scope = { kind: 'all-accounts', accountLabel: 'Synthetic profile', month: '2026-12',
  currency: { kind: 'mixed' } } as const;
const context: CategoryBudgetDisplayContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', scope, displayStamp,
  scopes: ['categories:read'],
};
const first = { id: 'RAW_CATEGORY_ID', name: 'Coffee', icon: '☕', monthCurrency: 'USD' };
const second = { id: 'RAW_OTHER_ID', name: 'Transport', monthCurrency: 'INR' };
const page: CategoryBudgetSnapshot = {
  resource: 'categories', connection: 'connected', scope, displayStamp, status: 'ready',
  freshness: { status: 'fresh', asOfMs: now - 10 }, coverage: 'complete', hasMore: false,
  items: [first, second].map(data => ({ displayStamp, data })),
};
const props: CategoryDirectoryProps = {
  categorySnapshot: page, displayContext: context, nowMs: now,
  theme: { mode: 'light', accent: 'blue', fontFamily: 'Local Body', brandFontFamily: 'Local Brand' },
};
function render(overrides: Partial<CategoryDirectoryProps> = {}) {
  return renderToStaticMarkup(React.createElement(CategoryDirectory, { ...props, ...overrides }));
}

describe('read-only FinApp category identity directory', () => {
  it('renders genuine category tile/icon and metadata, with no richer classification, amounts, raw IDs or actions', () => {
    const html = render();
    const fallback = renderToStaticMarkup(React.createElement(CategoryIconView, {
      label: second.name, tokens: createTokens('light', 'blue'),
    }));
    const svg = fallback.match(/<svg[\s\S]*?<\/svg>/)?.[0];
    expect(svg).toBeTruthy();
    expect(html).toContain(svg!);
    for (const text of ['Coffee', '☕', 'Transport', 'Reported valuation currency: USD',
      'Reported valuation currency: INR', 'All returned category identity pages received.',
      'Identity metadata only', 'Synthetic profile', 'Local Body', 'Local Brand']) expect(html).toContain(text);
    for (const text of [first.id, second.id, displayStamp.scopeKey, displayStamp.generation, scope.month,
      'Active categories', 'With monthly limits', '30-day spend', 'Last activity',
      'transactions this month', 'Add category', 'Category analytics', '<button', '<a ', '<input']) {
      expect(html).not.toContain(text);
    }
    expect(html).toContain('--finapp-primary:');
  });

  it('retains real original operational category identity, kind, count, amount, meter and controls', () => {
    const onOpenCategory = vi.fn(), onAddCategory = vi.fn(), onOpenAnalytics = vi.fn();
    const original = renderToStaticMarkup(React.createElement(
      ThemeProvider, { forcedMode: 'light' }, React.createElement(CategoriesOverview, {
        items: [{
          id: 'original-test-id', name: first.name, icon: first.icon, kind: 'expense', currency: 'USD',
          monthSpentMinor: 2000n, monthReceivedMinor: 0n, recentSpendMinor: 1000n,
          transactionCount: 3, monthlyLimitMinor: 10000n, limitAlertPercent: 80,
        }],
        defaultCurrency: 'USD', onOpenCategory, onAddCategory, onOpenAnalytics,
      }),
    ));
    const doc = createWindow('<!doctype html><html><body>' + original + '</body></html>').document;
    const row = Array.from(doc.querySelectorAll('button')).find(button => button.textContent?.includes(first.name));
    expect(row).toBeTruthy();
    const rowText = row?.textContent ?? '';
    for (const text of [first.name, first.icon, 'expense', '3 transactions this month',
      formatMinor(2000n, 'USD'), '20% of ' + formatMinor(10000n, 'USD') + ' limit']) {
      expect(rowText).toContain(text);
    }
    for (const text of ['Category analytics', 'Add category', 'Active categories']) expect(original).toContain(text);
    for (const callback of [onOpenCategory, onAddCategory, onOpenAnalytics]) expect(callback).not.toHaveBeenCalled();
  });

  it('renders partial/complete-empty/metadata loading and rejects unsupported or duplicate rows', () => {
    const partial = render({ categorySnapshot: { ...page, status: 'partial', coverage: 'page', hasMore: true } });
    expect(partial).toContain('More returned pages are not loaded');
    expect(partial).toContain(first.name);
    const empty = render({ categorySnapshot: { ...page, items: [] } });
    expect(empty).toContain('No category identity metadata returned in the complete response');
    expect(empty).not.toContain(first.name);
    const loading = render({ categorySnapshot: { ...page, status: 'loading' } });
    expect(loading).toContain('aria-busy="true"');
    expect(loading).not.toContain(first.name);
    const denied = render({ displayContext: { ...context, scope: { kind: 'selected-account',
      month: scope.month, currency: { kind: 'single', code: 'USD' },
      accountId: 'private-account', accountLabel: 'Wrong scope' } } });
    expect(denied).toContain('not supported for the selected account');
    expect(denied).not.toContain(first.name);
    const duplicate = render({ categorySnapshot: {
      ...page, items: [...page.items, { displayStamp, data: { ...first, name: 'Conflicting label' } }],
    } });
    expect(duplicate).not.toContain(first.name);
    expect(duplicate).not.toContain('Conflicting label');
    expect(duplicate).toContain(second.name);
    expect(duplicate).toContain('may be incomplete');
  });

  it('mounted theme changes remain scoped and stale updates remove old rows', async () => {
    const win = createWindow('<!doctype html><html data-theme="host"><body><main></main><aside>Host</aside></body></html>');
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const root = createRoot(main);
    const mount = (overrides: Partial<CategoryDirectoryProps> = {}) => React.act(() =>
      root.render(React.createElement(CategoryDirectory, { ...props, ...overrides })));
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
      await mount({ categorySnapshot: { ...page, freshness: { status: 'stale' } } });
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
