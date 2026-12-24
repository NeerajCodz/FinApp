import React from 'react';
import { router } from 'expo-router';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  GroupExpenseDetailScreen,
  expenseCloudId,
  useGroupExpenseDetailController,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import type { LocalRecord } from '@/local/repository';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { rowsForExpense, useExpenseLedger } from '@/hooks/useExpenseLedger';
import { canEditGroupExpense } from '@/lib/groupExpenseEditing';
import { recordId, recordIds } from '@/lib/ledger';
import { toast } from '@/lib/toast';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Detail of a shared expense: who paid, each share, edit/delete and the change history. */
export function GroupExpenseDetail({ record }: { record: LocalRecord }) {
  const { userId, isConnected, deleteGroupExpense } = useLocalSync();
  const groupId = text(record.groupId);
  const data = useExpenseLedger(userId, groupId);
  const cloudId = expenseCloudId(record);
  const history = useQuery(
    api.groups.queries.expenseHistory,
    isConnected && cloudId ? { transactionId: cloudId } : 'skip',
  );
  const payerRows = rowsForExpense(data.payers, record);
  const participantRows = rowsForExpense(data.participants, record);
  const role = data.roleOf(userId);
  const canManage = canEditGroupExpense(record, userId, role);

  const { screenProps } = useGroupExpenseDetailController({
    record,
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
    dataError: data.error
      ? describeSyncError(data.error, 'Could not load this expense.')
      : undefined,
    recordId,
    recordIds,
    deleteExpense: deleteGroupExpense,
    onDeleted: (result) => {
      toast.success('Expense deleted', {
        description: result.queued
          ? 'Removed on this device. It syncs when you are back online.'
          : 'Balances were recalculated for the group.',
      });
      router.replace(`/group/${encodeURIComponent(groupId)}` as never);
    },
    onDeleteError: (cause) => {
      toast.error('Expense not deleted', {
        description: describeSyncError(cause, 'Please try again.'),
      });
    },
    onBack: () => router.back(),
    onEdit: () =>
      router.push(
        `/group/${encodeURIComponent(groupId)}/expense/${encodeURIComponent(recordId(record))}/edit` as never,
      ),
    onOpenGroup: () => router.push(`/group/${encodeURIComponent(groupId)}` as never),
  });

  return <GroupExpenseDetailScreen {...screenProps} />;
}
