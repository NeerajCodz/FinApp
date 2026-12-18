'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  TransactionFormScreen,
  aliasesOf,
  belongsToOwner,
  matchesId,
  useTransactionEditController,
  type PersonalAccountRecord,
  type PersonalCategoryRecord,
  type PersonalProfileRecord,
  type PersonalTransactionRecord,
} from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite } from '@/lib/offline/repository';
import { GroupExpenseEditor } from './GroupExpenseEditor';
import { useTransactionAttachments } from '@/components/finance/useTransactionAttachments';

export default function EditTransactionScreen() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { userId } = useBrowserSync();
  const transactionState = useLocalRecords<PersonalTransactionRecord>('transaction');
  const accountState = useLocalRecords<PersonalAccountRecord>('account');
  const categoryState = useLocalRecords<PersonalCategoryRecord>('category');
  const profileState = useLocalRecords<PersonalProfileRecord>('profile');
  const routeId = Array.isArray(params.id) ? params.id[0] : params.id;
  const matched = transactionState.records.find(
    (record) =>
      userId && matchesId(record, routeId) && (record.groupId || belongsToOwner(record, userId)),
  );
  const files = useTransactionAttachments(userId, aliasesOf(matched));

  const controller = useTransactionEditController({
    userId,
    routeId,
    transactions: transactionState.records,
    accounts: accountState.records,
    categories: categoryState.records,
    defaultCurrency: profileState.records[0]?.defaultCurrency,
    loading:
      transactionState.loading ||
      accountState.loading ||
      categoryState.loading ||
      profileState.loading,
    dataError:
      transactionState.error ?? accountState.error ?? categoryState.error ?? profileState.error,
    filterByOwner: true,
    commitWrite: commitLocalWrite,
    commitAttachments: files.commit,
    onSaved: (transactionId) => router.push(`/transaction/${encodeURIComponent(transactionId)}`),
  });

  if (
    controller.transaction?.groupId &&
    controller.transaction.type === 'expense' &&
    controller.transaction.status === 'posted'
  ) {
    return <GroupExpenseEditor transaction={controller.transaction} />;
  }

  return (
    <TransactionFormScreen
      {...controller.formProps}
      onOpenTransaction={(id) => router.push(`/transaction/${encodeURIComponent(id)}`)}
      onSubmit={(event) => {
        event.preventDefault();
        void controller.save();
      }}
      onBack={() => router.push(`/transaction/${encodeURIComponent(routeId)}`)}
      attachments={files.attachments}
      onAttach={files.onAttach}
      onRemoveAttachment={files.onRemove}
      onOpenAttachment={files.onOpen}
    />
  );
}
