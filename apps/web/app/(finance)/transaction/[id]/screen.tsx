'use client';

import { useParams, useRouter } from 'next/navigation';
import React from 'react';
import {
  TransactionDetailScreen,
  transactionViews,
  formatTransactionDate,
  resolveTrashRetentionDays,
  trashMoveDescription,
  type SemanticType,
  type TransactionType,
} from '@finapp/ui/finance';
import { useConfirm } from '@finapp/ui/web';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { GroupExpenseView } from './GroupExpenseView';
import {
  openAttachment,
  useTransactionFiles,
} from '@/components/finance/useTransactionAttachments';
import { readLineItems } from '@finapp/ui/finance/line-items';
import {
  aliasesOf,
  asMinor,
  belongsToUser,
  matchesId,
  minorToInput,
  SignInGate,
} from '../../_personal';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Transaction = LocalRecord & {
  title?: string;
  note?: string;
  type?: string;
  amountMinor?: bigint | number | string;
  currency?: string;
  accountId?: string;
  categoryId?: string;
  transferAccountId?: string;
  groupId?: string;
  occurredAt?: number;
  hasTime?: boolean;
  status?: string;
  deletedAt?: number;
  merchant?: string;
};
type Account = LocalRecord & { name?: string; currency?: string; archivedAt?: number };
type Category = LocalRecord & { name?: string; icon?: string; archivedAt?: number };
type Profile = LocalRecord & { timezone?: string };

export default function PersonalTransactionDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { userId } = useBrowserSync();
  const transactionState = useLocalRecords<Transaction>('transaction');
  const accountState = useLocalRecords<Account>('account');
  const categoryState = useLocalRecords<Category>('category');
  const profileState = useLocalRecords<Profile>('profile');
  const settingsState = useLocalRecords('settings');
  const tagState = useLocalRecords('transactionTag');
  const trashRetentionDays = resolveTrashRetentionDays(settingsState.records);
  const [deletePending, setDeletePending] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const routeId = Array.isArray(params.id) ? params.id[0] : params.id;
  const transaction = transactionState.records.find(
    (record) =>
      userId && matchesId(record, routeId) && (record.groupId || belongsToUser(record, userId)),
  );
  const accounts = accountState.records.filter((record) => userId && belongsToUser(record, userId));
  const files = useTransactionFiles(
    userId,
    [transaction?.cloudId, transaction?._id, transaction?.id, routeId].filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    ),
  );
  const categories = categoryState.records.filter(
    (record) => userId && belongsToUser(record, userId),
  );
  const profile = profileState.records[0];
  const account = accounts.find(
    (record) => transaction?.accountId && aliasesOf(record).includes(transaction.accountId),
  );
  const category = categories.find(
    (record) => transaction?.categoryId && aliasesOf(record).includes(transaction.categoryId),
  );
  const destination = accounts.find(
    (record) =>
      transaction?.transferAccountId && aliasesOf(record).includes(transaction.transferAccountId),
  );
  const transactionType: TransactionType =
    transaction?.type === 'income' ||
    transaction?.type === 'transfer' ||
    transaction?.type === 'refund' ||
    transaction?.type === 'adjustment'
      ? transaction.type
      : 'expense';
  const semanticType: SemanticType = transaction?.groupId ? 'split' : transactionType;
  const loading =
    transactionState.loading ||
    accountState.loading ||
    categoryState.loading ||
    profileState.loading ||
    tagState.loading;
  const error =
    transactionState.error ??
    accountState.error ??
    categoryState.error ??
    profileState.error ??
    tagState.error;
  const canEdit = Boolean(
    transaction &&
    transaction.deletedAt === undefined &&
    !transaction.groupId &&
    ['expense', 'income', 'transfer'].includes(String(transaction.type)),
  );
  const canDuplicate = Boolean(
    transaction &&
    (transaction.type === 'expense' ||
      transaction.type === 'income' ||
      transaction.type === 'transfer') &&
    asMinor(transaction.amountMinor) > 0n &&
    account &&
    account.archivedAt === undefined &&
    account.currency === transaction.currency &&
    (transaction.type === 'transfer'
      ? destination && destination.archivedAt === undefined
      : category && category.archivedAt === undefined),
  );
  function duplicate() {
    if (!transaction || !canDuplicate) return;
    const query = new URLSearchParams({
      type: transaction.type!,
      amount: minorToInput(transaction.amountMinor, transaction.currency ?? 'INR'),
      accountId: transaction.accountId ?? '',
      occurredAt: String(transaction.occurredAt ?? Date.now()),
      note: transaction.note ?? '',
      hasTime: String(transaction.hasTime === true),
    });
    if (transaction.categoryId) query.set('categoryId', transaction.categoryId);
    if (transaction.transferAccountId) query.set('destinationId', transaction.transferAccountId);
    if (transaction.title) query.set('title', transaction.title);
    if (transaction.merchant) query.set('merchant', transaction.merchant);
    router.push(`/transaction/new?${query.toString()}`);
  }
  const canDelete = Boolean(
    transaction &&
    userId &&
    transaction.ownerId === userId &&
    transaction.groupId === undefined &&
    transaction.deletedAt === undefined,
  );
  async function deleteTransaction() {
    if (!transaction || !userId || !canDelete || deletePending) return;
    const confirmed = await confirm({
      title: 'Move transaction to Trash?',
      description: trashMoveDescription('transaction', trashRetentionDays),
      confirmLabel: 'Move to Trash',
      destructive: true,
    });
    if (!confirmed) return;
    const id = String(transaction.id ?? transaction._id ?? transaction.cloudId ?? '');
    if (!id) {
      setActionError('Transaction is unavailable.');
      return;
    }
    setDeletePending(true);
    setActionError(null);
    try {
      await commitLocalWrite(
        userId,
        'transaction',
        'transaction.delete',
        { ...transaction, deletedAt: Date.now() },
        { transactionId: id },
        { recordId: id },
      );
      router.push('/transactions');
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not delete transaction.'));
    } finally {
      setDeletePending(false);
    }
  }
  if (!userId)
    return (
      <SignInGate eyebrow="TRANSACTION DETAIL" title="Your ledger stays private.">
        Sign in to review a transaction from your personal finance data.
      </SignInGate>
    );
  // Shared expenses get their own view: payers, shares, edit/delete and history.
  if (transaction?.groupId && transaction.type === 'expense')
    return <GroupExpenseView transaction={transaction} timeZone={profile?.timezone} />;
  return (
    <TransactionDetailScreen
      attachments={files.items}
      onOpenAttachment={openAttachment}
      referenceId={routeId}
      relatedTransactions={transactionViews(
        transactionState.records
          .filter(
            (record) =>
              userId &&
              belongsToUser(record, userId) &&
              !matchesId(record, routeId) &&
              ((transaction?.categoryId && record.categoryId === transaction.categoryId) ||
                (transaction?.merchant && record.merchant === transaction.merchant)),
          )
          .sort((a, b) => Number(b.occurredAt) - Number(a.occurredAt))
          .slice(0, 5),
        accounts,
        categories,
        profile?.timezone,
      )}
      onOpenTransaction={(id) => router.push(`/transaction/${encodeURIComponent(id)}`)}
      items={readLineItems(transaction?.items)}
      tags={tagState.records.flatMap((tag) => {
        if (
          !transaction ||
          !userId ||
          !belongsToUser(tag, userId) ||
          typeof tag.tag !== 'string' ||
          typeof tag.transactionId !== 'string' ||
          !aliasesOf(transaction).includes(tag.transactionId)
        )
          return [];
        return [tag.tag];
      })}
      title={transaction?.title || transaction?.merchant || 'Transaction'}
      amountMinor={asMinor(transaction?.amountMinor)}
      currency={String(
        transaction?.currency ?? account?.currency ?? profile?.defaultCurrency ?? 'INR',
      )}
      type={transactionType}
      semanticType={semanticType}
      status={transaction?.status}
      category={category?.name ?? (transaction?.groupId ? 'Split expense' : 'Uncategorized')}
      categoryIcon={category?.icon}
      account={account?.name ?? 'Unassigned account'}
      destination={
        transaction?.type === 'transfer' ? (destination?.name ?? 'Unassigned account') : undefined
      }
      date={
        transaction?.occurredAt
          ? formatTransactionDate(
              transaction.occurredAt,
              transaction.hasTime,
              profile?.timezone ?? 'UTC',
            )
          : 'Date unavailable'
      }
      merchant={transaction?.merchant}
      note={transaction?.note?.trim()}
      loading={loading}
      error={error}
      unavailable={!loading && !error && (!transaction || transaction.deletedAt !== undefined)}
      missingId={!routeId}
      canEdit={canEdit}
      canDuplicate={canDuplicate}
      canDelete={canDelete}
      deletePending={deletePending}
      actionError={actionError}
      onDelete={deleteTransaction}
      onBack={() => router.push('/transactions')}
      onEdit={() => router.push(`/transaction/${encodeURIComponent(routeId)}/edit`)}
      onDuplicate={duplicate}
    />
  );
}
