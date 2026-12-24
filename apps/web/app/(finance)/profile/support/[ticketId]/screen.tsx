'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { SupportTicketScreen } from '@finapp/ui/support';
import { useDocumentTitle } from '@finapp/ui/web';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';

export default function SupportTicketPage() {
  const router = useRouter();
  const params = useParams<{ ticketId: string }>();
  const { userId } = useBrowserSync();
  const ticketId = params.ticketId as Id<'supportTickets'>;
  const ticket = useQuery(api.support.tickets.mineDetail, userId ? { ticketId } : 'skip');
  const reply = useMutation(api.support.tickets.reply);
  const close = useMutation(api.support.tickets.closeMine);
  const markRead = useMutation(api.support.tickets.markRead);
  const unread = ticket?.unread === true;
  useDocumentTitle(ticket ? `Ticket #${ticket.number}` : undefined, 'Finapp', '—');

  useEffect(() => {
    if (unread) void markRead({ ticketId }).catch(() => undefined);
  }, [unread, ticketId, markRead]);

  if (!userId)
    return (
      <FinanceSignedOut
        section="SUPPORT"
        title="We’re here to help."
        description="Sign in to read your support ticket."
      />
    );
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
      onBack={() => router.push('/profile/support')}
      onReply={(message) => reply({ ticketId, message })}
      onCloseTicket={() => close({ ticketId })}
    />
  );
}
