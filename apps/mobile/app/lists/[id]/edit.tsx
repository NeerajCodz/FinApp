import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ListFormScreen } from '@/components/lists/ListScreens';

export default function EditListRoute() {
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  if (!id) return null;
  return <ListFormScreen listId={id} />;
}
