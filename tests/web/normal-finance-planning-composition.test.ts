import { createRequire } from 'node:module';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FINANCE_WIDGET_CATALOG } from '@finapp/ui/widgets/catalog';
import { TransactionListWidget } from '@finapp/ui/widgets/web';
import { GroupExpenseDirectory } from '@finapp/ui/widgets/groups/expenses/web';
import { RecurringScheduleDirectory, type RecurringScheduleDirectoryProps } from '@finapp/ui/widgets/recurring/web';
import { buildFinanceRecurringModel } from '@finapp/ui/widgets/recurring/model';
import { CategoryDirectory, type CategoryDirectoryProps } from '@finapp/ui/widgets/categories/web';
import { deriveCategoryBudgetModel } from '@finapp/ui/widgets/categories/model';
import { BudgetUsageDirectory, type BudgetUsageDirectoryProps } from '@finapp/ui/widgets/budgets/web';
import { formatMinor } from '@finapp/ui/finance/money';
import { createTokens } from '@finapp/ui/tokens';
import { formatMinor as canonical } from '../../convex/shared/money';
import { MeterView } from '../../packages/ui/src/charts/web/MeterView';
import {
  groupContext, groupPage, groupTitle, nowMs, roster, transactionContext, transactionPage, transactionTitle,
} from '../fixtures/normal-finance-composition';
import {
  planningNow, categoryStamp, categoryName, budgetName, recurringName, budgetLimit,
  planningContext, categoryPage, budgetPage, recurringContext, recurringPage,
} from '../fixtures/normal-finance-planning';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as { createWindow: (markup: string) => Window };

const categoryProps: CategoryDirectoryProps = {
  displayContext: planningContext, categorySnapshot: categoryPage, nowMs: planningNow,
  theme: { mode: 'light', accent: '#14532D', fontFamily: 'Category Body', brandFontFamily: 'Category Brand' },
};
const budgetProps: BudgetUsageDirectoryProps = {
  displayContext: planningContext, budgetSnapshot: budgetPage, nowMs: planningNow, formatMinor,
  theme: { mode: 'dark', accent: 'blue', fontFamily: 'Budget Body', brandFontFamily: 'Budget Brand' },
};
const recurringProps: RecurringScheduleDirectoryProps = {
  displayContext: recurringContext, snapshot: recurringPage, nowMs: planningNow,
  theme: { mode: 'light', accent: 'blue', fontFamily: 'Recurring Body', brandFontFamily: 'Recurring Brand' },
};
function compose(overrides: {
  category?: Partial<CategoryDirectoryProps>;
  budget?: Partial<BudgetUsageDirectoryProps>;
  recurring?: Partial<RecurringScheduleDirectoryProps>;
} = {}) {
  return React.createElement(React.Fragment, null,
    React.createElement(TransactionListWidget, {
      snapshot: transactionPage, displayContext: transactionContext, formatMinor,
      theme: { mode: 'light', accent: 'blue' },
    }),
    React.createElement(GroupExpenseDirectory, {
      displayContext: groupContext, expenseSnapshot: groupPage, memberSnapshot: roster,
      nowMs, formatMinor, theme: { mode: 'dark', accent: 'white' },
    }),
    React.createElement(RecurringScheduleDirectory, { ...recurringProps, ...overrides.recurring }),
    React.createElement(CategoryDirectory, { ...categoryProps, ...overrides.category }),
    React.createElement(BudgetUsageDirectory, { ...budgetProps, ...overrides.budget }),
  );
}
const selector = {
  personal: 'section[aria-label="FinApp transactions"]',
  group: 'section[aria-label="FinApp windowed group expense rows"]',
  recurring: 'section[aria-label="FinApp recurring schedule metadata"]',
  category: 'section[aria-label="FinApp category metadata"]',
  budget: 'section[aria-label="FinApp monthly budget usage"]',
};

/** Existing FinApp workspace source resolution, actual components and React.
 * Separate pinned build/pack/installed browser gate still required. */
describe('coexisting normal FinApp planning public source exports', () => {
  it('resolves the actual five planning exports, retains both prior views, exact formatter and real decorative MeterView', () => {
    expect(formatMinor).toBe(canonical);
    expect(Object.keys(FINANCE_WIDGET_CATALOG)).toEqual(['transaction-list']);
    expect(deriveCategoryBudgetModel(planningContext, categoryPage, budgetPage, planningNow).budgets.rows[0]?.amounts?.limitMinor)
      .toBe(BigInt(budgetLimit));
    expect(buildFinanceRecurringModel(recurringContext, recurringPage, { ruleId: null, calendar: null }, planningNow).rules.rows[0]?.name)
      .toBe(recurringName);
    const html = renderToStaticMarkup(compose());
    const doc = createWindow(html).document;
    const group = doc.querySelector(selector.group)!;
    const personal = doc.querySelector(selector.personal)!;
    const recurring = doc.querySelector(selector.recurring)!;
    const category = doc.querySelector(selector.category)!;
    const budget = doc.querySelector(selector.budget)!;
    expect(personal.textContent).toContain(transactionTitle);
    expect(group.textContent).toContain(groupTitle);
    expect(recurring.textContent).toContain(recurringName);
    expect(recurring.textContent).toContain('Every 2 months');
    expect(recurring.textContent).toContain('Lifecycle status is not returned');
    expect(recurring.textContent).not.toContain('₹9,00,71,99,25,47,40,993.01');
    expect(category.textContent).toContain(categoryName);
    expect(category.textContent).toContain('Reported valuation currency: USD');
    expect(category.textContent).not.toContain(budgetName);
    expect(category.textContent).not.toContain('₹9,00,71,99,25,47,40,993.01');
    expect(budget.textContent).toContain(budgetName);
    expect(budget.textContent).toContain('Reported currency: INR');
    expect(budget.textContent).toContain('Reported UTC month: 2026-12');
    expect(budget.textContent).toContain('₹9,00,71,99,25,47,40,993.01');
    expect(budget.textContent).toContain('Usage: 0%');
    expect(budget.textContent).not.toContain(categoryName);
    expect(budget.querySelector('[role="meter"]')).toBeNull();
    const sharedMeter = renderToStaticMarkup(React.createElement(MeterView, {
      value: 0, max: 10000, decorative: true, thin: true,
      model: { widthPercent: '0%', color: createTokens('dark', 'blue').income },
    }));
    expect(html).toContain(sharedMeter);
    for (const section of [recurring, category, budget]) expect(section.querySelectorAll('button, a, input')).toHaveLength(0);
    for (const name of ['PRIVATE_', 'private-planning-scope', 'private-recurring-scope', 'private-planning-read-one',
      'private-recurring-read-one', '12345678901234567', '87654321098765432', budgetLimit]) expect(html).not.toContain(name);
    expect(recurring.getAttribute('style')).toContain('Recurring Body');
    expect(category.getAttribute('style')).toContain('Category Body');
    expect(budget.getAttribute('style')).toContain('Budget Body');
  });

  it('mounts five views, isolates changed theme, generation, lease and formatter failure from siblings and host', async () => {
    const win = createWindow('<!doctype html><html data-theme="host"><body><main></main><aside style="color:purple">Host</aside></body></html>');
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const hostStyle = win.document.querySelector('aside')?.getAttribute('style');
    const root = createRoot(main);
    const render = (overrides: Parameters<typeof compose>[0] = {}) => React.act(() => root.render(compose(overrides)));
    const view = (name: keyof typeof selector) => main.querySelector(selector[name])!;
    try {
      await render();
      for (const name of ['personal', 'group', 'recurring', 'category', 'budget'] as const) {
        expect(view(name).querySelectorAll('li')).toHaveLength(1);
      }
      const categoryStyle = view('category').getAttribute('style')!;
      const budgetStyle = view('budget').getAttribute('style')!;
      const recurringStyle = view('recurring').getAttribute('style')!;
      await render({ budget: { theme: { mode: 'light', accent: '#B558EF', fontFamily: 'Other Budget Body' } } });
      expect(view('budget').getAttribute('style')).not.toBe(budgetStyle);
      expect(view('budget').getAttribute('style')).toContain('Other Budget Body');
      expect(view('category').getAttribute('style')).toBe(categoryStyle);
      expect(view('recurring').getAttribute('style')).toBe(recurringStyle);

      const rotated = { ...planningContext, displayStamp: { ...categoryStamp, generation: 'other-fixture-read' } };
      await render({ category: { displayContext: rotated } });
      expect(view('category').textContent).not.toContain(categoryName);
      expect(view('budget').textContent).toContain(budgetName);
      expect(view('recurring').textContent).toContain(recurringName);

      await render({ recurring: { nowMs: planningNow + 100 } });
      expect(view('recurring').textContent).not.toContain(recurringName);
      expect(view('category').textContent).toContain(categoryName);
      expect(view('budget').textContent).toContain(budgetName);

      await render({ budget: { formatMinor: () => { throw Error('Synthetic private failure'); } } });
      expect(view('budget').textContent).toContain('Amounts and usage unavailable');
      expect(view('budget').querySelector('dl')).toBeNull();
      expect(view('budget').textContent).not.toContain('Usage:');
      expect(view('budget').textContent).not.toContain('Synthetic private failure');
      expect(view('recurring').textContent).toContain(recurringName);
      expect(view('category').textContent).toContain(categoryName);
      expect(view('personal').textContent).toContain(transactionTitle);
      expect(view('group').textContent).toContain(groupTitle);
      for (const name of ['recurring', 'category', 'budget'] as const) expect(view(name).querySelectorAll('button, a, input')).toHaveLength(0);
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
