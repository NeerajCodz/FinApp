import React from 'react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { currencies } from '@convex/shared/validators';
import { toast } from '@/lib/toast';
import {
  TransactionFormScreen,
  useTransactionCreateController,
  type PersonalAccountRecord,
  type PersonalCategoryRecord,
  type PersonalProfileRecord,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { commitLocalWrite } from '@/local/commands';
import { displayAccountName } from '@/lib/ledger';
import { useReceiptScanner } from '@/components/finance/useReceiptScanner';
import { useTransactionAttachments } from '@/components/finance/useTransactionAttachments';

const scalar = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default function NewTransactionScreen() {
  const params = useLocalSearchParams<{
    type?: string | string[];
    amount?: string | string[];
    accountId?: string | string[];
    categoryId?: string | string[];
    destinationId?: string | string[];
    occurredAt?: string | string[];
    hasTime?: string | string[];
    note?: string | string[];
    title?: string | string[];
    merchant?: string | string[];
  }>();
  const { userId } = useLocalSync();
  const profileState = useLocalRecords<PersonalProfileRecord>(userId, 'profile');
  const accountState = useLocalRecords<PersonalAccountRecord>(userId, 'account');
  const categoryState = useLocalRecords<PersonalCategoryRecord>(userId, 'category');
  const files = useTransactionAttachments(userId);
  const rawError = accountState.error ?? categoryState.error ?? profileState.error;

  const controller = useTransactionCreateController({
    userId,
    accounts: accountState.data ?? [],
    categories: categoryState.data ?? [],
    profile: profileState.data?.[0],
    loading: !accountState.data || !categoryState.data || !profileState.data,
    dataError: rawError
      ? describeSyncError(rawError, 'Could not load your accounts or categories.')
      : undefined,
    initialParams: {
      type: scalar(params.type),
      amount: scalar(params.amount),
      accountId: scalar(params.accountId),
      categoryId: scalar(params.categoryId),
      destinationId: scalar(params.destinationId),
      occurredAt: scalar(params.occurredAt),
      hasTime: scalar(params.hasTime),
      note: scalar(params.note),
      title: scalar(params.title),
      merchant: scalar(params.merchant),
    },
    formatAccountName: displayAccountName,
    currencies,
    commitWrite: commitLocalWrite,
    commitAttachments: files.commit,
    onSelectionFeedback: () => void Haptics.selectionAsync(),
    createErrorFallback: (type) => `Could not save ${type}`,
    onCreated: async (_localId, type) => {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.success(`${type[0]!.toUpperCase()}${type.slice(1)} added`);
      router.back();
    },
  });

  const receiptScanner = useReceiptScanner({
    currency: controller.currency,
    disabled: controller.saving || !userId,
    onReview: controller.setReview,
    onFields: controller.applyReceiptFields,
    onCurrencyChange: controller.handleReceiptCurrencyChange,
  });

  return (
    <TransactionFormScreen
      {...controller.formProps}
      onSubmit={() => void controller.save()}
      onBack={() => router.back()}
      onAddAccount={() => router.push('/accounts/new?returnTo=%2Ftransaction%2Fnew' as never)}
      onManageCategories={() =>
        router.push(
          (controller.categories.length
            ? '/categories'
            : '/categories/new?returnTo=%2Ftransaction%2Fnew') as never,
        )
      }
      onSplitExpense={() => router.push('/split/new' as never)}
      receiptScan={receiptScanner.card}
      attachments={files.attachments}
      onAttach={files.onAttach}
      onRemoveAttachment={files.onRemove}
      onOpenAttachment={files.onOpen}
    />
  );
}
