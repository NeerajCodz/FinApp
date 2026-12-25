'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { currencies } from '@convex/shared/validators';
import {
  TransactionFormScreen,
  belongsToOwner,
  useTransactionCreateController,
  type PersonalAccountRecord,
  type PersonalCategoryRecord,
  type PersonalProfileRecord,
} from '@finapp/ui/finance';
import { useReceiptScanner } from '@/components/finance/useReceiptScanner';
import { useTransactionAttachments } from '@/components/finance/useTransactionAttachments';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite } from '@/lib/offline/repository';

export default function NewPersonalTransactionScreen() {
  const router = useRouter();
  const { userId } = useBrowserSync();
  const accountState = useLocalRecords<PersonalAccountRecord>('account');
  const categoryState = useLocalRecords<PersonalCategoryRecord>('category');
  const profileState = useLocalRecords<PersonalProfileRecord>('profile');
  const files = useTransactionAttachments(userId);
  const profile = profileState.records.find((item) => userId && belongsToOwner(item, userId));

  const controller = useTransactionCreateController({
    userId,
    accounts: accountState.records,
    categories: categoryState.records,
    profile,
    loading: accountState.loading || categoryState.loading || profileState.loading,
    dataError: accountState.error ?? categoryState.error ?? profileState.error,
    filterByOwner: true,
    currencies,
    commitWrite: commitLocalWrite,
    commitAttachments: files.commit,
    onCreated: (id) => router.push(`/transaction/${encodeURIComponent(id)}`),
  });

  const appliedQuery = React.useRef(false);
  const applyQueryRef = React.useRef(controller.applyQueryParams);
  applyQueryRef.current = controller.applyQueryParams;
  React.useEffect(() => {
    if (appliedQuery.current || typeof window === 'undefined') return;
    appliedQuery.current = true;
    const query = new URLSearchParams(window.location.search);
    applyQueryRef.current({
      type: query.get('type'),
      amount: query.get('amount'),
      accountId: query.get('accountId'),
      categoryId: query.get('categoryId'),
      destinationId: query.get('destinationId'),
      occurredAt: query.get('occurredAt'),
      hasTime: query.get('hasTime'),
      note: query.get('note'),
      title: query.get('title'),
      merchant: query.get('merchant'),
      hasAccountParam: query.has('accountId'),
      hasCategoryParam: query.has('categoryId'),
    });
  }, []);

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
      onSubmit={(event) => {
        event.preventDefault();
        void controller.save();
      }}
      onBack={() => router.push('/activity')}
      onAddAccount={() => router.push('/accounts/new?returnTo=%2Ftransaction%2Fnew')}
      onManageCategories={() =>
        router.push(
          controller.categories.length
            ? '/categories'
            : '/categories/new?returnTo=%2Ftransaction%2Fnew',
        )
      }
      onSplitExpense={() => router.push('/split/new')}
      receiptScan={receiptScanner.card}
      attachments={files.attachments}
      onAttach={files.onAttach}
      onRemoveAttachment={files.onRemove}
      onOpenAttachment={files.onOpen}
    />
  );
}
