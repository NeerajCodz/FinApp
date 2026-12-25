'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { GroupExpenseFormScreen, useSplitExpenseCreateController } from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { commitLocalWrite } from '@/lib/offline/repository';
import { aliases, idOf, useGroupLedger } from '@/lib/groupLedger';
import { useReceiptScanner } from '@/components/finance/useReceiptScanner';
import { useTransactionAttachments } from '@/components/finance/useTransactionAttachments';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

/**
 * New group expense: a stepped composer (amount → details → who paid → split). Supports any
 * single payer or multiple payers; a personal account is required only when you paid part of it.
 */
export function NewSplitForm({ fixedGroupId }: { fixedGroupId?: string }) {
  const router = useRouter();
  const lockedGroupId = fixedGroupId ?? '';
  const { userId, isConnected } = useBrowserSync();
  const [groupId, setGroupId] = React.useState(lockedGroupId);
  React.useEffect(() => setGroupId(lockedGroupId), [lockedGroupId]);
  const data = useGroupLedger(groupId || undefined);
  const files = useTransactionAttachments(userId);

  const controller = useSplitExpenseCreateController({
    userId,
    isConnected,
    groupId,
    onGroupIdChange: setGroupId,
    group: data.group,
    groups: data.groups,
    members: data.members,
    accounts: data.accounts,
    categories: data.categories,
    recordId: idOf,
    recordIds: aliases,
    createId: () => crypto.randomUUID(),
    commitAccount: (ownerId, write) =>
      commitLocalWrite(ownerId, 'account', 'account.create', write.record, write.payload),
    commitWrite: (plan, clientMutationId) =>
      commitLocalWrite(userId!, plan.entityType, plan.operation, plan.record, plan.payload, {
        recordId: plan.recordId,
        clientMutationId,
        dependencies: plan.dependencies,
        relatedRecords: plan.relatedRecords,
      }),
    commitAttachments: (transactionId) => files.commit({ localId: transactionId }),
    trimTitle: false,
    filterCategoriesByOwner: true,
    formatError: (cause) => describeSyncError(cause, 'Could not save this split.'),
    onSaved: ({ groupId: groupRecordId }) => {
      router.replace(`/group/${encodeURIComponent(groupRecordId)}`);
    },
  });

  const receiptScanner = useReceiptScanner(controller.receiptScannerOptions);
  const { composer } = controller;

  return (
    <GroupExpenseFormScreen
      signedIn={Boolean(userId)}
      loading={Boolean(userId) && data.loading}
      dataError={data.error}
      fixedGroupId={lockedGroupId || undefined}
      groups={controller.activeGroups.map((item) => ({
        id: idOf(item),
        name: String(item.name ?? 'Group'),
        currency: typeof item.currency === 'string' ? item.currency : undefined,
      }))}
      selectedGroupId={controller.selectedGroupId}
      groupName={typeof data.group?.name === 'string' ? data.group.name : undefined}
      groupIcon={typeof data.group?.icon === 'string' ? data.group.icon : undefined}
      groupColor={typeof data.group?.color === 'string' ? data.group.color : undefined}
      currency={controller.currency}
      accounts={controller.compatibleAccounts.map((item) => ({
        id: idOf(item),
        name: String(item.name ?? 'Account'),
      }))}
      categories={controller.visibleCategories.map((item) => ({
        id: idOf(item),
        name: String(item.name ?? 'Category'),
        icon: typeof item.icon === 'string' ? item.icon : undefined,
        color: typeof item.color === 'string' ? item.color : undefined,
      }))}
      members={data.members}
      currentUserId={userId}
      composer={composer}
      payerEditable={true}
      offline={!isConnected}
      error={controller.error}
      saving={controller.saving}
      onGroupChange={controller.chooseGroup}
      onSubmit={() => void controller.save()}
      onBack={() =>
        router.push(
          lockedGroupId
            ? `/group/${encodeURIComponent(lockedGroupId)}`
            : data.group
              ? `/group/${encodeURIComponent(idOf(data.group))}`
              : '/groups',
        )
      }
      onSwitchType={(type) => {
        const query = new URLSearchParams({ type });
        if (composer.amount && !composer.itemize) query.set('amount', composer.amount);
        if (composer.title.trim()) query.set('title', composer.title.trim());
        router.replace(`/transaction/new?${query.toString()}`);
      }}
      onCreateGroup={() => router.push('/groups/new')}
      onCreateAccount={userId && controller.currency ? controller.createAccount : undefined}
      onSignIn={() => router.push('/sign-in')}
      receiptScan={receiptScanner.card}
      attachments={files.attachments}
      onAttach={files.onAttach}
      onRemoveAttachment={files.onRemove}
      onOpenAttachment={files.onOpen}
      review={controller.review}
      onDismissReview={controller.dismissReview}
    />
  );
}
