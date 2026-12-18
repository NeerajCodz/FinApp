import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { internal } from '../_generated/api';

export type BalanceAffectingTransaction = {
  ownerId?: Id<'users'>;
  accountId?: Id<'accounts'>;
  transferAccountId?: string;
  type: 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';
  amountMinor: bigint;
  accountAmountMinor?: bigint;
  status: 'pending' | 'posted' | 'voided';
  deletedAt?: number;
};

export const ACCOUNT_BALANCE_VERSION = 1;

export type AccountBalanceStatus = 'ready' | 'pending_migration';

export type ResolvedAccountBalance =
  | { balanceStatus: 'ready'; balanceMinor: bigint }
  | { balanceStatus: 'pending_migration'; balanceMinor: undefined };

/**
 * Maximum number of posted transactions scanned inline during a single-request legacy balance
 * reconciliation. Legacy accounts exceeding this bound avoid unbounded `.collect()` scans:
 * read-only queries surface a typed `balanceStatus: 'pending_migration'` with `balanceMinor: undefined`
 * (never silently serving stale or opening balances, and never blocking unaffected accounts),
 * and writes schedule bounded background reconciliation via `internal.migrations.reconcileAccountBalance`.
 */
export const INLINE_RECONCILIATION_TX_LIMIT = 500;

/**
 * Shared transaction-read budget across all unreconciled legacy accounts in a multi-account
 * query (`accounts.queries.list` or `sync.queries.bootstrapSection('accounts')`).
 */
export const QUERY_INLINE_RECONCILIATION_BUDGET = 2_000;

export type InlineReconciliationBudget = {
  remaining: number;
};

export function createInlineReconciliationBudget(
  limit = QUERY_INLINE_RECONCILIATION_BUDGET,
): InlineReconciliationBudget {
  return { remaining: Math.max(0, Math.floor(limit)) };
}

export type BoundedBalanceResult =
  { complete: true; balanceMinor: bigint; scanned: number } | { complete: false; scanned: number };

export function hasTrustedAccountBalance(
  account: Pick<Doc<'accounts'>, 'balanceMinor' | 'balanceVersion'>,
): account is Pick<Doc<'accounts'>, 'balanceMinor' | 'balanceVersion'> & { balanceMinor: bigint } {
  return account.balanceMinor !== undefined && account.balanceVersion === ACCOUNT_BALANCE_VERSION;
}

export function sourceTransactionDelta(
  transaction: Pick<
    Doc<'transactions'>,
    'ownerId' | 'status' | 'deletedAt' | 'type' | 'amountMinor' | 'accountAmountMinor'
  >,
  ownerId: Id<'users'>,
): bigint {
  if (
    transaction.ownerId !== ownerId ||
    transaction.status !== 'posted' ||
    transaction.deletedAt !== undefined
  ) {
    return 0n;
  }
  const outgoing = transaction.type === 'expense' || transaction.type === 'transfer';
  return outgoing
    ? -(transaction.accountAmountMinor ?? transaction.amountMinor)
    : transaction.amountMinor;
}

export function incomingTransferDelta(
  transaction: Pick<
    Doc<'transactions'>,
    'ownerId' | 'status' | 'deletedAt' | 'type' | 'amountMinor'
  >,
  ownerId: Id<'users'>,
): bigint {
  if (
    transaction.ownerId !== ownerId ||
    transaction.status !== 'posted' ||
    transaction.deletedAt !== undefined ||
    transaction.type !== 'transfer'
  ) {
    return 0n;
  }
  return transaction.amountMinor;
}

export async function tryComputeAccountBalanceMinorBounded(
  ctx: Pick<QueryCtx, 'db'>,
  account: Pick<Doc<'accounts'>, '_id' | 'ownerId' | 'openingBalanceMinor'>,
  maxTransactions = INLINE_RECONCILIATION_TX_LIMIT,
): Promise<BoundedBalanceResult> {
  const budget = Math.max(0, Math.floor(maxTransactions));
  const sourceTransactions = await ctx.db
    .query('transactions')
    .withIndex('by_owner_account_deletedAt_status_occurredAt', (q) =>
      q
        .eq('ownerId', account.ownerId)
        .eq('accountId', account._id)
        .eq('deletedAt', undefined)
        .eq('status', 'posted'),
    )
    .take(budget + 1);
  if (sourceTransactions.length > budget) {
    return { complete: false, scanned: sourceTransactions.length };
  }
  const remaining = budget - sourceTransactions.length;
  const transferTransactions = await ctx.db
    .query('transactions')
    .withIndex('by_owner_transferAccountId_deletedAt_status_occurredAt', (q) =>
      q
        .eq('ownerId', account.ownerId)
        .eq('transferAccountId', String(account._id))
        .eq('deletedAt', undefined)
        .eq('status', 'posted'),
    )
    .take(remaining + 1);
  const scanned = sourceTransactions.length + transferTransactions.length;
  if (transferTransactions.length > remaining) {
    return { complete: false, scanned };
  }
  let balance = account.openingBalanceMinor;
  for (const transaction of sourceTransactions) {
    balance += sourceTransactionDelta(transaction, account.ownerId);
  }
  for (const transaction of transferTransactions) {
    balance += incomingTransferDelta(transaction, account.ownerId);
  }
  return { complete: true, balanceMinor: balance, scanned };
}

export async function resolveAccountBalance(
  ctx: Pick<QueryCtx, 'db'>,
  account: Pick<
    Doc<'accounts'>,
    '_id' | 'ownerId' | 'openingBalanceMinor' | 'balanceMinor' | 'balanceVersion'
  >,
  budget?: InlineReconciliationBudget,
): Promise<ResolvedAccountBalance> {
  if (hasTrustedAccountBalance(account)) {
    return { balanceStatus: 'ready', balanceMinor: account.balanceMinor };
  }
  if (budget && budget.remaining <= 0) {
    return { balanceStatus: 'pending_migration', balanceMinor: undefined };
  }
  const effectiveBudget = budget
    ? Math.min(INLINE_RECONCILIATION_TX_LIMIT, Math.max(0, budget.remaining))
    : INLINE_RECONCILIATION_TX_LIMIT;
  const result = await tryComputeAccountBalanceMinorBounded(ctx, account, effectiveBudget);
  if (budget) {
    budget.remaining = Math.max(0, budget.remaining - result.scanned);
  }
  if (!result.complete) {
    return { balanceStatus: 'pending_migration', balanceMinor: undefined };
  }
  return { balanceStatus: 'ready', balanceMinor: result.balanceMinor };
}

function addDelta(
  deltas: Map<Id<'accounts'>, bigint>,
  accountId: Id<'accounts'>,
  delta: bigint,
): void {
  if (delta === 0n) return;
  const next = (deltas.get(accountId) ?? 0n) + delta;
  if (next === 0n) deltas.delete(accountId);
  else deltas.set(accountId, next);
}

function addTransactionContribution(
  ctx: Pick<MutationCtx, 'db'>,
  deltas: Map<Id<'accounts'>, bigint>,
  transaction: BalanceAffectingTransaction | null | undefined,
  sign: 1n | -1n,
): void {
  if (!transaction || transaction.status !== 'posted' || transaction.deletedAt !== undefined)
    return;
  if (transaction.accountId) {
    const outgoing = transaction.type === 'expense' || transaction.type === 'transfer';
    const sourceDelta = outgoing
      ? -(transaction.accountAmountMinor ?? transaction.amountMinor)
      : transaction.amountMinor;
    addDelta(deltas, transaction.accountId, sourceDelta * sign);
  }
  if (transaction.type === 'transfer' && transaction.transferAccountId) {
    const destinationId = ctx.db.normalizeId('accounts', transaction.transferAccountId);
    if (destinationId) addDelta(deltas, destinationId, transaction.amountMinor * sign);
  }
}

export function accumulateTransactionBalanceDelta(
  ctx: Pick<MutationCtx, 'db'>,
  deltas: Map<Id<'accounts'>, bigint>,
  before: BalanceAffectingTransaction | null | undefined,
  after: BalanceAffectingTransaction | null | undefined,
): void {
  addTransactionContribution(ctx, deltas, before, -1n);
  addTransactionContribution(ctx, deltas, after, 1n);
}

/**
 * Patches only `accounts.balanceMinor` (and `balanceVersion` when reconciling legacy accounts)
 * for each account with a non-zero delta.
 * Must be called after the transaction write has been persisted in `ctx.db`: when an
 * existing account has not yet been reconciled (`balanceMinor === undefined` or
 * `balanceVersion !== ACCOUNT_BALANCE_VERSION`), it attempts a bounded inline reconciliation
 * via `tryComputeAccountBalanceMinorBounded`. If the legacy account exceeds the inline scan
 * limit, it bumps `balanceReconcileGeneration` and schedules bounded paged reconciliation via
 * `internal.migrations.reconcileAccountBalance` so the write never performs an unbounded scan.
 * Deliberately avoids touching `updatedAt` or emitting `accounts` syncChanges so
 * transaction-only writes do not trigger offline account edit conflicts.
 */
export async function applyAccountBalanceDeltas(
  ctx: MutationCtx,
  deltas: ReadonlyMap<Id<'accounts'>, bigint>,
): Promise<void> {
  for (const [accountId, delta] of deltas) {
    if (delta === 0n) continue;
    const account = await ctx.db.get(accountId);
    if (!account) continue;
    if (hasTrustedAccountBalance(account)) {
      await ctx.db.patch(accountId, {
        balanceMinor: account.balanceMinor + delta,
      });
      continue;
    }
    const bounded = await tryComputeAccountBalanceMinorBounded(ctx, account);
    if (bounded.complete) {
      await ctx.db.patch(accountId, {
        balanceMinor: bounded.balanceMinor,
        balanceVersion: ACCOUNT_BALANCE_VERSION,
        ...(account.balanceReconcileGeneration !== undefined
          ? { balanceReconcileGeneration: undefined }
          : {}),
      });
      continue;
    }
    const nextGeneration = (account.balanceReconcileGeneration ?? 0) + 1;
    await ctx.db.patch(accountId, {
      ...(account.balanceMinor !== undefined ? { balanceMinor: account.balanceMinor + delta } : {}),
      balanceReconcileGeneration: nextGeneration,
    });
    await ctx.scheduler.runAfter(0, internal.migrations.reconcileAccountBalance, {
      accountId,
      phase: 'source',
      cursor: null,
      runningBalanceMinor: account.openingBalanceMinor,
      generation: nextGeneration,
      attempt: 0,
    });
  }
}

export async function applyTransactionBalanceDelta(
  ctx: MutationCtx,
  before: BalanceAffectingTransaction | null | undefined,
  after: BalanceAffectingTransaction | null | undefined,
): Promise<void> {
  const deltas = new Map<Id<'accounts'>, bigint>();
  accumulateTransactionBalanceDelta(ctx, deltas, before, after);
  await applyAccountBalanceDeltas(ctx, deltas);
}

/**
 * Full ground-truth balance computation across all posted non-deleted transactions.
 * Retained for parity verification in tests; production reads, writes, and migrations use
 * bounded helpers (`tryComputeAccountBalanceMinorBounded` and paged `backfillAccountBalances`).
 */
export async function computeAccountBalanceMinor(
  ctx: Pick<QueryCtx, 'db'>,
  account: Pick<Doc<'accounts'>, '_id' | 'ownerId' | 'openingBalanceMinor'>,
): Promise<bigint> {
  const [sourceTransactions, transferTransactions] = await Promise.all([
    ctx.db
      .query('transactions')
      .withIndex('by_owner_account_deletedAt_status_occurredAt', (q) =>
        q
          .eq('ownerId', account.ownerId)
          .eq('accountId', account._id)
          .eq('deletedAt', undefined)
          .eq('status', 'posted'),
      )
      .collect(),
    ctx.db
      .query('transactions')
      .withIndex('by_owner_transferAccountId_deletedAt_status_occurredAt', (q) =>
        q
          .eq('ownerId', account.ownerId)
          .eq('transferAccountId', String(account._id))
          .eq('deletedAt', undefined)
          .eq('status', 'posted'),
      )
      .collect(),
  ]);
  let balance = account.openingBalanceMinor;
  for (const transaction of sourceTransactions) {
    balance += sourceTransactionDelta(transaction, account.ownerId);
  }
  for (const transaction of transferTransactions) {
    balance += incomingTransferDelta(transaction, account.ownerId);
  }
  return balance;
}
