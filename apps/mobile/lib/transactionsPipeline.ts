import { transactionViews, type TransactionTableItem } from '@finapp/ui/finance';
import type { LocalRecord } from '@/local/repository';

export type PreparedMobileTransactionRow = {
  item: TransactionTableItem;
  searchText: string;
};

export type MobileTransactionsSummary = {
  totalExpense: bigint;
  totalIncome: bigint;
  expenseCount: number;
  incomeCount: number;
};

export type MobilePreviousTransactionsSummary = {
  totalExpense: bigint;
  totalIncome: bigint;
  expenseCount: number;
};

export function mobileRecordId(record: LocalRecord): string {
  return String(record.id ?? record._id ?? record.cloudId ?? '');
}

export function filterActiveMobileTransactions(
  records: readonly LocalRecord[] | undefined,
): LocalRecord[] {
  if (!records) return [];
  return records.filter((record) => record.deletedAt === undefined && record.status !== 'voided');
}

export function prepareMobileTransactionRows(
  records: readonly LocalRecord[],
  accounts: readonly LocalRecord[] | undefined,
  categories: readonly LocalRecord[] | undefined,
  timeZone?: string,
  locale?: string,
): PreparedMobileTransactionRow[] {
  const sorted = records.slice().sort((a, b) => Number(b.occurredAt) - Number(a.occurredAt));
  const views = transactionViews(sorted, accounts ?? [], categories ?? [], timeZone, locale);
  return views.map((item) => ({
    item,
    searchText:
      `${item.title} ${item.note ?? ''} ${item.merchant ?? ''} ${item.category} ${item.account ?? ''}`.toLocaleLowerCase(),
  }));
}

export function filterMobileTransactionRows(
  preparedRows: readonly PreparedMobileTransactionRow[],
  query: string,
  typeFilter: string,
): TransactionTableItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const items: TransactionTableItem[] = [];
  for (const row of preparedRows) {
    if (typeFilter !== 'all' && row.item.type !== typeFilter) continue;
    if (normalizedQuery && !row.searchText.includes(normalizedQuery)) continue;
    items.push(row.item);
  }
  return items;
}

export function buildMobileRecordByIdMap(
  records: readonly LocalRecord[],
): Map<string, LocalRecord> {
  const index = new Map<string, LocalRecord>();
  for (const record of records) {
    const id = mobileRecordId(record);
    if (id && !index.has(id)) index.set(id, record);
  }
  return index;
}

export function deriveMobileSelectableIds(
  items: readonly TransactionTableItem[],
  recordById: ReadonlyMap<string, LocalRecord>,
  userId: string | null | undefined,
): Set<string> {
  const next = new Set<string>();
  if (!userId) return next;
  for (const item of items) {
    const record = recordById.get(item.id);
    if (record && record.ownerId === userId && record.groupId === undefined) {
      next.add(item.id);
    }
  }
  return next;
}

export function summarizeMobileTransactions(
  records: readonly LocalRecord[],
  currency: string,
): MobileTransactionsSummary {
  let totalExpense = 0n;
  let totalIncome = 0n;
  let expenseCount = 0;
  let incomeCount = 0;
  for (const record of records) {
    if (record.type === 'income') incomeCount += 1;
    if (record.status !== 'posted' || record.currency !== currency) continue;
    if (record.type === 'expense') {
      totalExpense += BigInt(String(record.amountMinor ?? 0));
      expenseCount += 1;
    } else if (record.type === 'refund') {
      totalExpense -= BigInt(String(record.amountMinor ?? 0));
    } else if (record.type === 'income') {
      totalIncome += BigInt(String(record.amountMinor ?? 0));
    }
  }
  return { totalExpense, totalIncome, expenseCount, incomeCount };
}

export function summarizePreviousMobileTransactions(
  previousRecords: readonly LocalRecord[] | undefined,
  covered: boolean,
  currency: string,
  defaultCurrency?: unknown,
): MobilePreviousTransactionsSummary | undefined {
  if (!covered) return undefined;
  const fallbackCurrency = defaultCurrency ?? 'INR';
  let totalExpense = 0n;
  let totalIncome = 0n;
  let expenseCount = 0;
  for (const record of previousRecords ?? []) {
    if (record.deletedAt !== undefined || record.status === 'voided') continue;
    if (record.status !== 'posted' || String(record.currency ?? fallbackCurrency) !== currency) {
      continue;
    }
    if (record.type === 'expense') {
      totalExpense += BigInt(String(record.amountMinor ?? 0));
      expenseCount += 1;
    } else if (record.type === 'refund') {
      totalExpense -= BigInt(String(record.amountMinor ?? 0));
    } else if (record.type === 'income') {
      totalIncome += BigInt(String(record.amountMinor ?? 0));
    }
  }
  return { totalExpense, totalIncome, expenseCount };
}
