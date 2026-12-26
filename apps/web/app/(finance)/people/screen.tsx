'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ArrowRight, Bell, MessageCircle, Search, UsersRound, UserPlus } from 'lucide-react';
import { Avatar, Button, Dialog, SearchField } from '@finapp/ui/web';
import {
  FinanceEmptyState,
  OfflineStateNotice,
  resolveOnlineQueryState,
  type SocialProfileSummary,
} from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import styles from '../../../../../packages/ui/src/finance/web/PeopleHub.module.css';

type Profile = SocialProfileSummary & { id: Id<'users'> };
type SuggestedProfile = Profile & { mutualFriendCount: number };
type RequestRow = { requestId: Id<'friendRequests'>; createdAt: number; user: Profile };
type Requests = { incoming: RequestRow[]; outgoing: RequestRow[] };
type Conversation = Profile & {
  userId: Id<'users'>;
  id: Id<'directConversations'>;
  updatedAt: number;
  unreadCount?: number;
  unreadCapped?: boolean;
  lastMessage: null | {
    kind: 'text' | 'image';
    text: string;
    createdAt: number;
    mine: boolean;
    seen: boolean;
  };
};
type PeopleFilter = 'all' | 'friends' | 'requests' | 'messages';
const filters: { id: PeopleFilter; label: string }[] = [
  { id: 'all', label: 'All people' },
  { id: 'friends', label: 'Friends' },
  { id: 'requests', label: 'Requests' },
  { id: 'messages', label: 'Messages' },
];

const profileHref = (profile: SocialProfileSummary) =>
  profile.username ? `/@${encodeURIComponent(profile.username.replace(/^@+/, ''))}` : '/people';
const timeAgo = (timestamp: number) => {
  const elapsed = Math.max(0, Date.now() - timestamp);
  if (elapsed < 60_000) return 'Just now';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return `${Math.floor(elapsed / 86_400_000)}d ago`;
};

function focusPeopleSearch() {
  document.getElementById('people-search')?.focus();
}

function DirectorySection({
  title,
  count,
  action,
  children,
  heading: Heading = 'h2',
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
  heading?: 'h2' | 'h3';
}) {
  const id = React.useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <header className={styles.sectionHead}>
        <Heading id={id}>{title}</Heading>
        {count !== undefined ? <span className={styles.sectionCount}>{count}</span> : null}
        {action}
      </header>
      {children}
    </section>
  );
}

function PersonRow({
  profile,
  detail,
  action,
  stacked,
}: {
  profile: SocialProfileSummary;
  detail?: string;
  action: React.ReactNode;
  stacked?: boolean;
}) {
  return (
    <li className={stacked ? styles.stackedRow : styles.directoryRow}>
      <Link className={`${styles.directoryIdentity} ${styles.rowMain}`} href={profileHref(profile)}>
        <span className={styles.avatarWrap} aria-hidden="true">
          <Avatar
            label={profile.displayName}
            initials={profile.displayName.trim().slice(0, 2).toLocaleUpperCase() || 'F'}
            size={36}
            avatarId={profile.avatarId}
            imageUrl={profile.avatarUrl ?? undefined}
          />
        </span>
        <span className={styles.identityCopy}>
          <strong>{profile.displayName}</strong>
          {profile.username ? <small>@{profile.username.replace(/^@+/, '')}</small> : null}
          {detail ? <small className={styles.rowDetail}>{detail}</small> : null}
        </span>
      </Link>
      {action}
    </li>
  );
}

export default function PeoplePage() {
  const router = useRouter();
  const { userId, isConnected, retryNow } = useBrowserSync();
  const [requestsOpen, setRequestsOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState<PeopleFilter>('all');
  const [suggestionSort, setSuggestionSort] = React.useState<'mutuals' | 'name'>('mutuals');
  const [actionError, setActionError] = React.useState('');
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const friends = useQuery(api.social.queries.friends, userId && isConnected ? {} : 'skip') as
    Profile[] | undefined;
  const requests = useQuery(api.social.queries.requests, userId && isConnected ? {} : 'skip') as
    Requests | undefined;
  const invitations = useQuery(
    api.groups.queries.incomingInvitations,
    userId && isConnected ? {} : 'skip',
  );
  const suggestions = useQuery(
    api.social.queries.suggestions,
    userId && isConnected ? {} : 'skip',
  ) as SuggestedProfile[] | undefined;
  const conversations = useQuery(
    api.directMessages.queries.listConversations,
    userId && isConnected ? {} : 'skip',
  ) as Conversation[] | undefined;
  const results = useQuery(
    api.users.queries.search,
    userId && isConnected && query.trim().length >= 2 ? { query: query.trim() } : 'skip',
  ) as Profile[] | undefined;
  const sendRequest = useMutation(api.social.mutations.sendRequest);
  const respondToRequest = useMutation(api.social.mutations.respondToRequest);
  const cancelRequest = useMutation(api.social.mutations.cancelRequest);
  const respondToInvitation = useMutation(api.groups.mutations.respondToInvitation);
  const startConversation = useMutation(api.directMessages.mutations.startConversation);
  const friendIds = new Set((friends ?? []).map((person) => person.id));
  const pendingCount = (requests?.incoming.length ?? 0) + (invitations?.length ?? 0);
  const peopleCount = new Set([
    ...(friends ?? []).map((person) => String(person.id)),
    ...(requests?.incoming ?? []).map((row) => String(row.user.id)),
    ...(requests?.outgoing ?? []).map((row) => String(row.user.id)),
  ]).size;
  const sortedSuggestions = [...(suggestions ?? [])].sort((left, right) =>
    suggestionSort === 'mutuals'
      ? right.mutualFriendCount - left.mutualFriendCount ||
        left.displayName.localeCompare(right.displayName)
      : left.displayName.localeCompare(right.displayName),
  );
  const trimmedQuery = query.trim();
  const friendNeedle = trimmedQuery.toLowerCase();
  const filteredFriends = (friends ?? []).filter((profile) =>
    `${profile.displayName} ${profile.username ?? ''}`.toLowerCase().includes(friendNeedle),
  );
  const searchResults = (results ?? []).filter((person) => person.id !== userId);
  const searchState = resolveOnlineQueryState({
    isConnected,
    data: results,
    isEmpty: (rows) => !rows.some((person) => person.id !== userId),
  });
  const friendsState = resolveOnlineQueryState({ isConnected, data: friends });
  const suggestionsState = resolveOnlineQueryState({ isConnected, data: suggestions });
  const conversationsState = resolveOnlineQueryState({ isConnected, data: conversations });
  const requestsState = resolveOnlineQueryState({
    isConnected,
    data: requests,
    isEmpty: (value) => value.incoming.length === 0 && value.outgoing.length === 0,
  });
  const invitationsState = resolveOnlineQueryState({ isConnected, data: invitations });

  async function respondToGroupInvitation(inviteId: string, response: 'accept' | 'decline') {
    if (!isConnected) {
      setActionError('You are offline. Reconnect to respond to this invitation.');
      return;
    }
    await perform(inviteId, () =>
      respondToInvitation({ inviteId: inviteId as Id<'groupInvites'>, response }),
    );
  }
  async function perform(id: string, action: () => Promise<unknown>) {
    setBusyId(id);
    setActionError('');
    try {
      await action();
    } catch (cause) {
      setActionError(describeSyncError(cause, 'That action could not be completed. Try again.'));
    } finally {
      setBusyId(null);
    }
  }

  function relationshipAction(
    profile: Profile,
    request?: RequestRow,
    outgoing?: RequestRow,
    inRequestsDialog = false,
  ) {
    if (friendIds.has(profile.id))
      return (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busyId === profile.id}
          onPress={() => void openConversation(profile.id)}
        >
          <MessageCircle size={15} aria-hidden="true" /> Message
        </Button>
      );
    if (request && !inRequestsDialog)
      return (
        <Button type="button" variant="outline" size="sm" onPress={() => setRequestsOpen(true)}>
          Respond
        </Button>
      );
    if (outgoing && !inRequestsDialog)
      return (
        <Button type="button" variant="outline" size="sm" onPress={() => setRequestsOpen(true)}>
          Pending
        </Button>
      );
    if (request)
      return (
        <div className={styles.rowActions}>
          <Button
            type="button"
            size="sm"
            disabled={busyId === request.requestId}
            onPress={() =>
              void perform(String(request.requestId), () =>
                respondToRequest({ requestId: request.requestId, response: 'accept' }),
              )
            }
          >
            Accept
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyId === request.requestId}
            onPress={() =>
              void perform(String(request.requestId), () =>
                respondToRequest({ requestId: request.requestId, response: 'decline' }),
              )
            }
          >
            Decline
          </Button>
        </div>
      );
    if (outgoing)
      return (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busyId === outgoing.requestId}
          onPress={() =>
            void perform(String(outgoing.requestId), () =>
              cancelRequest({ requestId: outgoing.requestId }),
            )
          }
        >
          Cancel request
        </Button>
      );
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busyId === profile.id}
        onPress={() =>
          void perform(String(profile.id), () => sendRequest({ recipientId: profile.id }))
        }
      >
        <UserPlus size={15} aria-hidden="true" /> Add friend
      </Button>
    );
  }

  async function openConversation(id: Id<'users'>) {
    await perform(String(id), async () => {
      const conversationId = await startConversation({ userId: id });
      router.push(`/messages/${encodeURIComponent(String(conversationId))}`);
    });
  }

  function requestFor(profile: Profile) {
    const incoming = requests?.incoming.find((row) => row.user.id === profile.id);
    const outgoing = requests?.outgoing.find((row) => row.user.id === profile.id);
    return { incoming, outgoing };
  }

  function renderRequestsSections(heading: 'h2' | 'h3' = 'h2') {
    const RequestHeading = heading === 'h2' ? 'h3' : 'h4';
    return (
      <>
        <DirectorySection
          title="Friend requests"
          heading={heading}
          count={
            isConnected && requests
              ? requests.incoming.length + requests.outgoing.length
              : undefined
          }
        >
          {requestsState === 'offline' ? (
            <OfflineStateNotice
              description="Connect to the internet to view friend requests."
              onRetry={retryNow}
              compact
            />
          ) : requestsState === 'loading' ? (
            <p role="status" className={styles.empty}>
              Loading requests...
            </p>
          ) : requestsState === 'ready' && requests ? (
            <div className={styles.requestGroups}>
              <div>
                <RequestHeading className={styles.requestHeading}>
                  Incoming <span>{requests.incoming.length}</span>
                </RequestHeading>
                {requests.incoming.length ? (
                  <ul className={styles.ledger}>
                    {requests.incoming.map((row) => (
                      <PersonRow
                        key={row.requestId}
                        profile={row.user}
                        detail={`Requested ${timeAgo(row.createdAt)}`}
                        action={relationshipAction(row.user, row, undefined, true)}
                        stacked
                      />
                    ))}
                  </ul>
                ) : (
                  <p className={styles.empty}>No incoming requests.</p>
                )}
              </div>
              <div>
                <RequestHeading className={styles.requestHeading}>
                  Sent <span>{requests.outgoing.length}</span>
                </RequestHeading>
                {requests.outgoing.length ? (
                  <ul className={styles.ledger}>
                    {requests.outgoing.map((row) => (
                      <PersonRow
                        key={row.requestId}
                        profile={row.user}
                        detail={`Sent ${timeAgo(row.createdAt)}`}
                        action={relationshipAction(row.user, undefined, row, true)}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className={styles.empty}>No sent requests.</p>
                )}
              </div>
            </div>
          ) : (
            <p className={styles.empty}>No incoming or sent friend requests.</p>
          )}
        </DirectorySection>
        <DirectorySection
          title="Group invitations"
          heading={heading}
          count={isConnected && invitations ? invitations.length : undefined}
        >
          {invitationsState === 'offline' ? (
            <OfflineStateNotice
              description="Connect to the internet to view group invitations."
              onRetry={retryNow}
              compact
            />
          ) : invitationsState === 'loading' ? (
            <p role="status" className={styles.empty}>
              Loading invitations…
            </p>
          ) : invitationsState === 'ready' && invitations ? (
            <ul className={styles.ledger}>
              {invitations.map((invite) => (
                <li className={styles.stackedRow} key={invite.id}>
                  <div className={styles.directoryIdentity}>
                    <span className={styles.entityIcon} aria-hidden="true">
                      <UsersRound size={18} />
                    </span>
                    <span className={styles.identityCopy}>
                      <strong>{invite.groupName}</strong>
                      <small>
                        {invite.currency} · Invited by {invite.inviter.displayName}
                        {invite.inviter.username
                          ? ` (@${invite.inviter.username.replace(/^@+/, '')})`
                          : ''}
                      </small>
                    </span>
                  </div>
                  <div className={styles.rowActions}>
                    <Button
                      size="sm"
                      disabled={busyId === invite.id || !isConnected}
                      onPress={() => void respondToGroupInvitation(invite.id, 'accept')}
                    >
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === invite.id || !isConnected}
                      onPress={() => void respondToGroupInvitation(invite.id, 'decline')}
                    >
                      Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>No group invitations yet.</p>
          )}
        </DirectorySection>
      </>
    );
  }

  const showFriends = filter === 'all' || filter === 'friends';
  const showMessages = filter === 'all' || filter === 'messages';

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <p className={styles.eyebrow}>Your network</p>
          <h1>People</h1>
          {userId ? <p>Find friends and keep up with your conversations.</p> : null}
        </div>
        {userId ? (
          <div className={styles.headerActions}>
            <Button type="button" variant="outline" onPress={() => setRequestsOpen(true)}>
              Requests
              {pendingCount > 0 ? <span className={styles.badge}>{pendingCount}</span> : null}
            </Button>
            <Link className={styles.iconButton} href="/notifications" aria-label="Notifications">
              <Bell size={18} aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </header>

      {!userId ? (
        <FinanceEmptyState
          kind="people"
          title="Your circle starts here."
          description="Sign in to find friends, share expenses, and keep conversations together."
          action={
            <Link className="finance-primary-link" href="/sign-in">
              Sign in
            </Link>
          }
        />
      ) : (
        <>
          <div className={styles.toolbar}>
            <SearchField
              id="people-search"
              className={styles.search}
              value={query}
              onChangeText={setQuery}
              autoComplete="off"
              placeholder="Search by username"
              accessibilityLabel="Search people by username"
              disabled={!isConnected}
            />
            <div className={styles.filters} role="group" aria-label="Filter people">
              {filters.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {!isConnected ? (
            <p className="finance-form-note" role="status">
              You’re offline. Reconnect to find people and send messages.
            </p>
          ) : null}
          {actionError && !requestsOpen ? (
            <p className="finance-form-error" role="alert">
              {actionError}
            </p>
          ) : null}

          <div className={styles.directoryLayout}>
            <div className={styles.sections}>
              {trimmedQuery.length >= 2 ? (
                <DirectorySection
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
                    <p role="status" className={styles.empty}>
                      Searching people…
                    </p>
                  ) : searchState === 'ready' ? (
                    <ul className={styles.ledger}>
                      {searchResults.map((profile) => {
                        const { incoming, outgoing } = requestFor(profile);
                        return (
                          <PersonRow
                            key={profile.id}
                            profile={profile}
                            detail={
                              incoming
                                ? 'Wants to connect'
                                : outgoing
                                  ? 'Request pending'
                                  : undefined
                            }
                            action={relationshipAction(profile, incoming, outgoing)}
                          />
                        );
                      })}
                    </ul>
                  ) : (
                    <p className={styles.empty}>
                      No matching people. Try another username; only public profile details are
                      shown.
                    </p>
                  )}
                </DirectorySection>
              ) : null}

              {showFriends ? (
                <>
                  <DirectorySection
                    title="Friends"
                    count={isConnected && friends ? filteredFriends.length : undefined}
                    action={
                      friendsState === 'ready' && filteredFriends.length > 6 ? (
                        <button
                          type="button"
                          className={styles.sectionAction}
                          onClick={() => setFilter(filter === 'all' ? 'friends' : 'all')}
                        >
                          {filter === 'all' ? 'View all friends' : 'Show fewer friends'}
                        </button>
                      ) : undefined
                    }
                  >
                    {friendsState === 'offline' ? (
                      <OfflineStateNotice
                        description="Connect to the internet to load your friends list."
                        onRetry={retryNow}
                        compact
                      />
                    ) : friendsState === 'loading' ? (
                      <p role="status" className={styles.empty}>
                        Loading friends…
                      </p>
                    ) : filteredFriends.length ? (
                      <ul className={styles.ledger} id="friends">
                        {filteredFriends
                          .slice(0, filter === 'all' ? 6 : undefined)
                          .map((profile) => (
                            <PersonRow
                              key={profile.id}
                              profile={profile}
                              action={relationshipAction(profile)}
                            />
                          ))}
                      </ul>
                    ) : friendsState === 'ready' ? (
                      <p className={styles.empty}>
                        No friends match that search. Clear the search to see your full network.
                      </p>
                    ) : (
                      <div className={styles.empty}>
                        <p>Find someone you know and send a friend request.</p>
                        <Button type="button" variant="outline" onPress={focusPeopleSearch}>
                          <Search size={15} aria-hidden="true" /> Find a friend
                        </Button>
                      </div>
                    )}
                  </DirectorySection>

                  <DirectorySection
                    title="People you may know"
                    count={isConnected && suggestions ? suggestions.length : undefined}
                    action={
                      suggestionsState === 'ready' ? (
                        <select
                          className={styles.sort}
                          aria-label="Sort people you may know"
                          value={suggestionSort}
                          onChange={(event) =>
                            setSuggestionSort(event.target.value === 'name' ? 'name' : 'mutuals')
                          }
                        >
                          <option value="mutuals">Sort: Mutual friends</option>
                          <option value="name">Sort: Name</option>
                        </select>
                      ) : undefined
                    }
                  >
                    {suggestionsState === 'offline' ? (
                      <OfflineStateNotice
                        description="Connect to the internet to see people you may know."
                        onRetry={retryNow}
                        compact
                      />
                    ) : suggestionsState === 'loading' ? (
                      <p role="status" className={styles.empty}>
                        Finding people from your mutual connections…
                      </p>
                    ) : suggestionsState === 'ready' ? (
                      <ul className={styles.ledger}>
                        {sortedSuggestions.map((profile) => {
                          const { incoming, outgoing } = requestFor(profile);
                          return (
                            <PersonRow
                              key={profile.id}
                              profile={profile}
                              detail={`${profile.mutualFriendCount} mutual ${profile.mutualFriendCount === 1 ? 'friend' : 'friends'}`}
                              action={relationshipAction(profile, incoming, outgoing)}
                            />
                          );
                        })}
                      </ul>
                    ) : (
                      <p className={styles.empty}>
                        No suggestions yet. As you add friends, we’ll suggest verified people from
                        your network.
                      </p>
                    )}
                  </DirectorySection>
                </>
              ) : null}

              {filter === 'requests' ? renderRequestsSections() : null}

              {showMessages ? (
                <DirectorySection
                  title="Recent conversations"
                  count={isConnected && conversations ? conversations.length : undefined}
                  action={
                    conversationsState === 'ready' && conversations && conversations.length > 4 ? (
                      <button
                        type="button"
                        className={styles.sectionAction}
                        onClick={() => setFilter(filter === 'all' ? 'messages' : 'all')}
                      >
                        {filter === 'all' ? 'View all messages' : 'Show fewer messages'}
                      </button>
                    ) : undefined
                  }
                >
                  {conversationsState === 'offline' ? (
                    <OfflineStateNotice
                      description="Connect to the internet to load recent conversations."
                      onRetry={retryNow}
                      compact
                    />
                  ) : conversationsState === 'loading' ? (
                    <p role="status" className={styles.empty}>
                      Loading conversations…
                    </p>
                  ) : conversationsState === 'ready' && conversations ? (
                    <ul className={styles.ledger} id="recent-conversations">
                      {conversations
                        .slice(0, filter === 'all' ? 4 : undefined)
                        .map((conversation) => {
                          const name = conversation.displayName ?? 'Finapp user';
                          const lastMessage = conversation.lastMessage;
                          const updatedAt = lastMessage?.createdAt ?? conversation.updatedAt;
                          const unread = conversation.unreadCount
                            ? `${conversation.unreadCount}${conversation.unreadCapped || conversation.unreadCount >= 99 ? '+' : ''} new`
                            : '';
                          return (
                            <PersonRow
                              key={conversation.id}
                              profile={{
                                id: conversation.userId,
                                username: conversation.username,
                                displayName: name,
                                avatarId: conversation.avatarId,
                                avatarUrl: conversation.avatarUrl,
                              }}
                              detail={
                                lastMessage
                                  ? `${lastMessage.mine ? 'You: ' : ''}${lastMessage.text || (lastMessage.kind === 'image' ? 'Photo' : '')}`
                                  : 'Start the conversation'
                              }
                              action={
                                <Link
                                  className={styles.messageAction}
                                  aria-label={`Open conversation with ${name}${unread ? `, ${unread} messages` : ''}`}
                                  href={`/messages/${encodeURIComponent(String(conversation.id))}`}
                                >
                                  <span>
                                    {unread ? (
                                      <span className={styles.badge}>{unread}</span>
                                    ) : (
                                      'Open'
                                    )}
                                    <small>{timeAgo(updatedAt)}</small>
                                  </span>
                                  <ArrowRight size={15} aria-hidden="true" />
                                </Link>
                              }
                            />
                          );
                        })}
                    </ul>
                  ) : (
                    <p className={styles.empty}>
                      No conversations yet. Open a friend’s profile to start a private conversation.
                    </p>
                  )}
                </DirectorySection>
              ) : null}
            </div>

            <aside className={styles.sections} aria-label="Network overview">
              <DirectorySection title="Network overview">
                <dl className={styles.overview}>
                  <div>
                    <dt>Friends</dt>
                    <dd>{isConnected && friends ? friends.length : '—'}</dd>
                  </div>
                  <div>
                    <dt>Pending</dt>
                    <dd>{isConnected && requests ? pendingCount : '—'}</dd>
                  </div>
                  <div>
                    <dt>People</dt>
                    <dd>{isConnected && friends && requests ? peopleCount : '—'}</dd>
                  </div>
                </dl>
              </DirectorySection>
              <DirectorySection title="Split expenses together">
                <p className={styles.empty}>
                  Create a group to split bills with friends or family.
                </p>
                <Link className={styles.sectionAction} href="/groups/new">
                  Create a group <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </DirectorySection>
            </aside>
          </div>

          <Dialog
            visible={requestsOpen}
            onClose={() => setRequestsOpen(false)}
            title="Requests"
            className={styles.dialog}
          >
            {!isConnected ? (
              <p className="finance-form-note" role="status">
                You’re offline. Reconnect to manage requests and invitations.
              </p>
            ) : null}
            {actionError ? (
              <p className="finance-form-error" role="alert">
                {actionError}
              </p>
            ) : null}
            {requestsOpen ? renderRequestsSections('h3') : null}
          </Dialog>
        </>
      )}
    </div>
  );
}
