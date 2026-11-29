import React, { useEffect } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { SupportTicketScreen } from '@finapp/ui/support';
import { useLocalSync } from '@/providers/LocalSyncProvider';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/support' as never));

export default function SupportTicketRoute() {
  const params = useLocalSearchParams<{ ticketId: string }>();
  const ticketId = String(params.ticketId ?? '') as Id<'supportTickets'>;
  const { userId } = useLocalSync();
  const ticket = useQuery(
    api.support.tickets.mineDetail,
    userId && ticketId ? { ticketId } : 'skip',
  );
  const reply = useMutation(api.support.tickets.reply);
  const close = useMutation(api.support.tickets.closeMine);
  const markRead = useMutation(api.support.tickets.markRead);
  const unread = ticket?.unread === true;

  useEffect(() => {
    if (unread) void markRead({ ticketId }).catch(() => undefined);
  }, [unread, ticketId, markRead]);

  return (
    <SupportTicketScreen
      ticket={
        ticket
          ? {
              ...ticket,
              id: String(ticket.id),
              messages: ticket.messages.map((message) => ({ ...message, id: String(message.id) })),
            }
          : ticket
      }
      onBack={back}
      onReply={(message) => reply({ ticketId, message })}
      onCloseTicket={() => close({ ticketId })}
    />
  );
}
