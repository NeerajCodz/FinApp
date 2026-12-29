import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatMinor } from '../../convex/shared/money';
import { buildTransactionWidgetModel } from '../../packages/ui/src/widgets/transactions/model';
import { buildGroupWidgetModel } from '../../packages/ui/src/widgets/groups/model';
import { buildGroupExpensePresentation } from '../../packages/ui/src/widgets/groups/expensesPresentation';
import { FINANCE_WIDGET_CATALOG } from '../../packages/ui/src/widgets/catalog';
import {
  amountMinor, contradictoryRoster, groupContext, groupExpense, groupPage, groupTitle,
  nowMs, roster, transactionContext, transactionPage, transactionTitle,
} from '../fixtures/normal-finance-composition';

describe('exact source composition of independent normal-data presenters', () => {
  it('preserves the actual existing direct exports and adds two explicit group subpaths and CSS closure', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../packages/ui/package.json', import.meta.url), 'utf8'));
    expect(pkg.name).toBe('@finapp/ui');
    for (const [entry, target] of [
      ['./widgets/catalog', './src/widgets/catalog.ts'],
      ['./widgets/web', './src/widgets/web/index.ts'],
      ['./widgets/transactions/model', './src/widgets/transactions/model.ts'],
      ['./widgets/groups/model', './src/widgets/groups/model.ts'],
      ['./widgets/groups/expenses/web', './src/widgets/groups/web/GroupExpenseDirectory.tsx'],
      ['./finance/money', './src/finance/money.ts'],
    ]) expect(pkg.exports[entry]).toBe(target);
    for (const css of [
      './src/web/styles.css', './src/widgets/transactions/web/TransactionListWidget.module.css',
      './src/finance/web/GroupSettle.module.css', './src/widgets/groups/web/GroupExpenseDirectory.module.css',
    ]) expect(pkg.sideEffects).toContain(css);
    expect(new Set(pkg.sideEffects).size).toBe(pkg.sideEffects.length);
    // Existing registry remains exactly its previously tested transaction entry.
    // A direct source export is not installed consumer or registry evidence.
    expect(Object.keys(FINANCE_WIDGET_CATALOG)).toEqual(['transaction-list']);
  });

  it('invokes one exact canonical formatter but preserves separate personal sign and shared amount semantics', () => {
    const calls: Array<[bigint | string, string]> = [];
    const exact = (minor: bigint | string, currency: string) => {
      calls.push([minor, currency]);
      return formatMinor(minor, currency);
    };
    const transaction = buildTransactionWidgetModel(transactionPage, transactionContext, exact);
    const group = buildGroupExpensePresentation(groupContext, groupPage, roster, nowMs, exact);
    expect(transaction.rows[0]?.title).toBe(transactionTitle);
    expect(transaction.rows[0]?.amount).toBe('-₹9,00,71,99,25,47,40,993.01');
    expect(group.status).toBe('ready');
    expect(group.rows[0]?.title).toBe(groupTitle);
    expect(group.rows[0]?.amountText).toBe('₹9,00,71,99,25,47,40,993.01');
    expect(calls).toEqual([[-BigInt(amountMinor), 'INR'], [BigInt(amountMinor), 'INR']]);
    expect(group.rows[0]?.key).toBe(0);
    const copy = JSON.stringify(group);
    for (const secret of ['PRIVATE_', 'private-personal-scope', 'private-group-scope', 'private-group-read-one', 'private-personal-read-one', amountMinor]) {
      expect(copy).not.toContain(secret);
    }
    expect(group.rows[0]?.secondary).toContain('Currency: INR');
  });

  it('does not use valid selected personal account evidence as whole-account group proof', () => {
    let calls = 0;
    const exact = (minor: bigint | string, currency: string) => {
      calls++;
      return formatMinor(minor, currency);
    };
    const transaction = buildTransactionWidgetModel(transactionPage, transactionContext, exact);
    expect(transaction.rows).toHaveLength(1);
    const selectedGroup = buildGroupExpensePresentation({
      ...groupContext, scope: { ...groupContext.scope, kind: 'selected-account', accountId: 'PRIVATE_ACCOUNT_ID' },
    }, groupPage, roster, nowMs, exact);
    expect(selectedGroup.status).toBe('unavailable');
    expect(selectedGroup.message).toContain('not supported for the selected account');
    expect(selectedGroup.rows).toEqual([]);
    expect(selectedGroup.windowLabel).toBeNull();
    const noGrant = buildGroupExpensePresentation({ ...groupContext, scopes: ['groups:read'] }, groupPage, roster, nowMs, exact);
    expect(noGrant.rows).toEqual([]);
    expect(noGrant.status).toBe('unavailable');
    const wrongResource = buildGroupExpensePresentation(groupContext, transactionPage, roster, nowMs, exact);
    expect(wrongResource.rows).toEqual([]);
    expect(wrongResource.status).toBe('unavailable');
    expect(calls).toBe(1);
  });

  it('corrected group roster, duplicate identity, generation and receipt gates never affect independent transaction rows', () => {
    let calls = 0;
    const exact = (minor: bigint | string, currency: string) => {
      calls++;
      return formatMinor(minor, currency);
    };
    const current = buildGroupWidgetModel(groupContext, { members: roster, expenses: groupPage }, nowMs);
    expect(current.expenses.rows).toHaveLength(1);
    const contradicted = buildGroupExpensePresentation(groupContext, groupPage, contradictoryRoster, nowMs, exact);
    const stale = buildGroupExpensePresentation({ ...groupContext, displayStamp: {
      ...groupContext.displayStamp, generation: 'rotated-fixture',
    } }, groupPage, roster, nowMs, exact);
    const expired = buildGroupExpensePresentation(groupContext, groupPage, roster, nowMs + 100, exact);
    for (const denied of [contradicted, stale, expired]) {
      expect(denied.status).toBe('unavailable');
      expect(denied.rows).toEqual([]);
      expect(denied.windowLabel).toBeNull();
    }
    const duplicate = buildGroupExpensePresentation(groupContext, {
      ...groupPage, items: [...groupPage.items, {
        displayStamp: groupContext.displayStamp, data: { ...groupExpense, amountMinor: 'invalid' },
      }],
    }, roster, nowMs, exact);
    expect(duplicate.status).toBe('partial');
    expect(duplicate.rows).toEqual([]);
    expect(calls).toBe(0);
    expect(buildTransactionWidgetModel(transactionPage, transactionContext, exact).rows[0]?.title).toBe(transactionTitle);
    expect(calls).toBe(1);
  });

  it('denied or rotated personal request cannot hide unrelated valid current group evidence', () => {
    const changed = { ...transactionContext, displayStamp: { ...transactionContext.displayStamp, generation: 'another-read' } };
    const denied = buildTransactionWidgetModel(transactionPage, changed, formatMinor);
    expect(denied.rows).toEqual([]);
    const group = buildGroupExpensePresentation(groupContext, groupPage, roster, nowMs, formatMinor);
    expect(group.status).toBe('ready');
    expect(group.rows[0]?.title).toBe(groupTitle);
    expect(group.rows[0]?.amountText).toBe(formatMinor(BigInt(amountMinor), 'INR'));
  });
});
