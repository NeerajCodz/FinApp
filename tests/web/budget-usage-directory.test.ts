import { createRequire } from 'node:module';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BudgetUsageDirectory, type BudgetUsageDirectoryProps } from '@finapp/ui/widgets/budgets/web';
import type { CategoryBudgetDisplayContext, CategoryBudgetSnapshot } from '@finapp/ui/widgets/categories/model';
import { ThemeProvider } from '@finapp/ui/web';
import { createTokens } from '@finapp/ui/tokens';
import { HomeCategoryLimits } from '../../packages/ui/src/home/web/HomeCategoryLimits';
import type { HomeDashboardData } from '../../packages/ui/src/home/model';
import { MeterView } from '../../packages/ui/src/charts/web/MeterView';
// Exact canonical #518 source required in the composed consumer/test fixture.
import { formatMinor } from '../../convex/shared/money';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as { createWindow: (html: string) => Window };
const now = Date.UTC(2026, 11, 28, 12), startAt = Date.UTC(2026, 11, 1), endAt = Date.UTC(2027, 0, 1);
const displayStamp = { scopeKey: 'synthetic-profile-grant', generation: 'request-one' };
const scope = { kind: 'all-accounts', accountLabel: 'Synthetic profile', month: '2026-12',
  currency: { kind: 'mixed' } } as const;
const context: CategoryBudgetDisplayContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', scope,
  displayStamp, scopes: ['budgets:read'],
};
const first = {
  categoryId: 'RAW_BUDGET_ID', name: 'Food budget', icon: '☕', currency: 'USD',
  limitMinor: '10000', spentMinor: '2000', remainingMinor: '8000',
  percentUsed: 20, alertPercent: 80, status: 'normal', startAt, endAt,
};
const page: CategoryBudgetSnapshot = {
  resource: 'budgets', connection: 'connected', scope, displayStamp, status: 'ready',
  freshness: { status: 'fresh', asOfMs: now - 10 }, coverage: 'complete', hasMore: false,
  items: [{ displayStamp, data: first }],
};
const props: BudgetUsageDirectoryProps = {
  budgetSnapshot: page, displayContext: context, nowMs: now, formatMinor,
  theme: { mode: 'light', accent: 'blue', fontFamily: 'Local Body', brandFontFamily: 'Local Brand' },
};
const render = (overrides: Partial<BudgetUsageDirectoryProps> = {}) =>
  renderToStaticMarkup(React.createElement(BudgetUsageDirectory, { ...props, ...overrides }));

describe('controlled budget usage directory using actual MeterView', () => {
  it('renders reported amount labels and exact shared decorative meter with no raw IDs/actions', () => {
    const html = render();
    const leaf = renderToStaticMarkup(React.createElement(MeterView, {
      value: 2000, max: 10000, decorative: true, thin: true,
      model: { widthPercent: '20%', color: createTokens('light', 'blue').income },
    }));
    expect(html).toContain(leaf);
    for (const text of [first.name, '☕', 'Reported currency: USD', 'Reported UTC month: 2026-12',
      'Limit', 'Net spent', 'Remaining', formatMinor(10000n, 'USD'), formatMinor(2000n, 'USD'),
      formatMinor(8000n, 'USD'), 'Usage: 20%', 'Reported status: Normal', 'Local Body', 'Local Brand']) {
      expect(html).toContain(text);
    }
    for (const text of [first.categoryId, displayStamp.scopeKey, displayStamp.generation,
      '<button', '<a ', '<input', 'role="meter"']) expect(html).not.toContain(text);
  });

  it('renders actual at-limit and over distinctions, hides meter/copy for invalid or failed formatting', () => {
    const at = { ...first, spentMinor: '10000', remainingMinor: '0', percentUsed: 100, status: 'exceeded' };
    const over = { ...first, spentMinor: '11001', remainingMinor: '-1001', percentUsed: 110.01, status: 'exceeded' };
    const atHtml = render({ budgetSnapshot: { ...page, items: [{ displayStamp, data: at }] } });
    expect(atHtml).toContain('Reported status: At limit');
    expect(atHtml).not.toContain('Over limit');
    const overHtml = render({ budgetSnapshot: { ...page, items: [{ displayStamp, data: over }] } });
    expect(overHtml).toContain('Reported status: Over limit');
    expect(overHtml).toContain('Usage: 110.01%');
    expect(overHtml).toMatch(/width:\s*100%/);
    const failed = render({ formatMinor: () => { throw Error('format unavailable'); } });
    expect(failed).toContain('Amounts and usage unavailable');
    for (const text of ['<dl', 'width:20%', 'Usage: 20%', 'Reported status: Normal']) expect(failed).not.toContain(text);
  });

  it('leaves original HomeCategoryLimits operational wrapper, actual text and Meter behavior unchanged', () => {
    const onOpenCategory = vi.fn(), onSeeAllCategories = vi.fn();
    const data: HomeDashboardData = {
      balanceMinor: null, spentMinor: 0n, incomeMinor: 0n, netMinor: 0n,
      upcomingBillsMinor: 0n, upcomingBillsCount: 0, cashFlow: [],
      cashFlowRanges: { week: [], month: [], year: [] },
      categoryLimits: [{ id: 'original-id', name: first.name, icon: first.icon,
        spentMinor: 2000n, limitMinor: 10000n, currency: 'USD', alertPercent: 80 }],
      upcomingBills: [], goals: [], categories: [], groups: [], transactions: [],
    };
    const html = renderToStaticMarkup(React.createElement(
      ThemeProvider, { forcedMode: 'light' }, React.createElement(HomeCategoryLimits, {
        data, currency: 'USD', onOpenCategory, onSeeAllCategories,
      }),
    ));
    const doc = createWindow('<!doctype html><html><body>' + html + '</body></html>').document;
    const row = doc.querySelector('button.finance-home-budget');
    expect(row?.textContent).toContain(first.name);
    expect(row?.textContent).toContain('20%');
    expect(row?.textContent).toContain(formatMinor(2000n, 'USD') + ' of ' + formatMinor(10000n, 'USD'));
    expect(row?.innerHTML).toMatch(/width:\s*20%/);
    expect(onOpenCategory).not.toHaveBeenCalled();
    expect(onSeeAllCategories).not.toHaveBeenCalled();
  });

  it('mounted custom theme is local, stale updates clear rows, complete/partial/loading remain distinct', async () => {
    const win = createWindow('<!doctype html><html data-theme="host"><body><main></main><aside>Host</aside></body></html>');
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const root = createRoot(main);
    const mount = (overrides: Partial<BudgetUsageDirectoryProps> = {}) => React.act(() =>
      root.render(React.createElement(BudgetUsageDirectory, { ...props, ...overrides })));
    try {
      await mount();
      const light = main.querySelector('section')!.getAttribute('style')!;
      expect(light).toMatch(/color-scheme:\s*light/);
      expect(main.querySelectorAll('li')).toHaveLength(1);
      await mount({ theme: { mode: 'dark', accent: '#B558EF', fontFamily: 'Other Body' } });
      const dark = main.querySelector('section')!.getAttribute('style')!;
      expect(dark).not.toBe(light);
      expect(dark).toMatch(/color-scheme:\s*dark/);
      expect(dark).toContain('Other Body');
      await mount({ budgetSnapshot: { ...page, status: 'partial', coverage: 'page', hasMore: true } });
      expect(main.textContent).toContain('More returned budget pages are not loaded');
      await mount({ budgetSnapshot: { ...page, items: [] } });
      expect(main.textContent).toContain('No budget rows returned in the complete response');
      await mount({ budgetSnapshot: { ...page, status: 'loading' } });
      expect(main.querySelector('section')!.getAttribute('aria-busy')).toBe('true');
      await mount({ budgetSnapshot: { ...page, freshness: { status: 'stale' } } });
      expect(main.querySelectorAll('li')).toHaveLength(0);
      expect(main.textContent).not.toContain(first.name);
      expect(main.textContent).toContain('earlier rows are hidden');
      expect(main.querySelectorAll('button, a, input')).toHaveLength(0);
      expect(win.document.documentElement.getAttribute('data-theme')).toBe('host');
      expect(win.document.querySelector('aside')?.textContent).toBe('Host');
      for (const fn of Object.values(storage)) expect(fn).not.toHaveBeenCalled();
    } finally {
      await React.act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
