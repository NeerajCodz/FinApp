'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { CategoryFormScreen, useCategoryCreateController } from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { SignInGate } from '../../_personal';

export default function NewCategoryPage() {
  const router = useRouter();
  const { userId } = useBrowserSync();
  const { records: profiles } = useLocalRecords<LocalRecord>('profile');
  const controller = useCategoryCreateController({
    userId,
    profiles,
    commitWrite: commitLocalWrite,
    onCreated: (id) => router.replace(`/category/${encodeURIComponent(id)}`),
  });

  if (!userId)
    return (
      <SignInGate eyebrow="NEW CATEGORY" title="Give activity a home.">
        Sign in to add a category to your finance records.
      </SignInGate>
    );
  return (
    <div className="finance-page finance-page--narrow">
      <CategoryFormScreen {...controller.formProps} onBack={() => router.push('/categories')} />
    </div>
  );
}
