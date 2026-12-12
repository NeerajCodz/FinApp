import React from 'react';
import { Alert, ScrollView } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  GoalEditor,
  useGoalEditController,
  type GoalAccountRecord,
  type GoalContributionRecord,
  type GoalRecord,
} from '@finapp/ui/finance';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';

export default function EditGoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { userId } = useLocalSync();
  const goals = useLocalRecords<GoalRecord>(userId, 'goal');
  const accounts = useLocalRecords<GoalAccountRecord>(userId, 'account');
  const contributions = useLocalRecords<GoalContributionRecord>(userId, 'goalContribution');
  const controller = useGoalEditController({
    userId,
    routeId: id,
    goals: goals.data ?? [],
    accounts: accounts.data ?? [],
    contributions: contributions.data ?? [],
    commitWrite: commitLocalWrite,
    confirmArchive: (name) =>
      new Promise<boolean>((resolve) => {
        Alert.alert(
          'Archive goal?',
          `Archive “${name}”?`,
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Archive', style: 'destructive', onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        );
      }),
    onSaved: (goalId) => router.replace(`/goals/${goalId}` as never),
    onArchived: () => router.replace('/goals' as never),
  });

  const status =
    goals.loading || contributions.loading || accounts.loading
      ? 'loading'
      : goals.error || contributions.error || accounts.error
        ? 'error'
        : !controller.goal || controller.goal.archivedAt !== undefined
          ? 'unavailable'
          : undefined;
  return (
    <ScrollView
      style={{ flex: 1 }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        padding: 20,
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 30,
      }}
    >
      <GoalEditor
        key={String(
          controller.goal?.updatedAt ?? controller.goal?.id ?? controller.goal?._id ?? status,
        )}
        screenTitle="Edit goal"
        description="Update your goal details and stay on target."
        title={controller.goal?.name ?? 'Goal details'}
        currency={controller.currency}
        accounts={controller.accounts}
        saved={controller.saved}
        history={controller.history}
        initial={controller.initial}
        saving={controller.saving}
        error={controller.error}
        status={status}
        onRetry={() => {
          goals.retry();
          contributions.retry();
          accounts.retry();
        }}
        onSave={(values) => void controller.save(values)}
        onArchive={status ? undefined : () => void controller.archive()}
        onCancel={() => router.back()}
      />
    </ScrollView>
  );
}
