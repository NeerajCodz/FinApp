import { describe, expect, it } from 'vitest';
import {
  aggregateLocalAccountBalances,
  projectAccountBalance,
  projectAccountBalanceDeltas,
} from '../../packages/ui/src/finance/accountBalances';
import { buildHomeDashboard } from '../../packages/ui/src/home/model';

const cash = { id: 'cash-local', cloudId: 'cash', currency: 'INR', isIncludedInTotal: true };
const travel = {
  id: 'travel-local',
  cloudId: 'travel',
  currency: 'INR',
  isIncludedInTotal: false,
};
const now = Date.UTC(2026, 11, 26);
const expense = { type: 'expense', status: 'posted', accountId: 'cash', amountMinor: 1_000n };
const transfer = {
  type: 'transfer',
  status: 'posted',
  accountId: 'cash',
  transferAccountId: 'travel',
  amountMinor: 600n,
};
const refund = { type: 'refund', status: 'posted', accountId: 'travel', amountMinor: 100n };

function checkLedger(
  initial: [bigint, bigint],
  pending: Record<string, unknown>[],
  final: [bigint, bigint],
) {
  const accounts = [
    { ...cash, balanceMinor: initial[0] },
    { ...travel, balanceMinor: initial[1] },
    { id: 'usd', currency: 'USD', balanceMinor: 50n, isIncludedInTotal: true },
  ];
  const deltas = projectAccountBalanceDeltas(pending);
  const values = accounts.map((account) => ({
    ...account,
    balanceMinor: projectAccountBalance(account, deltas),
  }));
  expect(values.slice(0, 2).map((account) => account.balanceMinor)).toEqual(final);
  expect(aggregateLocalAccountBalances(values)).toEqual([
    { currency: 'INR', amountMinor: final[0] },
    { currency: 'USD', amountMinor: 50n },
  ]);
  expect(
    buildHomeDashboard({
      now,
      startAt: now - 1,
      endAt: now + 1,
      currency: 'INR',
      accounts,
      transactions: pending,
      categories: [],
      groups: [],
      groupMembers: [],
      recurringRules: [],
      goals: [],
      goalContributions: [],
    }).balanceMinor,
  ).toBe(final[0]);
}

describe('local account balance projection', () => {
  it('applies only the unacknowledged difference, then agrees with the refreshed snapshots', () => {
    // Move and resize an existing expense; only the account owner's share is charged.
    const edit = {
      ...expense,
      accountId: 'travel',
      amountMinor: 1_800n,
      accountAmountMinor: '1500',
      balanceBaseline: expense,
    };
    const changedTransfer = { ...transfer, amountMinor: 800n, balanceBaseline: transfer };
    const refundCreated = { ...refund, balanceBaseline: null };
    const adjustment = {
      type: 'adjustment',
      status: 'posted',
      accountId: 'travel-local',
      amountMinor: '-50',
      balanceBaseline: null,
    };
    const initial: [bigint, bigint] = [8_400n, 3_600n];
    const final: [bigint, bigint] = [9_200n, 2_350n];
    checkLedger(initial, [edit, changedTransfer, refundCreated, adjustment], final);
    checkLedger(
      final,
      [edit, changedTransfer, refundCreated, adjustment].map((record) => ({
        ...record,
        balanceBaseline: record,
      })),
      final,
    );
    checkLedger(final, [expense, transfer, refund], final);
  });

  it('reverses deletes and restores both sides of transfers, including records outside the timeline', () => {
    checkLedger(
      [8_400n, 3_600n],
      [
        { ...expense, deletedAt: now, balanceBaseline: expense },
        { ...transfer, deletedAt: now, balanceBaseline: transfer },
      ],
      [10_000n, 3_000n],
    );
    checkLedger(
      [10_000n, 3_000n],
      [
        { ...expense, balanceBaseline: { ...expense, deletedAt: now } },
        { ...transfer, balanceBaseline: { ...transfer, deletedAt: now } },
      ],
      [8_400n, 3_600n],
    );
  });

  it('never shows a partial currency total as current or includes an excluded account', () => {
    const before = { ...cash, balanceMinor: 8_400n };
    const excluded = { ...travel, balanceMinor: 3_600n, balanceStatus: 'pending_sync' };
    const deltas = projectAccountBalanceDeltas([]);
    const project = (accounts: (typeof before)[]) =>
      aggregateLocalAccountBalances(
        accounts.map((account) => ({
          ...account,
          balanceMinor: projectAccountBalance(account, deltas),
        })),
      );
    expect(project([before, excluded])).toEqual([{ currency: 'INR', amountMinor: 8_400n }]);
    expect(project([before, { ...excluded, isIncludedInTotal: true }])).toEqual([
      { currency: 'INR', amountMinor: null },
    ]);
    expect(
      projectAccountBalance({ ...before, balanceStatus: 'pending_migration' }, deltas),
    ).toBeNull();
  });
});
