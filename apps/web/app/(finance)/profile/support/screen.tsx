'use client';

import { useRouter } from 'next/navigation';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { SupportHomeScreen } from '@finapp/ui/support';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';

export default function SupportPage() {
  const router = useRouter();
  const { userId } = useBrowserSync();
  const tickets = useQuery(api.support.tickets.mine, userId ? {} : 'skip');
  if (!userId)
    return (
      <FinanceSignedOut
        section="SUPPORT"
        title="We’re here to help."
        description="Sign in to open a support ticket or follow up on one."
      />
    );
  return (
    <SupportHomeScreen
      tickets={tickets?.map((ticket) => ({ ...ticket, id: String(ticket.id) }))}
      onBack={() => router.push('/profile')}
      onNewTicket={() => router.push('/profile/support/new')}
      onOpenTicket={(id) => router.push(`/profile/support/${encodeURIComponent(id)}`)}
      onReport={() => router.push('/profile/report')}
    />
  );
}
