import { useEffect, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { GroupExpenseFormScreen, useSplitExpenseCreateController } from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { commitLocalWrite } from '@/local/commands';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { displayAccountName, recordId, recordIds } from '@/lib/ledger';
import { useExpenseLedger } from '@/hooks/useExpenseLedger';
import { toast } from '@/lib/toast';
import { useReceiptScanner } from './useReceiptScanner';
import { useTransactionAttachments } from './useTransactionAttachments';

/**
 * New group expense: a stepped composer (amount → details → who paid → split). Supports any
 * single payer or multiple payers; a personal account is required only when you paid part of it.
 */
export function SplitExpenseForm({ fixedGroupId }: { fixedGroupId?: string }) {
  const { userId, isConnected } = useLocalSync();
  const [groupId, setGroupId] = useState(fixedGroupId ?? '');
  useEffect(() => {
    if (fixedGroupId) setGroupId(fixedGroupId);
  }, [fixedGroupId]);
  const data = useExpenseLedger(userId, groupId || undefined);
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
    recordId,
    recordIds,
    createId: () => Crypto.randomUUID(),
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
    trimTitle: true,
    filterCategoriesByOwner: false,
    formatError: (cause) => describeSyncError(cause, 'Could not save this split.'),
    onSaved: ({ groupId: savedGroupId, title }) => {
      toast.success('Expense added', {
        description: isConnected ? `${title} was split.` : 'Saved on this device. It syncs later.',
      });
      router.replace(`/group/${savedGroupId}` as never);
    },
  });

  const receiptScanner = useReceiptScanner(controller.receiptScannerOptions);
  const { composer } = controller;

  return (
    <GroupExpenseFormScreen
      signedIn={Boolean(userId)}
      loading={Boolean(userId) && data.loading}
      dataError={
        data.error ? describeSyncError(data.error, 'Could not load this group.') : undefined
      }
      onRetry={data.retry}
      fixedGroupId={fixedGroupId}
      groups={controller.activeGroups.map((item) => ({
        id: recordId(item),
        name: String(item.name ?? 'Unnamed group'),
        currency: typeof item.currency === 'string' ? item.currency : undefined,
      }))}
      selectedGroupId={controller.selectedGroupId}
      groupName={typeof data.group?.name === 'string' ? data.group.name : undefined}
      groupIcon={typeof data.group?.icon === 'string' ? data.group.icon : undefined}
      groupColor={typeof data.group?.color === 'string' ? data.group.color : undefined}
      currency={controller.currency}
      accounts={controller.compatibleAccounts.map((item) => ({
        id: recordId(item),
        name: displayAccountName(String(item.name ?? 'Account')),
      }))}
      categories={controller.visibleCategories.map((item) => ({
        id: recordId(item),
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
      onBack={() => {
        const backGroup = data.group ? controller.selectedGroupId : fixedGroupId;
        if (backGroup) router.push(`/group/${backGroup}` as never);
        else router.back();
      }}
      onSwitchType={(type) =>
        router.replace({
          pathname: '/transaction/new',
          params: {
            type,
            ...(composer.amount && !composer.itemize ? { amount: composer.amount } : {}),
            ...(composer.title.trim() ? { title: composer.title.trim() } : {}),
          },
        } as never)
      }
      onCreateGroup={() => router.push('/groups/new' as never)}
      onCreateAccount={userId && controller.currency ? controller.createAccount : undefined}
      onSignIn={() => router.push('/(auth)/sign-in' as never)}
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
