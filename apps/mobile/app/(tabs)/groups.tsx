import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { GroupsOverviewScreen } from '@finapp/ui/finance';
import { useGroupsOverview } from '@/hooks/useGroupsOverview';

/** Groups overview: the same balances, groups, settlements and activity as the web page. */
export default function GroupsScreen() {
  const params = useLocalSearchParams<{ invitations?: string | string[] }>();
  const { userId, isConnected, groups, summaries, activities, balancesLoading, loading, error } =
    useGroupsOverview();
  const invitations = useQuery(
    api.groups.queries.incomingInvitations,
    userId && isConnected ? {} : 'skip',
  );
  const respondToInvitation = useMutation(api.groups.mutations.respondToInvitation);

  return (
    <GroupsOverviewScreen
      groups={groups}
      summaries={summaries}
      activities={activities}
      balancesLoading={balancesLoading}
      loading={loading}
      error={groups.length ? undefined : error}
      signedIn={Boolean(userId)}
      onSignIn={() => router.push('/(auth)/sign-in' as never)}
      onCreate={() => router.push('/groups/new' as never)}
      onOpenGroup={(id) => router.push(`/group/${encodeURIComponent(id)}` as never)}
      onOpenChat={(id) => router.push({ pathname: '/group/[id]/chat', params: { id } } as never)}
      invitations={invitations}
      invitationsLoading={Boolean(userId && isConnected && invitations === undefined)}
      invitationsError={
        userId && !isConnected ? 'Connect to the internet to view invitations.' : undefined
      }
      onRespondToInvitation={async (inviteId, response) => {
        if (!isConnected)
          throw new Error('You are offline. Reconnect to respond to this invitation.');
        await respondToInvitation({ inviteId: inviteId as Id<'groupInvites'>, response });
      }}
      showInvitations={params.invitations === '1'}
    />
  );
}
