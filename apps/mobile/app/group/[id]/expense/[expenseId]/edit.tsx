import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ExpenseImpactSheet,
  GroupExpenseFormScreen,
  useGroupExpenseEditController,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { displayAccountName, recordId, recordIds } from '@/lib/ledger';
import { canEditGroupExpense } from '@/lib/groupExpenseEditing';
import { rowsForExpense, useExpenseLedger } from '@/hooks/useExpenseLedger';
import { toast } from '@/lib/toast';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export default function EditGroupExpenseScreen() {
  const params = useLocalSearchParams<{ id: string; expenseId: string }>();
  const { userId, isConnected, updateGroupExpense } = useLocalSync();
  const data = useExpenseLedger(userId, params.id);
  const record = data.transactions.find((item) => recordIds(item).includes(params.expenseId));
  const payerRows = rowsForExpense(data.payers, record);
  const participantRows = rowsForExpense(data.participants, record);

  const controller = useGroupExpenseEditController({
    userId,
    record,
    group: data.group,
    members: data.members,
    payerRows,
    participantRows,
    accounts: data.accounts,
    categories: data.categories,
    ledger: data.ledger,
    recordId,
    recordIds,
    updateGroupExpense,
    onSaved: (result, savedRecord) => {
      toast.success('Expense updated', {
        description: result.queued
          ? 'Saved on this device. It syncs when you are back online.'
          : 'Everyone in the group sees the new balances.',
      });
      router.replace(`/transaction/${encodeURIComponent(recordId(savedRecord))}` as never);
    },
    onConflict: () => {
      toast.error('Someone else changed this expense', {
        description: 'We loaded the latest version so you can edit it again.',
      });
      data.retry();
    },
    onError: (message) => {
      toast.error('Expense not updated', { description: message });
    },
  });

  const role = data.roleOf(userId);
  const unavailableMessage =
    data.loading || data.error
      ? undefined
      : !record || !data.group
        ? 'This expense is no longer available on this device.'
        : !canEditGroupExpense(record, userId, role)
          ? 'Only the person who added this expense or a group admin can edit it.'
          : !participantRows.length || !payerRows.length
            ? 'The split for this expense has not synced yet. Open the group and try again.'
            : undefined;

  return (
    <>
      <GroupExpenseFormScreen
        mode="edit"
        signedIn={Boolean(userId)}
        loading={data.loading}
        dataError={
          data.error ? describeSyncError(data.error, 'Could not load this expense.') : undefined
        }
        unavailableMessage={unavailableMessage}
        onRetry={data.retry}
        fixedGroupId={params.id}
        groups={[]}
        selectedGroupId={data.group ? recordId(data.group) : ''}
        groupName={text(data.group?.name) || 'Group'}
        groupIcon={text(data.group?.icon) || undefined}
        groupColor={text(data.group?.color) || undefined}
        currency={controller.currency}
        accounts={controller.accounts.map((item) => ({
          id: recordId(item),
          name: displayAccountName(String(item.name ?? 'Account')),
        }))}
        accountLocked={controller.locked}
        categories={
          controller.locked
            ? undefined
            : controller.categories.map((item) => ({
                id: recordId(item),
                name: String(item.name ?? 'Category'),
                icon: text(item.icon) || undefined,
                color: text(item.color) || undefined,
              }))
        }
        members={controller.people}
        currentUserId={userId}
        composer={controller.composer}
        payerEditable
        offline={!isConnected}
        error={controller.error}
        saving={controller.saving}
        onSubmit={controller.review}
        onBack={() => router.back()}
      />
      <ExpenseImpactSheet {...controller.impactSheetProps} />
    </>
  );
}
