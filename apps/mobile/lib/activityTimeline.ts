import type { ActivityTransactionItem } from '@finapp/ui/activity';
import type { AnalyticsTransaction } from '@convex/analytics/domain';
import { formatMinor } from '@/lib/money';
import type { LocalRecord } from '@/local/repository';
import { displayAccountName, ledgerTransaction, recordId } from '@/lib/ledger';

export const activityTypeOptions = [
  { value: 'all', label: 'All types' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
  { value: 'refund', label: 'Refunds' },
  { value: 'adjustment', label: 'Adjustments' },
  { value: 'group', label: 'Group expenses' },
] as const;
export type ActivityFilter = (typeof activityTypeOptions)[number]['value'];

type ActivityTimelineRow = {
  id: string;
  record: LocalRecord;
  transaction: AnalyticsTransaction;
  account?: LocalRecord;
  category?: LocalRecord;
};

export function filterActivityTimeline(
  records: readonly LocalRecord[] | undefined,
  {
    startAt,
    endAt,
    accountId,
    categoryId,
    currency,
    type,
    query,
    accounts,
    categories,
  }: {
    startAt: number;
    endAt: number;
    accountId: string;
    categoryId: string;
    currency: string;
    type: ActivityFilter;
    query: string;
    accounts: ReadonlyMap<string, LocalRecord>;
    categories: ReadonlyMap<string, LocalRecord>;
  },
): ActivityTimelineRow[] {
  const needle = query.trim().toLocaleLowerCase();
  const rows: ActivityTimelineRow[] = [];
  for (const record of records ?? []) {
    const transaction = ledgerTransaction(record);
    const id = recordId(record);
    if (
      !transaction ||
      !id ||
      transaction.deletedAt !== undefined ||
      !Number.isFinite(transaction.occurredAt) ||
      transaction.occurredAt < startAt ||
      transaction.occurredAt >= endAt ||
      transaction.currency !== currency
    )
      continue;
    const kind = record.groupId && transaction.type === 'expense' ? 'group' : transaction.type;
    if (type !== 'all' && type !== kind) continue;
    const account = transaction.accountId ? accounts.get(transaction.accountId) : undefined;
    const destination =
      transaction.type === 'transfer' && typeof record.transferAccountId === 'string'
        ? accounts.get(record.transferAccountId)
        : undefined;
    if (
      accountId !== 'all' &&
      (!account || recordId(account) !== accountId) &&
      (!destination || recordId(destination) !== accountId)
    )
      continue;
    const category = transaction.categoryId ? categories.get(transaction.categoryId) : undefined;
    if (categoryId !== 'all' && (!category || recordId(category) !== categoryId)) continue;
    if (
      needle &&
      ![
        transaction.title,
        transaction.merchant,
        record.note,
        category?.name,
        typeof account?.name === 'string' ? displayAccountName(account.name) : undefined,
        typeof destination?.name === 'string' ? displayAccountName(destination.name) : undefined,
        transaction.amountMinor.toString(),
      ].some((value) => typeof value === 'string' && value.toLocaleLowerCase().includes(needle)) &&
      !formatMinor(transaction.amountMinor, transaction.currency)
        .toLocaleLowerCase()
        .includes(needle)
    )
      continue;
    rows.push({ id, record, transaction, account, category });
  }
  return rows.sort((a, b) => b.transaction.occurredAt - a.transaction.occurredAt);
}

export function buildActivityTimelineItems(
  rows: readonly ActivityTimelineRow[],
  timeZone: string,
): ActivityTransactionItem[] {
  if (!rows.length) return [];
  const day = new Intl.DateTimeFormat(undefined, { timeZone, dateStyle: 'medium' });
  const time = new Intl.DateTimeFormat(undefined, { timeZone, timeStyle: 'short' });
  return rows.map(({ id, record, transaction, account, category }) => {
    const categoryName =
      typeof category?.name === 'string'
        ? category.name
        : transaction.type === 'transfer'
          ? 'Transfer'
          : 'Uncategorized';
    const accountName =
      typeof account?.name === 'string' ? displayAccountName(account.name) : undefined;
    const date = day.format(transaction.occurredAt);
    const clock = record.hasTime === true ? time.format(transaction.occurredAt) : undefined;
    return {
      id,
      title: transaction.title || transaction.merchant || 'Transaction',
      category: categoryName,
      categoryIcon: typeof category?.icon === 'string' ? category.icon : undefined,
      account: accountName,
      day: date,
      date: clock ? `${date} · ${clock}` : date,
      subtitle: [categoryName, accountName, clock].filter(Boolean).join(' · '),
      status:
        transaction.status === 'posted'
          ? undefined
          : transaction.status === 'voided'
            ? 'Voided'
            : 'Pending',
      amountMinor: transaction.amountMinor,
      currency: transaction.currency,
      type: transaction.type,
    };
  });
}
