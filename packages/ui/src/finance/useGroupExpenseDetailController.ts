import React from 'react';
import { formatMinor } from '@convex/shared/money';
import { formatTransactionDate } from './datetime';
import {
  currentGroupBalances,
  projectExpenseImpact,
  shareStatus,
  type ExpenseLedger,
} from './expenseImpact';
import { toBigInt } from './groupExpenseDraft';
import { readLineItems } from './lineItems';
import type {
  ExpenseHistoryState,
  ExpensePerson,
  ExpenseShareView,
  GroupExpenseDetailScreenProps,
} from './useGroupExpenseDetailViewModel';
import type { GroupExpensePerson, GroupExpenseRecord } from './useGroupExpenseEditController';

export type RawExpenseHistoryEvent = {
  id: string;
  kind: string;
  actorName: string;
  summary: string;
  createdAt: number;
  balanceDeltas: Record<string, bigint | number | string>;
};

export type UseGroupExpenseDetailControllerOptions<
  TRecord extends GroupExpenseRecord = GroupExpenseRecord,
> = {
  record: TRecord;
  group: TRecord | undefined;
  members: readonly GroupExpensePerson[];
  payerRows: readonly TRecord[];
  participantRows: readonly TRecord[];
  categories: readonly TRecord[];
  ledger: ExpenseLedger | null | undefined;
  isConnected: boolean;
  history: readonly RawExpenseHistoryEvent[] | null | undefined;
  canManage: boolean;
  loading: boolean;
  dataError?: string;
  /** Explicit timezone passed to `formatTransactionDate` when set (web passes `timeZone ?? 'UTC'`). */
  timeZone?: string;
  recordId: (record: TRecord) => string;
  recordIds: (record: TRecord) => readonly string[];
  deleteExpense: (record: TRecord) => Promise<{ queued: boolean }>;
  onDeleted: (result: { queued: boolean }) => void;
  onDeleteError: (cause: unknown) => void;
  onBack: () => void;
  onEdit: () => void;
  onOpenGroup?: () => void;
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Cloud id of a local or synced expense record (empty string if not synced yet). */
export function expenseCloudId(record: GroupExpenseRecord): string {
  return text(record.cloudId) || text(record._id);
}

/**
 * Shared state and prop derivation controller for viewing and deleting a group expense across
 * mobile and web.
 */
export function useGroupExpenseDetailController<
  TRecord extends GroupExpenseRecord = GroupExpenseRecord,
>({
  record,
  group,
  members,
  payerRows,
  participantRows,
  categories,
  ledger,
  isConnected,
  history,
  canManage,
  loading,
  dataError,
  timeZone,
  recordId,
  recordIds,
  deleteExpense,
  onDeleted,
  onDeleteError,
  onBack,
  onEdit,
  onOpenGroup,
}: UseGroupExpenseDetailControllerOptions<TRecord>) {
  const [deleting, setDeleting] = React.useState(false);
  const currency = text(record.currency) || text(group?.currency) || 'INR';
  const cloudId = expenseCloudId(record);

  const person = (id: string) => members.find((member) => member.userId === id);
  const nameOf = (id: string) => person(id)?.name ?? 'Former member';
  const balances = ledger ? currentGroupBalances(ledger) : null;
  const payerIds = payerRows.map((row) => text(row.userId) || text(row.memberId));

  const view = (row: TRecord): ExpensePerson => {
    const id = text(row.userId) || text(row.memberId);
    const member = person(id);
    return {
      userId: id,
      name: member?.name ?? 'Former member',
      avatarId: member?.avatarId,
      avatarUrl: member?.avatarUrl,
      amountMinor: toBigInt(row.amountMinor) ?? 0n,
    };
  };

  const category = categories.find((item) => recordIds(item).includes(text(record.categoryId)));
  const deleteImpact = (() => {
    if (!ledger) return undefined;
    const impact = projectExpenseImpact(ledger, recordId(record), { kind: 'delete' });
    if (impact.status !== 'ready') return undefined;
    const credits = impact.settled
      .filter((item) => item.credit)
      .map(
        (item) =>
          `${nameOf(item.userId)} already settled and will be owed ${formatMinor(item.after, currency)} back.`,
      );
    return [
      `It is removed for everyone and balances change for ${impact.changes.length} ${
        impact.changes.length === 1 ? 'person' : 'people'
      }. Recorded payments stay.`,
      ...credits,
    ].join(' ');
  })();

  async function remove() {
    setDeleting(true);
    try {
      const result = await deleteExpense(record);
      onDeleted(result);
    } catch (cause) {
      onDeleteError(cause);
    } finally {
      setDeleting(false);
    }
  }

  const payers = payerRows.map(view);
  const shares: ExpenseShareView[] = participantRows.map((row) => {
    const share = view(row);
    return {
      ...share,
      status: shareStatus(share.userId, payerIds, balances),
      balanceMinor: balances?.[share.userId],
    };
  });

  const historyState: ExpenseHistoryState =
    !isConnected || !cloudId
      ? { status: 'offline' }
      : history === undefined
        ? { status: 'loading' }
        : {
            status: 'ready',
            events: (history ?? []).map((event) => ({
              id: event.id,
              kind: event.kind,
              actorName: event.actorName,
              summary: event.summary,
              createdAt: event.createdAt,
              changes: Object.entries(event.balanceDeltas).map(([id, value]) => ({
                name: nameOf(id),
                amountMinor: BigInt(value),
              })),
            })),
          };

  const date =
    timeZone !== undefined
      ? formatTransactionDate(Number(record.occurredAt), record.hasTime === true, timeZone)
      : formatTransactionDate(Number(record.occurredAt), record.hasTime === true);

  const screenProps: GroupExpenseDetailScreenProps = {
    title: text(record.title) || text(record.merchant) || 'Shared expense',
    amountMinor: toBigInt(record.amountMinor) ?? 0n,
    currency,
    date,
    groupName: text(group?.name) || undefined,
    category: text(category?.name) || undefined,
    merchant: text(record.merchant) || undefined,
    note: text(record.note).trim() || undefined,
    payers,
    shares,
    history: historyState,
    canManage,
    manageHint: canManage
      ? undefined
      : 'Only the person who added it or a group admin can change it.',
    pendingSync: !cloudId,
    deleting,
    deleteImpact,
    loading,
    unavailable: record.deletedAt !== undefined ? 'This expense was deleted.' : dataError,
    onBack,
    onEdit,
    onDelete: remove,
    items: readLineItems(record.items),
    itemized: participantRows[0]?.method === 'itemized',
    onOpenGroup,
  };

  return {
    currency,
    cloudId,
    deleting,
    deleteImpact,
    remove,
    screenProps,
  };
}
