import { useEffect, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import {
  buildQuickAccountCreateWrite,
  GroupExpenseFormScreen,
  useExpenseComposer,
  type QuickAccountInput,
} from '@finapp/ui/finance';
import { ownerPaidMinor, requiresPayerAccount } from '@finapp/ui/finance/expense-draft';
import { planExpenseCreate } from '@finapp/ui/finance/expense-outbox';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { commitLocalWrite } from '@/local/commands';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { displayAccountName, recordId, recordIds } from '@/lib/ledger';
import { useExpenseLedger } from '@/hooks/useExpenseLedger';
import { toast } from '@/lib/toast';
import type { ReceiptReview } from '@finapp/ui/finance';
import { rescaleReceiptFields } from '@finapp/ui/ai/receipt-scan';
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
  const activeGroupIds = data.groups
    .filter((item) => item.archivedAt === undefined)
    .map((item) => recordId(item));
  const onlyGroupId = activeGroupIds.length === 1 ? activeGroupIds[0]! : '';
  // With exactly one group there is nothing to choose: preselect it.
  useEffect(() => {
    if (!groupId && onlyGroupId) setGroupId(onlyGroupId);
  }, [groupId, onlyGroupId]);
  const group = data.group;
  const selectedGroupId = group ? recordId(group) : '';
  const currency = typeof group?.currency === 'string' ? group.currency : '';
  const compatibleAccounts = data.accounts.filter(
    (item) =>
      item.archivedAt === undefined && item.ownerId === userId && item.currency === currency,
  );
  const findAccount = (id: string) =>
    compatibleAccounts.find((item) => recordIds(item).includes(id));
  const composer = useExpenseComposer({
    currency,
    currentUserId: userId,
    memberIds: data.members.map((member) => member.userId),
    detailsError: (values) =>
      !group
        ? 'Choose a group first.'
        : !currency
          ? 'This group has no currency.'
          : !requiresPayerAccount({
                payerIds: values.payerIds,
                payerAmounts: values.payerAmounts,
                currency,
                currentUserId: userId,
              }) || findAccount(values.accountId)
            ? ''
            : 'Choose an account in the group currency.',
  });
  // A split starts with everyone in the group; tap members to leave them out.
  const memberKey = data.members.map((member) => member.userId).join(',');
  const filledForGroup = useRef('');
  const { setAllParticipants } = composer;
  useEffect(() => {
    const id = group ? String(group._id ?? group.id ?? '') : '';
    if (!id || !memberKey || filledForGroup.current === id) return;
    filledForGroup.current = id;
    setAllParticipants(memberKey.split(','));
  }, [group, memberKey, setAllParticipants]);
  // Preselect the account when only one matches the group currency.
  const onlyAccountId = compatibleAccounts.length === 1 ? recordId(compatibleAccounts[0]!) : '';
  const { accountId: chosenAccountId, set: setComposerValue } = composer;
  useEffect(() => {
    if (!chosenAccountId && onlyAccountId) setComposerValue('accountId', onlyAccountId);
  }, [chosenAccountId, onlyAccountId, setComposerValue]);
  const account = findAccount(composer.accountId);
  const category = data.categories.find((item) => recordIds(item).includes(composer.categoryId));
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<ReceiptReview | null>(null);
  const files = useTransactionAttachments(userId);
  const receiptScanner = useReceiptScanner({
    currency,
    disabled: saving || !isConnected,
    onReview: setReview,
    onFields: (fields, scanReview) => {
      // Scanned bills open as an itemized expense split "By item".
      composer.reset({
        title: fields.title,
        merchant: fields.merchant,
        ...(fields.occurredAt !== null ? { occurredAt: fields.occurredAt } : {}),
        itemize: true,
        items: fields.rows,
        method: 'itemized',
        basis: {},
        ...(fields.categoryId ? { categoryId: fields.categoryId } : {}),
      });
      setReview(scanReview);
    },
    onCurrencyChange: (fromCurrency, toCurrency) => {
      const next = rescaleReceiptFields(composer.amount, composer.items, fromCurrency, toCurrency);
      composer.set('amount', next.amount);
      composer.setItems(next.rows);
    },
  });

  function chooseGroup(id: string) {
    setGroupId(id);
    composer.reset({
      accountId: '',
      participantIds: userId ? [userId] : [],
      payerIds: userId ? [userId] : [],
      basis: {},
      payerAmounts: {},
      items: composer.items.map((item) => ({ ...item, participantIds: null })),
    });
    setError('');
  }

  async function createAccount(input: QuickAccountInput): Promise<string> {
    if (!userId || !currency) throw new Error('Choose a group with a currency first.');
    const write = buildQuickAccountCreateWrite({
      ownerId: userId,
      name: input.name,
      type: input.type,
      currency,
    });
    const id = await commitLocalWrite(
      userId,
      'account',
      'account.create',
      write.record,
      write.payload,
    );
    composer.set('accountId', id);
    setError('');
    return id;
  }

  async function save() {
    const totalMinor = composer.draft.totalMinor;
    const payers = composer.payerDraft.payers;
    const ownerPaid = ownerPaidMinor(payers, userId);
    if (
      saveLock.current ||
      composer.validation ||
      !userId ||
      !group ||
      (ownerPaid > 0n && !account) ||
      totalMinor === null
    )
      return;
    saveLock.current = true;
    setSaving(true);
    setError('');
    try {
      const transactionId = Crypto.randomUUID();
      const title = composer.title.trim();
      const plan = planExpenseCreate({
        transactionId,
        ownerId: userId,
        group,
        account: ownerPaid > 0n ? account : undefined,
        category,
        title,
        amountMinor: totalMinor,
        currency,
        occurredAt: composer.occurredAt,
        merchant: composer.merchant,
        note: composer.note,
        participants: composer.draft.participants,
        payers,
        items: composer.draft.items,
      });
      await commitLocalWrite(userId, plan.entityType, plan.operation, plan.record, plan.payload, {
        recordId: plan.recordId,
        clientMutationId: Crypto.randomUUID(),
        dependencies: plan.dependencies,
        relatedRecords: plan.relatedRecords,
      });
      await files.commit({ localId: transactionId });
      toast.success('Expense added', {
        description: isConnected ? `${title} was split.` : 'Saved on this device. It syncs later.',
      });
      router.replace(`/group/${selectedGroupId}` as never);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not save this split.'));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  return (
    <GroupExpenseFormScreen
      signedIn={Boolean(userId)}
      loading={Boolean(userId) && data.loading}
      dataError={
        data.error ? describeSyncError(data.error, 'Could not load this group.') : undefined
      }
      onRetry={data.retry}
      fixedGroupId={fixedGroupId}
      groups={data.groups
        .filter((item) => item.archivedAt === undefined)
        .map((item) => ({
          id: recordId(item),
          name: String(item.name ?? 'Unnamed group'),
          currency: typeof item.currency === 'string' ? item.currency : undefined,
        }))}
      selectedGroupId={selectedGroupId}
      groupName={typeof group?.name === 'string' ? group.name : undefined}
      groupIcon={typeof group?.icon === 'string' ? group.icon : undefined}
      groupColor={typeof group?.color === 'string' ? group.color : undefined}
      currency={currency}
      accounts={compatibleAccounts.map((item) => ({
        id: recordId(item),
        name: displayAccountName(String(item.name ?? 'Account')),
      }))}
      categories={data.categories
        .filter((item) => item.archivedAt === undefined && item.deletedAt === undefined)
        .map((item) => ({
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
      error={error}
      saving={saving}
      onGroupChange={chooseGroup}
      onSubmit={() => void save()}
      onBack={() => {
        const backGroup = group ? selectedGroupId : fixedGroupId;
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
      onCreateAccount={userId && currency ? createAccount : undefined}
      onSignIn={() => router.push('/(auth)/sign-in' as never)}
      receiptScan={receiptScanner.card}
      attachments={files.attachments}
      onAttach={files.onAttach}
      onRemoveAttachment={files.onRemove}
      onOpenAttachment={files.onOpen}
      review={review}
      onDismissReview={() => setReview(null)}
    />
  );
}
