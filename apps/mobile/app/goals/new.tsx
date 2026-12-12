import React from 'react';
import { ScrollView } from 'react-native';
import { router } from 'expo-router';
import { GoalEditor, useGoalCreateController, type GoalAccountRecord } from '@finapp/ui/finance';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';

export default function NewGoalScreen() {
  const insets = useSafeAreaInsets();
  const { userId } = useLocalSync();
  const profiles = useLocalRecords<LocalRecord & { defaultCurrency?: string }>(userId, 'profile');
  const settings = useLocalRecords<LocalRecord & { currency?: string; defaultCurrency?: string }>(
    userId,
    'settings',
  );
  const accounts = useLocalRecords<GoalAccountRecord>(userId, 'account');
  const controller = useGoalCreateController({
    userId,
    profiles: profiles.data ?? [],
    settings: settings.data ?? [],
    accounts: accounts.data ?? [],
    commitWrite: commitLocalWrite,
    onCreated: () => router.replace('/goals'),
  });

  return (
    <ScrollView
      style={{ flex: 1 }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        padding: 20,
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 32,
      }}
    >
      <GoalEditor
        screenTitle="New goal"
        description="Set a goal, stay motivated, and build a brighter financial future."
        title="Goal details"
        currency={controller.currency}
        accounts={controller.accounts}
        saving={controller.saving}
        error={controller.error}
        onSave={(values) => void controller.save(values)}
        onCancel={() => router.back()}
      />
    </ScrollView>
  );
}
