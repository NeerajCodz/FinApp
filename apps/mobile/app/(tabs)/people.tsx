import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { ArrowRight, Bell, MessageCircle, Search, UserPlus } from 'lucide-react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Avatar, Button, Pressable, Text, useTheme } from '@finapp/ui/native';
import {
  SocialPersonRow,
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
  { id: 'all', label: 'All' },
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

const pageWidth = { width: '100%', maxWidth: 680, alignSelf: 'center' } as const;
const touchSize = { minWidth: 48, minHeight: 48 } as const;
const FRIENDS_PREVIEW = 3;

function PeopleSection({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          columnGap: 8,
          minHeight: 36,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700' }}>
            {title}
          </Text>
          {count !== undefined ? (
            <Text style={{ color: tokens.foregroundMuted, fontVariant: ['tabular-nums'] }}>
              {count}
            </Text>
          ) : null}
        </View>
        {action}
      </View>
      <View style={{ borderTopWidth: 1, borderColor: tokens.borderSubtle }}>{children}</View>
    </View>
  );
}

function PeopleNote({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={{ color: tokens.foregroundMuted, fontSize: 14, paddingVertical: 10 }}
    >
      {children}
    </Text>
  );
}

function PeopleAction({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        ...touchSize,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 6,
        gap: 6,
        borderRadius: 8,
        backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
      })}
    >
      {children}
    </Pressable>
  );
}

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
  const [retrying, setRetrying] = useState(false);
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
  const incomingIds = useMemo(
    () => new Set(requests?.incoming.map(({ user }) => user.id)),
    [requests?.incoming],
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

  function openInbox() {
    searchRef.current?.blur();
    setInboxOpen(true);
  }

  function openChat(conversationId: Id<'directConversations'>) {
    searchRef.current?.blur();
    router.push(`/messages/${encodeURIComponent(String(conversationId))}` as never);
  }

  function openProfile(profile: Pick<Profile, 'username'>) {
    if (!profile.username) return;
    searchRef.current?.blur();
    router.push(`/@${encodeURIComponent(profile.username.replace(/^@+/, ''))}` as never);
  }

  async function openConversation(personId: Id<'users'>) {
    await runAction(async () => {
      const conversationId = await startConversation({ userId: personId });
      openChat(conversationId);
    });
  }

  async function retryConnection() {
    setRetrying(true);
    try {
      await retryNow();
    } finally {
      setRetrying(false);
    }
  }

  const divider = { borderBottomWidth: 1, borderColor: tokens.borderSubtle };
  const actionText = { color: tokens.primary, fontSize: 13, fontWeight: '600' } as const;

  function personRow(profile: Profile, detail?: string) {
    const isFriend = friendIds.has(String(profile.id));
    const hasIncoming = incomingIds.has(profile.id);
    const hasOutgoing = outgoingIds.has(String(profile.id));
    const action = isFriend ? 'Message' : hasIncoming ? 'Respond' : hasOutgoing ? 'Pending' : 'Add';

    return (
      <View
        key={String(profile.id)}
        style={[divider, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}
      >
        {profile.username ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={[`Open ${profile.displayName}'s profile`, detail]
              .filter(Boolean)
              .join(', ')}
            onPress={() => openProfile(profile)}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
            })}
          >
            <SocialPersonRow compact profile={profile} detail={detail} />
          </Pressable>
        ) : (
          <View style={{ flex: 1, minWidth: 0 }}>
            <SocialPersonRow compact profile={profile} detail={detail} />
          </View>
        )}
        <PeopleAction
          label={
            action === 'Add'
              ? `Add ${profile.displayName} as a friend`
              : `${action}: ${profile.displayName}`
          }
          onPress={() => {
            if (isFriend) void openConversation(profile.id);
            else if (hasIncoming || hasOutgoing) openInbox();
            else void runAction(() => sendRequest({ recipientId: profile.id }));
          }}
        >
          {isFriend ? (
            <MessageCircle size={18} color={tokens.primary} />
          ) : (
            <>
              {action === 'Add' ? <UserPlus size={15} color={tokens.primary} /> : null}
              <Text style={actionText}>{action}</Text>
            </>
          )}
        </PeopleAction>
      </View>
    );
  }

  function conversationRow(conversation: Conversation) {
    const name = conversation.displayName ?? 'Finapp user';
    const unread = conversation.unreadCount;
    const unreadLabel = unread
      ? `${unread}${conversation.unreadCapped || unread >= 99 ? '+' : ''} new`
      : '';
    const time = timeAgo(conversation.lastMessage?.createdAt ?? conversation.updatedAt);
    const preview = conversation.lastMessage
      ? `${conversation.lastMessage.mine ? 'You: ' : ''}${conversation.lastMessage.text ?? ''}`
      : 'Start the conversation';

    return (
      <View
        key={String(conversation.id)}
        style={[divider, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[`Open chat with ${name}`, preview, unreadLabel, time]
            .filter(Boolean)
            .join(', ')}
          onPress={() => openChat(conversation.id)}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: 56,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingVertical: 6,
            backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
          })}
        >
          <Avatar
            size={36}
            initials={name.trim().slice(0, 2).toLocaleUpperCase() || 'F'}
            avatarId={conversation.avatarId}
            imageUrl={conversation.avatarUrl ?? undefined}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '600' }}>
              {name}
            </Text>
            <Text numberOfLines={1} style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
              {preview}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text
              style={{ color: tokens.foregroundMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}
            >
              {time}
            </Text>
            {unreadLabel ? <Text style={actionText}>{unreadLabel}</Text> : null}
          </View>
        </Pressable>
        {conversation.username ? (
          <PeopleAction label={`Open ${name}'s profile`} onPress={() => openProfile(conversation)}>
            <Text style={actionText}>Profile</Text>
          </PeopleAction>
        ) : null}
      </View>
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
    isEmpty: (rows) => !rows.some((profile) => String(profile.id) !== userId),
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
  const pageContent = {
    ...pageWidth,
    paddingTop: insets.top + 4,
    paddingLeft: Math.max(12, insets.left),
    paddingRight: Math.max(12, insets.right),
    paddingBottom: insets.bottom + 24,
    gap: 12,
  };
  const title = {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontSize: 26,
    lineHeight: 32,
    color: tokens.foreground,
  } as const;

  if (!userId)
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={pageContent}
      >
        <Text accessibilityRole="header" style={title}>
          Friends
        </Text>
        <PeopleNote>Sign in to find friends, share expenses, and send messages.</PeopleNote>
        <Button
          style={{ alignSelf: 'flex-start' }}
          onPress={() => router.push('/(auth)/sign-in' as never)}
        >
          Sign in
        </Button>
      </ScrollView>
    );

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={pageContent}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
          }}
        >
          <Text accessibilityRole="header" style={[title, { flex: 1 }]}>
            Friends
          </Text>
          <PeopleAction
            label={
              pendingCount
                ? `Requests and invitations, ${pendingCount} pending`
                : 'Requests and invitations'
            }
            onPress={openInbox}
          >
            <Text style={actionText}>Inbox{pendingCount ? ` (${pendingCount})` : ''}</Text>
          </PeopleAction>
          <PeopleAction
            label="Notifications"
            onPress={() => router.push('/notifications' as never)}
          >
            <Bell size={18} color={tokens.primary} />
          </PeopleAction>
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            borderRadius: 10,
            paddingLeft: 10,
            paddingRight: search ? 0 : 10,
            backgroundColor: tokens.input,
          }}
        >
          <Search size={18} color={tokens.foregroundMuted} />
          <TextInput
            ref={searchRef}
            value={search}
            onChangeText={setSearch}
            placeholder="Search by username"
            placeholderTextColor={tokens.foregroundMuted}
            selectionColor={tokens.primary}
            editable={isConnected}
            accessibilityLabel="Search people by username"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={{ flex: 1, minHeight: 48, color: tokens.foreground, fontSize: 15 }}
          />
          {search ? (
            <PeopleAction label="Clear search" onPress={() => setSearch('')}>
              <Text style={actionText}>Clear</Text>
            </PeopleAction>
          ) : null}
        </View>

        <View
          accessibilityRole="tablist"
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}
        >
          {filters.map((item) => {
            const active = filter === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setFilter(item.id)}
                style={({ pressed }) => ({
                  flexGrow: 1,
                  ...touchSize,
                  paddingHorizontal: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderBottomWidth: 2,
                  borderColor: active ? tokens.primary : tokens.borderSubtle,
                  backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
                })}
              >
                <Text
                  style={{
                    color: active ? tokens.primary : tokens.foregroundMuted,
                    fontSize: 13,
                    fontWeight: active ? '700' : '600',
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {!isConnected ? (
          <View
            style={[
              divider,
              { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
            ]}
          >
            <View style={{ flexGrow: 1, flexBasis: 180 }}>
              <PeopleNote>You’re offline. Reconnect to find people and send messages.</PeopleNote>
            </View>
            <Button
              variant="outline"
              disabled={retrying}
              accessibilityState={{ disabled: retrying, busy: retrying }}
              onPress={() => void retryConnection()}
            >
              {retrying ? 'Checking…' : 'Retry'}
            </Button>
          </View>
        ) : (
          <>
            {search.trim().length >= 2 ? (
              <PeopleSection
                title="Search results"
                count={results ? searchResults.length : undefined}
              >
                {searchState === 'loading' ? (
                  <PeopleNote>Searching people…</PeopleNote>
                ) : searchState === 'ready' ? (
                  searchResults.map((profile) => personRow(profile))
                ) : (
                  <PeopleNote>No matching people. Try another username.</PeopleNote>
                )}
              </PeopleSection>
            ) : null}

            {visibleFriends ? (
              <PeopleSection
                title="Friends"
                count={friends ? filteredFriends.length : undefined}
                action={
                  filter === 'all' && filteredFriends.length > FRIENDS_PREVIEW ? (
                    <PeopleAction
                      label="View all matching friends"
                      onPress={() => setFilter('friends')}
                    >
                      <Text style={actionText}>View all</Text>
                    </PeopleAction>
                  ) : undefined
                }
              >
                {friendsState === 'loading' ? (
                  <PeopleNote>Loading friends…</PeopleNote>
                ) : friendsState === 'ready' && filteredFriends.length ? (
                  filteredFriends
                    .slice(0, filter === 'all' ? FRIENDS_PREVIEW : undefined)
                    .map((profile) => personRow(profile))
                ) : friendsState === 'ready' ? (
                  <PeopleNote>No friends match that search.</PeopleNote>
                ) : (
                  <>
                    <PeopleNote>Send a request to add someone as a friend.</PeopleNote>
                    <View style={{ alignSelf: 'flex-start' }}>
                      <PeopleAction label="Find a friend" onPress={focusSearch}>
                        <Text style={actionText}>Find a friend</Text>
                      </PeopleAction>
                    </View>
                  </>
                )}
              </PeopleSection>
            ) : null}

            {visibleConversations ? (
              <PeopleSection
                title="Messages"
                count={conversations?.length}
                action={
                  filter === 'all' && (conversations?.length ?? 0) > 4 ? (
                    <PeopleAction label="View all messages" onPress={() => setFilter('messages')}>
                      <Text style={actionText}>View all</Text>
                    </PeopleAction>
                  ) : undefined
                }
              >
                {conversationsState === 'loading' ? (
                  <PeopleNote>Loading conversations…</PeopleNote>
                ) : conversationsState === 'ready' ? (
                  (conversations ?? [])
                    .slice(0, filter === 'all' ? 4 : undefined)
                    .map(conversationRow)
                ) : (
                  <PeopleNote>No conversations yet. Message a friend to start one.</PeopleNote>
                )}
              </PeopleSection>
            ) : null}

            {visibleRequests ? (
              <PeopleSection
                title="Friend requests"
                action={
                  <PeopleAction label="Manage requests and invitations" onPress={openInbox}>
                    <Text style={actionText}>Manage</Text>
                  </PeopleAction>
                }
              >
                {requestsState === 'loading' ? (
                  <PeopleNote>Loading requests…</PeopleNote>
                ) : requestsState === 'ready' && requests ? (
                  <>
                    {requests.incoming.map((row) =>
                      personRow(row.user, `Received ${timeAgo(row.createdAt)}`),
                    )}
                    {requests.outgoing.map((row) =>
                      personRow(row.user, `Sent ${timeAgo(row.createdAt)}`),
                    )}
                  </>
                ) : (
                  <PeopleNote>No incoming or sent requests.</PeopleNote>
                )}
              </PeopleSection>
            ) : null}

            {visibleFriends ? (
              <PeopleSection title="Suggestions" count={suggestions?.length}>
                {suggestionsState === 'loading' ? (
                  <PeopleNote>Finding people from your mutual connections…</PeopleNote>
                ) : suggestionsState === 'ready' ? (
                  <>
                    <View
                      accessibilityRole="radiogroup"
                      accessibilityLabel="Sort suggestions"
                      style={[
                        divider,
                        { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
                      ]}
                    >
                      <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>Sort:</Text>
                      {(
                        [
                          ['mutuals', 'Mutual friends'],
                          ['name', 'Name'],
                        ] as const
                      ).map(([value, label]) => (
                        <Pressable
                          key={value}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: suggestionSort === value }}
                          onPress={() => setSuggestionSort(value)}
                          style={({ pressed }) => ({
                            ...touchSize,
                            justifyContent: 'center',
                            paddingHorizontal: 8,
                            backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
                          })}
                        >
                          <Text
                            style={{
                              color:
                                suggestionSort === value ? tokens.primary : tokens.foregroundMuted,
                              fontWeight: suggestionSort === value ? '700' : '500',
                              fontSize: 13,
                            }}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    {sortedSuggestions.map((profile) =>
                      personRow(
                        profile,
                        `${profile.mutualFriendCount} mutual ${profile.mutualFriendCount === 1 ? 'friend' : 'friends'}`,
                      ),
                    )}
                  </>
                ) : (
                  <PeopleNote>
                    No suggestions yet. We’ll suggest people with mutual friends.
                  </PeopleNote>
                )}
              </PeopleSection>
            ) : null}
          </>
        )}

        <PeopleSection title="Network overview">
          <View style={[divider, { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }]}>
            {(
              [
                ['Friends', isConnected && friends ? friends.length : '—'],
                ['Pending', isConnected && requests ? pendingCount : '—'],
                ['People', isConnected && friends && requests ? peopleCount : '—'],
              ] as const
            ).map(([label, value]) => (
              <View key={label} style={{ flexGrow: 1, minWidth: 68, paddingVertical: 8 }}>
                <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>{label}</Text>
                <Text style={{ fontSize: 19, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                  {value}
                </Text>
              </View>
            ))}
          </View>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/groups/new' as never)}
            style={({ pressed }) => ({
              ...touchSize,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
            })}
          >
            <Text style={actionText}>Create a group</Text>
            <ArrowRight size={16} color={tokens.primary} />
          </Pressable>
        </PeopleSection>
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
