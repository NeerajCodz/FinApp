export type AccountBalanceForTotals = {
  currency: string;
  isIncludedInTotal: boolean;
  balanceMinor?: bigint;
  balanceStatus?: 'ready' | 'pending_migration';
};

export type CompleteCurrencyTotal = {
  currency: string;
  balanceMinor: bigint;
};

export type IncompleteCurrencyTotal = {
  currency: string;
  status: 'pending_migration';
  readyAccountCount: number;
  pendingAccountCount: number;
  /** Sum of ready included accounts in this currency; omitted when no included account is ready. */
  knownSubtotalMinor?: bigint;
};

export type AccountCurrencyTotals = {
  totals: CompleteCurrencyTotal[];
  incompleteTotals: IncompleteCurrencyTotal[];
};

/**
 * Aggregates per-currency totals across accounts that are included in totals.
 * Currencies where every included account has a ready balance appear in `totals`.
 * Currencies with any included `pending_migration` (or undefined) balance are suppressed from
 * `totals` and surfaced in `incompleteTotals`, with any partial sum explicitly labeled as
 * `knownSubtotalMinor` (omitted when all included accounts in that currency are pending).
 * Excluded accounts (`isIncludedInTotal: false`) never affect `totals` or `incompleteTotals`.
 */
export function aggregateAccountCurrencyTotals(
  accounts: readonly AccountBalanceForTotals[],
): AccountCurrencyTotals {
  const byCurrency = new Map<
    string,
    { readySum: bigint; readyCount: number; pendingCount: number }
  >();
  for (const account of accounts) {
    if (!account.isIncludedInTotal) continue;
    const entry = byCurrency.get(account.currency) ?? {
      readySum: 0n,
      readyCount: 0,
      pendingCount: 0,
    };
    if (account.balanceStatus === 'pending_migration' || account.balanceMinor === undefined) {
      entry.pendingCount += 1;
    } else {
      entry.readySum += account.balanceMinor;
      entry.readyCount += 1;
    }
    byCurrency.set(account.currency, entry);
  }
  const totals: CompleteCurrencyTotal[] = [];
  const incompleteTotals: IncompleteCurrencyTotal[] = [];
  for (const [currency, entry] of byCurrency) {
    if (entry.pendingCount === 0) {
      totals.push({ currency, balanceMinor: entry.readySum });
    } else {
      incompleteTotals.push({
        currency,
        status: 'pending_migration',
        readyAccountCount: entry.readyCount,
        pendingAccountCount: entry.pendingCount,
        ...(entry.readyCount > 0 ? { knownSubtotalMinor: entry.readySum } : {}),
      });
    }
  }
  return { totals, incompleteTotals };
}
