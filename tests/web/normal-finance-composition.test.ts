import { createRequire } from 'node:module';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FINANCE_WIDGET_CATALOG } from '@finapp/ui/widgets/catalog';
import { FINANCE_WIDGETS, TransactionListWidget, type TransactionListWidgetProps } from '@finapp/ui/widgets/web';
import { buildTransactionWidgetModel } from '@finapp/ui/widgets/transactions/model';
import { buildGroupWidgetModel } from '@finapp/ui/widgets/groups/model';
import { GroupExpenseDirectory, type GroupExpenseDirectoryProps } from '@finapp/ui/widgets/groups/expenses/web';
import { formatMinor } from '@finapp/ui/finance/money';
import { formatMinor as canonical } from '../../convex/shared/money';
import {
  amountMinor, contradictoryRoster, groupContext, groupPage, groupTitle,
  nowMs, roster, transactionContext, transactionPage, transactionTitle,
} from '../fixtures/normal-finance-composition';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as {
  createWindow: (markup: string) => Window & { Event: typeof Event };
};
const personalProps: TransactionListWidgetProps = {
  snapshot: transactionPage, displayContext: transactionContext, formatMinor,
  theme: { mode: 'light', accent: 'blue', fontFamily: 'Personal Body', brandFontFamily: 'Personal Brand' },
};
const sharingProps: GroupExpenseDirectoryProps = {
  displayContext: groupContext, expenseSnapshot: groupPage, memberSnapshot: roster, nowMs, formatMinor,
  theme: { mode: 'dark', accent: '#14532D', fontFamily: 'Shared Body', brandFontFamily: 'Shared Brand' },
};
function pair(personal: Partial<TransactionListWidgetProps> = {}, shared: Partial<GroupExpenseDirectoryProps> = {}) {
  return React.createElement(React.Fragment, null,
    React.createElement(TransactionListWidget, { ...personalProps, ...personal }),
    React.createElement(GroupExpenseDirectory, { ...sharingProps, ...shared }));
}
const personalSelector = 'section[aria-label="FinApp transactions"]';
const groupSelector = 'section[aria-label="FinApp windowed group expense rows"]';

/** These are genuine workspace-package source export fixtures. They do not
 * substitute for the separate extracted/installed package Next/browser gate. */
describe('coexisting normal FinApp public source exports', () => {
  it('resolves actual catalog, two model exports, two web exports and canonical money wrapper', () => {
    expect(formatMinor).toBe(canonical);
    expect(Object.keys(FINANCE_WIDGET_CATALOG)).toEqual(['transaction-list']);
    expect(FINANCE_WIDGETS['transaction-list'].Component).toBe(TransactionListWidget);
    expect(buildTransactionWidgetModel(transactionPage, transactionContext, formatMinor).rows[0]?.amount)
      .toBe('-' + canonical(BigInt(amountMinor), 'INR'));
    expect(buildGroupWidgetModel(groupContext, { expenses: groupPage, members: roster }, nowMs).expenses.rows[0]?.amountMinor)
      .toBe(BigInt(amountMinor));

    const refresh = vi.fn();
    const html = renderToStaticMarkup(pair({ onRefresh: refresh }));
    const doc = createWindow(html).document;
    const personal = doc.querySelector(personalSelector)!;
    const group = doc.querySelector(groupSelector)!;
    expect(personal.textContent).toContain(transactionTitle);
    expect(personal.textContent).toContain('-₹9,00,71,99,25,47,40,993.01');
    expect(group.textContent).toContain(groupTitle);
    expect(group.textContent).toContain('₹9,00,71,99,25,47,40,993.01');
    expect(group.textContent).not.toContain('-₹9,00,71,99,25,47,40,993.01');
    expect(group.textContent).toContain('Posting status is not returned');
    expect(personal.textContent).not.toContain(groupTitle);
    expect(group.textContent).not.toContain(transactionTitle);
    expect(personal.querySelectorAll('button')).toHaveLength(1);
    expect(group.querySelectorAll('button, a, input, svg')).toHaveLength(0);
    for (const privateValue of ['PRIVATE_', 'private-personal-scope', 'private-group-scope',
      'private-personal-read-one', 'private-group-read-one', amountMinor]) {
      expect(html).not.toContain(privateValue);
    }
    expect(refresh).not.toHaveBeenCalled();
    expect(personal.getAttribute('style')).toContain('Personal Body');
    expect(personal.getAttribute('style')).toContain('--finapp-primary:#315DBB');
    expect(personal.getAttribute('style')).toContain('--finapp-primary-foreground:#FFFFFF');
    expect(group.getAttribute('style')).toContain('Shared Body');
    expect(group.getAttribute('style')).toContain('--finapp-primary:#14532D');
  });

  it('mounts both actual components, changes one theme/selection without changing the other or host', async () => {
    const win = createWindow('<!doctype html><html data-theme="host"><body><main></main><aside style="color:purple">Host</aside></body></html>');
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const hostStyle = win.document.querySelector('aside')?.getAttribute('style');
    const root = createRoot(main);
    const refresh = vi.fn();
    const render = (personal: Partial<TransactionListWidgetProps> = {}, shared: Partial<GroupExpenseDirectoryProps> = {}) =>
      React.act(() => root.render(pair({ onRefresh: refresh, ...personal }, shared)));
    const person = () => main.querySelector(personalSelector)!;
    const group = () => main.querySelector(groupSelector)!;
    try {
      await render();
      const initialPersonal = person().getAttribute('style')!;
      const initialGroup = group().getAttribute('style')!;
      expect(initialPersonal).toMatch(/color-scheme:\s*light/);
      expect(initialGroup).toMatch(/color-scheme:\s*dark/);
      expect(person().querySelectorAll('li')).toHaveLength(1);
      expect(group().querySelectorAll('li')).toHaveLength(1);
      const button = person().querySelector('button')!;
      expect(button.textContent).toContain('Refresh');
      await React.act(() => { button.dispatchEvent(new win.Event('click', { bubbles: true })); });
      expect(refresh).toHaveBeenCalledTimes(1);

      await render({}, { theme: { mode: 'light', accent: '#B558EF', fontFamily: 'Other Shared Body' } });
      expect(person().getAttribute('style')).toBe(initialPersonal);
      const updatedGroup = group().getAttribute('style')!;
      expect(updatedGroup).not.toBe(initialGroup);
      expect(updatedGroup).toMatch(/color-scheme:\s*light/);
      expect(updatedGroup).toContain('Other Shared Body');
      expect(group().querySelectorAll('button, a, input, svg')).toHaveLength(0);

      await render({}, { memberSnapshot: contradictoryRoster });
      expect(group().textContent).not.toContain(groupTitle);
      expect(group().textContent).not.toContain('Reported window');
      expect(person().textContent).toContain(transactionTitle);
      const selected = { ...groupContext, scope: { ...groupContext.scope, kind: 'selected-account', accountId: 'PRIVATE_ACCOUNT_ID' } };
      await render({}, { displayContext: selected });
      expect(group().textContent).toContain('not supported for the selected account');
      expect(group().textContent).not.toContain('PRIVATE_ACCOUNT_ID');
      expect(person().textContent).toContain(transactionTitle);

      const rotated = { ...transactionContext, displayStamp: { ...transactionContext.displayStamp, generation: 'rotated' } };
      await render({ displayContext: rotated });
      expect(person().textContent).not.toContain(transactionTitle);
      expect(group().textContent).toContain(groupTitle);
      expect(group().querySelectorAll('li')).toHaveLength(1);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(win.document.documentElement.getAttribute('data-theme')).toBe('host');
      expect(win.document.querySelector('aside')?.textContent).toBe('Host');
      expect(win.document.querySelector('aside')?.getAttribute('style')).toBe(hostStyle);
      for (const fn of Object.values(storage)) expect(fn).not.toHaveBeenCalled();
    } finally {
      await React.act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
