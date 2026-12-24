'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import {
  ExpenseImpactSheet,
  GroupExpenseFormScreen,
  useGroupExpenseEditController,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import type { LocalRecord } from '@/lib/offline/repository';
import { canEditGroupExpense } from '@/lib/groupExpense';
import { toast } from 'sonner';
import { aliases, idOf, rowsForExpense, useGroupLedger } from '@/lib/groupLedger';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * Edits a group expense with the stepped composer, previews the balance impact and saves with
 * the version it was edited from (directly online, queued offline).
 */
export function GroupExpenseEditor({ transaction }: { transaction: LocalRecord }) {
  const router = useRouter();
  const { userId, isConnected, fetchGroupRange, updateGroupExpense } = useBrowserSync();
  const groupId = text(transaction.groupId);
  const data = useGroupLedger(groupId);
  const [range, setRange] = React.useState<{ loading: boolean; error?: string }>({
    loading: true,
  });
  const [reloads, setReloads] = React.useState(0);
  const occurredAt = Number(transaction.occurredAt);
  React.useEffect(() => {
    if (!isConnected || !groupId || !Number.isFinite(occurredAt)) {
      setRange({ loading: false });
      return;
    }
    let active = true;
    setRange({ loading: true });
    // Refresh this expense's split rows so the editor starts from the latest version.
    void fetchGroupRange(groupId, occurredAt, occurredAt + 1, { force: true }).then(
      () => active && setRange({ loading: false }),
      (cause: unknown) =>
        active &&
        setRange({
          loading: false,
          error: describeSyncError(cause, 'Could not load the expense split.'),
        }),
    );
    return () => {
      active = false;
    };
  }, [fetchGroupRange, groupId, isConnected, occurredAt, reloads]);

  const record =
    data.transactions.find((item) =>
      aliases(item).some((id) => aliases(transaction).includes(id)),
    ) ?? transaction;
  const payerRows = rowsForExpense(data.payers, record);
  const participantRows = rowsForExpense(data.participants, record);
  const back = () => router.push(`/transaction/${encodeURIComponent(idOf(transaction))}`);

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
    recordId: idOf,
    recordIds: aliases,
    waitForReady: range.loading,
    reloadKey: reloads,
    updateGroupExpense,
    onSaved: (result) => {
      toast.success(
        result.queued
          ? 'Expense updated on this device. It syncs when you are back online.'
          : 'Expense updated. Everyone in the group sees the new balances.',
      );
      back();
    },
    conflictMessage:
      'Someone else changed this expense. We loaded the latest version — review it and save again.',
    onConflict: () => setReloads((count) => count + 1),
  });

  const unavailableMessage =
    data.loading || range.loading || data.error || range.error
      ? undefined
      : !data.group
        ? 'The group for this expense is not available. Open the group online and try again.'
        : !canEditGroupExpense(record, userId, data.roleOf(userId))
          ? 'Only the person who added this expense or a group admin can edit it.'
          : !participantRows.length || !payerRows.length
            ? 'The split for this expense has not loaded. Open the group online and try again.'
            : undefined;

  return (
    <>
      <GroupExpenseFormScreen
        mode="edit"
        signedIn={Boolean(userId)}
        loading={data.loading || range.loading}
        dataError={data.error ?? range.error}
        unavailableMessage={unavailableMessage}
        onRetry={() => setReloads((count) => count + 1)}
        fixedGroupId={groupId}
        groups={[]}
        selectedGroupId={data.group ? idOf(data.group) : ''}
        groupName={text(data.group?.name) || 'Group'}
        groupIcon={text(data.group?.icon) || undefined}
        groupColor={text(data.group?.color) || undefined}
        currency={controller.currency}
        accounts={controller.accounts.map((item) => ({
          id: idOf(item),
          name: text(item.name) || 'Account',
        }))}
        accountLocked={controller.locked}
        categories={
          controller.locked
            ? undefined
            : controller.categories.map((item) => ({
                id: idOf(item),
                name: text(item.name) || 'Category',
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
        onBack={back}
      />
      <ExpenseImpactSheet {...controller.impactSheetProps} />
    </>
  );
}
