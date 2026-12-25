import React from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  CategoryFormScreen,
  safeInternalReturnPath,
  useCategoryCreateController,
} from '@finapp/ui/finance';
import { useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';

export default function NewCategoryScreen() {
  const { tokens } = useTheme();
  const { returnTo: rawReturnTo } = useLocalSearchParams<{ returnTo?: string | string[] }>();
  const returnTo = safeInternalReturnPath(
    Array.isArray(rawReturnTo) ? rawReturnTo[0] : rawReturnTo,
  );
  const { userId } = useLocalSync();
  const { data: profiles = [] } = useLocalRecords<LocalRecord>(userId, 'profile');
  const controller = useCategoryCreateController({
    userId,
    profiles,
    commitWrite: commitLocalWrite,
    onCreated: (id) => router.replace((returnTo ?? `/category/${id}`) as never),
  });

  return (
    <View style={{ flex: 1, backgroundColor: tokens.background, paddingTop: 8 }}>
      <CategoryFormScreen {...controller.formProps} onBack={() => router.back()} />
    </View>
  );
}
