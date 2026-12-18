import { internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { advanceReadPointer, type ChatScope } from './shared/chat';
import { foldBudgets } from './categories/fromBudgets';
import { ACCOUNT_BALANCE_VERSION, computeAccountBalanceMinor } from './accounts/balance';
import { ledgerBalances, loadGroupLedger } from './groups/ledger';

export const removeLegacyCategoryKind = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query('categories').paginate({ numItems: 100, cursor });
    let removed = 0;
    for (const category of page.page) {
      if (category.kind === undefined) continue;
      await ctx.db.patch(category._id, { kind: undefined });
      removed += 1;
    }
    return {
      cursor: page.isDone ? null : page.continueCursor,
      done: page.isDone,
      removed,
    };
  },
});

/**
 * Optional: folds legacy per-message receipts into chatReadPointers. Queries already fall back
 * to the newest legacy receipt, so this only removes that fallback read. Run per table until done.
 */
export const backfillChatReadPointers = internalMutation({
  args: {
    table: v.union(v.literal('groupMessageReads'), v.literal('directMessageReads')),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { table, cursor }) => {
    const page = await ctx.db.query(table).paginate({ numItems: 100, cursor });
    let advanced = 0;
    for (const receipt of page.page) {
      const message = await ctx.db.get(receipt.messageId);
      const readAt = message?.createdAt ?? receipt.seenAt;
      const scope: ChatScope =
        'groupId' in receipt
          ? { type: 'group', id: receipt.groupId }
          : { type: 'direct', id: receipt.conversationId };
      await advanceReadPointer(ctx, scope, receipt.userId, readAt);
      advanced += 1;
    }
    return { cursor: page.isDone ? null : page.continueCursor, done: page.isDone, advanced };
  },
});

/**
 * Budgets → category limits (v1.11.1). Run until `done`:
 * `npx convex run migrations:foldBudgetsIntoCategoryLimits '{"cursor":null}'`.
 * Walks users; each user's active budgets become category limits (see
 * `categories/fromBudgets.ts`): a single-category budget sets that category's monthly limit
 * when it has none (the category's own limit wins otherwise; of two budgets for one category
 * the larger wins); overall budgets are retired with a notification. Budgets in Trash are left
 * there (restoring one folds it in). Idempotent: handled budgets get `migratedAt`.
 */
export const foldBudgetsIntoCategoryLimits = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query('users').paginate({ numItems: 50, cursor });
    const totals = { converted: 0, kept: 0, retired: 0, skipped: 0 };
    for (const user of page.page) {
      const budgets = await ctx.db
        .query('budgets')
        .withIndex('by_owner_period', (q) => q.eq('ownerId', user._id))
        .collect();
      if (!budgets.length) continue;
      const result = await foldBudgets(ctx, user._id, budgets);
      totals.converted += result.converted;
      totals.kept += result.kept;
      totals.retired += result.retired;
      totals.skipped += result.skipped;
      for (const line of result.log) console.log(`[foldBudgets] user ${String(user._id)}: ${line}`);
    }
    return { cursor: page.isDone ? null : page.continueCursor, done: page.isDone, ...totals };
  },
});

/**
 * Materializes and reconciles `balanceMinor` on existing `accounts` from `openingBalanceMinor`
 * plus all posted non-deleted transactions, stamping `balanceVersion`. Run until `done`:
 * `npx convex run migrations:backfillAccountBalances '{"cursor":null}'`.
 * Idempotent: accounts whose stored `balanceMinor` and `balanceVersion` already match are
 * skipped without writes, and `updatedAt` / `syncChanges` are untouched so offline clients do
 * not flag conflicts.
 */
export const backfillAccountBalances = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query('accounts').paginate({ numItems: 20, cursor });
    let updated = 0;
    let skipped = 0;
    for (const account of page.page) {
      const balanceMinor = await computeAccountBalanceMinor(ctx, account);
      if (
        account.balanceMinor === balanceMinor &&
        account.balanceVersion === ACCOUNT_BALANCE_VERSION
      ) {
        skipped += 1;
        continue;
      }
      await ctx.db.patch(account._id, {
        balanceMinor,
        balanceVersion: ACCOUNT_BALANCE_VERSION,
      });
      updated += 1;
    }
    return {
      cursor: page.isDone ? null : page.continueCursor,
      done: page.isDone,
      updated,
      skipped,
    };
  },
});

/**
 * Materializes per-member balances and live settlement counts in `groupMemberBalances` for
 * existing groups and sets `groups.balancesStatus` (`ready` or `incomplete`). Run until `done`:
 * `npx convex run migrations:backfillGroupBalances '{"cursor":null}'`.
 * Idempotent: groups whose `balancesStatus` is already set are skipped without writes, and
 * `updatedAt` / `syncChanges` are untouched so offline clients do not flag conflicts.
 */
export const backfillGroupBalances = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query('groups').paginate({ numItems: 10, cursor });
    let materialized = 0;
    let incomplete = 0;
    let skipped = 0;
    for (const group of page.page) {
      if (group.balancesStatus !== undefined) {
        skipped += 1;
        continue;
      }
      try {
        const ledger = await loadGroupLedger(ctx, group._id, group.currency);
        const balances = ledgerBalances(ledger);
        const settlementCounts = new Map<string, number>();
        for (const settlement of ledger.settlements) {
          settlementCounts.set(
            settlement.fromUserId,
            (settlementCounts.get(settlement.fromUserId) ?? 0) + 1,
          );
          settlementCounts.set(
            settlement.toUserId,
            (settlementCounts.get(settlement.toUserId) ?? 0) + 1,
          );
        }
        const existingRows = await ctx.db
          .query('groupMemberBalances')
          .withIndex('by_group', (q) => q.eq('groupId', group._id))
          .collect();
        const existingByUser = new Map(existingRows.map((row) => [String(row.userId), row]));
        const userIds = new Set([...Object.keys(balances), ...settlementCounts.keys()]);
        for (const userId of userIds) {
          const balanceMinor = balances[userId] ?? 0n;
          const settlementCount = settlementCounts.get(userId) ?? 0;
          const existing = existingByUser.get(userId);
          existingByUser.delete(userId);
          if (balanceMinor === 0n && settlementCount === 0) {
            if (existing) await ctx.db.delete(existing._id);
            continue;
          }
          if (existing) {
            if (
              existing.balanceMinor !== balanceMinor ||
              existing.settlementCount !== settlementCount
            ) {
              await ctx.db.patch(existing._id, { balanceMinor, settlementCount });
            }
          } else {
            const memberId = ctx.db.normalizeId('users', userId);
            if (!memberId) continue;
            await ctx.db.insert('groupMemberBalances', {
              groupId: group._id,
              userId: memberId,
              balanceMinor,
              settlementCount,
            });
          }
        }
        for (const stale of existingByUser.values()) {
          await ctx.db.delete(stale._id);
        }
        await ctx.db.patch(group._id, { balancesStatus: 'ready' });
        materialized += 1;
      } catch (error) {
        if (error instanceof Error && error.message === 'INCOMPLETE_GROUP_SPLITS') {
          await ctx.db.patch(group._id, { balancesStatus: 'incomplete' });
          incomplete += 1;
          continue;
        }
        throw error;
      }
    }
    return {
      cursor: page.isDone ? null : page.continueCursor,
      done: page.isDone,
      materialized,
      incomplete,
      skipped,
    };
  },
});
