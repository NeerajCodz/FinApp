import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  balanceDeltas,
  calculateNetBalances,
  type BalanceMap,
  type ParticipantAmount,
} from '../splits/domain';

type Ctx = QueryCtx | MutationCtx;

export type MaterializedGroupState = {
  balances: BalanceMap;
  settledUserIds: Set<string>;
};

/** Computes per-member balance deltas for an edited expense directly from its before/after splits. */
export function expenseEditDeltas(
  beforePayers: readonly ParticipantAmount[],
  beforeParticipants: readonly ParticipantAmount[],
  afterPayers: readonly ParticipantAmount[],
  afterParticipants: readonly ParticipantAmount[],
): BalanceMap {
  return balanceDeltas(
    calculateNetBalances(beforePayers, beforeParticipants, []),
    calculateNetBalances(afterPayers, afterParticipants, []),
  );
}

/** Computes per-member balance deltas for deleting a posted expense in the group's currency. */
export function expenseDeleteDeltas(
  payers: readonly ParticipantAmount[],
  participants: readonly ParticipantAmount[],
): BalanceMap {
  return balanceDeltas(calculateNetBalances(payers, participants, []), {});
}

/** Computes per-member balance deltas when participant shares change across one or more expenses. */
export function participantsEditDeltas(
  beforeParticipants: readonly ParticipantAmount[],
  afterParticipants: readonly ParticipantAmount[],
): BalanceMap {
  return balanceDeltas(
    calculateNetBalances([], beforeParticipants, []),
    calculateNetBalances([], afterParticipants, []),
  );
}

/** Applies a delta map to an in-memory BalanceMap without mutating the input. */
export function applyBalanceDeltasToMap(before: BalanceMap, deltas: BalanceMap): BalanceMap {
  const after: BalanceMap = { ...before };
  for (const [userId, delta] of Object.entries(deltas)) {
    after[userId] = (after[userId] ?? 0n) + delta;
  }
  return after;
}

/** Reads materialized member balances and live settled user IDs in one indexed query. */
export async function readMaterializedGroupState(
  ctx: Ctx,
  groupId: Id<'groups'>,
): Promise<MaterializedGroupState> {
  const rows = await ctx.db
    .query('groupMemberBalances')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .collect();
  const balances: BalanceMap = {};
  const settledUserIds = new Set<string>();
  for (const row of rows) {
    balances[row.userId] = row.balanceMinor;
    if (row.settlementCount > 0) settledUserIds.add(row.userId);
  }
  return { balances, settledUserIds };
}

/**
 * Atomically applies incremental balance and settlement-count deltas to `groupMemberBalances`.
 * Rows with `balanceMinor === 0n` and `settlementCount === 0` are removed to keep the table compact,
 * while rows with `settlementCount > 0` are preserved so `settledImpact` remains accurate.
 */
export async function applyGroupBalanceDeltas(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  deltas: BalanceMap,
  settlementCountDeltas?: Record<string, number>,
): Promise<void> {
  const userIds = new Set([...Object.keys(deltas), ...Object.keys(settlementCountDeltas ?? {})]);
  for (const userId of userIds) {
    const balanceDelta = deltas[userId] ?? 0n;
    const settlementDelta = settlementCountDeltas?.[userId] ?? 0;
    if (balanceDelta === 0n && settlementDelta === 0) continue;
    const memberUserId = ctx.db.normalizeId('users', userId);
    if (!memberUserId) continue;
    const existing = await ctx.db
      .query('groupMemberBalances')
      .withIndex('by_group_user', (q) => q.eq('groupId', groupId).eq('userId', memberUserId))
      .unique();
    const nextBalance = (existing?.balanceMinor ?? 0n) + balanceDelta;
    const nextSettlementCount = Math.max(0, (existing?.settlementCount ?? 0) + settlementDelta);
    if (existing) {
      if (nextBalance === 0n && nextSettlementCount === 0) {
        await ctx.db.delete(existing._id);
      } else {
        await ctx.db.patch(existing._id, {
          balanceMinor: nextBalance,
          settlementCount: nextSettlementCount,
        });
      }
    } else if (nextBalance !== 0n || nextSettlementCount > 0) {
      await ctx.db.insert('groupMemberBalances', {
        groupId,
        userId: memberUserId,
        balanceMinor: nextBalance,
        settlementCount: nextSettlementCount,
      });
    }
  }
}
