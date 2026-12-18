export type CurrencySourceRecord = {
  [key: string]: unknown;
  currency?: unknown;
  archivedAt?: unknown;
  trashedAt?: unknown;
  purgingAt?: unknown;
  deletedAt?: unknown;
  status?: unknown;
  isIncludedInTotal?: unknown;
  includeInAnalytics?: unknown;
};

export type OtherCurrencyAccountGroup = {
  currency: string;
  count: number;
};

export function normalizeCurrencyCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(trimmed) ? trimmed : undefined;
}

export function isActiveAccountRecord(account: CurrencySourceRecord): boolean {
  return (
    account.archivedAt === undefined &&
    account.trashedAt === undefined &&
    account.purgingAt === undefined
  );
}

export function isEligibleHomeAccountRecord(account: CurrencySourceRecord): boolean {
  return (
    isActiveAccountRecord(account) &&
    account.isIncludedInTotal === true &&
    (account.includeInAnalytics === undefined || account.includeInAnalytics === true)
  );
}

export function isPostedTransactionRecord(transaction: CurrencySourceRecord): boolean {
  return transaction.status === 'posted' && transaction.deletedAt === undefined;
}

/**
 * Collects all distinct currency codes across non-archived accounts and posted transactions.
 * Orders `defaultCurrency` first when present, followed by remaining currencies alphabetically.
 */
export function collectAvailableCurrencies({
  defaultCurrency,
  accounts = [],
  transactions = [],
}: {
  defaultCurrency?: string;
  accounts?: readonly CurrencySourceRecord[];
  transactions?: readonly CurrencySourceRecord[];
}): string[] {
  const normalizedDefault = normalizeCurrencyCode(defaultCurrency);
  const detected = new Set<string>();

  for (const account of accounts) {
    if (!isActiveAccountRecord(account)) continue;
    const code = normalizeCurrencyCode(account.currency);
    if (code) detected.add(code);
  }

  for (const transaction of transactions) {
    if (!isPostedTransactionRecord(transaction)) continue;
    const code = normalizeCurrencyCode(transaction.currency);
    if (code) detected.add(code);
  }

  if (detected.size === 0) {
    return [normalizedDefault ?? 'INR'];
  }

  const ordered = [...detected].sort((left, right) => left.localeCompare(right));
  if (normalizedDefault && detected.has(normalizedDefault)) {
    return [normalizedDefault, ...ordered.filter((code) => code !== normalizedDefault)];
  }
  return ordered;
}

/**
 * Resolves the active viewing currency from session selection, available currencies,
 * and profile default currency without mutating profile preferences.
 */
export function resolveActiveCurrency(
  selectedCurrency: string | null | undefined,
  availableCurrencies: readonly string[],
  defaultCurrency?: string,
): string {
  const normalizedSelected = normalizeCurrencyCode(selectedCurrency);
  if (normalizedSelected && availableCurrencies.includes(normalizedSelected)) {
    return normalizedSelected;
  }
  const normalizedDefault = normalizeCurrencyCode(defaultCurrency);
  if (normalizedDefault && availableCurrencies.includes(normalizedDefault)) {
    return normalizedDefault;
  }
  return availableCurrencies[0] ?? normalizedDefault ?? 'INR';
}

export function resolveRecordCurrency(
  record: CurrencySourceRecord | undefined,
  account: CurrencySourceRecord | undefined,
  fallbackCurrency: string,
): string {
  return (
    normalizeCurrencyCode(record?.currency) ??
    normalizeCurrencyCode(account?.currency) ??
    normalizeCurrencyCode(fallbackCurrency) ??
    'INR'
  );
}

/**
 * Summarizes eligible active accounts in currencies other than the currently active currency.
 */
export function buildOtherCurrencyAccountGroups(
  accounts: readonly CurrencySourceRecord[],
  activeCurrency: string,
  preferredOrder: readonly string[] = [],
): OtherCurrencyAccountGroup[] {
  const active = normalizeCurrencyCode(activeCurrency) ?? activeCurrency;
  const counts = new Map<string, number>();

  for (const account of accounts) {
    if (!isEligibleHomeAccountRecord(account)) continue;
    const code = normalizeCurrencyCode(account.currency);
    if (!code || code === active) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }

  const orderIndex = new Map(preferredOrder.map((code, index) => [code, index]));
  return [...counts.entries()]
    .map(([currency, count]) => ({ currency, count }))
    .sort((left, right) => {
      const leftOrder = orderIndex.get(left.currency);
      const rightOrder = orderIndex.get(right.currency);
      if (leftOrder !== undefined && rightOrder !== undefined) return leftOrder - rightOrder;
      if (leftOrder !== undefined) return -1;
      if (rightOrder !== undefined) return 1;
      return left.currency.localeCompare(right.currency);
    });
}

export function formatActivityAccountLabel(
  name: string,
  currency: unknown,
  multiCurrency: boolean,
): string {
  const code = normalizeCurrencyCode(currency);
  if (!multiCurrency || !code) return name;
  return `${name} (${code})`;
}
