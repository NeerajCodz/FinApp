import { createRequire } from 'node:module';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GroupExpenseDirectory, type GroupExpenseDirectoryProps } from '@finapp/ui/widgets/groups/expenses/web';
import type { GroupWidgetContext, GroupWidgetSnapshot } from '@finapp/ui/widgets/groups/model';
import { ThemeProvider } from '@finapp/ui/web';
import { formatMinor } from '../../convex/shared/money';
import { GroupExpenseRowContent } from '../../packages/ui/src/finance/web/GroupExpenseRowContent';
import { GroupExpenseTimeline } from '../../packages/ui/src/finance/web/GroupSettleParts';
import { dayLabel } from '../../packages/ui/src/finance/groupSettle';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as { createWindow: (html: string) => Window };
const now = Date.UTC(2027, 0, 1);
const stamp = { scopeKey: 'private-profile-grant-stamp', generation: 'private-read-generation' };
const window = { startAt: 0, endAt: 86_400_000 };
const group = { groupId: 'PRIVATE_GROUP_ID', currency: 'INR', window };
const context: GroupWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', providerSubjectId: 'PRIVATE_VIEWER_ID',
  scope: { kind: 'all-accounts', accountLabel: 'Private account display name', group },
  displayStamp: stamp, scopes: ['groups:read', 'splits:read'],
  membership: {
    proof: 'verified-current-active-group-membership', displayStamp: stamp, groupId: group.groupId,
    viewerUserId: 'PRIVATE_VIEWER_ID', role: 'member', currency: 'INR', checkedAtMs: now - 60, validUntilMs: now + 100,
  },
};
const expense = {
  id: 'PRIVATE_EXPENSE_ID', title: 'Synthetic train ticket', type: 'expense', currency: 'INR',
  amountMinor: '900719925474099301', occurredAt: 0, createdById: 'PRIVATE_CREATOR_ID', version: 9,
  categoryId: 'PRIVATE_CATEGORY_ID', accountId: 'PRIVATE_ACCOUNT_ID',
  items: [{ id: 'PRIVATE_LINE_ID' }],
};
const viewer = { id: 'PRIVATE_VIEWER_ID', displayName: 'Private roster name', role: 'member', joinedAt: 0 };
function page(items: readonly unknown[] = [expense], patch: Partial<GroupWidgetSnapshot> = {}): GroupWidgetSnapshot {
  return {
    resource: 'group-expenses', connection: 'connected', scope: context.scope, displayStamp: stamp,
    groupId: group.groupId, window, status: 'ready', freshness: { status: 'fresh', asOfMs: now - 10 },
    coverage: 'complete', hasMore: false, items: items.map(data => ({ displayStamp: stamp, data })), ...patch,
  };
}
function roster(items: readonly unknown[], patch: Partial<GroupWidgetSnapshot> = {}): GroupWidgetSnapshot {
  const { window: _window, ...base } = page(items);
  return { ...base, resource: 'group-members', ...patch };
}

const props: GroupExpenseDirectoryProps = {
  displayContext: context, expenseSnapshot: page(), memberSnapshot: roster([viewer]), nowMs: now,
  formatMinor, theme: { mode: 'light', accent: 'blue', fontFamily: 'Local Body', brandFontFamily: 'Local Brand' },
};
function render(overrides: Partial<GroupExpenseDirectoryProps> = {}) {
  return renderToStaticMarkup(React.createElement(GroupExpenseDirectory, { ...props, ...overrides }));
}

describe('read-only ordinary group expense rows web view', () => {
  it('uses the actual shared row content with exact reported data, no provider identities or action controls', () => {
    const html = render();
    const shared = renderToStaticMarkup(React.createElement(GroupExpenseRowContent, {
      title: expense.title, secondary: 'Reported at: 1970-01-01 00:00:00.000 UTC · Currency: INR',
      amountText: formatMinor(900719925474099301n, 'INR'),
    }));
    expect(html).toContain(shared);
    for (const label of [
      'All accounts grant · selected group', '1970-01-01 00:00:00.000 UTC inclusive to 1970-01-02 00:00:00.000 UTC exclusive',
      'Observed at: 2026-12-31 23:59:59.990 UTC', 'Posting status is not returned',
      '₹9,00,71,99,25,47,40,993.01', 'Local Body', 'Local Brand',
    ]) expect(html).toContain(label);
    for (const text of ['PRIVATE_', 'Private account display name', 'Private roster name',
      'private-profile-grant-stamp', 'private-read-generation', '<button', '<a ', '<input', '<svg',
      'data-account', 'data-expense-id', 'Pay now', 'Settle up']) expect(html).not.toContain(text);
    expect(html).toContain('--finapp-primary:');
    expect(html).toContain('color-scheme:light');
  });

  it('retains actual original FinApp timeline wrapper, markers, icons, label fallback and original formatter', () => {
    const onOpen = vi.fn();
    const originals = [
      { id: 'a', title: 'Actual detail row', amountMinor: 1000n, currency: 'INR', occurredAt: now - 1000,
        category: 'Actual category hidden', detail: 'Actual detail', color: '#2277DD' },
      { id: 'b', title: 'Actual category row', amountMinor: 1701n, currency: 'INR', occurredAt: now - 86_400_000,
        category: 'Actual category' },
      { id: 'c', title: 'Actual fallback row', amountMinor: 1700n, currency: 'INR', occurredAt: now - 2 * 86_400_000 },
    ];
    const original = renderToStaticMarkup(React.createElement(ThemeProvider, { forcedMode: 'light' },
      React.createElement(GroupExpenseTimeline, {
        expenses: originals,
        joins: [{ userId: 'synthetic-join', name: 'Example member', joinedAt: now - 100 }],
        onOpen,
      })));
    const doc = createWindow('<!doctype html><html><body>' + original + '</body></html>').document;
    const buttons = Array.from(doc.querySelectorAll('button'));
    expect(buttons).toHaveLength(3);
    const secondary = ['Actual detail', 'Actual category', 'Shared expense'];
    originals.forEach((row, i) => {
      const shared = renderToStaticMarkup(React.createElement(GroupExpenseRowContent, {
        title: row.title, secondary: secondary[i]!, amountText: formatMinor(row.amountMinor, row.currency),
      }));
      expect(original).toContain(shared);
      expect(buttons[i]?.textContent).toContain(row.title);
      expect(buttons[i]?.textContent).toContain(secondary[i]);
      expect(buttons[i]?.textContent).toContain(formatMinor(row.amountMinor, row.currency));
      expect(buttons[i]?.querySelector('svg')).not.toBeNull();
    });
    expect(original).not.toContain('Actual category hidden');
    expect(original).toContain('Example member joined');
    expect(doc.body.textContent).toContain(dayLabel(originals[1]!.occurredAt));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows exact partial/unknown/empty/loading states and formatter unavailability with no fake amount', () => {
    const filtered = render({ expenseSnapshot: page([], { coverage: 'page', hasMore: true, status: 'empty' }) });
    expect(filtered).toContain('More returned expense pages are not loaded');
    expect(filtered).not.toContain('No expense rows');
    expect(render({ expenseSnapshot: page([], { coverage: 'unknown' }) }))
      .toContain('Coverage of returned expense pages is unknown');
    const empty = render({ expenseSnapshot: page([], { status: 'empty' }) });
    expect(empty).toContain('No expense rows returned in the complete response');
    expect(empty).not.toContain(expense.title);
    const loading = render({ expenseSnapshot: page([expense], { status: 'loading' }) });
    expect(loading).toContain('aria-busy="true"');
    expect(loading).not.toContain(expense.title);
    const failed = render({ formatMinor: () => { throw new Error('Private formatter failure'); } });
    expect(failed).toContain(expense.title);
    expect(failed).toContain('Reported amount unavailable');
    expect(failed).not.toContain(expense.amountMinor);
    expect(failed).not.toContain('Private formatter failure');
  });

  it('mounted React updates scope/theme and hides denied, roster-contradicted or expired rows without document mutation', async () => {
    const win = createWindow('<!doctype html><html data-theme="host"><body><main></main><aside>Host</aside></body></html>');
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const root = createRoot(main);
    const mount = (overrides: Partial<GroupExpenseDirectoryProps> = {}) => React.act(() =>
      root.render(React.createElement(GroupExpenseDirectory, { ...props, ...overrides })));
    try {
      await mount();
      const light = main.querySelector('section')!.getAttribute('style')!;
      expect(light).toMatch(/color-scheme:\s*light/);
      expect(main.querySelectorAll('li')).toHaveLength(1);
      expect(main.textContent).toContain(expense.title);
      await mount({ theme: { mode: 'dark', accent: '#B558EF', fontFamily: 'Other Body' } });
      const dark = main.querySelector('section')!.getAttribute('style')!;
      expect(dark).not.toBe(light);
      expect(dark).toMatch(/color-scheme:\s*dark/);
      expect(dark).toContain('Other Body');
      expect(main.querySelectorAll('button, a, input, svg')).toHaveLength(0);
      const absent = roster([{ id: 'other', displayName: 'Other member', role: 'owner', joinedAt: 0 }]);
      await mount({ memberSnapshot: absent });
      expect(main.textContent).toContain('Current group expenses are unavailable');
      expect(main.textContent).not.toContain(expense.title);
      expect(main.textContent).not.toContain('Reported window');
      await mount();
      expect(main.querySelectorAll('li')).toHaveLength(1);
      await mount({ nowMs: now + 100 });
      expect(main.querySelectorAll('li')).toHaveLength(0);
      expect(main.textContent).not.toContain(expense.title);
      expect(main.textContent).not.toContain('Reported window');
      await mount({ displayContext: { ...context, scope: { ...context.scope, kind: 'selected-account', accountId: 'private-selected' } } });
      expect(main.textContent).toContain('not supported for the selected account');
      expect(main.textContent).not.toContain('private-selected');
      expect(main.querySelectorAll('li')).toHaveLength(0);
      expect(win.document.documentElement.getAttribute('data-theme')).toBe('host');
      expect(win.document.querySelector('aside')?.textContent).toBe('Host');
      for (const fn of Object.values(storage)) expect(fn).not.toHaveBeenCalled();
    } finally {
      await React.act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
