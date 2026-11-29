import React from 'react';
import { router } from 'expo-router';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { SupportHomeScreen } from '@finapp/ui/support';
import { useLocalSync } from '@/providers/LocalSyncProvider';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/profile' as never));

export default function SupportScreen() {
  const { userId } = useLocalSync();
  const tickets = useQuery(api.support.tickets.mine, userId ? {} : 'skip');
  return (
    <SupportHomeScreen
      tickets={tickets?.map((ticket) => ({ ...ticket, id: String(ticket.id) }))}
      onBack={back}
      onNewTicket={() => router.push('/support/new' as never)}
      onOpenTicket={(id) => router.push(`/support/${encodeURIComponent(id)}` as never)}
      onReport={() => router.push('/report' as never)}
    />
  );
}
