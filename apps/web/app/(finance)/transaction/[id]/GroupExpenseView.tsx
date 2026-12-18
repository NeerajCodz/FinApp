'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  GroupExpenseDetailScreen,
  expenseCloudId,
  useGroupExpenseDetailController,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import type { LocalRecord } from '@/lib/offline/repository';
import { canEditGroupExpense } from '@/lib/groupExpense';
import { toast } from 'sonner';
import { aliases, idOf, rowsForExpense, useGroupLedger } from '@/lib/groupLedger';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Detail of a shared expense: who paid, each share, edit/delete and the change history. */
export function GroupExpenseView({
  transaction,
  timeZone,
}: {
  transaction: LocalRecord;
  timeZone?: string;
}) {
  const router = useRouter();
  const { userId, isConnected, deleteGroupExpense } = useBrowserSync();
  const groupId = text(transaction.groupId);
  const data = useGroupLedger(groupId);
  const cloudId = expenseCloudId(transaction);
  const history = useQuery(
    api.groups.queries.expenseHistory,
    isConnected && cloudId ? { transactionId: cloudId } : 'skip',
  );
  const payerRows = rowsForExpense(data.payers, transaction);
  const participantRows = rowsForExpense(data.participants, transaction);
  const canManage = canEditGroupExpense(transaction, userId, data.roleOf(userId));

  const { screenProps } = useGroupExpenseDetailController({
    record: transaction,
    group: data.group,
    members: data.members,
    payerRows,
    participantRows,
    categories: data.categories,
    ledger: data.ledger,
    isConnected,
    history,
    canManage,
    loading: data.loading,
    dataError: data.error,
    timeZone: timeZone ?? 'UTC',
    recordId: idOf,
    recordIds: aliases,
    deleteExpense: deleteGroupExpense,
    onDeleted: (result) => {
      const message = result.queued
        ? 'Expense deleted on this device. It syncs when you are back online.'
        : 'Expense deleted. Balances were recalculated for the group.';
      toast.success(message);
    },
    onDeleteError: (cause) => {
      toast.error(describeSyncError(cause, 'Could not delete this expense. Please try again.'));
    },
    onBack: () => router.push(groupId ? `/group/${encodeURIComponent(groupId)}` : '/transactions'),
    onEdit: () => router.push(`/transaction/${encodeURIComponent(idOf(transaction))}/edit`),
    onOpenGroup: groupId ? () => router.push(`/group/${encodeURIComponent(groupId)}`) : undefined,
  });

  return <GroupExpenseDetailScreen {...screenProps} />;
}
