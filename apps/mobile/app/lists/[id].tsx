import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ListDetailScreen } from '@/components/lists/ListCollaborationScreens';

export default function ListRoute() {
  const params = useLocalSearchParams<{ id: string | string[]; linkToken?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  if (!id) return null;
  return <ListDetailScreen listId={id} linkToken={params.linkToken} />;
}
