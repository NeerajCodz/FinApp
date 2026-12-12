import React from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  CategoryFormScreen,
  useCategoryEditController,
  type CategoryRecord,
} from '@finapp/ui/finance';
import { Button, Typography, useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';

export default function EditCategoryScreen() {
  const { id: routeId } = useLocalSearchParams<{ id: string }>();
  const { userId } = useLocalSync();
  const { tokens } = useTheme();
  const {
    data: records = [],
    loading,
    error,
  } = useLocalRecords<CategoryRecord>(userId, 'category');
  const { data: profiles = [] } = useLocalRecords<LocalRecord>(userId, 'profile');
  const { data: transactions = [] } = useLocalRecords<LocalRecord>(userId, 'transaction');
  const { data: accounts = [] } = useLocalRecords<LocalRecord>(userId, 'account');
  const controller = useCategoryEditController({
    userId,
    routeId,
    categories: records,
    profiles,
    transactions,
    accounts,
    commitWrite: commitLocalWrite,
    onSaved: (id) => router.replace(`/category/${encodeURIComponent(id)}` as never),
  });

  if (
    !userId ||
    loading ||
    error ||
    !controller.category ||
    controller.category.archivedAt !== undefined ||
    controller.category.isSystem
  )
    return (
      <View
        style={{
          flex: 1,
          padding: 24,
          gap: 16,
          justifyContent: 'center',
          backgroundColor: tokens.background,
        }}
      >
        <Typography>
          {!userId
            ? 'Sign in to edit a private category.'
            : loading
              ? 'Loading category…'
              : error
                ? `Category could not be opened: ${String(error)}`
                : 'This category could not be found or cannot be edited.'}
        </Typography>
        <Button onPress={() => router.replace('/categories' as never)}>Back to categories</Button>
      </View>
    );
  return (
    <CategoryFormScreen
      {...controller.formProps}
      onOpenTransaction={(id) => router.push(`/transaction/${encodeURIComponent(id)}` as never)}
      onViewTransactions={() => router.push(`/category/${encodeURIComponent(routeId)}` as never)}
      onOpenAnalytics={() => router.push('/categories/analytics' as never)}
      onBack={() => router.replace('/categories' as never)}
    />
  );
}
