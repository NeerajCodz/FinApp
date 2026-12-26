import { asTransactionMinor } from './personalTransactionForm';

type BalanceRecord = Record<string, unknown>;

export const accountBalanceUnavailable = 'Balance updating';

export function projectAccountBalanceDeltas(transactions: readonly BalanceRecord[]) {
  const deltas = new Map<string, bigint>();
  function add(accountId: unknown, amount: bigint) {
    if (typeof accountId !== 'string' || !accountId || amount === 0n) return;
    deltas.set(accountId, (deltas.get(accountId) ?? 0n) + amount);
  }
  function contribute(transaction: BalanceRecord, sign: bigint) {
    if (transaction.status !== 'posted' || transaction.deletedAt !== undefined) return;
    const amount = asTransactionMinor(transaction.amountMinor);
    const outgoing = transaction.type === 'expense' || transaction.type === 'transfer';
    add(
      transaction.accountId,
      sign * (outgoing ? -asTransactionMinor(transaction.accountAmountMinor ?? amount) : amount),
    );
    if (transaction.type === 'transfer') add(transaction.transferAccountId, sign * amount);
  }
  for (const transaction of transactions) {
    // No baseline means this is a server row, not an outstanding local write.
    const before = transaction.balanceBaseline;
    if (before !== null && (typeof before !== 'object' || Array.isArray(before))) continue;
    if (before) contribute(before as BalanceRecord, -1n);
    contribute(transaction, 1n);
  }
  return deltas;
}

export function projectAccountBalance(
  account: BalanceRecord,
  deltas: ReadonlyMap<string, bigint>,
): bigint | null {
  if (account.balanceStatus === 'pending_sync' || account.balanceStatus === 'pending_migration')
    return null;
  let balance = asTransactionMinor(account.balanceMinor ?? account.openingBalanceMinor);
  const aliases = new Set([account.id, account._id, account.cloudId, account.clientId]);
  for (const id of aliases) if (typeof id === 'string') balance += deltas.get(id) ?? 0n;
  return balance;
}

export function aggregateLocalAccountBalances(
  accounts: readonly {
    currency: string;
    isIncludedInTotal: boolean;
    balanceMinor: bigint | null;
  }[],
) {
  const totals = new Map<string, bigint | null>();
  for (const { currency, isIncludedInTotal, balanceMinor } of accounts) {
    if (!isIncludedInTotal) continue;
    const total = totals.get(currency);
    totals.set(
      currency,
      total === null || balanceMinor === null ? null : (total ?? 0n) + balanceMinor,
    );
  }
  return [...totals]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, amountMinor]) => ({ currency, amountMinor }));
}
