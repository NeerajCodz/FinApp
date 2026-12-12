import { describe, expect, it } from 'vitest';
import {
  buildGroupLedgerIndex,
  projectGroupBalances,
  projectGroupBalancesFromIndex,
} from '../../convex/splits/domain';

const group = { id: 'group-local', _id: 'group-cloud', currency: 'USD' };
const expense = {
  id: 'expense-local',
  _id: 'expense-cloud',
  groupId: 'group-cloud',
  type: 'expense',
  status: 'posted',
  currency: 'USD',
  amountMinor: 100n,
};
const payers = [
  { id: 'payer', transactionId: 'expense-cloud', userId: 'alice', amountMinor: 100n },
];
const participants = [
  { id: 'split-alice', transactionId: 'expense-local', userId: 'alice', amountMinor: 40n },
  { id: 'split-bob', transactionId: 'expense-cloud', userId: 'bob', amountMinor: 60n },
];
const settlements = [
  {
    id: 'settlement',
    groupId: 'group-cloud',
    currency: 'USD',
    fromUserId: 'bob',
    toUserId: 'alice',
    amountMinor: 10n,
  },
];

describe('Web group balance projection', () => {
  it('projects aliased split records and repayments to exact member balances', () => {
    const result = projectGroupBalances(group, [expense], payers, participants, settlements);

    expect(result.balances).toEqual({ alice: 50n, bob: -50n });
    expect(result.expenses).toEqual([expense]);
  });

  it('normalizes legacy number and string minor units before calculating the full ledger', () => {
    const legacyExpense = { ...expense, amountMinor: '100' };
    const result = projectGroupBalances(
      group,
      [legacyExpense],
      [{ id: 'payer', transactionId: 'expense-cloud', userId: 'alice', amountMinor: 100 }],
      [
        { id: 'split-alice', transactionId: 'expense-local', userId: 'alice', amountMinor: '40' },
        { id: 'split-bob', transactionId: 'expense-cloud', userId: 'bob', amountMinor: 60 },
      ],
      [
        {
          id: 'settlement',
          groupId: 'group-cloud',
          currency: 'USD',
          fromUserId: 'bob',
          toUserId: 'alice',
          amountMinor: '10',
        },
      ],
    );

    expect(result.balances).toEqual({ alice: 50n, bob: -50n });
  });

  it('rejects fractional minor-unit amounts instead of truncating them', () => {
    expect(() =>
      projectGroupBalances(
        group,
        [expense],
        payers,
        [
          { id: 'split-alice', transactionId: 'expense-cloud', userId: 'alice', amountMinor: 40.5 },
          { id: 'split-bob', transactionId: 'expense-cloud', userId: 'bob', amountMinor: 59.5 },
        ],
        settlements,
      ),
    ).toThrow('INCOMPLETE_GROUP_SPLITS');
  });

  it('withholds balances when a split is incomplete instead of using embedded guesses', () => {
    const embeddedOnlyExpense = {
      ...expense,
      participants: [{ userId: 'bob', amountMinor: 100n }],
    };

    expect(() =>
      projectGroupBalances(group, [embeddedOnlyExpense], payers, [], settlements),
    ).toThrow('INCOMPLETE_GROUP_SPLITS');
  });

  it('matches projectGroupBalances identically via buildGroupLedgerIndex without double-counting duplicate aliases', () => {
    const aliasedGroup = {
      id: 'g-local',
      _id: 'g-cloud',
      cloudId: 'g-cloud',
      currency: 'USD',
    };
    const otherGroup = {
      id: 'g-other',
      cloudId: 'g-other-cloud',
      currency: 'EUR',
    };
    const aliasedExpenseA = {
      id: 'tx-local-a',
      _id: 'tx-cloud-a',
      cloudId: 'tx-cloud-a',
      groupId: 'g-local',
      type: 'expense',
      status: 'posted',
      currency: 'USD',
      amountMinor: 150n,
    };
    const aliasedExpenseB = {
      id: 'tx-local-b',
      _id: 'tx-local-b',
      cloudId: 'tx-cloud-b',
      groupId: 'g-cloud',
      type: 'expense',
      status: 'posted',
      currency: 'USD',
      amountMinor: 90n,
    };
    const otherExpense = {
      id: 'tx-other',
      groupId: 'g-other-cloud',
      type: 'expense',
      status: 'posted',
      currency: 'EUR',
      amountMinor: 50n,
    };
    const allTransactions = [
      aliasedExpenseA,
      aliasedExpenseB,
      {
        ...aliasedExpenseA,
        id: 'tx-pending',
        _id: 'tx-pending',
        cloudId: undefined,
        status: 'pending',
      },
      {
        ...aliasedExpenseA,
        id: 'tx-deleted',
        _id: 'tx-deleted',
        cloudId: undefined,
        deletedAt: 123,
      },
      { ...aliasedExpenseA, id: 'tx-eur', _id: 'tx-eur', cloudId: undefined, currency: 'EUR' },
      otherExpense,
    ];
    const allPayers = [
      { id: 'p1', transactionId: 'tx-cloud-a', userId: 'alice', amountMinor: 150n },
      { id: 'p2', transactionId: 'tx-local-b', userId: 'bob', amountMinor: 90n },
      { id: 'p3', transactionId: 'tx-other', userId: 'carol', amountMinor: 50n },
    ];
    const allParticipants = [
      { id: 'r1', transactionId: 'tx-local-a', userId: 'alice', amountMinor: 50n },
      { id: 'r2', transactionId: 'tx-cloud-a', userId: 'bob', amountMinor: 100n },
      { id: 'r3', transactionId: 'tx-cloud-b', userId: 'alice', amountMinor: 45n },
      { id: 'r4', transactionId: 'tx-local-b', userId: 'bob', amountMinor: 45n },
      { id: 'r5', transactionId: 'tx-other', userId: 'carol', amountMinor: 50n },
    ];
    const allSettlements = [
      {
        id: 's1',
        groupId: 'g-local',
        currency: 'USD',
        fromUserId: 'bob',
        toUserId: 'alice',
        amountMinor: 25n,
      },
      {
        id: 's2',
        groupId: 'g-cloud',
        currency: 'USD',
        fromUserId: 'alice',
        toUserId: 'bob',
        amountMinor: 10n,
      },
      {
        id: 's3',
        groupId: 'g-cloud',
        currency: 'USD',
        fromUserId: 'bob',
        toUserId: 'alice',
        amountMinor: 999n,
        deletedAt: 50,
      },
    ];

    const index = buildGroupLedgerIndex(
      allTransactions,
      allPayers,
      allParticipants,
      allSettlements,
    );
    const fromIndex = projectGroupBalancesFromIndex(aliasedGroup, index);
    const direct = projectGroupBalances(
      aliasedGroup,
      allTransactions,
      allPayers,
      allParticipants,
      allSettlements,
    );

    expect(fromIndex).toEqual(direct);
    // alice: +150 - 50 - 45 - 25 + 10 = +40; bob: +90 - 100 - 45 + 25 - 10 = -40
    expect(fromIndex.balances).toEqual({ alice: 40n, bob: -40n });
    expect(fromIndex.expenses).toEqual([aliasedExpenseA, aliasedExpenseB]);

    const otherFromIndex = projectGroupBalancesFromIndex(otherGroup, index);
    expect(otherFromIndex.balances).toEqual({ carol: 0n });
    expect(otherFromIndex.expenses).toEqual([otherExpense]);
  });

  it('preserves GROUP_UNAVAILABLE, INCOMPLETE_GROUP_SPLITS, and INCOMPLETE_GROUP_SETTLEMENTS errors via index', () => {
    const emptyIndex = buildGroupLedgerIndex([], [], [], []);
    expect(() => projectGroupBalancesFromIndex({ currency: 'USD' }, emptyIndex)).toThrow(
      'GROUP_UNAVAILABLE',
    );
    expect(() => projectGroupBalancesFromIndex({ id: 'g1' }, emptyIndex)).toThrow(
      'GROUP_UNAVAILABLE',
    );

    const incompleteSettlementIndex = buildGroupLedgerIndex([expense], payers, participants, [
      {
        id: 'bad-s',
        groupId: 'group-cloud',
        currency: 'USD',
        fromUserId: 'bob',
        toUserId: 'alice',
        amountMinor: 12.5,
      },
    ]);
    expect(() => projectGroupBalancesFromIndex(group, incompleteSettlementIndex)).toThrow(
      'INCOMPLETE_GROUP_SETTLEMENTS',
    );
  });

  it('scales linearly without nested scans over payer and participant arrays', () => {
    const groupCount = 20;
    const expensesPerGroup = 25; // 500 total expenses, 2,500 total split rows
    const groups: Array<{ id: string; _id: string; currency: string }> = [];
    const transactions: Array<Record<string, unknown>> = [];
    const trackedPayers: Array<Record<string, unknown>> = [];
    const trackedParticipants: Array<Record<string, unknown>> = [];
    const trackedSettlements: Array<Record<string, unknown>> = [];
    let splitTransactionIdReads = 0;

    const trackSplit = (record: Record<string, unknown>, txId: string) => {
      Object.defineProperty(record, 'transactionId', {
        enumerable: true,
        get() {
          splitTransactionIdReads += 1;
          return txId;
        },
      });
      return record;
    };

    for (let g = 0; g < groupCount; g += 1) {
      const localG = `g-local-${g}`;
      const cloudG = `g-cloud-${g}`;
      groups.push({ id: localG, _id: cloudG, currency: 'USD' });
      for (let e = 0; e < expensesPerGroup; e += 1) {
        const idx = g * expensesPerGroup + e;
        const localT = `t-local-${idx}`;
        const cloudT = `t-cloud-${idx}`;
        transactions.push({
          id: localT,
          cloudId: cloudT,
          groupId: e % 2 === 0 ? localG : cloudG,
          type: 'expense',
          status: 'posted',
          currency: 'USD',
          amountMinor: 400n,
        });
        trackedPayers.push(
          trackSplit(
            { id: `p-${idx}`, userId: `u-${e % 4}`, amountMinor: 400n },
            e % 2 === 0 ? cloudT : localT,
          ),
        );
        for (let m = 0; m < 4; m += 1) {
          trackedParticipants.push(
            trackSplit(
              { id: `r-${idx}-${m}`, userId: `u-${m}`, amountMinor: 100n },
              m % 2 === 0 ? localT : cloudT,
            ),
          );
        }
      }
      trackedSettlements.push({
        id: `s-${g}`,
        groupId: g % 2 === 0 ? localG : cloudG,
        currency: 'USD',
        fromUserId: 'u-1',
        toUserId: 'u-0',
        amountMinor: 50n,
      });
    }

    const totalSplitRows = trackedPayers.length + trackedParticipants.length;
    const index = buildGroupLedgerIndex(
      transactions,
      trackedPayers,
      trackedParticipants,
      trackedSettlements,
    );
    for (const targetGroup of groups) {
      const result = projectGroupBalancesFromIndex(targetGroup, index);
      expect(result.expenses).toHaveLength(expensesPerGroup);
    }
    // Nested scans would perform 500 * 2,500 = 1,250,000 transactionId reads.
    expect(splitTransactionIdReads).toBe(totalSplitRows);

    // Single-group projectGroupBalances must also stay linear in split row count.
    splitTransactionIdReads = 0;
    const singleResult = projectGroupBalances(
      groups[0]!,
      transactions,
      trackedPayers,
      trackedParticipants,
      trackedSettlements,
    );
    expect(singleResult.expenses).toHaveLength(expensesPerGroup);
    expect(splitTransactionIdReads).toBe(totalSplitRows);
  });
});
