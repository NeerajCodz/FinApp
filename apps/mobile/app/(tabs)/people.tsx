import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { ArrowRight, Bell, MessageCircle, Search, UserPlus, UsersRound } from 'lucide-react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Button, NativeSelect, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import { withAlpha } from '@finapp/ui/tokens';
import {
  FinanceEmptyState,
  OfflineStateNotice,
  SocialPersonRow,
  SocialSection,
  SocialStat,
  resolveOnlineQueryState,
  type IncomingInvitation,
  type SocialProfileSummary,
} from '@finapp/ui/finance';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequestsSheet } from '@/components/social/RequestsSheet';
import { toast } from '@/lib/toast';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Profile = SocialProfileSummary & { id: Id<'users'> };
type SuggestedProfile = Profile & { mutualFriendCount: number };
type RequestRow = { requestId: Id<'friendRequests'>; user: Profile; createdAt: number };
type Requests = { incoming: RequestRow[]; outgoing: RequestRow[] };
type Conversation = Profile & {
  id: Id<'directConversations'>;
  userId: Id<'users'>;
  updatedAt: number;
  unreadCount?: number;
  unreadCapped?: boolean;
  lastMessage: null | { text?: string; mine?: boolean; createdAt?: number };
};
type PeopleFilter = 'all' | 'friends' | 'requests' | 'messages';
type SuggestionSort = 'mutuals' | 'name';

const filters: { id: PeopleFilter; label: string }[] = [
  { id: 'all', label: 'All people' },
  { id: 'friends', label: 'Friends' },
  { id: 'requests', label: 'Requests' },
  { id: 'messages', label: 'Messages' },
];

const timeAgo = (timestamp: number) => {
  const elapsed = Math.max(0, Date.now() - timestamp);
  if (elapsed < 60_000) return 'Just now';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return `${Math.floor(elapsed / 86_400_000)}d ago`;
};

/** People: the web People page at phone width (friends, suggestions, chats, network overview). */
export default function PeopleScreen() {
  const params = useLocalSearchParams<{ invitations?: string | string[] }>();
  const showInvitations = Array.isArray(params.invitations)
    ? params.invitations.includes('1')
    : params.invitations === '1';
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId, isConnected, retryNow } = useLocalSync();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PeopleFilter>('all');
  const [suggestionSort, setSuggestionSort] = useState<SuggestionSort>('mutuals');
  const [inboxOpen, setInboxOpen] = useState(showInvitations);
  useEffect(() => {
    if (showInvitations) setInboxOpen(true);
  }, [showInvitations]);
  const searchRef = useRef<TextInput>(null);
  const friends = useQuery(api.social.queries.friends, userId && isConnected ? {} : 'skip') as
    Profile[] | undefined;
  const requests = useQuery(api.social.queries.requests, userId && isConnected ? {} : 'skip') as
    Requests | undefined;
  const suggestions = useQuery(
    api.social.queries.suggestions,
    userId && isConnected ? {} : 'skip',
  ) as SuggestedProfile[] | undefined;
  const conversations = useQuery(
    api.directMessages.queries.listConversations,
    userId && isConnected ? {} : 'skip',
  ) as Conversation[] | undefined;
  const invitations = useQuery(
    api.groups.queries.incomingInvitations,
    userId && isConnected ? {} : 'skip',
  ) as IncomingInvitation[] | undefined;
  const results = useQuery(
    api.users.queries.search,
    userId && isConnected && search.trim().length >= 2 ? { query: search.trim() } : 'skip',
  ) as Profile[] | undefined;
  const sendRequest = useMutation(api.social.mutations.sendRequest);
  const respondToRequest = useMutation(api.social.mutations.respondToRequest);
  const cancelRequest = useMutation(api.social.mutations.cancelRequest);
  const respondToInvitation = useMutation(api.groups.mutations.respondToInvitation);
  const startConversation = useMutation(api.directMessages.mutations.startConversation);
  const friendIds = useMemo(
    () => new Set((friends ?? []).map((person) => String(person.id))),
    [friends],
  );
  const outgoingIds = useMemo(
    () => new Set((requests?.outgoing ?? []).map((row) => String(row.user.id))),
    [requests],
  );

  async function runAction(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      toast.error(describeSyncError(error, 'That action could not be completed.'));
    }
  }

  function openChat(conversationId: Id<'directConversations'>) {
    router.push(`/messages/${encodeURIComponent(String(conversationId))}` as never);
  }

  function openProfile(profile: Pick<Profile, 'username'>) {
    if (profile.username)
      router.push(`/@${encodeURIComponent(profile.username.replace(/^@+/, ''))}` as never);
  }

  async function openConversation(personId: Id<'users'>) {
    await runAction(async () => {
      const conversationId = await startConversation({ userId: personId });
      router.push(`/messages/${encodeURIComponent(String(conversationId))}` as never);
    });
  }

  function personRow(profile: Profile, detail?: string) {
    const isFriend = friendIds.has(String(profile.id));
    const hasIncoming = requests?.incoming.some((row) => row.user.id === profile.id);
    const hasOutgoing = outgoingIds.has(String(profile.id));
    return (
      <SocialPersonRow
        key={String(profile.id)}
        profile={profile}
        detail={detail}
        onPress={() => openProfile(profile)}
        action={
          <Button
            size="sm"
            variant="outline"
            style={{ borderRadius: 999 }}
            accessibilityLabel={
              isFriend
                ? `Message ${profile.displayName}`
                : hasIncoming
                  ? 'Respond'
                  : hasOutgoing
                    ? 'Pending'
                    : `Add ${profile.displayName} as a friend`
            }
            onPress={() => {
              if (isFriend) void openConversation(profile.id);
              else if (hasIncoming || hasOutgoing) setInboxOpen(true);
              else void runAction(() => sendRequest({ recipientId: profile.id }));
            }}
          >
            {isFriend ? (
              <MessageCircle size={15} color={tokens.foreground} />
            ) : !hasIncoming && !hasOutgoing ? (
              <UserPlus size={15} color={tokens.foreground} />
            ) : null}
            <Text
              style={{
                color: tokens.foreground,
                fontFamily: 'SpaceGrotesk_600SemiBold',
                fontSize: 13,
                marginLeft: isFriend || (!hasIncoming && !hasOutgoing) ? 6 : 0,
              }}
            >
              {isFriend
                ? 'Message'
                : hasIncoming
                  ? 'Respond'
                  : hasOutgoing
                    ? 'Pending'
                    : 'Add friend'}
            </Text>
          </Button>
        }
      />
    );
  }

  async function respondToFriendRequest(requestId: string, response: 'accept' | 'decline') {
    if (!isConnected) throw new Error('Reconnect to respond to friend requests.');
    await respondToRequest({ requestId: requestId as Id<'friendRequests'>, response });
  }

  async function cancelFriendRequest(requestId: string) {
    if (!isConnected) throw new Error('Reconnect to cancel friend requests.');
    await cancelRequest({ requestId: requestId as Id<'friendRequests'> });
  }

  async function respondToGroupInvitation(inviteId: string, response: 'accept' | 'decline') {
    if (!isConnected) throw new Error('Reconnect to respond to group invitations.');
    await respondToInvitation({ inviteId: inviteId as Id<'groupInvites'>, response });
  }

  const sortedSuggestions = useMemo(
    () =>
      [...(suggestions ?? [])].sort((left, right) => {
        const byName = left.displayName.localeCompare(right.displayName);
        return suggestionSort === 'mutuals'
          ? right.mutualFriendCount - left.mutualFriendCount ||
              byName ||
              String(left.id).localeCompare(String(right.id))
          : byName || String(left.id).localeCompare(String(right.id));
      }),
    [suggestionSort, suggestions],
  );
  const filteredFriends = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (friends ?? []).filter((profile) =>
      `${profile.displayName} ${profile.username ?? ''}`.toLowerCase().includes(query),
    );
  }, [friends, search]);
  const searchResults = (results ?? []).filter((profile) => String(profile.id) !== userId);
  const searchState = resolveOnlineQueryState({
    isConnected,
    data: results,
    isEmpty: (rows) => rows.filter((profile) => String(profile.id) !== userId).length === 0,
  });
  const friendsState = resolveOnlineQueryState({ isConnected, data: friends });
  const suggestionsState = resolveOnlineQueryState({ isConnected, data: suggestions });
  const requestsState = resolveOnlineQueryState({
    isConnected,
    data: requests,
    isEmpty: (value) => value.incoming.length === 0 && value.outgoing.length === 0,
  });
  const conversationsState = resolveOnlineQueryState({ isConnected, data: conversations });
  const visibleFriends = filter === 'all' || filter === 'friends';
  const visibleRequests = filter === 'requests';
  const visibleConversations = filter === 'all' || filter === 'messages';
  const pendingCount = (requests?.incoming.length ?? 0) + (invitations?.length ?? 0);
  const peopleCount = new Set([
    ...(friends ?? []).map((person) => String(person.id)),
    ...(requests?.incoming ?? []).map((row) => String(row.user.id)),
    ...(requests?.outgoing ?? []).map((row) => String(row.user.id)),
  ]).size;
  const focusSearch = () => searchRef.current?.focus();
  const eyebrow = {
    color: tokens.primary,
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Manrope_700Bold',
    letterSpacing: 1.4,
  } as const;
  const title = {
    color: tokens.foreground,
    fontSize: 34,
    lineHeight: 40,
    fontFamily: 'SpaceGrotesk_600SemiBold',
    letterSpacing: -1.6,
  } as const;
  const panel = {
    gap: 15,
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    borderRadius: 16,
    padding: 18,
    backgroundColor: tokens.card,
  } as const;
  const linkText = { color: tokens.primary, fontSize: 13, fontWeight: '600' } as const;

  if (!userId)
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={{ padding: 16, paddingTop: insets.top + 14, gap: 16 }}
      >
        <View style={{ gap: 6 }}>
          <Text style={eyebrow}>YOUR NETWORK</Text>
          <Text accessibilityRole="header" style={title}>
            People
          </Text>
        </View>
        <FinanceEmptyState
          kind="people"
          title="Your circle starts here."
          description="Sign in to find friends, share expenses, and keep conversations together."
          action={<Button onPress={() => router.push('/(auth)/sign-in' as never)}>Sign in</Button>}
        />
      </ScrollView>
    );

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: insets.top + 14,
          paddingBottom: insets.bottom + 32,
          gap: 14,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={eyebrow}>YOUR NETWORK</Text>
            <Text accessibilityRole="header" style={title}>
              People
            </Text>
            <Text style={{ color: tokens.foregroundMuted, fontSize: 14, lineHeight: 20 }}>
              Find friends, settle balances, and manage your network.
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Button
              variant="outline"
              accessibilityLabel={pendingCount ? `Requests, ${pendingCount} pending` : 'Requests'}
              onPress={() => setInboxOpen(true)}
            >
              <Text
                style={{
                  color: tokens.foreground,
                  fontFamily: 'SpaceGrotesk_600SemiBold',
                  fontSize: 15,
                }}
              >
                Requests
              </Text>
              {pendingCount > 0 ? (
                <View
                  style={{
                    minWidth: 20,
                    height: 20,
                    marginLeft: 6,
                    paddingHorizontal: 5,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: tokens.primary,
                  }}
                >
                  <Text style={{ color: tokens.primaryForeground, fontSize: 11, lineHeight: 14 }}>
                    {pendingCount}
                  </Text>
                </View>
              ) : null}
            </Button>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              onPress={() => router.push('/notifications' as never)}
              style={{
                width: 42,
                height: 42,
                borderRadius: 13,
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Bell size={18} color={tokens.foregroundMuted} />
            </Pressable>
          </View>
        </View>

        <View
          style={{
            minHeight: 50,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            borderRadius: 13,
            paddingHorizontal: 13,
            backgroundColor: tokens.surfaceSubtle,
          }}
        >
          <Search size={19} color={tokens.foregroundMuted} />
          <TextInput
            ref={searchRef}
            value={search}
            onChangeText={setSearch}
            placeholder="Search by username…"
            placeholderTextColor={tokens.foregroundSubtle}
            selectionColor={tokens.primary}
            editable={isConnected}
            accessibilityLabel="Search people by username"
            autoCapitalize="none"
            autoCorrect={false}
            style={{
              flex: 1,
              minHeight: 46,
              color: tokens.foreground,
              fontFamily: 'Manrope_400Regular',
              fontSize: 15,
            }}
          />
        </View>

        <View
          accessibilityLabel="Filter people"
          style={{
            flexDirection: 'row',
            gap: 4,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            borderRadius: 12,
            padding: 4,
            backgroundColor: tokens.card,
          }}
        >
          {filters.map((item) => {
            const active = filter === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setFilter(item.id)}
                style={{
                  flex: 1,
                  minHeight: 38,
                  borderRadius: 9,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 4,
                  backgroundColor: active ? tokens.surfaceRaised : 'transparent',
                  borderWidth: active ? 1 : 0,
                  borderColor: tokens.borderSubtle,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    color: active ? tokens.primary : tokens.foregroundMuted,
                    fontSize: 13,
                    fontWeight: '600',
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <NativeSelect
          label="Sort people you may know"
          options={[
            { value: 'mutuals', label: 'Sort: Mutual friends' },
            { value: 'name', label: 'Sort: Name' },
          ]}
          value={suggestionSort}
          onChange={(value) => setSuggestionSort(value as SuggestionSort)}
          style={{ width: '60%' }}
        />
        <Button onPress={focusSearch} accessibilityLabel="Find people">
          <UserPlus size={17} color={tokens.primaryForeground} />
          <Text
            style={{
              color: tokens.primaryForeground,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 15,
              marginLeft: 8,
            }}
          >
            Find people
          </Text>
        </Button>

        {!isConnected ? (
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            You’re offline. Reconnect to find people and send messages.
          </Typography>
        ) : null}

        <View style={{ gap: 24, marginTop: 8 }}>
          {search.trim().length >= 2 ? (
            <SocialSection
              title="Search results"
              count={isConnected && results ? searchResults.length : undefined}
            >
              {searchState === 'offline' ? (
                <OfflineStateNotice
                  description="Connect to the internet to search for people by username."
                  onRetry={retryNow}
                  compact
                />
              ) : searchState === 'loading' ? (
                <Text style={{ color: tokens.foregroundMuted }}>Searching people…</Text>
              ) : searchState === 'ready' ? (
                searchResults.map((profile) => personRow(profile))
              ) : (
                <FinanceEmptyState
                  kind="search"
                  title="No matching people."
                  description="Try another username. We only show public profile details."
                  compact
                />
              )}
            </SocialSection>
          ) : null}

          {visibleFriends ? (
            <SocialSection
              title="Friends"
              count={isConnected && friends ? friends.length : undefined}
            >
              {friendsState === 'offline' ? (
                <OfflineStateNotice
                  description="Connect to the internet to load your friends list."
                  onRetry={retryNow}
                  compact
                />
              ) : friendsState === 'loading' ? (
                <Text style={{ color: tokens.foregroundMuted }}>Loading friends…</Text>
              ) : friendsState === 'ready' && filteredFriends.length ? (
                filteredFriends
                  .slice(0, filter === 'all' ? 6 : undefined)
                  .map((profile) => personRow(profile, 'Friend'))
              ) : friendsState === 'ready' ? (
                <FinanceEmptyState
                  kind="search"
                  title="No friends match that search."
                  description="Clear the search to see your full network."
                  compact
                />
              ) : (
                <FinanceEmptyState
                  kind="people"
                  title="Your circle starts here."
                  description="Find someone you know and send a friend request. Accepted friends can message and split expenses with you."
                  action={
                    <Button variant="outline" onPress={focusSearch}>
                      Find a friend
                    </Button>
                  }
                  compact
                />
              )}
            </SocialSection>
          ) : null}

          {visibleFriends ? (
            <SocialSection
              title="People you may know"
              count={isConnected && suggestions ? suggestions.length : undefined}
              action={
                <Pressable accessibilityRole="button" onPress={focusSearch} hitSlop={8}>
                  <Text style={linkText}>Search by username</Text>
                </Pressable>
              }
            >
              {suggestionsState === 'offline' ? (
                <OfflineStateNotice
                  description="Connect to the internet to see people you may know."
                  onRetry={retryNow}
                  compact
                />
              ) : suggestionsState === 'loading' ? (
                <Text style={{ color: tokens.foregroundMuted }}>
                  Finding people from your mutual connections…
                </Text>
              ) : suggestionsState === 'ready' ? (
                sortedSuggestions.map((profile) =>
                  personRow(
                    profile,
                    `${profile.mutualFriendCount} mutual ${profile.mutualFriendCount === 1 ? 'friend' : 'friends'}`,
                  ),
                )
              ) : (
                <FinanceEmptyState
                  kind="people"
                  title="No suggestions yet."
                  description="Add friends to build your network. We’ll suggest verified people connected to your circle."
                  compact
                />
              )}
            </SocialSection>
          ) : null}

          {visibleRequests ? (
            <SocialSection
              title="Friend requests"
              count={
                isConnected && requests
                  ? requests.incoming.length + requests.outgoing.length
                  : undefined
              }
              action={
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setInboxOpen(true)}
                  hitSlop={8}
                >
                  <Text style={linkText}>Manage</Text>
                </Pressable>
              }
            >
              {requestsState === 'offline' ? (
                <OfflineStateNotice
                  description="Connect to the internet to view friend requests."
                  onRetry={retryNow}
                  compact
                />
              ) : requestsState === 'loading' ? (
                <Text style={{ color: tokens.foregroundMuted }}>Loading requests…</Text>
              ) : requestsState === 'ready' && requests ? (
                <>
                  {requests.incoming.map((row) =>
                    personRow(row.user, `Requested ${timeAgo(row.createdAt)}`),
                  )}
                  {requests.outgoing.map((row) =>
                    personRow(row.user, `Sent ${timeAgo(row.createdAt)}`),
                  )}
                </>
              ) : (
                <FinanceEmptyState
                  kind="people"
                  title="No friend requests."
                  description="Incoming and sent friend requests will appear here."
                  compact
                />
              )}
            </SocialSection>
          ) : null}

          {visibleConversations ? (
            <SocialSection
              title="Recent conversations"
              count={isConnected && conversations ? conversations.length : undefined}
            >
              {conversationsState === 'offline' ? (
                <OfflineStateNotice
                  description="Connect to the internet to load recent conversations."
                  onRetry={retryNow}
                  compact
                />
              ) : conversationsState === 'loading' ? (
                <Text style={{ color: tokens.foregroundMuted }}>Loading conversations…</Text>
              ) : conversationsState === 'ready' ? (
                (conversations ?? [])
                  .slice(0, filter === 'all' ? 4 : undefined)
                  .map((conversation) => (
                    <SocialPersonRow
                      key={String(conversation.id)}
                      profile={{
                        id: conversation.userId,
                        username: conversation.username,
                        displayName: conversation.displayName ?? 'Finapp user',
                        avatarId: conversation.avatarId,
                        avatarUrl: conversation.avatarUrl,
                      }}
                      detail={
                        conversation.lastMessage
                          ? `${conversation.lastMessage.mine ? 'You: ' : ''}${conversation.lastMessage.text ?? ''}`
                          : 'Start the conversation'
                      }
                      onPress={() => openProfile(conversation)}
                      action={
                        <Button
                          size="sm"
                          variant="outline"
                          style={{ borderRadius: 999 }}
                          accessibilityLabel={
                            conversation.unreadCount
                              ? `Open chat, ${conversation.unreadCount} new`
                              : 'Open chat'
                          }
                          onPress={() => openChat(conversation.id)}
                        >
                          <Text
                            style={{
                              color: tokens.foreground,
                              fontFamily: 'SpaceGrotesk_600SemiBold',
                              fontSize: 13,
                              marginRight: 6,
                            }}
                          >
                            {conversation.unreadCount
                              ? `${conversation.unreadCount}${conversation.unreadCapped || conversation.unreadCount >= 99 ? '+' : ''} new`
                              : 'Open'}
                          </Text>
                          <ArrowRight size={15} color={tokens.foreground} />
                        </Button>
                      }
                    />
                  ))
              ) : (
                <FinanceEmptyState
                  kind="message"
                  title="No conversations yet."
                  description="Open a friend’s profile and send a message to start a private conversation."
                  compact
                />
              )}
            </SocialSection>
          ) : null}
        </View>

        <View style={[panel, { marginTop: 8 }]} accessibilityLabel="Network overview">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <UsersRound size={18} color={tokens.primary} />
            <Text style={{ fontSize: 16, fontWeight: '700' }}>Network overview</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 7 }}>
            {(
              [
                ['Friends', isConnected && friends ? friends.length : '—'],
                ['Pending', isConnected && requests ? pendingCount : '—'],
                ['People', isConnected && friends && requests ? peopleCount : '—'],
              ] as const
            ).map(([label, value]) => (
              <SocialStat
                key={label}
                label={label}
                value={value}
                style={{
                  flex: 1,
                  minHeight: 76,
                  padding: 10,
                  borderWidth: 0,
                  borderRadius: 11,
                  backgroundColor: tokens.surfaceRaised,
                }}
              />
            ))}
          </View>
        </View>

        <View style={panel}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <MessageCircle size={18} color={tokens.primary} />
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '700' }}>Recent messages</Text>
            {conversationsState === 'ready' && conversations && conversations.length > 3 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setFilter('messages')}
                hitSlop={8}
              >
                <Text style={linkText}>View all</Text>
              </Pressable>
            ) : null}
          </View>
          {conversationsState === 'offline' ? (
            <OfflineStateNotice
              description="Connect to the internet to load recent messages."
              onRetry={retryNow}
              compact
            />
          ) : conversationsState === 'loading' ? (
            <Text style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
              Loading conversations…
            </Text>
          ) : conversationsState === 'ready' ? (
            (conversations ?? []).slice(0, 3).map((conversation) => (
              <Pressable
                key={String(conversation.id)}
                accessibilityRole="button"
                onPress={() => openChat(conversation.id)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingVertical: 9,
                  paddingHorizontal: 5,
                }}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '700' }}>
                    {conversation.displayName ?? 'Finapp user'}
                    {conversation.unreadCount
                      ? ` · ${conversation.unreadCount}${conversation.unreadCapped ? '+' : ''} new`
                      : ''}
                  </Text>
                  <Text numberOfLines={1} style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
                    {conversation.lastMessage?.text ?? 'Start the conversation'}
                  </Text>
                </View>
                <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
                  {timeAgo(conversation.lastMessage?.createdAt ?? conversation.updatedAt)}
                </Text>
              </Pressable>
            ))
          ) : (
            <FinanceEmptyState
              kind="message"
              title="Say hello."
              description="Your conversations will appear here."
              compact
            />
          )}
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 12,
            borderWidth: 1,
            borderColor: withAlpha(tokens.primary, 0.3),
            borderRadius: 16,
            padding: 18,
            backgroundColor: withAlpha(tokens.primary, 0.06),
          }}
        >
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: withAlpha(tokens.primary, 0.14),
            }}
          >
            <UsersRound size={21} color={tokens.primary} />
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={{ fontSize: 15, fontWeight: '700' }}>Split expenses together</Text>
            <Text style={{ color: tokens.foregroundMuted, fontSize: 13, lineHeight: 19 }}>
              Create a group to split bills with friends or family.
            </Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push('/groups/new' as never)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}
            >
              <Text style={linkText}>Create a group</Text>
              <ArrowRight size={15} color={tokens.primary} />
            </Pressable>
          </View>
        </View>
      </ScrollView>

      <RequestsSheet
        visible={inboxOpen}
        onClose={() => setInboxOpen(false)}
        requests={requests}
        invitations={invitations}
        requestsLoading={Boolean(userId && isConnected && requests === undefined)}
        invitationsLoading={Boolean(userId && isConnected && invitations === undefined)}
        requestsError={userId && !isConnected ? 'Reconnect to view friend requests.' : undefined}
        invitationsError={
          userId && !isConnected ? 'Reconnect to view group invitations.' : undefined
        }
        onRespondToRequest={respondToFriendRequest}
        onCancelRequest={cancelFriendRequest}
        onRespondToInvitation={respondToGroupInvitation}
      />
    </>
  );
}
