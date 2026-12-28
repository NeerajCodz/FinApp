import { describe, expect, it } from 'vitest';
import type { Doc, Id } from '../../convex/_generated/dataModel';
import {
  isGrantedAccountEligible,
  isGrantedTransactionEligible,
  isSelectedAccountGrantEligible,
  isSelectedAccountReadRouteEligible,
  MAX_SELECTED_ACCOUNTS,
  parseAccountAccessGrant,
  parseExplicitAccountAccessGrant,
} from '../../convex/publicApi/accountAccess';
import { ROUTES } from '../../convex/publicApi/routes';
import { API_SCOPES } from '../../convex/publicApi/scopes';

const owner = 'owner_fixture' as Id<'users'>;
const outsider = 'outsider_fixture' as Id<'users'>;
const source = { _id: 'account_source' as Id<'accounts'>, ownerId: owner };
const target = { _id: 'account_target' as Id<'accounts'>, ownerId: owner };
const other = { _id: 'account_other' as Id<'accounts'>, ownerId: owner };
const foreign = { _id: 'account_foreign' as Id<'accounts'>, ownerId: outsider };
const all = { mode: 'all' };
const selected = { mode: 'selected', accountIds: [source._id, target._id] };
const single = { mode: 'selected', accountIds: [source._id] };
const expense = {
  ownerId: owner,
  accountId: source._id,
  type: 'expense',
  status: 'posted',
} as const;
const transfer = { ...expense, type: 'transfer', transferAccountId: target._id } as const;

describe('account-access grant contract', () => {
  it('distinguishes legacy from explicitly granted all or selected access', () => {
    expect(parseAccountAccessGrant(undefined)).toEqual({ mode: 'legacy' });
    expect(parseAccountAccessGrant({ mode: 'legacy' })).toEqual({ mode: 'legacy' });
    expect(parseExplicitAccountAccessGrant(undefined)).toBeNull();
    expect(parseExplicitAccountAccessGrant({ mode: 'legacy' })).toBeNull();
    expect(parseExplicitAccountAccessGrant(all)).toEqual(all);
    expect(parseExplicitAccountAccessGrant(selected)).toEqual(selected);
  });

  it('copies, sorts and freezes unique nonempty selections without mutating input', () => {
    const accountIds = [target._id, source._id];
    const grant = parseAccountAccessGrant({ mode: 'selected', accountIds });
    expect(grant).toEqual(selected);
    expect(accountIds).toEqual([target._id, source._id]);
    accountIds.push(other._id);
    expect(grant).toEqual(selected);
    expect(Object.isFrozen(grant)).toBe(true);
    expect(grant?.mode === 'selected' && Object.isFrozen(grant.accountIds)).toBe(true);
  });

  it('rejects malformed grants rather than widening permissions', () => {
    for (const grant of [
      null,
      false,
      'all',
      [],
      {},
      { mode: 'unknown' },
      { mode: 'all', accountIds: [] },
      { mode: 'legacy', accountIds: [] },
      { mode: 'selected' },
      { mode: 'selected', accountIds: 'account_source' },
      { mode: 'selected', accountIds: [] },
      { mode: 'selected', accountIds: [source._id, source._id] },
      { mode: 'selected', accountIds: [''] },
      { mode: 'selected', accountIds: ['account_source\n'] },
      { mode: 'selected', accountIds: [' account_source'] },
      { mode: 'selected', accountIds: ['a'.repeat(65)] },
      { mode: 'selected', accountIds: [12] },
      { mode: 'selected', accountIds: Array(1) },
      { ...selected, other: true },
      {
        mode: 'selected',
        accountIds: Array.from({ length: MAX_SELECTED_ACCOUNTS + 1 }, (_, index) => `a${index}`),
      },
    ]) {
      expect(parseAccountAccessGrant(grant)).toBeNull();
      expect(isGrantedAccountEligible(grant, owner, source)).toBe(false);
    }
  });

  it('validates all selected accounts once against current owner and lifecycle', () => {
    expect(isSelectedAccountGrantEligible(selected, owner, [target, source])).toBe(true);
    for (const rows of [
      [],
      [source],
      [source, source],
      [source, other],
      [source, target, other],
      [source, { ...target, ownerId: outsider }],
      [source, { ...target, archivedAt: 0 }],
    ]) {
      expect(isSelectedAccountGrantEligible(selected, owner, rows)).toBe(false);
    }
    expect(isSelectedAccountGrantEligible(single, outsider, [source])).toBe(false);
    expect(isSelectedAccountGrantEligible(all, owner, [source])).toBe(false);
  });
});

describe('selected account route eligibility', () => {
  const accounts = ROUTES.find((route) => route.id === 'listAccounts')!;
  const transactions = ROUTES.find((route) => route.id === 'listTransactions')!;

  it('permits only the four exact existing GET account/transaction routes', () => {
    const actual = ROUTES.filter((route) =>
      isSelectedAccountReadRouteEligible(selected, route, API_SCOPES),
    ).map((route) => route.id);
    expect(actual).toEqual(['listAccounts', 'getAccount', 'listTransactions', 'getTransaction']);
  });

  it('keeps existing type-scope rules and requires an explicit selected grant', () => {
    const eligible = isSelectedAccountReadRouteEligible;
    expect(eligible(selected, accounts, ['accounts:read'])).toBe(true);
    expect(eligible(selected, accounts, ['accounts:write'])).toBe(true);
    expect(eligible(selected, accounts, ['transactions:read'])).toBe(false);
    expect(eligible(selected, accounts, ['accounts:read', 'unknown'])).toBe(false);
    expect(eligible(selected, transactions, ['accounts:read'])).toBe(false);
    expect(eligible(selected, transactions, ['transactions:read'])).toBe(true);
    expect(eligible(undefined, accounts, API_SCOPES)).toBe(false);
    expect(eligible(all, accounts, API_SCOPES)).toBe(false);
    expect(eligible({ mode: 'selected', accountIds: [] }, accounts, API_SCOPES)).toBe(false);
  });

  it('requires the exact method, query kind, route path and scope definition', () => {
    for (const route of [
      { ...accounts, method: 'POST' as const },
      { ...accounts, kind: 'mutation' as const },
      { ...accounts, path: '/other' },
      { ...accounts, scope: 'export:read' as const },
      { ...accounts, id: 'futureRoute' },
    ]) {
      expect(isSelectedAccountReadRouteEligible(selected, route, API_SCOPES)).toBe(false);
    }
  });
});

describe('eligible account and transaction evidence', () => {
  it('requires the selected id (or explicit all), current owner and active account', () => {
    const eligible = isGrantedAccountEligible;
    expect(eligible(selected, owner, source)).toBe(true);
    expect(eligible(single, owner, target)).toBe(false);
    expect(eligible(all, owner, other)).toBe(true);
    expect(eligible(undefined, owner, source)).toBe(false);
    expect(eligible(all, outsider, source)).toBe(false);
    for (const account of [
      null,
      foreign,
      { ...source, archivedAt: 0 },
      { ...source, trashedAt: 0 },
      { ...source, purgingAt: 0 },
    ]) {
      expect(eligible(all, owner, account)).toBe(false);
    }
  });

  it('requires an authorized personal record with exact source account evidence', () => {
    const eligible = isGrantedTransactionEligible;
    for (const type of ['expense', 'income', 'refund', 'adjustment'] as const) {
      expect(eligible(single, owner, { ...expense, type }, source)).toBe(true);
    }
    expect(eligible(single, owner, { ...expense, status: 'pending' }, source)).toBe(true);
    expect(eligible(single, owner, expense, null)).toBe(false);
    expect(eligible(selected, owner, expense, target)).toBe(false);
    for (const transaction of [
      null,
      { ...expense, accountId: undefined },
      { ...expense, ownerId: outsider },
      { ...expense, groupId: 'group_fixture' },
      { ...expense, deletedAt: 0 },
      { ...expense, trashedWith: 'account_other' },
      { ...expense, status: 'voided' as const },
      { ...expense, type: 'other' as Doc<'transactions'>['type'] },
      { ...expense, transferAccountId: target._id },
    ]) {
      expect(eligible(all, owner, transaction, source)).toBe(false);
    }
  });

  it('requires both transfer legs under the same explicit grant and exact account evidence', () => {
    const eligible = isGrantedTransactionEligible;
    expect(eligible(selected, owner, transfer, source, target)).toBe(true);
    expect(eligible(single, owner, transfer, source, target)).toBe(false);
    expect(eligible(all, owner, transfer, source, target)).toBe(true);
    for (const destination of [
      undefined,
      other,
      { ...target, ownerId: outsider },
      { ...target, archivedAt: 0 },
    ]) {
      expect(eligible(all, owner, transfer, source, destination)).toBe(false);
    }
    expect(eligible(all, owner, { ...transfer, transferAccountId: undefined }, source, target)).toBe(false);
    expect(eligible(all, owner, { ...transfer, transferAccountId: source._id }, source, source)).toBe(false);
  });
});
