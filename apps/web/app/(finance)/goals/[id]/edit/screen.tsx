'use client';

import * as React from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  GoalEditor,
  resolveTrashRetentionDays,
  trashMoveDescription,
  useGoalEditController,
  type GoalAccountRecord,
  type GoalContributionRecord,
  type GoalRecord,
} from '@finapp/ui/finance';
import { useConfirm } from '@finapp/ui/web';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite } from '@/lib/offline/repository';

export default function EditGoalPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { userId } = useBrowserSync();
  const confirm = useConfirm();
  const { records: goals, loading, error: loadError } = useLocalRecords<GoalRecord>('goal');
  const accountState = useLocalRecords<GoalAccountRecord>('account');
  const settingsState = useLocalRecords('settings');
  const trashRetentionDays = resolveTrashRetentionDays(settingsState.records);
  const {
    records: contributionRecords,
    loading: contributionsLoading,
    error: contributionsError,
  } = useLocalRecords<GoalContributionRecord>('goalContribution');
  const controller = useGoalEditController({
    userId,
    routeId: id,
    goals,
    accounts: accountState.records,
    contributions: contributionRecords,
    commitWrite: commitLocalWrite,
    confirmArchive: (name) =>
      confirm({
        title: `Archive “${name}”?`,
        description: trashMoveDescription('goal', trashRetentionDays),
        confirmLabel: 'Archive goal',
        destructive: true,
      }),
    onSaved: (goalId) => router.push(`/goals/${encodeURIComponent(goalId)}`),
    onArchived: () => router.push('/goals'),
  });
  const editorLoading = loading || contributionsLoading || accountState.loading;
  const editorLoadError = loadError || contributionsError || accountState.error;

  if (!userId)
    return (
      <FinanceSignedOut
        section="GOALS"
        title="Sign in to edit this goal."
        description="Goal changes sync with your account and remain available offline."
      />
    );
  if (editorLoading)
    return (
      <GoalEditor
        screenTitle="Edit goal"
        description="Update your goal details and stay on target."
        title="Goal details"
        currency=""
        saving={false}
        status="loading"
        onCancel={() => router.back()}
      />
    );
  if (editorLoadError)
    return (
      <GoalEditor
        screenTitle="Edit goal"
        description="Update your goal details and stay on target."
        title="Goal details"
        currency=""
        saving={false}
        status="error"
        onRetry={() => window.location.reload()}
        onCancel={() => router.back()}
      />
    );
  if (!controller.goal || controller.goal.archivedAt !== undefined)
    return (
      <GoalEditor
        screenTitle="Edit goal"
        description="Update your goal details and stay on target."
        title="Goal details"
        currency=""
        saving={false}
        status="unavailable"
        onCancel={() => router.back()}
      />
    );
  return (
    <GoalEditor
      key={String(controller.goal.updatedAt ?? controller.goal.id ?? controller.goal._id)}
      screenTitle="Edit goal"
      description="Update your goal details and stay on target."
      title={controller.goal.name ?? 'Goal details'}
      currency={controller.currency || 'INR'}
      accounts={controller.accounts}
      saved={controller.saved}
      history={controller.history}
      initial={controller.initial}
      saving={controller.saving}
      error={controller.error}
      onSave={(values) => void controller.save(values)}
      onArchive={() => void controller.archive()}
      onCancel={() => router.back()}
    />
  );
}
