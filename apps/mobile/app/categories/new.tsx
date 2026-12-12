import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { CategoryFormScreen, useCategoryCreateController } from '@finapp/ui/finance';
import { useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';

export default function NewCategoryScreen() {
  const { tokens } = useTheme();
  const { userId } = useLocalSync();
  const { data: profiles = [] } = useLocalRecords<LocalRecord>(userId, 'profile');
  const controller = useCategoryCreateController({
    userId,
    profiles,
    commitWrite: commitLocalWrite,
    onCreated: (id) => router.replace(`/category/${id}` as never),
  });

  return (
    <View style={{ flex: 1, backgroundColor: tokens.background, paddingTop: 8 }}>
      <CategoryFormScreen {...controller.formProps} onBack={() => router.back()} />
    </View>
  );
}
