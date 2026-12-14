'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { SupportNewTicketScreen } from '@finapp/ui/support';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';

function NewSupportTicket() {
  const router = useRouter();
  const params = useSearchParams();
  const { userId } = useBrowserSync();
  const categories = useQuery(api.support.tickets.categories, {});
  const create = useMutation(api.support.tickets.create);
  // Opened from a crash screen: `crash` is the crash report's client id.
  const crash = params.get('crash') ?? '';
  const crashClientId = /^[0-9a-f]{16,64}$/.test(crash) ? crash : undefined;
  const errorName = (params.get('error') ?? '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40);
  if (!userId)
    return (
      <FinanceSignedOut
        section="SUPPORT"
        title="We’re here to help."
        description="Sign in to open a support ticket."
      />
    );
  const fromCrash = Boolean(crashClientId || errorName);
  return (
    <SupportNewTicketScreen
      categories={categories}
      initialCategory={fromCrash ? 'bug' : ''}
      initialSubject={fromCrash ? `The app crashed${errorName ? ` (${errorName})` : ''}` : ''}
      linkedCrash={Boolean(crashClientId)}
      onBack={() => router.push('/profile/support')}
      onSubmit={async (input) => {
        const id = await create({ ...input, ...(crashClientId ? { crashClientId } : {}) });
        router.replace(`/profile/support/${encodeURIComponent(String(id))}`);
      }}
    />
  );
}

export default function NewSupportTicketPage() {
  return (
    <Suspense fallback={null}>
      <NewSupportTicket />
    </Suspense>
  );
}
