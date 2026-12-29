import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatMinor } from '../../convex/shared/money';
import { buildTransactionWidgetModel } from '../../packages/ui/src/widgets/transactions/model';
import { buildGroupExpensePresentation } from '../../packages/ui/src/widgets/groups/expensesPresentation';
import { deriveCategoryBudgetModel } from '../../packages/ui/src/widgets/categories/model';
import { buildFinanceRecurringModel } from '../../packages/ui/src/widgets/recurring/model';
import { buildCategoryDirectoryPresentation } from '../../packages/ui/src/widgets/categories/presentation';
import { buildBudgetDirectoryPresentation } from '../../packages/ui/src/widgets/budgets/presentation';
import { buildRecurringDirectoryPresentation } from '../../packages/ui/src/widgets/recurring/presentation';
import { FINANCE_WIDGET_CATALOG } from '../../packages/ui/src/widgets/catalog';
import {
  groupContext, groupPage, groupTitle, nowMs, roster, transactionContext, transactionPage, transactionTitle,
} from '../fixtures/normal-finance-composition';
import {
  planningNow, categoryStamp, categoryName, budgetName, recurringName, budgetLimit,
  planningContext, planningMonthEnd, categoryRow, budgetRow, categoryPage, budgetPage, planningPage,
  recurringContext, recurringPage, recurringRow, recurringObservation,
} from '../fixtures/normal-finance-planning';

describe('composed normal FinApp planning source', () => {
  it('retains actual #538 exports, adds five explicit leaves and six CSS side effects without a registry or Meter export', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../packages/ui/package.json', import.meta.url), 'utf8'));
    expect(pkg.name).toBe('@finapp/ui');
    for (const [entry, target] of [
      ['./widgets/catalog', './src/widgets/catalog.ts'],
      ['./widgets/web', './src/widgets/web/index.ts'],
      ['./widgets/transactions/model', './src/widgets/transactions/model.ts'],
      ['./widgets/groups/model', './src/widgets/groups/model.ts'],
      ['./widgets/groups/expenses/web', './src/widgets/groups/web/GroupExpenseDirectory.tsx'],
      ['./finance/money', './src/finance/money.ts'],
      ['./widgets/recurring/model', './src/widgets/recurring/model.ts'],
      ['./widgets/recurring/web', './src/widgets/recurring/web/RecurringScheduleDirectory.tsx'],
      ['./widgets/categories/model', './src/widgets/categories/model.ts'],
      ['./widgets/categories/web', './src/widgets/categories/web/CategoryDirectory.tsx'],
      ['./widgets/budgets/web', './src/widgets/budgets/web/BudgetUsageDirectory.tsx'],
    ]) expect(pkg.exports[entry]).toBe(target);
    for (const css of [
      './src/web/styles.css', './src/widgets/transactions/web/TransactionListWidget.module.css',
      './src/finance/web/GroupSettle.module.css', './src/widgets/groups/web/GroupExpenseDirectory.module.css',
      './src/finance/web/RecurringLayout.module.css', './src/widgets/recurring/web/RecurringScheduleDirectory.module.css',
      './src/finance/web/CategoriesOverview.module.css', './src/widgets/categories/web/CategoryDirectory.module.css',
      './src/charts/web/Charts.module.css', './src/widgets/budgets/web/BudgetUsageDirectory.module.css',
    ]) expect(pkg.sideEffects).toContain(css);
    expect(new Set(pkg.sideEffects).size).toBe(pkg.sideEffects.length);
    expect(Object.values(pkg.exports)).not.toContain('./src/charts/web/MeterView.tsx');
    expect(Object.keys(FINANCE_WIDGET_CATALOG)).toEqual(['transaction-list']);
  });

  it('keeps category identity, reported budget amount and recurring metadata independent even with matching source identities', () => {
    const amounts: bigint[] = [];
    const exact = (value: bigint, currency: string) => {
      amounts.push(value);
      return formatMinor(value, currency);
    };
    const category = buildCategoryDirectoryPresentation(planningContext, categoryPage, planningNow);
    const budget = buildBudgetDirectoryPresentation(planningContext, budgetPage, planningNow, exact);
    const recurring = buildRecurringDirectoryPresentation(recurringContext, recurringPage, planningNow);
    expect(category.status).toBe('metadata-only');
    expect(category.rows).toEqual([{ key: 0, name: categoryName, icon: '☕', valuationCurrencyLabel: 'Reported valuation currency: USD' }]);
    expect(budget.status).toBe('ready');
    expect(budget.rows[0]).toMatchObject({
      key: 0, name: budgetName, icon: null, currencyLabel: 'Reported currency: INR', monthLabel: 'Reported UTC month: 2026-12',
      amounts: {
        limitText: '₹9,00,71,99,25,47,40,993.01', spentText: formatMinor(0n, 'INR'),
        remainingText: '₹9,00,71,99,25,47,40,993.01', usageLabel: 'Usage: 0%',
        statusLabel: 'Reported status: Normal', meterBasisPoints: 0,
      },
    });
    expect(amounts).toEqual([BigInt(budgetLimit), 0n, BigInt(budgetLimit)]);
    expect(recurring.status).toBe('ready');
    expect(recurring.rows[0]).toMatchObject({ key: 0, name: recurringName, cadence: 'Every 2 months',
      nextLabel: 'Reported next: 2027-01-01 00:00:00.000 UTC',
      endLabel: 'Reported end: 2027-01-02 00:00:00.000 UTC',
      enabledLabel: 'Enabled flag: No', autoCreateLabel: 'Auto-create flag: Yes',
    });
    const copies = [JSON.stringify(category), JSON.stringify(budget), JSON.stringify(recurring)];
    for (const copy of copies) for (const privateValue of [
      'PRIVATE_', 'private-planning-scope', 'private-recurring-scope', 'private-planning-read-one',
      'private-recurring-read-one', '12345678901234567', '87654321098765432', budgetLimit,
    ]) expect(copy).not.toContain(privateValue);
    expect(copies[0]).not.toContain(budgetName);
    expect(copies[1]).not.toContain(categoryName);
    expect(copies[2]).not.toContain('limitText');
    expect(copies[2]).not.toContain('amountMinor');
  });

  it('uses separate resource read proof and denies selected-account scope without hiding other independent observations', () => {
    const calls: bigint[] = [];
    const exact = (value: bigint, currency: string) => {
      calls.push(value);
      return formatMinor(value, currency);
    };
    const categoriesOnly = { ...planningContext, scopes: ['categories:read'] };
    const budgetsOnly = { ...planningContext, scopes: ['budgets:read'] };
    expect(buildCategoryDirectoryPresentation(categoriesOnly, categoryPage, planningNow).rows).toHaveLength(1);
    expect(buildBudgetDirectoryPresentation(categoriesOnly, budgetPage, planningNow, exact).rows).toEqual([]);
    expect(buildCategoryDirectoryPresentation(budgetsOnly, categoryPage, planningNow).rows).toEqual([]);
    const selected = { ...planningContext, scope: { kind: 'selected-account', accountId: 'PRIVATE_SELECTED_ID',
      accountLabel: 'Synthetic selected', month: '2026-12', currency: { kind: 'single', code: 'INR' } } };
    expect(buildCategoryDirectoryPresentation(selected, categoryPage, planningNow).status).toBe('unavailable');
    expect(buildBudgetDirectoryPresentation(selected, budgetPage, planningNow, exact).status).toBe('unavailable');
    expect(buildBudgetDirectoryPresentation(budgetsOnly, categoryPage, planningNow, exact).rows).toEqual([]);
    expect(calls).toEqual([]);
    expect(buildBudgetDirectoryPresentation(budgetsOnly, budgetPage, planningNow, exact).rows).toHaveLength(1);
    expect(calls).toHaveLength(3);
    expect(buildRecurringDirectoryPresentation({ ...recurringContext, scopes: ['budgets:read'] }, recurringPage, planningNow).rows).toEqual([]);
    expect(buildRecurringDirectoryPresentation(recurringContext, recurringPage, planningNow).rows).toHaveLength(1);
    expect(buildTransactionWidgetModel(transactionPage, transactionContext, formatMinor).rows[0]?.title).toBe(transactionTitle);
    expect(buildGroupExpensePresentation(groupContext, groupPage, roster, nowMs, formatMinor).rows[0]?.title).toBe(groupTitle);
  });

  it('preserves corrected duplicate suppression and exact month/selection/lease gates without consulting stale amounts', () => {
    let calls = 0;
    const exact = (value: bigint, currency: string) => { calls++; return formatMinor(value, currency); };
    let nameReads = 0;
    const duplicateCategory = planningPage('categories', [{ ...categoryRow,
      get name() { nameReads++; throw Error('fixture duplicate'); } }, { ...categoryRow, name: 'Duplicate identity' }]);
    const duplicateBudget = planningPage('budgets', [budgetRow, { ...budgetRow, limitMinor: 'invalid' }]);
    expect(buildCategoryDirectoryPresentation(planningContext, duplicateCategory, planningNow).rows).toEqual([]);
    expect(buildBudgetDirectoryPresentation(planningContext, duplicateBudget, planningNow, exact).rows).toEqual([]);
    expect(nameReads).toBe(0);
    const rotated = { ...planningContext, displayStamp: { ...categoryStamp, generation: 'new-planning-read' } };
    expect(buildCategoryDirectoryPresentation(rotated, categoryPage, planningNow).rows).toEqual([]);
    expect(buildBudgetDirectoryPresentation(rotated, budgetPage, planningNow, exact).rows).toEqual([]);
    expect(buildBudgetDirectoryPresentation(planningContext, budgetPage, planningMonthEnd, exact).rows).toEqual([]);
    expect(calls).toBe(0);
    const expiredRecurrence = buildRecurringDirectoryPresentation(recurringContext, recurringPage, planningNow + 100);
    expect(expiredRecurrence.rows).toEqual([]);
    expect(buildCategoryDirectoryPresentation(planningContext, categoryPage, planningNow).rows[0]?.name).toBe(categoryName);
    expect(buildBudgetDirectoryPresentation(planningContext, budgetPage, planningNow, exact).rows[0]?.name).toBe(budgetName);
    expect(calls).toBe(3);
  });

  it('formatter failure does not invent budget status/usage or modify recurring zero/omitted-date and category metadata', () => {
    const failed = buildBudgetDirectoryPresentation(planningContext, budgetPage, planningNow, () => { throw Error('private failure'); });
    expect(failed.status).toBe('partial');
    expect(failed.rows[0]?.amounts).toBeNull();
    expect(JSON.stringify(failed)).not.toContain('private failure');
    const zero = buildRecurringDirectoryPresentation(recurringContext,
      recurringObservation([{ ...recurringRow, nextOccurrence: 0, endDate: undefined }]), planningNow);
    expect(zero.rows[0]?.nextLabel).toContain('Reported zero timestamp (no date inferred)');
    expect(zero.rows[0]?.endLabel).toBe('Reported end: Not returned');
    expect(JSON.stringify(zero)).not.toContain('1970-01-01');
    expect(buildCategoryDirectoryPresentation(planningContext, categoryPage, planningNow).status).toBe('metadata-only');
    expect(deriveCategoryBudgetModel(planningContext, categoryPage, budgetPage, planningNow).budgets.rows[0]?.amounts?.spentMinor).toBe(0n);
    expect(buildFinanceRecurringModel(recurringContext, recurringPage, { ruleId: null, calendar: null }, planningNow).rules.rows[0]?.lifecycle).toBe('not-returned');
  });
});
