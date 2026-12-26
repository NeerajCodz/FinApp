import type { Doc, Id } from '../_generated/dataModel';
import { query } from '../_generated/server';
import { v } from 'convex/values';
import { getOptionalUser, requireIdentity } from '../shared/auth';
import {
  type AccountBalanceStatus,
  createInlineReconciliationBudget,
  hasTrustedAccountBalance,
  resolveAccountBalance,
} from './balance';

export type AccountSummary = {
  id: string;
  name: string;
  type: 'cash' | 'bank' | 'card' | 'wallet' | 'loan' | 'other';
  customType?: string;
  currency: string;
  balanceMinor?: bigint;
  balanceStatus: AccountBalanceStatus;
  icon?: string;
  color?: string;
  isIncludedInTotal: boolean;
  createdAt: number;
  archivedAt?: number;
};
export function visibleAccounts(accounts: readonly AccountSummary[]): AccountSummary[] {
  return accounts.filter((account) => account.archivedAt === undefined);
}

export type AccountDetail = {
  account: Omit<Doc<'accounts'>, 'balanceMinor'> & { balanceMinor?: bigint };
  balanceMinor?: bigint;
  balanceStatus: AccountBalanceStatus;
  transactions: Doc<'transactions'>[];
};

const DETAIL_TRANSACTION_LIMIT = 50;

export const detail = query({
  args: { accountId: v.id('accounts'), omitTransactions: v.optional(v.literal(true)) },
  handler: async (ctx, { accountId, omitTransactions }): Promise<AccountDetail | null> => {
    await requireIdentity(ctx);
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    const account = await ctx.db.get(accountId);
    if (!account || account.ownerId !== user._id || account.archivedAt !== undefined) return null;
    const [resolved, sourceTransactions, transferTransactions] = await Promise.all([
      hasTrustedAccountBalance(account)
        ? Promise.resolve({
            balanceStatus: 'ready' as const,
            balanceMinor: account.balanceMinor,
          })
        : resolveAccountBalance(ctx, account),
      omitTransactions
        ? []
        : ctx.db
            .query('transactions')
            .withIndex('by_owner_account_deletedAt_status_occurredAt', (q) =>
              q
                .eq('ownerId', user._id)
                .eq('accountId', accountId)
                .eq('deletedAt', undefined)
                .eq('status', 'posted'),
            )
            .order('desc')
            .take(DETAIL_TRANSACTION_LIMIT),
      omitTransactions
        ? []
        : ctx.db
            .query('transactions')
            .withIndex('by_owner_transferAccountId_deletedAt_status_occurredAt', (q) =>
              q
                .eq('ownerId', user._id)
                .eq('transferAccountId', String(accountId))
                .eq('deletedAt', undefined)
                .eq('status', 'posted'),
            )
            .order('desc')
            .take(DETAIL_TRANSACTION_LIMIT),
    ]);
    const transactionsById = new Map<Id<'transactions'>, Doc<'transactions'>>();
    for (const transaction of sourceTransactions) {
      transactionsById.set(transaction._id, transaction);
    }
    for (const transaction of transferTransactions) {
      transactionsById.set(transaction._id, transaction);
    }
    const accountTransactions = [...transactionsById.values()]
      .sort((a, b) => b.occurredAt - a.occurredAt || b._creationTime - a._creationTime)
      .slice(0, DETAIL_TRANSACTION_LIMIT);
    return {
      account:
        resolved.balanceStatus === 'ready'
          ? { ...account, balanceMinor: resolved.balanceMinor }
          : { ...account, balanceMinor: undefined },
      balanceMinor: resolved.balanceMinor,
      balanceStatus: resolved.balanceStatus,
      transactions: accountTransactions,
    };
  },
});
export const list = query({
  args: {},
  handler: async (ctx): Promise<AccountSummary[]> => {
    await requireIdentity(ctx);
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const accounts = await ctx.db
      .query('accounts')
      .withIndex('by_owner_archivedAt', (q) =>
        q.eq('ownerId', user._id).eq('archivedAt', undefined),
      )
      .collect();
    const budget = createInlineReconciliationBudget();
    const summaries: AccountSummary[] = [];
    for (const account of accounts) {
      const resolved = hasTrustedAccountBalance(account)
        ? ({ balanceStatus: 'ready', balanceMinor: account.balanceMinor } as const)
        : await resolveAccountBalance(ctx, account, budget);
      summaries.push({
        id: account._id,
        name: account.name,
        type: account.type,
        currency: account.currency,
        customType: account.customType,
        balanceMinor: resolved.balanceMinor,
        balanceStatus: resolved.balanceStatus,
        icon: account.icon,
        color: account.color,
        isIncludedInTotal: account.isIncludedInTotal,
        createdAt: account.createdAt,
        archivedAt: account.archivedAt,
      });
    }
    return visibleAccounts(summaries);
  },
});
