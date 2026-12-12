'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { GoalEditor, useGoalCreateController, type GoalAccountRecord } from '@finapp/ui/finance';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';

export default function NewGoalPage() {
  const router = useRouter();
  const { userId } = useBrowserSync();
  const { records: profiles } = useLocalRecords<LocalRecord & { defaultCurrency?: string }>(
    'profile',
  );
  const { records: settings } = useLocalRecords<
    LocalRecord & { currency?: string; defaultCurrency?: string }
  >('settings');
  const { records: accountRecords } = useLocalRecords<GoalAccountRecord>('account');
  const controller = useGoalCreateController({
    userId,
    profiles,
    settings,
    accounts: accountRecords,
    commitWrite: commitLocalWrite,
    onCreated: () => router.push('/goals'),
  });

  if (!userId)
    return (
      <FinanceSignedOut
        section="GOALS"
        title="Give future-you a head start."
        description="Sign in to create and sync a savings goal."
      />
    );
  return (
    <GoalEditor
      screenTitle="New goal"
      description="Set a goal, stay motivated, and build a brighter financial future."
      title="Goal details"
      currency={controller.currency}
      accounts={controller.accounts}
      saving={controller.saving}
      error={controller.error}
      onSave={(values) => void controller.save(values)}
      onCancel={() => router.push('/goals')}
    />
  );
}
