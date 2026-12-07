import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PublicListScreen } from '@/components/lists/ListCollaborationScreens';

export default function SharedListRoute() {
  const params = useLocalSearchParams<{ token: string | string[] }>();
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  if (!token) return null;
  return <PublicListScreen token={token} />;
}
