'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  CategoryFormScreen,
  useCategoryEditController,
  type CategoryRecord,
} from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { SignInGate } from '../../../_personal';

export default function EditCategoryPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const routeId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { userId } = useBrowserSync();
  const { records, loading, error } = useLocalRecords<CategoryRecord>('category');
  const { records: profiles } = useLocalRecords<LocalRecord>('profile');
  const { records: transactions } = useLocalRecords<LocalRecord>('transaction');
  const { records: accounts } = useLocalRecords<LocalRecord>('account');
  const controller = useCategoryEditController({
    userId,
    routeId,
    categories: records,
    profiles,
    transactions,
    accounts,
    commitWrite: commitLocalWrite,
    onSaved: (id) => router.replace(`/category/${encodeURIComponent(id)}`),
  });

  if (!userId)
    return (
      <SignInGate eyebrow="EDIT CATEGORY" title="Update your category.">
        Sign in to edit a private category.
      </SignInGate>
    );
  if (loading)
    return (
      <div className="finance-page finance-page--narrow" role="status">
        Loading category…
      </div>
    );
  if (error)
    return (
      <div className="finance-page finance-page--narrow" role="alert">
        Category could not be opened: {error}
      </div>
    );
  if (
    !controller.category ||
    controller.category.archivedAt !== undefined ||
    controller.category.isSystem
  )
    return (
      <div className="finance-page finance-page--narrow">
        <h1>Category unavailable</h1>
        <p>This category could not be found or cannot be edited.</p>
        <button onClick={() => router.push('/categories')}>Back to categories</button>
      </div>
    );
  return (
    <div className="finance-page finance-page--narrow">
      <CategoryFormScreen
        {...controller.formProps}
        onOpenTransaction={(id) => router.push(`/transaction/${encodeURIComponent(id)}`)}
        onViewTransactions={() => router.push(`/category/${encodeURIComponent(routeId)}`)}
        onOpenAnalytics={() => router.push('/categories/analytics')}
        onBack={() => router.push('/categories')}
      />
    </div>
  );
}
