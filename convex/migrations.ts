import { internalMutation } from './_generated/server';
import { internal } from './_generated/api';
import { v } from 'convex/values';
import { advanceReadPointer, type ChatScope } from './shared/chat';
import { foldBudgets } from './categories/fromBudgets';
import {
  ACCOUNT_BALANCE_VERSION,
  hasTrustedAccountBalance,
  incomingTransferDelta,
  sourceTransactionDelta,
  tryComputeAccountBalanceMinorBounded,
} from './accounts/balance';
import { ledgerBalances, loadGroupLedger } from './groups/ledger';
import { recordSyncChange } from './sync/common';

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

export const BACKFILL_ACCOUNT_PAGE_SIZE = 20;
export const BACKFILL_TX_PAGE_SIZE = 250;
const MAX_RECONCILE_ATTEMPTS = 3;

type BackfillAccountBalancesState =
  | { v: 1; kind: 'accounts'; accountsCursor: string | null }
  | { v: 1; kind: 'pending_accounts'; accountsCursor: string | null; pendingAccountIds: string[] }
  | {
      v: 1;
      kind: 'account_tx';
      accountsCursor: string | null;
      pendingAccountIds: string[];
      activeAccountId: string;
      phase: 'source' | 'transfer';
      txCursor: string | null;
      runningBalanceMinor: string;
      generation: number;
      attempt: number;
    };

function decodeBackfillAccountCursor(cursor: string | null): BackfillAccountBalancesState {
  if (cursor === null) {
    return { v: 1, kind: 'accounts', accountsCursor: null };
  }
  if (cursor.startsWith('{')) {
    const parsed = JSON.parse(cursor) as BackfillAccountBalancesState;
    if (parsed && parsed.v === 1) return parsed;
  }
  return { v: 1, kind: 'accounts', accountsCursor: cursor };
}

function encodeBackfillAccountCursor(state: BackfillAccountBalancesState): string {
  return JSON.stringify(state);
}

function nextCursorAfterAccount(
  accountsCursor: string | null,
  pendingAccountIds: string[],
): string | null {
  if (pendingAccountIds.length > 0) {
    return encodeBackfillAccountCursor({
      v: 1,
      kind: 'pending_accounts',
      accountsCursor,
      pendingAccountIds,
    });
  }
  if (accountsCursor !== null) {
    return encodeBackfillAccountCursor({
      v: 1,
      kind: 'accounts',
      accountsCursor,
    });
  }
  return null;
}

/**
 * Bounded per-account background reconciliation scheduled when a write touches a large legacy
 * account whose posted history exceeds `INLINE_RECONCILIATION_TX_LIMIT`. Scans at most one page
 * (`BACKFILL_TX_PAGE_SIZE`) of source or incoming-transfer transactions per invocation and
 * aborts cleanly if superseded by a newer write (`balanceReconcileGeneration`).
 */
export const reconcileAccountBalance = internalMutation({
  args: {
    accountId: v.id('accounts'),
    phase: v.union(v.literal('source'), v.literal('transfer')),
    cursor: v.union(v.string(), v.null()),
    runningBalanceMinor: v.int64(),
    generation: v.number(),
    attempt: v.number(),
  },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId);
    if (!account || hasTrustedAccountBalance(account)) {
      return { done: true, reconciled: false };
    }
    if ((account.balanceReconcileGeneration ?? 0) !== args.generation) {
      return { done: true, reconciled: false };
    }
    const page =
      args.phase === 'source'
        ? await ctx.db
            .query('transactions')
            .withIndex('by_owner_account_deletedAt_status_occurredAt', (q) =>
              q
                .eq('ownerId', account.ownerId)
                .eq('accountId', account._id)
                .eq('deletedAt', undefined)
                .eq('status', 'posted'),
            )
            .paginate({ numItems: BACKFILL_TX_PAGE_SIZE, cursor: args.cursor })
        : await ctx.db
            .query('transactions')
            .withIndex('by_owner_transferAccountId_deletedAt_status_occurredAt', (q) =>
              q
                .eq('ownerId', account.ownerId)
                .eq('transferAccountId', String(account._id))
                .eq('deletedAt', undefined)
                .eq('status', 'posted'),
            )
            .paginate({ numItems: BACKFILL_TX_PAGE_SIZE, cursor: args.cursor });
    let runningBalance = args.runningBalanceMinor;
    if (args.phase === 'source') {
      for (const transaction of page.page) {
        runningBalance += sourceTransactionDelta(transaction, account.ownerId);
      }
    } else {
      for (const transaction of page.page) {
        runningBalance += incomingTransferDelta(transaction, account.ownerId);
      }
    }
    if (!page.isDone || args.phase === 'source') {
      await ctx.scheduler.runAfter(0, internal.migrations.reconcileAccountBalance, {
        accountId: args.accountId,
        phase: page.isDone ? 'transfer' : args.phase,
        cursor: page.isDone ? null : page.continueCursor,
        runningBalanceMinor: runningBalance,
        generation: args.generation,
        attempt: args.attempt,
      });
      return { done: false, reconciled: false };
    }
    await ctx.db.patch(account._id, {
      balanceMinor: runningBalance,
      balanceVersion: ACCOUNT_BALANCE_VERSION,
      ...(account.balanceReconcileGeneration !== undefined
        ? { balanceReconcileGeneration: undefined }
        : {}),
    });
    await recordSyncChange(ctx, account.ownerId, 'accounts', String(account._id), Date.now());
    return { done: true, reconciled: true };
  },
});

/**
 * Materializes and reconciles `balanceMinor` on existing `accounts` from `openingBalanceMinor`
 * plus all posted non-deleted transactions, stamping `balanceVersion`. Run automatically after
 * `bunx convex deploy` in `.github/workflows/convex-deploy.yml` via
 * `bun run convex:backfill-account-balances` (or manually until `done`:
 * `npx convex run migrations:backfillAccountBalances '{"cursor":null}'`).
 * Bounded per invocation: reads at most `BACKFILL_ACCOUNT_PAGE_SIZE` accounts and
 * `BACKFILL_TX_PAGE_SIZE` (+1) transactions per call, using at most one `.paginate()` call per
 * invocation so large accounts never exceed Convex read limits.
 * Idempotent: already-reconciled accounts (`balanceVersion === ACCOUNT_BALANCE_VERSION`) are
 * skipped with 0 transaction reads and 0 writes. Reconciled records publish a balance invalidation
 * without changing account metadata or `updatedAt`.
 */
export const backfillAccountBalances = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const state = decodeBackfillAccountCursor(cursor);

    if (state.kind === 'account_tx') {
      const accountId = ctx.db.normalizeId('accounts', state.activeAccountId);
      const account = accountId ? await ctx.db.get(accountId) : null;
      if (!account) {
        const nextCursor = nextCursorAfterAccount(state.accountsCursor, state.pendingAccountIds);
        return { cursor: nextCursor, done: nextCursor === null, updated: 0, skipped: 0 };
      }
      if (hasTrustedAccountBalance(account)) {
        const nextCursor = nextCursorAfterAccount(state.accountsCursor, state.pendingAccountIds);
        return { cursor: nextCursor, done: nextCursor === null, updated: 0, skipped: 1 };
      }
      const currentGeneration = account.balanceReconcileGeneration ?? 0;
      if (currentGeneration !== state.generation) {
        if (state.attempt < MAX_RECONCILE_ATTEMPTS) {
          return {
            cursor: encodeBackfillAccountCursor({
              ...state,
              phase: 'source',
              txCursor: null,
              runningBalanceMinor: String(account.openingBalanceMinor),
              generation: currentGeneration,
              attempt: state.attempt + 1,
            }),
            done: false,
            updated: 0,
            skipped: 0,
          };
        }
        const nextCursor = nextCursorAfterAccount(state.accountsCursor, state.pendingAccountIds);
        return { cursor: nextCursor, done: nextCursor === null, updated: 0, skipped: 1 };
      }
      const page =
        state.phase === 'source'
          ? await ctx.db
              .query('transactions')
              .withIndex('by_owner_account_deletedAt_status_occurredAt', (q) =>
                q
                  .eq('ownerId', account.ownerId)
                  .eq('accountId', account._id)
                  .eq('deletedAt', undefined)
                  .eq('status', 'posted'),
              )
              .paginate({ numItems: BACKFILL_TX_PAGE_SIZE, cursor: state.txCursor })
          : await ctx.db
              .query('transactions')
              .withIndex('by_owner_transferAccountId_deletedAt_status_occurredAt', (q) =>
                q
                  .eq('ownerId', account.ownerId)
                  .eq('transferAccountId', String(account._id))
                  .eq('deletedAt', undefined)
                  .eq('status', 'posted'),
              )
              .paginate({ numItems: BACKFILL_TX_PAGE_SIZE, cursor: state.txCursor });
      let runningBalance = BigInt(state.runningBalanceMinor);
      if (state.phase === 'source') {
        for (const transaction of page.page) {
          runningBalance += sourceTransactionDelta(transaction, account.ownerId);
        }
      } else {
        for (const transaction of page.page) {
          runningBalance += incomingTransferDelta(transaction, account.ownerId);
        }
      }
      if (!page.isDone || state.phase === 'source') {
        return {
          cursor: encodeBackfillAccountCursor({
            ...state,
            phase: page.isDone ? 'transfer' : state.phase,
            txCursor: page.isDone ? null : page.continueCursor,
            runningBalanceMinor: String(runningBalance),
          }),
          done: false,
          updated: 0,
          skipped: 0,
        };
      }
      await ctx.db.patch(account._id, {
        balanceMinor: runningBalance,
        balanceVersion: ACCOUNT_BALANCE_VERSION,
        ...(account.balanceReconcileGeneration !== undefined
          ? { balanceReconcileGeneration: undefined }
          : {}),
      });
      await recordSyncChange(ctx, account.ownerId, 'accounts', String(account._id), Date.now());
      const nextCursor = nextCursorAfterAccount(state.accountsCursor, state.pendingAccountIds);
      return { cursor: nextCursor, done: nextCursor === null, updated: 1, skipped: 0 };
    }

    let accountsCursor: string | null;
    let accounts;
    if (state.kind === 'accounts') {
      const page = await ctx.db
        .query('accounts')
        .paginate({ numItems: BACKFILL_ACCOUNT_PAGE_SIZE, cursor: state.accountsCursor });
      accountsCursor = page.isDone ? null : page.continueCursor;
      accounts = page.page;
    } else {
      accountsCursor = state.accountsCursor;
      const loaded = await Promise.all(
        state.pendingAccountIds.map(async (rawId) => {
          const id = ctx.db.normalizeId('accounts', rawId);
          return id ? ctx.db.get(id) : null;
        }),
      );
      accounts = loaded.filter(
        (account): account is NonNullable<typeof account> => account !== null,
      );
    }

    let updated = 0;
    let skipped = 0;
    let txBudget = BACKFILL_TX_PAGE_SIZE;

    for (let i = 0; i < accounts.length; i += 1) {
      const account = accounts[i]!;
      if (hasTrustedAccountBalance(account)) {
        skipped += 1;
        continue;
      }
      if (txBudget <= 0) {
        return {
          cursor: encodeBackfillAccountCursor({
            v: 1,
            kind: 'pending_accounts',
            accountsCursor,
            pendingAccountIds: accounts.slice(i).map((item) => String(item._id)),
          }),
          done: false,
          updated,
          skipped,
        };
      }
      const bounded = await tryComputeAccountBalanceMinorBounded(ctx, account, txBudget);
      txBudget = Math.max(0, txBudget - bounded.scanned);
      if (bounded.complete) {
        await ctx.db.patch(account._id, {
          balanceMinor: bounded.balanceMinor,
          balanceVersion: ACCOUNT_BALANCE_VERSION,
          ...(account.balanceReconcileGeneration !== undefined
            ? { balanceReconcileGeneration: undefined }
            : {}),
        });
        await recordSyncChange(ctx, account.ownerId, 'accounts', String(account._id), Date.now());
        updated += 1;
        continue;
      }
      return {
        cursor: encodeBackfillAccountCursor({
          v: 1,
          kind: 'account_tx',
          accountsCursor,
          pendingAccountIds: accounts.slice(i + 1).map((item) => String(item._id)),
          activeAccountId: String(account._id),
          phase: 'source',
          txCursor: null,
          runningBalanceMinor: String(account.openingBalanceMinor),
          generation: account.balanceReconcileGeneration ?? 0,
          attempt: 0,
        }),
        done: false,
        updated,
        skipped,
      };
    }

    const nextCursor =
      accountsCursor !== null
        ? encodeBackfillAccountCursor({ v: 1, kind: 'accounts', accountsCursor })
        : null;
    return {
      cursor: nextCursor,
      done: nextCursor === null,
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
