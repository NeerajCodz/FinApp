'use client';

import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { SupportNewTicketScreen } from '@finapp/ui/support';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';

export default function NewSupportTicketPage() {
  const router = useRouter();
  const { userId } = useBrowserSync();
  const categories = useQuery(api.support.tickets.categories, {});
  const create = useMutation(api.support.tickets.create);
  if (!userId)
    return (
      <FinanceSignedOut
        section="SUPPORT"
        title="We’re here to help."
        description="Sign in to open a support ticket."
      />
    );
  return (
    <SupportNewTicketScreen
      categories={categories}
      onBack={() => router.push('/profile/support')}
      onSubmit={async (input) => {
        const id = await create(input);
        router.replace(`/profile/support/${encodeURIComponent(String(id))}`);
      }}
    />
  );
}
