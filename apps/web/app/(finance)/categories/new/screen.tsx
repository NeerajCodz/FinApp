'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import {
  CategoryFormScreen,
  safeInternalReturnPath,
  useCategoryCreateController,
} from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { SignInGate } from '../../_personal';

export default function NewCategoryPage() {
  const router = useRouter();
  const [returnTo, setReturnTo] = React.useState<string | null>(null);
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setReturnTo(safeInternalReturnPath(params.get('returnTo')));
  }, []);
  const { userId } = useBrowserSync();
  const { records: profiles } = useLocalRecords<LocalRecord>('profile');
  const controller = useCategoryCreateController({
    userId,
    profiles,
    commitWrite: commitLocalWrite,
    onCreated: (id) => router.replace(returnTo ?? `/category/${encodeURIComponent(id)}`),
  });

  if (!userId)
    return (
      <SignInGate eyebrow="NEW CATEGORY" title="Give activity a home.">
        Sign in to add a category to your finance records.
      </SignInGate>
    );
  return (
    <div className="finance-page finance-page--narrow">
      <CategoryFormScreen
        {...controller.formProps}
        onBack={() => router.push(returnTo ?? '/categories')}
      />
    </div>
  );
}
