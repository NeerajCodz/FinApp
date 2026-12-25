import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { toast } from '@/lib/toast';
import {
  TransactionFormScreen,
  aliasesOf,
  useTransactionEditController,
  type PersonalAccountRecord,
  type PersonalCategoryRecord,
  type PersonalTransactionRecord,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useLocalRecord, useLocalRecords } from '@/hooks/useLocalRecords';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { commitLocalWrite } from '@/local/commands';
import { useTransactionAttachments } from '@/components/finance/useTransactionAttachments';

export default function EditTransactionScreen() {
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const routeId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { userId } = useLocalSync();
  const transactionState = useLocalRecord<PersonalTransactionRecord>(
    userId,
    'transaction',
    routeId ?? null,
  );
  const accountState = useLocalRecords<PersonalAccountRecord>(userId, 'account');
  const categoryState = useLocalRecords<PersonalCategoryRecord>(userId, 'category');
  const matched = transactionState.data ?? undefined;
  const files = useTransactionAttachments(userId, aliasesOf(matched));
  const rawError = transactionState.error ?? accountState.error ?? categoryState.error;

  const controller = useTransactionEditController({
    userId,
    routeId,
    transactions: matched ? [matched] : [],
    accounts: accountState.data ?? [],
    categories: categoryState.data ?? [],
    loading: transactionState.loading || !accountState.data || !categoryState.data,
    dataError: rawError
      ? describeSyncError(rawError, 'Could not load this transaction.')
      : undefined,
    commitWrite: commitLocalWrite,
    commitAttachments: files.commit,
    onSaved: (transactionId) => {
      toast.success('Transaction updated');
      router.replace(`/transaction/${encodeURIComponent(transactionId)}` as never);
    },
  });

  return (
    <TransactionFormScreen
      {...controller.formProps}
      onOpenTransaction={(value) =>
        router.push(`/transaction/${encodeURIComponent(value)}` as never)
      }
      onSubmit={() => void controller.save()}
      onBack={() => router.back()}
      attachments={files.attachments}
      onAttach={files.onAttach}
      onRemoveAttachment={files.onRemove}
      onOpenAttachment={files.onOpen}
    />
  );
}
