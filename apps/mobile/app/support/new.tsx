import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { SupportNewTicketScreen } from '@finapp/ui/support';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/support' as never));

export default function NewSupportTicketScreen() {
  const params = useLocalSearchParams<{ crash?: string; error?: string }>();
  const categories = useQuery(api.support.tickets.categories, {});
  const create = useMutation(api.support.tickets.create);
  // Opened from a crash screen: `crash` is the crash report's client id.
  const crash = String(params.crash ?? '');
  const crashClientId = /^[0-9a-f]{16,64}$/.test(crash) ? crash : undefined;
  const errorName = String(params.error ?? '')
    .replace(/[^A-Za-z0-9_]/g, '')
    .slice(0, 40);
  const fromCrash = Boolean(crashClientId || errorName);
  return (
    <SupportNewTicketScreen
      categories={categories}
      initialCategory={fromCrash ? 'bug' : ''}
      initialSubject={fromCrash ? `The app crashed${errorName ? ` (${errorName})` : ''}` : ''}
      linkedCrash={Boolean(crashClientId)}
      onBack={back}
      onSubmit={async (input) => {
        const id = await create({ ...input, ...(crashClientId ? { crashClientId } : {}) });
        router.replace(`/support/${encodeURIComponent(String(id))}` as never);
      }}
    />
  );
}
