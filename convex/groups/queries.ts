import { query, type QueryCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import {
  CHAT_PIN_LIMIT,
  countUnread,
  emptyPage,
  loadReadPointer,
  loadReadPointers,
  profileLoader,
  summariseReactions,
} from '../shared/chat';
import { getOptionalUser } from '../shared/auth';
import { normalizeUsername } from '../users/domain';
import { avatarUrlForUser } from '../avatars/helpers';
import { groupBalances, isGroupAdmin } from './ledger';
import { simplifyDebts } from '../splits/domain';
import { actionViews } from '../ai/actions';
import { finaiFields } from '../ai/chatShape';

async function hashInvitationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const previewInvitationLink = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!/^[\da-f]{64}$/.test(args.token)) return null;
    const tokenHash = await hashInvitationToken(args.token);
    const link = await ctx.db
      .query('groupInvitationLinks')
      .withIndex('by_token_hash', (index) => index.eq('tokenHash', tokenHash))
      .unique();
    if (!link || link.revokedAt !== undefined || link.expiresAt <= Date.now()) return null;
    const group = await ctx.db.get(link.groupId);
    if (!group || group.archivedAt !== undefined) return null;
    return { groupId: group._id, groupName: group.name, currency: group.currency };
  },
});
export const incomingInvitations = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const username = user.username?.replace(/^@+/, '').trim().toLowerCase();
    const email = user.email?.trim().toLowerCase();
    const phone = user.phone?.replace(/[\s().-]/g, '');
    const usernames = [
      ...new Set([username, user.username].filter((value): value is string => !!value)),
    ];
    const emails =
      user.emailVerificationTime !== undefined && email
        ? [...new Set([email, user.email].filter((value): value is string => !!value))]
        : [];
    const phones =
      user.phoneVerificationTime !== undefined && phone
        ? [...new Set([phone, user.phone].filter((value): value is string => !!value))]
        : [];
    const inviteSets = await Promise.all([
      ctx.db
        .query('groupInvites')
        .withIndex('by_invitee_user_status', (index) =>
          index.eq('inviteeUserId', user._id).eq('status', 'pending'),
        )
        .collect(),
      ...usernames.map((value) =>
        ctx.db
          .query('groupInvites')
          .withIndex('by_invitee_username', (index) => index.eq('inviteeUsername', value))
          .collect(),
      ),
      ...emails.map((value) =>
        ctx.db
          .query('groupInvites')
          .withIndex('by_invitee_email', (index) => index.eq('inviteeEmail', value))
          .collect(),
      ),
      ...phones.map((value) =>
        ctx.db
          .query('groupInvites')
          .withIndex('by_invitee_phone', (index) => index.eq('inviteePhone', value))
          .collect(),
      ),
    ]);
    const invites = new Map(
      inviteSets
        .flat()
        .filter(
          (invite) =>
            invite.status === 'pending' &&
            (invite.inviteeUserId === undefined || invite.inviteeUserId === user._id),
        )
        .map((invite) => [invite._id, invite]),
    );
    return Promise.all(
      [...invites.values()].map(async (invite) => {
        const [group, inviter] = await Promise.all([
          ctx.db.get(invite.groupId),
          ctx.db.get(invite.inviterId),
        ]);
        if (!group || group.archivedAt !== undefined) return null;
        return {
          id: invite._id,
          groupId: group._id,
          groupName: group.name,
          currency: group.currency,
          inviter: {
            displayName: inviter?.displayName ?? inviter?.name ?? 'Finapp user',
            username: inviter?.username,
          },
          createdAt: invite.createdAt,
        };
      }),
    ).then((invitations) =>
      invitations
        .filter((invitation) => invitation !== null)
        .sort((left, right) => right.createdAt - left.createdAt),
    );
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const [ownedGroups, memberships] = await Promise.all([
      ctx.db
        .query('groups')
        .withIndex('by_owner', (query) => query.eq('ownerId', user._id))
        .collect(),
      ctx.db
        .query('groupMembers')
        .withIndex('by_user', (query) => query.eq('userId', user._id))
        .collect(),
    ]);
    const groups = new Map(ownedGroups.map((group) => [group._id, group]));
    const missingGroupIds = [
      ...new Set(
        memberships
          .map((membership) => membership.groupId)
          .filter((groupId) => !groups.has(groupId)),
      ),
    ];
    const memberGroups = await Promise.all(missingGroupIds.map((groupId) => ctx.db.get(groupId)));
    for (const group of memberGroups) {
      if (group) groups.set(group._id, group);
    }
    return [...groups.values()]
      .filter((group) => group.archivedAt === undefined)
      .sort((left, right) => right.updatedAt - left.updatedAt);
  },
});

export const personTimeline = query({
  /** `limit` bounds the read: at most that many newest rows per shared group, then overall. */
  args: { username: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const username = normalizeUsername(args.username);
    const person = await ctx.db
      .query('users')
      .withIndex('by_username', (query) => query.eq('username', username))
      .unique();
    if (!person) return [];
    const [viewerMemberships, personMemberships] = await Promise.all([
      ctx.db
        .query('groupMembers')
        .withIndex('by_user', (query) => query.eq('userId', user._id))
        .collect(),
      ctx.db
        .query('groupMembers')
        .withIndex('by_user', (query) => query.eq('userId', person._id))
        .collect(),
    ]);
    const personGroupIds = new Set(personMemberships.map((membership) => membership.groupId));
    const sharedGroupIds = [
      ...new Set(
        viewerMemberships
          .map((membership) => membership.groupId)
          .filter((groupId) => personGroupIds.has(groupId)),
      ),
    ];
    const limit =
      args.limit === undefined ? undefined : Math.max(1, Math.min(500, Math.floor(args.limit)));
    const transactionSets = await Promise.all(
      sharedGroupIds.map((groupId) => {
        const newestFirst = ctx.db
          .query('transactions')
          .withIndex('by_group_occurredAt', (query) => query.eq('groupId', groupId))
          .order('desc');
        return limit ? newestFirst.take(limit) : newestFirst.collect();
      }),
    );
    const newest = transactionSets.flat().sort((left, right) => right.occurredAt - left.occurredAt);
    return (limit === undefined ? newest : newest.slice(0, limit)).map((transaction) => ({
      id: transaction._id,
      title: transaction.title,
      amountMinor: transaction.amountMinor,
      currency: transaction.currency,
      type: transaction.type,
      occurredAt: transaction.occurredAt,
      status: transaction.status,
    }));
  },
});

type MemberProfileSummary = {
  displayName: string;
  username: string | undefined;
  avatarId: string | undefined;
  gender: Doc<'users'>['gender'];
  avatarUrl: string | null;
};

function createMemberProfileLoader(ctx: QueryCtx) {
  const cache = new Map<Id<'users'>, Promise<MemberProfileSummary>>();
  return (userId: Id<'users'>) => {
    let pending = cache.get(userId);
    if (!pending) {
      pending = ctx.db.get(userId).then(async (profile) => ({
        displayName: profile?.displayName ?? profile?.name ?? 'Finapp user',
        username: profile?.username,
        avatarId: profile?.avatarId,
        gender: profile?.gender,
        avatarUrl: profile ? await avatarUrlForUser(ctx, profile) : null,
      }));
      cache.set(userId, pending);
    }
    return pending;
  };
}

async function loadActiveMembers(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  loadProfile = createMemberProfileLoader(ctx),
) {
  const memberships = await ctx.db
    .query('groupMembers')
    .withIndex('by_group', (query) => query.eq('groupId', groupId))
    .collect();
  return Promise.all(
    memberships.map(async (member) => {
      const profile = await loadProfile(member.userId);
      return {
        id: member.userId,
        displayName: profile.displayName,
        username: profile.username,
        avatarId: profile.avatarId,
        gender: profile.gender,
        avatarUrl: profile.avatarUrl,
        role: member.role,
        joinedAt: member.joinedAt,
      };
    }),
  );
}

async function loadGroupMetadata(ctx: QueryCtx, rawGroupId: string) {
  const groupId = ctx.db.normalizeId('groups', rawGroupId);
  if (!groupId) return null;
  const user = await getOptionalUser(ctx);
  if (!user) return null;
  const group = await ctx.db.get(groupId);
  if (!group || group.archivedAt !== undefined) return null;
  const membership = await ctx.db
    .query('groupMembers')
    .withIndex('by_group_user', (query) => query.eq('groupId', groupId).eq('userId', user._id))
    .unique();
  if (!membership) return null;
  const members = await loadActiveMembers(ctx, groupId);
  // People who left keep their names in expense history.
  const formerRows = await ctx.db
    .query('formerGroupMembers')
    .withIndex('by_group', (query) => query.eq('groupId', groupId))
    .collect();
  const formerMembers = await Promise.all(
    formerRows.map(async (member) => {
      const profile = await ctx.db.get(member.userId);
      return {
        id: member.userId,
        displayName: profile?.displayName ?? profile?.name ?? 'Former member',
        username: profile?.username,
        avatarId: profile?.avatarId,
        joinedAt: member.joinedAt,
        leftAt: member.leftAt,
      };
    }),
  );
  return {
    groupId,
    data: {
      ...group,
      members,
      formerMembers,
    },
  };
}

export const metadata = query({
  // Route params may be malformed or local ids; resolve to empty rather than throwing.
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const resolved = await loadGroupMetadata(ctx, args.groupId);
    return resolved ? resolved.data : null;
  },
});

export const rosters = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return {};
    const [ownedGroups, memberships] = await Promise.all([
      ctx.db
        .query('groups')
        .withIndex('by_owner', (query) => query.eq('ownerId', user._id))
        .collect(),
      ctx.db
        .query('groupMembers')
        .withIndex('by_user', (query) => query.eq('userId', user._id))
        .collect(),
    ]);
    const groups = new Map(ownedGroups.map((group) => [group._id, group]));
    const missingGroupIds = [
      ...new Set(
        memberships
          .map((membership) => membership.groupId)
          .filter((groupId) => !groups.has(groupId)),
      ),
    ];
    const memberGroups = await Promise.all(missingGroupIds.map((groupId) => ctx.db.get(groupId)));
    for (const group of memberGroups) {
      if (group) groups.set(group._id, group);
    }
    const activeGroups = [...groups.values()].filter((group) => group.archivedAt === undefined);
    const loadProfile = createMemberProfileLoader(ctx);
    const entries = await Promise.all(
      activeGroups.map(
        async (group) => [group._id, await loadActiveMembers(ctx, group._id, loadProfile)] as const,
      ),
    );
    return Object.fromEntries(entries) as Record<
      string,
      Awaited<ReturnType<typeof loadActiveMembers>>
    >;
  },
});

export const detail = query({
  // Route params may be malformed or local ids; resolve to empty rather than throwing.
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const resolved = await loadGroupMetadata(ctx, args.groupId);
    if (!resolved) return null;
    const expenses = await ctx.db
      .query('transactions')
      .withIndex('by_group_occurredAt', (query) => query.eq('groupId', resolved.groupId))
      .order('desc')
      .filter((q) =>
        q.and(q.eq(q.field('deletedAt'), undefined), q.neq(q.field('status'), 'voided')),
      )
      .take(20);
    return {
      ...resolved.data,
      expenses,
    };
  },
});
async function chatAccess(ctx: QueryCtx, rawGroupId: string, userId: Id<'users'>) {
  const groupId = ctx.db.normalizeId('groups', rawGroupId);
  if (!groupId) return null;
  const group = await ctx.db.get(groupId);
  if (!group || group.archivedAt !== undefined) return null;
  const memberships = await ctx.db
    .query('groupMembers')
    .withIndex('by_group', (query) => query.eq('groupId', groupId))
    .collect();
  const membership = memberships.find((member) => member.userId === userId);
  if (!membership) return null;
  return { groupId, group, memberships, membership };
}

/** Shapes group messages with one profile read per sender and live reactions. */
async function enrichChatMessages(
  ctx: QueryCtx,
  messages: readonly Doc<'groupMessages'>[],
  viewerId: Id<'users'>,
) {
  const profile = profileLoader(ctx, 'Member');
  const actions = await actionViews(
    ctx,
    messages.filter((message) => message.kind === 'ai').map((message) => String(message._id)),
    viewerId,
  );
  return Promise.all(
    messages.map(async (message) => {
      const [sender, attachmentUrl, reactions] = await Promise.all([
        profile(message.senderId),
        message.storageId ? ctx.storage.getUrl(message.storageId) : Promise.resolve(null),
        ctx.db
          .query('groupMessageReactions')
          .withIndex('by_message_user', (query) => query.eq('messageId', message._id))
          .collect(),
      ]);
      return {
        id: message._id,
        kind: message.kind,
        ...(message.text === undefined ? {} : { text: message.text }),
        senderId: message.senderId,
        senderName: sender.name,
        senderAvatarId: sender.avatarId,
        senderGender: sender.gender,
        senderAvatarUrl: sender.avatarUrl,
        createdAt: message.createdAt,
        attachmentUrl,
        ...(message.mimeType === undefined ? {} : { mimeType: message.mimeType }),
        ...(message.size === undefined ? {} : { size: message.size }),
        ...(message.durationMs === undefined ? {} : { durationMs: message.durationMs }),
        pinnedAt: message.pinnedAt ?? null,
        ...summariseReactions(reactions, viewerId),
        ...finaiFields(message, actions, viewerId),
      };
    }),
  );
}

const live = (message: Doc<'groupMessages'>, now: number) =>
  message.expiresAt === undefined || message.expiresAt > now;

/**
 * Latest group messages oldest first with seenBy (compatibility and previews; prefer
 * chatMessagesPage for the thread). Capped so long chats never load whole.
 */
export const chatMessages = query({
  // Route params may be malformed or local ids; resolve to empty rather than throwing.
  args: { groupId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const access = await chatAccess(ctx, args.groupId, user._id);
    if (!access) return [];
    const now = Date.now();
    const take = Math.max(1, Math.min(200, Math.floor(args.limit ?? 100)));
    const memberIds = access.memberships.map((member) => member.userId);
    const [rows, pointers] = await Promise.all([
      ctx.db
        .query('groupMessages')
        .withIndex('by_group_createdAt', (query) => query.eq('groupId', access.groupId))
        .order('desc')
        .take(take),
      loadReadPointers(ctx, { type: 'group', id: access.groupId }, memberIds),
    ]);
    const messages = await enrichChatMessages(
      ctx,
      rows.filter((message) => live(message, now)).reverse(),
      user._id,
    );
    return messages.map((message) => ({
      ...message,
      seenBy: memberIds.filter(
        (memberId) =>
          memberId !== message.senderId && (pointers.get(memberId) ?? 0) >= message.createdAt,
      ),
    }));
  },
});

/** Newest-first group chat pages; receipts and pins come from chatMeta. */
export const chatMessagesPage = query({
  args: { groupId: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user) return emptyPage;
    const access = await chatAccess(ctx, args.groupId, user._id);
    if (!access) return emptyPage;
    const now = Date.now();
    const result = await ctx.db
      .query('groupMessages')
      .withIndex('by_group_createdAt', (query) => query.eq('groupId', access.groupId))
      .order('desc')
      .paginate(args.paginationOpts);
    return {
      ...result,
      page: await enrichChatMessages(
        ctx,
        result.page.filter((message) => live(message, now)),
        user._id,
      ),
    };
  },
});

/** Members' read pointers, pinned messages and the viewer's unread count. */
export const chatMeta = query({
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    const access = await chatAccess(ctx, args.groupId, user._id);
    if (!access) return null;
    const now = Date.now();
    const scope = { type: 'group' as const, id: access.groupId };
    const memberIds = access.memberships.map((member) => member.userId);
    const [pointers, pinnedRows] = await Promise.all([
      loadReadPointers(ctx, scope, memberIds),
      ctx.db
        .query('groupMessages')
        .withIndex('by_group_pinnedAt', (query) =>
          query.eq('groupId', access.groupId).gt('pinnedAt', 0),
        )
        .order('desc')
        .take(CHAT_PIN_LIMIT),
    ]);
    const myLastReadAt = pointers.get(user._id) ?? 0;
    const profile = profileLoader(ctx, 'Member');
    return {
      myLastReadAt,
      canPinAny: isGroupAdmin(access.membership.role),
      readPointers: memberIds.map((memberId) => ({
        userId: memberId,
        lastReadAt: pointers.get(memberId) ?? 0,
      })),
      unreadCount: await countUnread(ctx, scope, user._id, myLastReadAt, now),
      pinned: await Promise.all(
        pinnedRows
          .filter((message) => live(message, now))
          .map(async (message) => ({
            id: message._id,
            kind: message.kind,
            text:
              message.kind === 'audio'
                ? 'Voice message'
                : message.kind === 'bill'
                  ? 'Bill image'
                  : (message.text ?? ''),
            senderId: message.senderId,
            senderName: (await profile(message.senderId)).name,
            createdAt: message.createdAt,
            pinnedAt: message.pinnedAt ?? 0,
          })),
      ),
    };
  },
});

/** Unread chat counts for each of the viewer's groups, keyed by group id. */
export const chatUnreadCounts = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return {};
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_user', (query) => query.eq('userId', user._id))
      .collect();
    const now = Date.now();
    const entries = await Promise.all(
      memberships.map(async (membership) => {
        const scope = { type: 'group' as const, id: membership.groupId };
        const lastReadAt = await loadReadPointer(ctx, scope, user._id);
        return [
          String(membership.groupId),
          await countUnread(ctx, scope, user._id, lastReadAt, now),
        ] as const;
      }),
    );
    return Object.fromEntries(entries.filter(([, count]) => count > 0)) as Record<string, number>;
  },
});

/**
 * Live group balances with a suggested minimal set of transfers to settle everyone. Positive
 * amounts are owed to that member. Returns null for non-members or malformed ids.
 */
export const balances = query({
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const groupId = ctx.db.normalizeId('groups', args.groupId);
    if (!groupId) return null;
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    const group = await ctx.db.get(groupId);
    if (!group || group.archivedAt !== undefined) return null;
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (query) => query.eq('groupId', groupId))
      .collect();
    if (!memberships.some((member) => member.userId === user._id)) return null;
    let projected: Record<string, bigint>;
    try {
      projected = await groupBalances(ctx, groupId, group.currency);
    } catch (error) {
      if (error instanceof Error && error.message === 'INCOMPLETE_GROUP_SPLITS')
        return {
          currency: group.currency,
          status: 'incomplete' as const,
          members: [],
          transfers: [],
        };
      throw error;
    }
    for (const member of memberships) projected[member.userId] ??= 0n;
    const members = await Promise.all(
      Object.entries(projected).map(async ([userId, amountMinor]) => {
        const id = ctx.db.normalizeId('users', userId);
        const profile = id ? await ctx.db.get(id) : null;
        return {
          userId,
          displayName: profile?.displayName ?? profile?.name ?? 'Former member',
          current: memberships.some((member) => member.userId === userId),
          amountMinor,
        };
      }),
    );
    members.sort((left, right) =>
      right.amountMinor === left.amountMinor
        ? left.displayName.localeCompare(right.displayName)
        : right.amountMinor > left.amountMinor
          ? 1
          : -1,
    );
    return {
      currency: group.currency,
      status: 'ready' as const,
      members,
      transfers: simplifyDebts(projected),
    };
  },
});

/**
 * Audit trail of one group expense (created, edited, deleted, members added), oldest first,
 * with the acting member's display name. Deleted expenses keep their history. Returns null for
 * non-members or malformed ids.
 */
export const expenseHistory = query({
  args: { transactionId: v.string() },
  handler: async (ctx, args) => {
    const transactionId = ctx.db.normalizeId('transactions', args.transactionId);
    if (!transactionId) return null;
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    const transaction = await ctx.db.get(transactionId);
    if (!transaction?.groupId) return null;
    const groupId = ctx.db.normalizeId('groups', transaction.groupId);
    if (!groupId) return null;
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (query) => query.eq('groupId', groupId).eq('userId', user._id))
      .unique();
    if (!membership) return null;
    const events = (
      await ctx.db
        .query('ledgerEvents')
        .withIndex('by_entity', (query) =>
          query.eq('entityType', 'transaction').eq('entityId', String(transactionId)),
        )
        .collect()
    ).filter((event) => event.groupId === groupId);
    const actorIds = [...new Set(events.map((event) => event.actorId))];
    const actors = await Promise.all(actorIds.map((actorId) => ctx.db.get(actorId)));
    const names = new Map(
      actorIds.map((actorId, index) => {
        const actor = actors[index];
        return [actorId, actor?.displayName ?? actor?.name ?? 'Former member'] as const;
      }),
    );
    return events
      .sort((left, right) => left.createdAt - right.createdAt)
      .map((event) => ({
        id: event._id,
        kind: event.kind,
        actorId: event.actorId,
        actorName: names.get(event.actorId) ?? 'Former member',
        summary: event.summary,
        balanceDeltas: event.balanceDeltas ?? {},
        version: event.version,
        createdAt: event.createdAt,
      }));
  },
});
