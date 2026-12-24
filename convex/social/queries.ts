import { v } from 'convex/values';
import { query, type QueryCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { getAnalyticsDayRange } from '../analytics/domain';
import { getOptionalUser } from '../shared/auth';
import { legacyReadAt, loadUserReadPointers, readPointerKey, type ChatScope } from '../shared/chat';
import { avatarUrlForUser } from '../avatars/helpers';
import { privacyFor } from '../security';

const safeProfile = (user: Doc<'users'>) => ({
  id: user._id,
  ...(user.username === undefined ? {} : { username: user.username }),
  displayName: user.displayName ?? user.name ?? 'Finapp user',
  ...(user.avatarId === undefined ? {} : { avatarId: user.avatarId }),
});

export const friends = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getOptionalUser(ctx);
    if (!actor || actor.deletedAt !== undefined) return [];
    const [asLow, asHigh] = await Promise.all([
      ctx.db
        .query('friendships')
        .withIndex('by_low', (q) => q.eq('userLowId', actor._id))
        .collect(),
      ctx.db
        .query('friendships')
        .withIndex('by_high', (q) => q.eq('userHighId', actor._id))
        .collect(),
    ]);
    const ids = [...asLow.map((row) => row.userHighId), ...asHigh.map((row) => row.userLowId)];
    const users = await Promise.all(ids.map((id) => ctx.db.get(id)));
    const profiles = await Promise.all(
      users.map(async (user) =>
        user && user.deletedAt === undefined
          ? { ...safeProfile(user), avatarUrl: await avatarUrlForUser(ctx, user) }
          : null,
      ),
    );
    return profiles.filter((profile): profile is NonNullable<typeof profile> => profile !== null);
  },
});

export const requests = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getOptionalUser(ctx);
    if (!actor || actor.deletedAt !== undefined) return { incoming: [], outgoing: [] };
    const [incoming, outgoing] = await Promise.all([
      ctx.db
        .query('friendRequests')
        .withIndex('by_recipient_status', (q) =>
          q.eq('recipientId', actor._id).eq('status', 'pending'),
        )
        .collect(),
      ctx.db
        .query('friendRequests')
        .withIndex('by_requester_status', (q) =>
          q.eq('requesterId', actor._id).eq('status', 'pending'),
        )
        .collect(),
    ]);
    const userIds = [
      ...incoming.map((item) => item.requesterId),
      ...outgoing.map((item) => item.recipientId),
    ];
    const users = await Promise.all(userIds.map((id) => ctx.db.get(id)));
    const userById = new Map(userIds.map((id, index) => [id, users[index] ?? null]));
    const toProfile = async (id: Id<'users'>) => {
      const user = userById.get(id);
      return user && user.deletedAt === undefined
        ? { ...safeProfile(user), avatarUrl: await avatarUrlForUser(ctx, user) }
        : null;
    };
    const incomingProfiles = await Promise.all(
      incoming.map(async (request) => ({
        request,
        user: await toProfile(request.requesterId),
      })),
    );
    const outgoingProfiles = await Promise.all(
      outgoing.map(async (request) => ({
        request,
        user: await toProfile(request.recipientId),
      })),
    );
    return {
      incoming: incomingProfiles.flatMap(({ request, user }) =>
        user ? [{ requestId: request._id, createdAt: request.createdAt, user }] : [],
      ),
      outgoing: outgoingProfiles.flatMap(({ request, user }) =>
        user ? [{ requestId: request._id, createdAt: request.createdAt, user }] : [],
      ),
    };
  },
});

export const suggestions = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getOptionalUser(ctx);
    if (!actor || actor.deletedAt !== undefined) return [];
    const [asLow, asHigh, incoming, outgoing] = await Promise.all([
      ctx.db
        .query('friendships')
        .withIndex('by_low', (q) => q.eq('userLowId', actor._id))
        .collect(),
      ctx.db
        .query('friendships')
        .withIndex('by_high', (q) => q.eq('userHighId', actor._id))
        .collect(),
      ctx.db
        .query('friendRequests')
        .withIndex('by_recipient_status', (q) =>
          q.eq('recipientId', actor._id).eq('status', 'pending'),
        )
        .collect(),
      ctx.db
        .query('friendRequests')
        .withIndex('by_requester_status', (q) =>
          q.eq('requesterId', actor._id).eq('status', 'pending'),
        )
        .collect(),
    ]);
    const directFriendIds = [
      ...asLow.map((row) => row.userHighId),
      ...asHigh.map((row) => row.userLowId),
    ];
    if (directFriendIds.length === 0) return [];

    const excludedIds = new Set([
      actor._id,
      ...directFriendIds,
      ...incoming.map((row) => row.requesterId),
      ...outgoing.map((row) => row.recipientId),
    ]);
    const mutualsByCandidate = new Map<Id<'users'>, number>();
    const friendEdges = await Promise.all(
      directFriendIds.map(async (friendId) => {
        const [low, high] = await Promise.all([
          ctx.db
            .query('friendships')
            .withIndex('by_low', (q) => q.eq('userLowId', friendId))
            .take(100),
          ctx.db
            .query('friendships')
            .withIndex('by_high', (q) => q.eq('userHighId', friendId))
            .take(100),
        ]);
        return [...low.map((row) => row.userHighId), ...high.map((row) => row.userLowId)];
      }),
    );
    for (const edge of friendEdges) {
      for (const candidateId of edge) {
        if (!excludedIds.has(candidateId))
          mutualsByCandidate.set(candidateId, (mutualsByCandidate.get(candidateId) ?? 0) + 1);
      }
    }

    const SUGGESTION_LIMIT = 12;
    const SUGGESTION_BATCH_SIZE = 36;
    const rankedIds = [...mutualsByCandidate.entries()].sort((left, right) => right[1] - left[1]);
    const eligibleProfiles: Array<
      ReturnType<typeof safeProfile> & {
        avatarUrl: Awaited<ReturnType<typeof avatarUrlForUser>>;
        mutualFriendCount: number;
      }
    > = [];
    for (
      let batchStart = 0;
      batchStart < rankedIds.length && eligibleProfiles.length < SUGGESTION_LIMIT;
      batchStart += SUGGESTION_BATCH_SIZE
    ) {
      const batch = rankedIds.slice(batchStart, batchStart + SUGGESTION_BATCH_SIZE);
      const candidates = await Promise.all(batch.map(([id]) => ctx.db.get(id)));
      const profiles = await Promise.all(
        candidates.map(async (user, index) => {
          if (
            !user ||
            user.deletedAt !== undefined ||
            user.emailVerificationTime === undefined ||
            !user.username
          )
            return null;
          const privacy = await privacyFor(ctx, user._id);
          if (!privacy.discoverable || privacy.friendRequests === 'nobody') return null;
          return {
            ...safeProfile(user),
            avatarUrl: await avatarUrlForUser(ctx, user),
            mutualFriendCount: batch[index]?.[1] ?? 0,
          };
        }),
      );
      for (const profile of profiles) {
        if (profile !== null) eligibleProfiles.push(profile);
      }
    }
    return eligibleProfiles
      .sort(
        (left, right) =>
          right.mutualFriendCount - left.mutualFriendCount ||
          left.displayName.localeCompare(right.displayName),
      )
      .slice(0, SUGGESTION_LIMIT);
  },
});

export const relationship = query({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const person = await ctx.db.get(userId);
    if (!person || person.deletedAt !== undefined) return null;
    const profile = {
      ...safeProfile(person),
      avatarUrl: await avatarUrlForUser(ctx, person),
    };
    const actor = await getOptionalUser(ctx);
    if (!actor || actor.deletedAt !== undefined)
      return { profile, status: 'unknown' as const, mutualFriends: [], sharedGroups: [] };
    if (actor._id === person._id)
      return { profile, status: 'self' as const, mutualFriends: [], sharedGroups: [] };

    const lowId = String(actor._id) < String(userId) ? actor._id : userId;
    const highId = lowId === actor._id ? userId : actor._id;
    const [
      friendship,
      incomingRequest,
      outgoingRequest,
      actorLow,
      actorHigh,
      personLow,
      personHigh,
      actorGroups,
      personGroups,
    ] = await Promise.all([
      ctx.db
        .query('friendships')
        .withIndex('by_pair', (q) => q.eq('userLowId', lowId).eq('userHighId', highId))
        .unique(),
      ctx.db
        .query('friendRequests')
        .withIndex('by_pair', (q) => q.eq('requesterId', userId).eq('recipientId', actor._id))
        .unique(),
      ctx.db
        .query('friendRequests')
        .withIndex('by_pair', (q) => q.eq('requesterId', actor._id).eq('recipientId', userId))
        .unique(),
      ctx.db
        .query('friendships')
        .withIndex('by_low', (q) => q.eq('userLowId', actor._id))
        .collect(),
      ctx.db
        .query('friendships')
        .withIndex('by_high', (q) => q.eq('userHighId', actor._id))
        .collect(),
      ctx.db
        .query('friendships')
        .withIndex('by_low', (q) => q.eq('userLowId', userId))
        .collect(),
      ctx.db
        .query('friendships')
        .withIndex('by_high', (q) => q.eq('userHighId', userId))
        .collect(),
      ctx.db
        .query('groupMembers')
        .withIndex('by_user', (q) => q.eq('userId', actor._id))
        .collect(),
      ctx.db
        .query('groupMembers')
        .withIndex('by_user', (q) => q.eq('userId', userId))
        .collect(),
    ]);
    const viewerFriends = new Set([
      ...actorLow.map((row) => row.userHighId),
      ...actorHigh.map((row) => row.userLowId),
    ]);
    const personFriends = new Set([
      ...personLow.map((row) => row.userHighId),
      ...personHigh.map((row) => row.userLowId),
    ]);
    const mutualIds = [...viewerFriends].filter((id) => personFriends.has(id));
    const mutualUsers = await Promise.all(mutualIds.map((id) => ctx.db.get(id)));
    const mutualFriends = await Promise.all(
      mutualUsers.map(async (user) =>
        user && user.deletedAt === undefined
          ? { ...safeProfile(user), avatarUrl: await avatarUrlForUser(ctx, user) }
          : null,
      ),
    );
    const viewerGroupIds = new Set(actorGroups.map((row) => row.groupId));
    const sharedGroupIds = personGroups
      .map((row) => row.groupId)
      .filter((id) => viewerGroupIds.has(id));
    const sharedGroups = await Promise.all(
      sharedGroupIds.map(async (id) => {
        const group = await ctx.db.get(id);
        if (!group || group.archivedAt !== undefined) return null;
        const members = await ctx.db
          .query('groupMembers')
          .withIndex('by_group', (q) => q.eq('groupId', id))
          .collect();
        return {
          id,
          name: group.name,
          icon: group.icon,
          color: group.color,
          memberCount: members.length,
        };
      }),
    );
    return {
      profile,
      status: friendship
        ? ('friends' as const)
        : incomingRequest?.status === 'pending'
          ? ('incoming' as const)
          : outgoingRequest?.status === 'pending'
            ? ('outgoing' as const)
            : ('none' as const),
      ...(incomingRequest?.status === 'pending' ? { incomingRequestId: incomingRequest._id } : {}),
      ...(outgoingRequest?.status === 'pending' ? { outgoingRequestId: outgoingRequest._id } : {}),
      mutualFriends: mutualFriends.filter((user) => user !== null),
      sharedGroups: sharedGroups.filter((group) => group !== null),
    };
  },
});

/** People shown on the People hub at most (friends and direct-message contacts). */
const PEOPLE_HUB_LIMIT = 60;
const PEOPLE_HUB_UNREAD_CAP = 9;
const PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT = 250;
const PEOPLE_HUB_CONVERSATION_SCAN_LIMIT = 500;
const PEOPLE_HUB_UNREAD_TOTAL_CAP = 2000;
const PEOPLE_HUB_UNREAD_SCAN_LIMIT = 10_000;
const PEOPLE_HUB_UNREAD_SCOPE_SCAN_LIMIT = 2000;
const PEOPLE_HUB_UNREAD_BATCH_SIZE = 25;

/**
 * The People hub row: everyone you're friends with or have a direct conversation with, with
 * unread counts and (when they allow it) whether they're active or when they were last seen.
 * Unread people first, then most recent conversation.
 */
export const peopleHub = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getOptionalUser(ctx);
    if (!actor || actor.deletedAt !== undefined) return { people: [], truncated: false };
    const sourceLimit = PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT + 1;
    const conversationLimit = PEOPLE_HUB_CONVERSATION_SCAN_LIMIT + 1;
    const [friendLow, friendHigh, convLow, convHigh, readPointers] = await Promise.all([
      ctx.db
        .query('friendships')
        .withIndex('by_low', (q) => q.eq('userLowId', actor._id))
        .take(sourceLimit),
      ctx.db
        .query('friendships')
        .withIndex('by_high', (q) => q.eq('userHighId', actor._id))
        .take(sourceLimit),
      ctx.db
        .query('directConversations')
        .withIndex('by_low_updatedAt', (q) => q.eq('userLowId', actor._id))
        .order('desc')
        .take(conversationLimit),
      ctx.db
        .query('directConversations')
        .withIndex('by_high_updatedAt', (q) => q.eq('userHighId', actor._id))
        .order('desc')
        .take(conversationLimit),
      loadUserReadPointers(ctx, actor._id),
    ]);
    const candidatesTruncated =
      friendLow.length > PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT ||
      friendHigh.length > PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT ||
      convLow.length > PEOPLE_HUB_CONVERSATION_SCAN_LIMIT ||
      convHigh.length > PEOPLE_HUB_CONVERSATION_SCAN_LIMIT;
    const conversationByPeer = new Map<string, Doc<'directConversations'>>();
    for (const row of [
      ...convLow.slice(0, PEOPLE_HUB_CONVERSATION_SCAN_LIMIT),
      ...convHigh.slice(0, PEOPLE_HUB_CONVERSATION_SCAN_LIMIT),
    ]) {
      const peer = row.userLowId === actor._id ? row.userHighId : row.userLowId;
      conversationByPeer.set(String(peer), row);
    }
    const peerIds = new Set<string>([
      ...friendLow.slice(0, PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT).map((row) => String(row.userHighId)),
      ...friendHigh.slice(0, PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT).map((row) => String(row.userLowId)),
      ...conversationByPeer.keys(),
    ]);
    const candidates = [...peerIds];
    const now = Date.now();
    const unreadByPeer = new Map<string, { count: number; capped: boolean }>();
    const potentiallyUnreadPeers = candidates.filter((rawId) => {
      const conversation = conversationByPeer.get(rawId);
      if (!conversation) return false;
      const pointer = readPointers.get(readPointerKey({ type: 'direct', id: conversation._id }));
      return pointer === undefined || conversation.updatedAt > pointer;
    });
    await Promise.all(
      potentiallyUnreadPeers.map(async (rawId) => {
        const conversation = conversationByPeer.get(rawId)!;
        const peerId =
          conversation.userLowId === actor._id ? conversation.userHighId : conversation.userLowId;
        const scope: ChatScope = { type: 'direct', id: conversation._id };
        const pointer = readPointers.get(readPointerKey(scope));
        const lastReadAt =
          pointer !== undefined ? pointer : ((await legacyReadAt(ctx, scope, actor._id)) ?? 0);
        const messages = await ctx.db
          .query('directMessages')
          .withIndex('by_conversation_sender_createdAt', (q) =>
            q
              .eq('conversationId', conversation._id)
              .eq('senderId', peerId)
              .gt('createdAt', lastReadAt),
          )
          .order('desc')
          .take(PEOPLE_HUB_UNREAD_CAP + 1);
        let unreadCount = 0;
        for (const message of messages) {
          const expiresAt = 'expiresAt' in message ? message.expiresAt : undefined;
          if (!(typeof expiresAt === 'number' && expiresAt <= now)) unreadCount += 1;
        }
        unreadByPeer.set(rawId, {
          count: Math.min(unreadCount, PEOPLE_HUB_UNREAD_CAP),
          capped: messages.length > PEOPLE_HUB_UNREAD_CAP || unreadCount > PEOPLE_HUB_UNREAD_CAP,
        });
      }),
    );
    const rankedCandidates = [...candidates].sort((a, b) => {
      const conversationA = conversationByPeer.get(a);
      const conversationB = conversationByPeer.get(b);
      return (
        Number((unreadByPeer.get(b)?.count ?? 0) > 0) -
          Number((unreadByPeer.get(a)?.count ?? 0) > 0) ||
        (conversationB?.updatedAt ?? 0) - (conversationA?.updatedAt ?? 0)
      );
    });
    const selectedEntries: Array<{ rawId: string; user: Doc<'users'> }> = [];
    let cursor = 0;
    while (selectedEntries.length < PEOPLE_HUB_LIMIT && cursor < rankedCandidates.length) {
      const needed = PEOPLE_HUB_LIMIT - selectedEntries.length;
      const batchIds = rankedCandidates.slice(cursor, cursor + needed);
      cursor += batchIds.length;
      const fetchedUsers = await Promise.all(
        batchIds.map((rawId) => ctx.db.get(rawId as Id<'users'>)),
      );
      for (let index = 0; index < batchIds.length; index += 1) {
        const user = fetchedUsers[index];
        if (user && user.deletedAt === undefined) {
          selectedEntries.push({ rawId: batchIds[index]!, user });
        }
      }
    }
    const rows = await Promise.all(
      selectedEntries.map(async ({ rawId, user }) => {
        const userId = rawId as Id<'users'>;
        const conversation = conversationByPeer.get(rawId);
        const unread = unreadByPeer.get(rawId);
        const [settings, presence, avatarUrl] = await Promise.all([
          ctx.db
            .query('userSettings')
            .withIndex('by_user', (q) => q.eq('userId', userId))
            .unique(),
          ctx.db
            .query('presence')
            .withIndex('by_user', (q) => q.eq('userId', userId))
            .unique(),
          avatarUrlForUser(ctx, user),
        ]);
        const showActive = settings?.showActive ?? true;
        const showLastSeen = settings?.showLastSeen ?? true;
        return {
          ...safeProfile(user),
          avatarUrl,
          conversationId: conversation?._id ?? null,
          lastMessageAt: conversation?.updatedAt ?? null,
          unreadCount: unread?.count ?? 0,
          unreadCapped: unread?.capped ?? false,
          active: showActive ? (presence?.activeUntil ?? 0) > now : null,
          lastSeenAt: showLastSeen ? (presence?.lastSeenAt ?? null) : null,
        };
      }),
    );
    const people = rows.sort(
      (a, b) =>
        Number(b.unreadCount > 0) - Number(a.unreadCount > 0) ||
        (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0) ||
        a.displayName.localeCompare(b.displayName),
    );
    return {
      people,
      truncated: candidatesTruncated || candidates.length > PEOPLE_HUB_LIMIT,
    };
  },
});
function queryUnreadScopeMessages(
  ctx: QueryCtx,
  scope: ChatScope,
  lastReadAt: number,
  limit: number,
) {
  return scope.type === 'direct'
    ? ctx.db
        .query('directMessages')
        .withIndex('by_conversation_createdAt', (q) =>
          q.eq('conversationId', scope.id).gt('createdAt', lastReadAt),
        )
        .order('desc')
        .take(limit)
    : ctx.db
        .query('groupMessages')
        .withIndex('by_group_createdAt', (q) =>
          q.eq('groupId', scope.id).gt('createdAt', lastReadAt),
        )
        .order('desc')
        .take(limit);
}

export const peopleHubUnreadTotal = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getOptionalUser(ctx);
    if (!actor || actor.deletedAt !== undefined) return { count: 0, capped: false };
    const sourceLimit = PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT + 1;
    const [convLow, convHigh, memberships, readPointers] = await Promise.all([
      ctx.db
        .query('directConversations')
        .withIndex('by_low_updatedAt', (q) => q.eq('userLowId', actor._id))
        .order('desc')
        .take(sourceLimit),
      ctx.db
        .query('directConversations')
        .withIndex('by_high_updatedAt', (q) => q.eq('userHighId', actor._id))
        .order('desc')
        .take(sourceLimit),
      ctx.db
        .query('groupMembers')
        .withIndex('by_user_group', (q) => q.eq('userId', actor._id))
        .take(sourceLimit),
      loadUserReadPointers(ctx, actor._id),
    ]);
    let capped =
      convLow.length > PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT ||
      convHigh.length > PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT ||
      memberships.length > PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT;
    const conversations = [
      ...convLow.slice(0, PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT),
      ...convHigh.slice(0, PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT),
    ];
    const activeMemberships = memberships.slice(0, PEOPLE_HUB_CANDIDATE_SOURCE_LIMIT);
    const candidateConversations = conversations.filter((conversation) => {
      const pointer = readPointers.get(readPointerKey({ type: 'direct', id: conversation._id }));
      return pointer === undefined || conversation.updatedAt > pointer;
    });
    const [peerUsers, groupDocs] = await Promise.all([
      Promise.all(
        candidateConversations.map((conversation) =>
          ctx.db.get(
            conversation.userLowId === actor._id ? conversation.userHighId : conversation.userLowId,
          ),
        ),
      ),
      Promise.all(
        activeMemberships.map((membership) => {
          const pointer = readPointers.get(
            readPointerKey({ type: 'group', id: membership.groupId }),
          );
          return pointer !== undefined
            ? ctx.db.get(membership.groupId)
            : Promise.resolve(undefined);
        }),
      ),
    ]);
    const scopes: ChatScope[] = [
      ...candidateConversations.flatMap((conversation, index) =>
        peerUsers[index] && peerUsers[index]!.deletedAt === undefined
          ? [{ type: 'direct' as const, id: conversation._id }]
          : [],
      ),
      ...activeMemberships.flatMap((membership, index) => {
        const scope: ChatScope = { type: 'group', id: membership.groupId };
        const pointer = readPointers.get(readPointerKey(scope));
        if (pointer === undefined) return [scope];
        const group = groupDocs[index];
        if (!group) return [];
        if (group.lastChatMessageAt !== undefined && group.lastChatMessageAt <= pointer) {
          return [];
        }
        return [scope];
      }),
    ];
    const now = Date.now();
    let count = 0;
    let scanned = 0;
    for (
      let batchStart = 0;
      batchStart < scopes.length;
      batchStart += PEOPLE_HUB_UNREAD_BATCH_SIZE
    ) {
      if (count >= PEOPLE_HUB_UNREAD_TOTAL_CAP || scanned >= PEOPLE_HUB_UNREAD_SCAN_LIMIT) {
        capped = true;
        break;
      }
      const batch = scopes.slice(batchStart, batchStart + PEOPLE_HUB_UNREAD_BATCH_SIZE);
      const probeBudget = Math.min(
        PEOPLE_HUB_UNREAD_SCOPE_SCAN_LIMIT,
        Math.max(1, Math.floor((PEOPLE_HUB_UNREAD_SCAN_LIMIT - scanned) / batch.length)),
      );
      const batchResults = await Promise.all(
        batch.map(async (scope) => {
          const pointer = readPointers.get(readPointerKey(scope));
          const lastReadAt =
            pointer !== undefined ? pointer : ((await legacyReadAt(ctx, scope, actor._id)) ?? 0);
          const messages = await queryUnreadScopeMessages(ctx, scope, lastReadAt, probeBudget + 1);
          return { scope, lastReadAt, messages };
        }),
      );
      for (const { scope, lastReadAt, messages: probedMessages } of batchResults) {
        if (count >= PEOPLE_HUB_UNREAD_TOTAL_CAP || scanned >= PEOPLE_HUB_UNREAD_SCAN_LIMIT) {
          capped = true;
          break;
        }
        const budget = Math.min(
          PEOPLE_HUB_UNREAD_SCOPE_SCAN_LIMIT,
          PEOPLE_HUB_UNREAD_SCAN_LIMIT - scanned,
        );
        const messages =
          probedMessages.length > probeBudget && probeBudget < budget
            ? await queryUnreadScopeMessages(ctx, scope, lastReadAt, budget + 1)
            : probedMessages;
        scanned += Math.min(messages.length, budget);
        if (messages.length > budget) capped = true;
        for (const message of messages.slice(0, budget)) {
          if (
            message.senderId !== actor._id &&
            !(
              'expiresAt' in message &&
              typeof message.expiresAt === 'number' &&
              message.expiresAt <= now
            )
          ) {
            count += 1;
            if (count >= PEOPLE_HUB_UNREAD_TOTAL_CAP) capped = true;
          }
        }
      }
    }
    return { count: Math.min(count, PEOPLE_HUB_UNREAD_TOTAL_CAP), capped };
  },
});

const ACTIVITY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Messages read per conversation for analytics at most; older ones fall outside the window. */
const ACTIVITY_MESSAGE_LIMIT = 2000;

function activityDayStarts(now: number, timeZone: string | undefined, offsetMinutes: number) {
  if (timeZone) {
    const current = getAnalyticsDayRange(now, timeZone);
    const starts = new Array<number>(ACTIVITY_DAYS);
    starts[ACTIVITY_DAYS - 1] = current.startAt;
    for (let index = ACTIVITY_DAYS - 2; index >= 0; index -= 1) {
      starts[index] = getAnalyticsDayRange(starts[index + 1]! - 1, timeZone).startAt;
    }
    return { starts, endAt: current.endAt };
  }
  // Offsets are minutes east of UTC (for example, India is +330).
  const offset = offsetMinutes * 60_000;
  const todayStart = Math.floor((now + offset) / DAY_MS) * DAY_MS - offset;
  return {
    starts: Array.from(
      { length: ACTIVITY_DAYS },
      (_, index) => todayStart - (ACTIVITY_DAYS - index - 1) * DAY_MS,
    ),
    endAt: todayStart + DAY_MS,
  };
}

function activityDayIndex(starts: readonly number[], timestamp: number) {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (starts[middle]! <= timestamp) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/**
 * One person's analytics with you: direct messages per day for the last 30 days (sent and
 * received), message mix, your shared groups and friendship status. Only for people you
 * already share a conversation, friendship or group with.
 */
export const personAnalytics = query({
  args: {
    userId: v.id('users'),
    tzOffsetMinutes: v.optional(v.number()),
    timeZone: v.optional(v.string()),
  },
  handler: async (ctx, { userId, tzOffsetMinutes, timeZone }) => {
    const actor = await getOptionalUser(ctx);
    if (!actor || actor.deletedAt !== undefined || actor._id === userId) return null;
    const person = await ctx.db.get(userId);
    if (!person || person.deletedAt !== undefined) return null;
    const lowId = String(actor._id) < String(userId) ? actor._id : userId;
    const highId = lowId === actor._id ? userId : actor._id;
    const [friendship, conversation, actorGroups, personGroups, presence, settings, actorSettings] =
      await Promise.all([
        ctx.db
          .query('friendships')
          .withIndex('by_pair', (q) => q.eq('userLowId', lowId).eq('userHighId', highId))
          .unique(),
        ctx.db
          .query('directConversations')
          .withIndex('by_pair', (q) => q.eq('userLowId', lowId).eq('userHighId', highId))
          .unique(),
        ctx.db
          .query('groupMembers')
          .withIndex('by_user', (q) => q.eq('userId', actor._id))
          .collect(),
        ctx.db
          .query('groupMembers')
          .withIndex('by_user', (q) => q.eq('userId', userId))
          .collect(),
        ctx.db
          .query('presence')
          .withIndex('by_user', (q) => q.eq('userId', userId))
          .unique(),
        ctx.db
          .query('userSettings')
          .withIndex('by_user', (q) => q.eq('userId', userId))
          .unique(),
        ctx.db
          .query('userSettings')
          .withIndex('by_user', (q) => q.eq('userId', actor._id))
          .unique(),
      ]);
    const viewerGroupIds = new Set(actorGroups.map((row) => String(row.groupId)));
    const sharedGroupIds = personGroups
      .map((row) => row.groupId)
      .filter((id) => viewerGroupIds.has(String(id)));
    if (!friendship && !conversation && sharedGroupIds.length === 0) return null;

    const now = Date.now();
    let validZone: string | undefined;
    if (timeZone) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone });
        validZone = timeZone;
      } catch {
        validZone = undefined;
      }
    } else if (tzOffsetMinutes === undefined) {
      for (const candidate of [actorSettings?.timezone, actor.timezone]) {
        if (!candidate) continue;
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: candidate });
          validZone = candidate;
          break;
        } catch {
          continue;
        }
      }
    }
    const { starts, endAt } = activityDayStarts(now, validZone, tzOffsetMinutes ?? 0);
    const windowStart = starts[0]!;
    const days = starts.map((dayStart) => ({ dayStart, sent: 0, received: 0 }));
    const mix = { text: 0, image: 0, audio: 0, ai: 0 };
    let total = 0;
    let totalMessagesCapped = false;
    if (conversation) {
      const recent = await ctx.db
        .query('directMessages')
        .withIndex('by_conversation_createdAt', (q) =>
          q
            .eq('conversationId', conversation._id)
            .gte('createdAt', windowStart)
            .lt('createdAt', endAt),
        )
        .order('desc')
        .take(ACTIVITY_MESSAGE_LIMIT + 1);
      totalMessagesCapped = recent.length > ACTIVITY_MESSAGE_LIMIT;
      const includedMessages = Math.min(recent.length, ACTIVITY_MESSAGE_LIMIT);
      for (let index = 0; index < includedMessages; index += 1) {
        const message = recent[index]!;
        const day = days[activityDayIndex(starts, message.createdAt)];
        if (!day) continue;
        if (message.senderId === actor._id && message.kind !== 'ai') day.sent += 1;
        else day.received += 1;
        mix[message.kind] += 1;
        total += 1;
      }
    }
    const groups = await Promise.all(
      sharedGroupIds.map(async (id) => {
        const group = await ctx.db.get(id);
        return group && group.archivedAt === undefined
          ? { id, name: group.name, icon: group.icon, color: group.color }
          : null;
      }),
    );
    return {
      profile: { ...safeProfile(person), avatarUrl: await avatarUrlForUser(ctx, person) },
      friends: friendship !== null,
      friendsSince: friendship?._creationTime ?? null,
      conversationId: conversation?._id ?? null,
      conversationSince: conversation?.createdAt ?? null,
      active: (settings?.showActive ?? true) ? (presence?.activeUntil ?? 0) > now : null,
      lastSeenAt: (settings?.showLastSeen ?? true) ? (presence?.lastSeenAt ?? null) : null,
      days,
      totalMessages: total,
      totalMessagesCapped,
      mix,
      sharedGroups: groups.filter((group) => group !== null),
    };
  },
});
