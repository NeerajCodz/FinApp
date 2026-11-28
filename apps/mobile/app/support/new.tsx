import React from 'react';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { SupportNewTicketScreen } from '@finapp/ui/support';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/support' as never));

export default function NewSupportTicketScreen() {
  const categories = useQuery(api.support.tickets.categories, {});
  const create = useMutation(api.support.tickets.create);
  return (
    <SupportNewTicketScreen
      categories={categories}
      onBack={back}
      onSubmit={async (input) => {
        const id = await create(input);
        router.replace(`/support/${encodeURIComponent(String(id))}` as never);
      }}
    />
  );
}
