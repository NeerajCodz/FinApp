import {
  formatTransactionDate,
  type TransactionTableItem,
  type TransactionType,
} from '@finapp/ui/finance';
import { formatMinor } from '@convex/shared/money';
import type { LocalRecord } from '@/lib/offline/repository';
import { aliasesOf, asMinor, belongsToUser, idOf } from '@/app/(finance)/_personal';

export type WebTransactionRecord = LocalRecord & {
  title?: string;
  merchant?: string;
  note?: string;
  type?: string;
  amountMinor?: bigint | number | string;
  currency?: string;
  accountId?: string;
  categoryId?: string;
  occurredAt?: number;
  hasTime?: boolean;
  status?: string;
  deletedAt?: number;
  groupId?: string;
};

export type WebEntityRecord = LocalRecord & {
  name?: string;
  icon?: string;
  currency?: string;
};

export type PreparedWebTransactionRow = {
  item: TransactionTableItem;
  plainSearchText: string;
};

export type WebTransactionsSummary = {
  totalExpense: bigint;
  totalIncome: bigint;
  expenseCount: number;
  incomeCount: number;
};

export type WebPreviousTransactionsSummary = {
  totalExpense: bigint;
  totalIncome: bigint;
  expenseCount: number;
};

const validTypes: Record<TransactionType, true> = {
  expense: true,
  income: true,
  transfer: true,
  refund: true,
  adjustment: true,
};

export function buildAliasMap<T extends LocalRecord>(entities: readonly T[]): Map<string, T> {
  const index = new Map<string, T>();
  for (const entity of entities) {
    for (const alias of aliasesOf(entity)) {
      if (!index.has(alias)) index.set(alias, entity);
    }
  }
  return index;
}

export function filterAndSortWebTransactions(
  records: readonly WebTransactionRecord[],
  userId: string | null | undefined,
  startAt: number,
  endAt: number,
): WebTransactionRecord[] {
  if (!userId) return [];
  return records
    .filter(
      (record) =>
        belongsToUser(record, userId) &&
        record.deletedAt === undefined &&
        record.status !== 'voided' &&
        Number.isFinite(Number(record.occurredAt)) &&
        Number(record.occurredAt) >= startAt &&
        Number(record.occurredAt) < endAt,
    )
    .sort((left, right) => Number(right.occurredAt) - Number(left.occurredAt));
}

export function prepareWebTransactionRows(
  transactions: readonly WebTransactionRecord[],
  accountByAlias: ReadonlyMap<string, WebEntityRecord>,
  categoryByAlias: ReadonlyMap<string, WebEntityRecord>,
  defaultCurrency?: string,
  timeZone?: string,
  locale?: string,
): PreparedWebTransactionRow[] {
  const prepared: PreparedWebTransactionRow[] = [];
  for (const record of transactions) {
    const id = idOf(record);
    const type = validTypes[record.type as TransactionType]
      ? (record.type as TransactionType)
      : null;
    if (!id || !type) continue;
    const account =
      typeof record.accountId === 'string' ? accountByAlias.get(record.accountId) : undefined;
    const category =
      typeof record.categoryId === 'string' ? categoryByAlias.get(record.categoryId) : undefined;
    const currency = String(record.currency ?? account?.currency ?? defaultCurrency ?? 'INR');
    const amountMinor = asMinor(record.amountMinor);
    const plainSearchText = [
      record.title,
      record.merchant,
      record.note,
      account?.name,
      category?.name,
    ]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    prepared.push({
      plainSearchText,
      item: {
        id,
        title: String(record.title ?? record.merchant ?? 'Transaction'),
        category: String(
          category?.name ??
            (record.groupId ? 'Split expense' : type === 'transfer' ? 'Transfer' : 'Uncategorized'),
        ),
        categoryIcon: typeof category?.icon === 'string' ? category.icon : undefined,
        account: account?.name,
        merchant: typeof record.merchant === 'string' ? record.merchant : undefined,
        note: typeof record.note === 'string' ? record.note : undefined,
        date: formatTransactionDate(Number(record.occurredAt), record.hasTime, timeZone, locale),
        amountMinor,
        currency,
        type,
      },
    });
  }
  return prepared;
}

export function filterWebTransactionRows(
  preparedRows: readonly PreparedWebTransactionRow[],
  query: string,
  typeFilter: string,
  formatAmount: (amount: bigint, currency: string) => string = formatMinor,
): TransactionTableItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const items: TransactionTableItem[] = [];
  for (const row of preparedRows) {
    if (typeFilter !== 'all' && row.item.type !== typeFilter) continue;
    if (normalizedQuery) {
      if (!row.plainSearchText.includes(normalizedQuery)) {
        const formattedAmount = formatAmount(
          row.item.amountMinor,
          row.item.currency,
        ).toLocaleLowerCase();
        const combinedSearchText = row.plainSearchText
          ? `${row.plainSearchText} ${formattedAmount}`
          : formattedAmount;
        if (!combinedSearchText.includes(normalizedQuery)) continue;
      }
    }
    items.push(row.item);
  }
  return items;
}

export function buildWebTransactionByIdMap(
  transactions: readonly WebTransactionRecord[],
): Map<string, WebTransactionRecord> {
  const index = new Map<string, WebTransactionRecord>();
  for (const record of transactions) {
    const id = idOf(record);
    if (id && !index.has(id)) index.set(id, record);
  }
  return index;
}

export function deriveWebSelectableIds(
  items: readonly TransactionTableItem[],
  transactionById: ReadonlyMap<string, WebTransactionRecord>,
  userId: string | null | undefined,
): Set<string> {
  const next = new Set<string>();
  if (!userId) return next;
  for (const item of items) {
    const record = transactionById.get(item.id);
    if (record && record.ownerId === userId && record.groupId === undefined) {
      next.add(item.id);
    }
  }
  return next;
}

export function summarizeWebTransactions(
  transactions: readonly WebTransactionRecord[],
  currency: string,
  defaultCurrency?: string,
): WebTransactionsSummary {
  const fallbackCurrency = defaultCurrency ?? 'INR';
  let totalExpense = 0n;
  let totalIncome = 0n;
  let expenseCount = 0;
  let incomeCount = 0;
  for (const record of transactions) {
    if (record.type === 'income') incomeCount += 1;
    if (record.status !== 'posted' || String(record.currency ?? fallbackCurrency) !== currency) {
      continue;
    }
    if (record.type === 'expense') {
      totalExpense += asMinor(record.amountMinor);
      expenseCount += 1;
    } else if (record.type === 'refund') {
      totalExpense -= asMinor(record.amountMinor);
    } else if (record.type === 'income') {
      totalIncome += asMinor(record.amountMinor);
    }
  }
  return { totalExpense, totalIncome, expenseCount, incomeCount };
}

export function summarizePreviousWebTransactions(
  previousRecords: readonly WebTransactionRecord[] | undefined,
  userId: string | null | undefined,
  previousStartAt: number,
  startAt: number,
  currency: string,
  defaultCurrency?: string,
): WebPreviousTransactionsSummary | undefined {
  if (!previousRecords) return undefined;
  const fallbackCurrency = defaultCurrency ?? 'INR';
  let totalExpense = 0n;
  let totalIncome = 0n;
  let expenseCount = 0;
  for (const record of previousRecords) {
    if (
      !userId ||
      !belongsToUser(record, userId) ||
      record.deletedAt !== undefined ||
      record.status === 'voided' ||
      !Number.isFinite(Number(record.occurredAt)) ||
      Number(record.occurredAt) < previousStartAt ||
      Number(record.occurredAt) >= startAt
    ) {
      continue;
    }
    if (record.status !== 'posted' || String(record.currency ?? fallbackCurrency) !== currency) {
      continue;
    }
    if (record.type === 'expense') {
      totalExpense += asMinor(record.amountMinor);
      expenseCount += 1;
    } else if (record.type === 'refund') {
      totalExpense -= asMinor(record.amountMinor);
    } else if (record.type === 'income') {
      totalIncome += asMinor(record.amountMinor);
    }
  }
  return { totalExpense, totalIncome, expenseCount };
}
