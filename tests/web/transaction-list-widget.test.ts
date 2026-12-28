import { createRequire } from 'node:module';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  FINANCE_WIDGETS,
  findFinanceWidget,
  TransactionListWidget,
  type TransactionWidgetSnapshot,
  type TransactionWidgetDisplayContext,
} from '@finapp/ui/widgets/web';
import { ThemeProvider } from '@finapp/ui/web';
import { TransactionRow } from '../../packages/ui/src/finance/web/TransactionRow';
import { formatMinor } from '../../convex/shared/money';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as {
  createWindow: (markup: string) => Window & { Event: typeof Event };
};

const displayStamp = {
  scopeKey: 'profile-connection-account-a',
  generation: 'request-a1',
} as const;
const ready = {
  connection: 'connected',
  status: 'ready',
  displayStamp,
  scope: {
    kind: 'selected-account',
    accountId: 'account-a',
    accountLabel: 'Example checking',
    periodLabel: 'December',
    currency: { kind: 'single', code: 'INR' },
  },
  items: [
    {
      id: 'expense',
      accountId: 'account-a',
      displayStamp,
      title: 'Example groceries',
      type: 'expense',
      currency: 'INR',
      amountMinor: '900719925474099301',
      categoryLabel: 'Groceries',
      accountLabel: 'Example checking',
      dateLabel: '28 Dec',
    },
    {
      id: 'refund',
      accountId: 'account-a',
      displayStamp,
      title: 'Example refund',
      type: 'refund',
      currency: 'INR',
      amountMinor: '345',
      dateLabel: '28 Dec',
    },
  ],
  freshness: { status: 'stale', asOfLabel: '28 December' },
  hasMore: true,
} as const satisfies TransactionWidgetSnapshot;

const context = { scope: ready.scope, displayStamp } as const satisfies TransactionWidgetDisplayContext;

function renderWidget(
  snapshot: TransactionWidgetSnapshot,
  displayContext: TransactionWidgetDisplayContext | null = context,
) {
  return renderToStaticMarkup(
    React.createElement(TransactionListWidget, {
      snapshot,
      displayContext,
      theme: { mode: 'light', accent: 'blue' },
      formatMinor,
    }),
  );
}

describe('normal transaction widget', () => {
  it('exports one real controlled React widget and rejects unregistered/prototype-like ids', () => {
    expect(Object.keys(FINANCE_WIDGETS)).toEqual(['transaction-list']);
    expect(findFinanceWidget('transaction-list')?.Component).toBe(TransactionListWidget);
    for (const id of [null, 'account-overview', 'mcp', 'toString', '__proto__']) {
      expect(findFinanceWidget(id)).toBeUndefined();
    }
  });

  it('renders the actual FinApp row values without a theme provider', () => {
    const widget = renderWidget(ready);
    const home = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { forcedMode: 'light' },
        React.createElement(TransactionRow, {
          title: 'Example groceries',
          date: '28 Dec',
          category: 'Groceries',
          account: 'Example checking',
          amountMinor: 900719925474099301n,
          type: 'expense',
          currency: 'INR',
        }),
      ),
    );
    for (const markup of [home, widget]) {
      expect(markup).toContain('Example groceries');
      expect(markup).toContain('28 Dec');
      expect(markup).toContain('-₹9,00,71,99,25,47,40,993.01');
      expect(markup).not.toContain('900719925474099301');
    }
    expect(widget).toContain('Selected account');
    expect(widget).toContain('Example checking');
    expect(widget).toContain('Refund · INR');
    expect(widget).toContain('₹3.45');
    expect(widget).toContain('Data may be out of date');
    expect(widget).toContain('More transactions may be available');
    expect(widget).toContain('--finapp-background:#FFFFFF');
    expect(widget).not.toContain('finapp-ui-root');
    expect(widget).not.toContain('profile-connection-account-a');
    expect(widget).not.toContain('request-a1');
    expect(widget).not.toMatch(/<iframe|<script|mcp-app/i);
  });

  it('keeps empty filtered-page pagination honest and does not leak prior revoked data', () => {
    const empty = renderWidget({ ...ready, items: [] });
    expect(empty).toContain('No transactions on this page; more results may be available.');
    expect(empty).not.toContain('No transactions in this scope.');
    const revoked = renderWidget({
      ...ready,
      connection: 'revoked',
      status: 'unavailable',
    } as unknown as TransactionWidgetSnapshot);
    expect(revoked).toContain('FinApp access has been revoked');
    expect(revoked).not.toContain('Example groceries');
    expect(revoked).not.toContain('Example checking');
    expect(revoked).not.toContain('28 December');
    expect(revoked).not.toContain('9,00,71,99');
  });

  it('hides stale display request data, foreign rows, and invalid scope metadata', () => {
    const later = { ...context, displayStamp: { ...displayStamp, generation: 'request-a3' } };
    const stale = renderWidget(ready, later);
    expect(stale).toContain('Transactions are unavailable for this selection');
    for (const text of ['Example groceries', 'Example checking', '28 December', '₹3.45']) {
      expect(stale).not.toContain(text);
    }
    const invalidContext = { ...context, scope: { ...ready.scope, kind: 'unknown' } };
    const invalid = renderWidget(ready, invalidContext as unknown as TransactionWidgetDisplayContext);
    expect(invalid).not.toContain('Example checking');
    const foreign = renderWidget({
      ...ready,
      items: [
        { ...ready.items[0], accountId: 'account-b', title: 'Foreign private row' },
        { ...ready.items[1], currency: 'USD', title: 'Mismatched private currency' },
      ],
    });
    expect(foreign).not.toContain('Foreign private row');
    expect(foreign).not.toContain('Mismatched private currency');
    expect(foreign).not.toContain('₹3.45');
    expect(foreign).toContain('some transaction data is unavailable');
  });

  it('never serializes arbitrary CSS font or mode values into the widget SSR markup', () => {
    const injected = 'font; background:url(https://example.invalid/leak)';
    const markup = renderToStaticMarkup(
      React.createElement(TransactionListWidget, {
        snapshot: ready,
        displayContext: context,
        theme: { mode: injected, accent: injected, fontFamily: injected, brandFontFamily: injected } as unknown as React.ComponentProps<typeof TransactionListWidget>['theme'],
        formatMinor,
      }),
    );
    expect(markup).not.toContain('example.invalid');
    expect(markup).not.toContain('background:url');
    expect(markup).toContain('color-scheme:dark');
    expect(markup).toContain('Manrope');
    expect(markup).toContain('Space Grotesk');
    const custom = renderToStaticMarkup(
      React.createElement(TransactionListWidget, {
        snapshot: ready,
        displayContext: context,
        theme: { mode: 'light', fontFamily: 'Custom Body, system-ui', brandFontFamily: 'Custom Brand, serif' },
        formatMinor,
      }),
    );
    expect(custom).toContain('Custom Body');
    expect(custom).toContain('Custom Brand');
  });

  it('calls controlled callbacks, clears stale rows and leaves host appearance alone', async () => {
    const win = createWindow(
      '<!doctype html><html data-theme="host"><body><main></main><aside>Host</aside></body></html>',
    );
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const root = createRoot(main);
    const onOpenTransaction = vi.fn();
    const onLoadMore = vi.fn();
    const onRefresh = vi.fn();
    const onReconnect = vi.fn();
    const render = (snapshot: TransactionWidgetSnapshot) =>
      React.act(() =>
        root.render(
          React.createElement(TransactionListWidget, {
            snapshot,
            displayContext: context,
            formatMinor,
            theme: { mode: 'dark', accent: 'volt' },
            onOpenTransaction,
            onLoadMore,
            onRefresh,
            onReconnect,
          }),
        ),
      );
    const click = async (label: string) => {
      const button = Array.from(main.querySelectorAll('button')).find((candidate) =>
        candidate.textContent?.includes(label),
      );
      expect(button).toBeTruthy();
      await React.act(() => {
        button!.dispatchEvent(new win.Event('click', { bubbles: true }));
      });
    };
    try {
      await render(ready);
      await click('Example groceries');
      await click('Load more');
      await click('Refresh');
      expect(onOpenTransaction).toHaveBeenCalledWith('expense');
      expect(onLoadMore).toHaveBeenCalledTimes(1);
      expect(onRefresh).toHaveBeenCalledTimes(1);
      await render({ connection: 'revoked', status: 'unavailable' });
      expect(main.querySelectorAll('li')).toHaveLength(0);
      expect(main.textContent).not.toContain('Example checking');
      await click('Connect FinApp');
      expect(onReconnect).toHaveBeenCalledTimes(1);
      expect(win.document.documentElement.getAttribute('data-theme')).toBe('host');
      expect(win.document.querySelector('aside')?.textContent).toBe('Host');
      for (const fn of Object.values(storage)) expect(fn).not.toHaveBeenCalled();
    } finally {
      await React.act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
