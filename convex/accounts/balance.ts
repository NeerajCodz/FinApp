import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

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

export function nextAccountBalance(
  account: { openingBalanceMinor: bigint; balanceMinor?: bigint },
  delta: bigint,
): bigint {
  return (account.balanceMinor ?? account.openingBalanceMinor) + delta;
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
 * Patches only `accounts.balanceMinor` for each account with a non-zero delta.
 * Must be called after the transaction write has been persisted in `ctx.db`: when an
 * existing account has not yet been backfilled (`balanceMinor === undefined`), it lazily
 * materializes the full balance from `computeAccountBalanceMinor` so historical
 * transactions are never dropped.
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
    const balanceMinor =
      account.balanceMinor !== undefined
        ? account.balanceMinor + delta
        : await computeAccountBalanceMinor(ctx, account);
    await ctx.db.patch(accountId, { balanceMinor });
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

export async function computeAccountBalanceMinor(
  ctx: Pick<QueryCtx, 'db'>,
  account: Pick<Doc<'accounts'>, '_id' | 'ownerId' | 'openingBalanceMinor'>,
): Promise<bigint> {
  const [sourceTransactions, transferTransactions] = await Promise.all([
    ctx.db
      .query('transactions')
      .withIndex('by_account_deletedAt_groupId', (q) =>
        q.eq('accountId', account._id).eq('deletedAt', undefined),
      )
      .collect(),
    ctx.db
      .query('transactions')
      .withIndex('by_transferAccountId_deletedAt_groupId', (q) =>
        q.eq('transferAccountId', String(account._id)).eq('deletedAt', undefined),
      )
      .collect(),
  ]);
  let balance = account.openingBalanceMinor;
  for (const transaction of sourceTransactions) {
    if (
      transaction.ownerId !== account.ownerId ||
      transaction.status !== 'posted' ||
      transaction.deletedAt !== undefined
    )
      continue;
    const outgoing = transaction.type === 'expense' || transaction.type === 'transfer';
    balance += outgoing
      ? -(transaction.accountAmountMinor ?? transaction.amountMinor)
      : transaction.amountMinor;
  }
  for (const transaction of transferTransactions) {
    if (
      transaction.ownerId !== account.ownerId ||
      transaction.status !== 'posted' ||
      transaction.deletedAt !== undefined ||
      transaction.type !== 'transfer'
    )
      continue;
    balance += transaction.amountMinor;
  }
  return balance;
}
