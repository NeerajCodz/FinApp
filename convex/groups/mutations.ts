import { internal } from '../_generated/api';
import { internalMutation, mutation, type MutationCtx } from '../_generated/server';
import { validateVoiceMetadata, validVoiceDuration } from '../shared/voice';
import type { Doc, Id } from '../_generated/dataModel';
import { ConvexError, v } from 'convex/values';
import { requireIdentity, requireUser } from '../shared/auth';
import { requireAdmin, type Membership } from '../shared/permissions';
import { deleteStorageIfUnused, storageInUse } from '../shared/storage';
import { changeMemberRole, createGroup, type Group, validateBillImageMetadata } from './domain';
import { publishMutationResult, recordSyncChange, replayMutationResult } from '../sync/common';
import { createNotification } from '../notifications/mutations';
import { applyTransactionBalanceDelta } from '../accounts/balance';
import {
  allocateParticipants,
  keptLineItems,
  calculateNetBalances,
  matchesAllocation,
  matchesItemizedAllocation,
  normalizeLineItems,
  settledImpact,
  type BalanceMap,
  type ParticipantAmount,
  type ParticipantSplitMethod,
} from '../splits/domain';
import { lineItemValidator } from '../schema';
import {
  groupBalances,
  isGroupAdmin,
  ledgerBalances,
  loadGroupLedger,
  recordLedgerEvent,
  settledUsers,
} from './ledger';
import {
  applyBalanceDeltasToMap,
  applyGroupBalanceDeltas,
  expenseDeleteDeltas,
  expenseEditDeltas,
  participantsEditDeltas,
  readMaterializedGroupState,
} from './balances';
import { formatMinor } from '../shared/money';
import { assertCurrency } from '../shared/validators';
import { assertClientId, assertClientIdAvailable } from '../shared/clientId';
import { advanceReadPointer, CHAT_PIN_LIMIT, chatReactionEmoji, clearTyping } from '../shared/chat';
import { maybeScheduleFinaiReply } from '../ai/mentions';
import { trackGroupActivity, trackUpload, trackUsage } from '../admin/usage';

const participantMethodValidator = v.union(
  v.literal('equal'),
  v.literal('exact'),
  v.literal('percentage'),
  v.literal('shares'),
  v.literal('itemized'),
);

type InviteTarget = {
  userId?: Id<'users'>;
  username?: string;
  email?: string;
  phone?: string;
};

async function createPendingInvite(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  inviterId: Id<'users'>,
  target: InviteTarget,
  now: number,
) {
  const invites = await ctx.db
    .query('groupInvites')
    .withIndex('by_group', (query) => query.eq('groupId', groupId))
    .collect();
  const existing = invites.find(
    (invite) =>
      invite.status === 'pending' &&
      (target.userId !== undefined
        ? invite.inviteeUserId === target.userId ||
          (target.username !== undefined && invite.inviteeUsername === target.username) ||
          (target.email !== undefined && invite.inviteeEmail === target.email) ||
          (target.phone !== undefined && invite.inviteePhone === target.phone)
        : (target.username !== undefined && invite.inviteeUsername === target.username) ||
          (target.email !== undefined && invite.inviteeEmail === target.email) ||
          (target.phone !== undefined && invite.inviteePhone === target.phone)),
  );
  const inviteId =
    existing?._id ??
    (await ctx.db.insert('groupInvites', {
      groupId,
      inviterId,
      inviteeEmail: target.email ?? '',
      ...(target.username === undefined ? {} : { inviteeUsername: target.username }),
      ...(target.phone === undefined ? {} : { inviteePhone: target.phone }),
      ...(target.userId === undefined ? {} : { inviteeUserId: target.userId }),
      status: 'pending',
      createdAt: now,
    }));
  const invite = await ctx.db.get(inviteId);
  await recordSyncChange(ctx, inviterId, 'groupInvites', String(inviteId), now, invite);
  if (target.userId)
    await recordSyncChange(ctx, target.userId, 'groupInvites', String(inviteId), now, invite);
  if (target.userId) {
    const group = await ctx.db.get(groupId);
    await createNotification(
      ctx,
      target.userId,
      `group-invitation:${inviteId}`,
      'group',
      'groupInvitation',
      String(inviteId),
      `Invitation to join ${group?.name ?? 'a group'}`,
      `${(await ctx.db.get(inviterId))?.displayName ?? 'Someone'} invited you to ${group?.name ?? 'a group'}. Accept or decline from Groups.`,
    );
  }
  return inviteId;
}

const CHAT_RETENTION_OPTIONS: Record<number, true> = {
  86_400_000: true,
  604_800_000: true,
  2_592_000_000: true,
};
const CHAT_TEXT_LIMIT = 4_000;

function validateGroupIcon(icon: string | undefined) {
  if (icon === undefined) return;
  if (
    icon.startsWith('lucide:')
      ? !/^lucide:[A-Z][A-Za-z0-9]*$/.test(icon)
      : icon.startsWith('phosphor:')
        ? !/^phosphor:[A-Z][A-Za-z0-9]*$/.test(icon)
        : !icon.trim() ||
          icon.length > 16 ||
          Array.from(icon).some((char) => char.charCodeAt(0) <= 0x1f)
  )
    throw new Error('INVALID_GROUP_ICON');
}

function validateGroupMetadata(fields: {
  description?: string | null;
  startAt?: number | null;
  endAt?: number | null;
}) {
  if (
    (fields.description !== undefined &&
      fields.description !== null &&
      fields.description.length > 200) ||
    (fields.startAt !== undefined && fields.startAt !== null && !Number.isFinite(fields.startAt)) ||
    (fields.endAt !== undefined && fields.endAt !== null && !Number.isFinite(fields.endAt))
  )
    throw new Error('INVALID_GROUP');
}

export function createGroupRecord(ownerId: string, name: string, currency: string): Group {
  return createGroup(ownerId, name, currency);
}

export function inviteGroupMember(
  actorId: string,
  group: Group,
  members: readonly Membership[],
  email: string,
): { groupId: string; email: string } {
  requireAdmin(actorId, group.ownerId, members);
  if (!email.includes('@')) throw new Error('INVALID_EMAIL');
  return { groupId: group.id, email: email.trim().toLowerCase() };
}

export { changeMemberRole };

export const create = mutation({
  args: {
    name: v.string(),
    currency: v.string(),
    memberUsernames: v.array(v.string()),
    clientMutationId: v.optional(v.string()),
    clientId: v.optional(v.string()),
    memberPhones: v.optional(v.array(v.string())),
    icon: v.optional(v.string()),
    color: v.optional(v.string()),
    description: v.optional(v.string()),
    groupType: v.optional(v.string()),
    purpose: v.optional(v.string()),
    location: v.optional(v.string()),
    startAt: v.optional(v.number()),
    endAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireIdentity(ctx);
    assertClientId(args.clientId);
    const owner = await requireUser(ctx);
    if (!owner) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      owner._id,
      args.clientMutationId,
      'group.create',
    );
    if (replay.found) {
      const previousId = ctx.db.normalizeId('groups', String(replay.result));
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    await assertClientIdAvailable(args.clientId, () =>
      ctx.db
        .query('groups')
        .withIndex('by_clientId', (query) => query.eq('clientId', args.clientId!))
        .unique(),
    );
    if ((args.memberPhones?.length ?? 0) > 0 && owner.phoneVerificationTime === undefined)
      throw new Error('PHONE_UNVERIFIED');
    const currency = args.currency.toUpperCase();
    assertCurrency(currency);
    const name = args.name.trim();
    validateGroupIcon(args.icon);
    validateGroupMetadata(args);
    if (args.color !== undefined && !/^#[\da-f]{6}$/i.test(args.color))
      throw new Error('INVALID_GROUP_COLOR');
    if (!name) throw new Error('INVALID_GROUP');
    const now = Date.now();
    const groupId = await ctx.db.insert('groups', {
      ownerId: owner._id,
      clientId: args.clientId,
      name,
      currency,
      ...(args.icon === undefined ? {} : { icon: args.icon }),
      ...(args.color === undefined ? {} : { color: args.color }),
      description: args.description,
      groupType: args.groupType,
      purpose: args.purpose,
      location: args.location,
      startAt: args.startAt,
      endAt: args.endAt,
      balancesStatus: 'ready',
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert('groupMembers', {
      groupId,
      userId: owner._id,
      role: 'owner',
      joinedAt: now,
    });

    const ownerUsername = owner.username?.replace(/^@+/, '').trim().toLowerCase();
    const usernames = [
      ...new Set(
        args.memberUsernames.map((value) => value.replace(/^@+/, '').trim().toLowerCase()),
      ),
    ].filter((value) => value.length > 0 && value !== ownerUsername);
    for (const username of usernames) {
      const target = await ctx.db
        .query('users')
        .withIndex('by_username', (query) => query.eq('username', username))
        .unique();
      if (
        target &&
        (await ctx.db
          .query('groupMembers')
          .withIndex('by_group_user', (query) =>
            query.eq('groupId', groupId).eq('userId', target._id),
          )
          .unique())
      )
        continue;
      await createPendingInvite(
        ctx,
        groupId,
        owner._id,
        {
          username,
          ...(target
            ? {
                userId: target._id,
                ...(target.email === undefined ? {} : { email: target.email }),
              }
            : {}),
        },
        now,
      );
    }
    for (const phone of args.memberPhones ?? []) {
      const normalizedPhone = phone.replace(/[\s().-]/g, '');
      const ownerPhone = owner.phone?.replace(/[\s().-]/g, '');
      if (!normalizedPhone || normalizedPhone === ownerPhone) continue;
      const target = (
        await ctx.db
          .query('users')
          .withIndex('by_phone', (query) => query.eq('phone', normalizedPhone))
          .collect()
      ).find((candidate) => candidate.phoneVerificationTime !== undefined);
      if (
        target &&
        (await ctx.db
          .query('groupMembers')
          .withIndex('by_group_user', (query) =>
            query.eq('groupId', groupId).eq('userId', target._id),
          )
          .unique())
      )
        continue;
      await createPendingInvite(
        ctx,
        groupId,
        owner._id,
        {
          phone: normalizedPhone,
          ...(target
            ? {
                userId: target._id,
                ...(target.username === undefined ? {} : { username: target.username }),
                ...(target.email === undefined ? {} : { email: target.email }),
              }
            : {}),
        },
        now,
      );
    }
    const [group, memberships] = await Promise.all([
      ctx.db.get(groupId),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (query) => query.eq('groupId', groupId))
        .collect(),
    ]);
    const scopes = memberships.map((membership) => membership.userId);
    await publishMutationResult(
      ctx,
      owner._id,
      args.clientMutationId,
      'group.create',
      groupId,
      'groups',
      String(groupId),
      now,
      group,
      scopes,
    );
    for (const scopeUserId of scopes) {
      for (const member of memberships)
        await recordSyncChange(ctx, scopeUserId, 'groupMembers', String(member._id), now, member);
    }
    for (const member of memberships) {
      if (member.userId !== owner._id)
        await createNotification(
          ctx,
          member.userId,
          `group:${groupId}:joined`,
          'group',
          'group',
          String(groupId),
          `Added to ${name}`,
          'You can now add expenses and chat with the group.',
        );
    }
    return groupId;
  },
});

export const updateSettings = mutation({
  args: {
    groupId: v.id('groups'),
    name: v.optional(v.string()),
    icon: v.optional(v.union(v.string(), v.null())),
    color: v.optional(v.string()),
    messageRetentionMs: v.optional(v.union(v.number(), v.null())),
    description: v.optional(v.union(v.string(), v.null())),
    groupType: v.optional(v.union(v.string(), v.null())),
    purpose: v.optional(v.union(v.string(), v.null())),
    location: v.optional(v.union(v.string(), v.null())),
    startAt: v.optional(v.union(v.number(), v.null())),
    endAt: v.optional(v.union(v.number(), v.null())),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireUser(ctx);
    if (!actor) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      actor._id,
      args.clientMutationId,
      'group.update',
    );
    if (replay.found) {
      const previousId = ctx.db.normalizeId('groups', String(replay.result));
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    const [group, memberships] = await Promise.all([
      ctx.db.get(args.groupId),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
        .collect(),
    ]);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    const roles: Membership[] = memberships.map((member) => ({
      userId: String(member.userId),
      role: member.role,
    }));
    requireAdmin(actor._id, String(group.ownerId), roles);
    if (args.name !== undefined && !args.name.trim()) throw new Error('INVALID_GROUP');
    validateGroupMetadata(args);
    if (args.icon !== undefined && args.icon !== null) validateGroupIcon(args.icon);
    if (args.color !== undefined && !/^#[\da-f]{6}$/i.test(args.color))
      throw new Error('INVALID_GROUP_COLOR');
    if (
      args.messageRetentionMs !== undefined &&
      args.messageRetentionMs !== null &&
      !CHAT_RETENTION_OPTIONS[args.messageRetentionMs]
    )
      throw new Error('INVALID_MESSAGE_RETENTION');

    const updatedAt = Date.now();
    const patch = {
      ...(args.name === undefined ? {} : { name: args.name.trim() }),
      ...(args.icon === undefined ? {} : { icon: args.icon ?? undefined }),
      ...(args.color === undefined ? {} : { color: args.color }),
      ...(args.description === undefined ? {} : { description: args.description ?? undefined }),
      ...(args.groupType === undefined ? {} : { groupType: args.groupType ?? undefined }),
      ...(args.purpose === undefined ? {} : { purpose: args.purpose ?? undefined }),
      ...(args.location === undefined ? {} : { location: args.location ?? undefined }),
      ...(args.startAt === undefined ? {} : { startAt: args.startAt ?? undefined }),
      ...(args.endAt === undefined ? {} : { endAt: args.endAt ?? undefined }),
      ...(args.messageRetentionMs === undefined
        ? {}
        : { messageRetentionMs: args.messageRetentionMs ?? undefined }),
      updatedAt,
    };
    await ctx.db.patch(args.groupId, patch);

    // Re-time existing messages in bounded batches (a long history can't fit one mutation).
    if (args.messageRetentionMs !== undefined)
      await ctx.scheduler.runAfter(0, internal.groups.mutations.applyMessageRetention, {
        groupId: args.groupId,
        retentionMs: args.messageRetentionMs,
        cursor: null,
      });
    const updated = (await ctx.db.get(args.groupId)) ?? group;
    await publishMutationResult(
      ctx,
      actor._id,
      args.clientMutationId,
      'group.update',
      args.groupId,
      'groups',
      String(args.groupId),
      updatedAt,
      updated,
      memberships.map((member) => member.userId),
    );
    return args.groupId;
  },
});

export const setMemberRole = mutation({
  args: {
    groupId: v.id('groups'),
    memberUserId: v.id('users'),
    role: v.union(v.literal('admin'), v.literal('member')),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireUser(ctx);
    if (!actor) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      actor._id,
      args.clientMutationId,
      'group.setMemberRole',
    );
    if (replay.found) {
      const previousId = ctx.db.normalizeId('groupMembers', String(replay.result));
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    const [group, memberships] = await Promise.all([
      ctx.db.get(args.groupId),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
        .collect(),
    ]);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    const roles: Membership[] = memberships.map((member) => ({
      userId: String(member.userId),
      role: member.role,
    }));
    changeMemberRole(
      actor._id,
      {
        id: String(group._id),
        ownerId: String(group.ownerId),
        name: group.name,
        currency: group.currency,
        archivedAt: group.archivedAt,
      },
      roles,
      String(args.memberUserId),
      args.role,
    );
    const target = memberships.find(
      (member) => String(member.userId) === String(args.memberUserId),
    );
    if (!target) throw new Error('NOT_MEMBER');
    const updatedAt = Date.now();
    await ctx.db.patch(target._id, { role: args.role });
    const document = { ...target, role: args.role };
    await publishMutationResult(
      ctx,
      actor._id,
      args.clientMutationId,
      'group.setMemberRole',
      target._id,
      'groupMembers',
      String(target._id),
      updatedAt,
      document,
      memberships.map((member) => member.userId),
    );
    return target._id;
  },
});
/**
 * Hands the group to another current member in one step: they become the owner and the
 * previous owner stays on as an admin (and may then leave).
 */
export const transferOwnership = mutation({
  args: {
    groupId: v.id('groups'),
    newOwnerId: v.id('users'),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireUser(ctx);
    if (!actor) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      actor._id,
      args.clientMutationId,
      'group.transferOwnership',
    );
    if (replay.found) return args.groupId;
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    if (group.ownerId !== actor._id) throw new Error('INSUFFICIENT_PERMISSION');
    if (args.newOwnerId === actor._id) throw new Error('INVALID_OWNER');
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
      .collect();
    const next = memberships.find((member) => member.userId === args.newOwnerId);
    const previous = memberships.find((member) => member.userId === actor._id);
    if (!next) throw new Error('NOT_MEMBER');
    const updatedAt = Date.now();
    const scopes = memberships.map((member) => member.userId);
    await ctx.db.patch(args.groupId, { ownerId: args.newOwnerId, updatedAt });
    await ctx.db.patch(next._id, { role: 'owner' });
    for (const member of [next, previous]) {
      if (!member) continue;
      const role = member === next ? ('owner' as const) : ('admin' as const);
      if (member === previous) await ctx.db.patch(member._id, { role });
      for (const scopeUserId of scopes)
        await recordSyncChange(ctx, scopeUserId, 'groupMembers', String(member._id), updatedAt, {
          ...member,
          role,
        });
    }
    const updatedGroup = await ctx.db.get(args.groupId);
    await publishMutationResult(
      ctx,
      actor._id,
      args.clientMutationId,
      'group.transferOwnership',
      args.groupId,
      'groups',
      String(args.groupId),
      updatedAt,
      updatedGroup,
      scopes,
    );
    return args.groupId;
  },
});

export const addMember = mutation({
  args: { groupId: v.id('groups'), username: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireUser(ctx);
    if (!actor) throw new Error('AUTH_REQUIRED');
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
      .collect();
    requireAdmin(
      actor._id,
      String(group.ownerId),
      memberships.map((member) => ({ userId: String(member.userId), role: member.role })),
    );
    const username = args.username.replace(/^@+/, '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,32}$/.test(username)) throw new Error('INVALID_USERNAME');
    if (username === actor.username) throw new Error('SELF_INVITE');
    const target = await ctx.db
      .query('users')
      .withIndex('by_username', (query) => query.eq('username', username))
      .unique();
    if (target && memberships.some((member) => member.userId === target._id))
      throw new Error('ALREADY_MEMBER');
    await createPendingInvite(
      ctx,
      args.groupId,
      actor._id,
      {
        username,
        ...(target
          ? {
              userId: target._id,
              ...(target.email === undefined ? {} : { email: target.email }),
            }
          : {}),
      },
      Date.now(),
    );
    return null;
  },
});

export const respondToInvitation = mutation({
  args: {
    inviteId: v.id('groupInvites'),
    response: v.union(v.literal('accept'), v.literal('decline')),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const invite = await ctx.db.get(args.inviteId);
    if (!invite) return null;
    const username = user.username?.replace(/^@+/, '').trim().toLowerCase();
    const email = user.email?.trim().toLowerCase();
    const phone = user.phone?.replace(/[\s().-]/g, '');
    const invitationUsername = invite.inviteeUsername?.replace(/^@+/, '').trim().toLowerCase();
    const invitationEmail = invite.inviteeEmail.trim().toLowerCase();
    const invitationPhone = invite.inviteePhone?.replace(/[\s().-]/g, '');
    const isRecipient =
      invite.inviteeUserId !== undefined
        ? invite.inviteeUserId === user._id
        : (Boolean(username) && invitationUsername === username) ||
          (user.emailVerificationTime !== undefined &&
            Boolean(email) &&
            Boolean(invitationEmail) &&
            invitationEmail === email) ||
          (user.phoneVerificationTime !== undefined && Boolean(phone) && invitationPhone === phone);
    if (!isRecipient) throw new Error('INVITATION_NOT_FOUND');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.respondToInvitation',
    );
    if (replay.found) {
      if (replay.result === null) return null;
      const previousGroupId = ctx.db.normalizeId('groups', String(replay.result));
      return previousGroupId ?? null;
    }
    if (invite.status !== 'pending')
      return invite.status === 'accepted' && args.response === 'accept' ? invite.groupId : null;
    const group = await ctx.db.get(invite.groupId);
    if (!group || group.archivedAt !== undefined) return null;
    const now = Date.now();
    if (args.response === 'decline') {
      await ctx.db.patch(invite._id, { status: 'declined' });
      const declined = await ctx.db.get(invite._id);
      await recordSyncChange(
        ctx,
        invite.inviterId,
        'groupInvites',
        String(invite._id),
        now,
        declined,
      );
      await recordSyncChange(ctx, user._id, 'groupInvites', String(invite._id), now, declined);
      await createNotification(
        ctx,
        invite.inviterId,
        `group-invitation:${invite._id}:declined`,
        'group',
        'group',
        String(group._id),
        `${user.displayName ?? user.name ?? 'A user'} declined your invitation`,
        `They won’t be joining ${group.name}.`,
      );
      await publishMutationResult(
        ctx,
        user._id,
        args.clientMutationId,
        'group.respondToInvitation',
        null,
        'groupInvites',
        String(invite._id),
        now,
        declined,
        [invite.inviterId],
      );
      return null;
    }
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (query) => query.eq('groupId', group._id))
      .collect();
    let membership = memberships.find((member) => member.userId === user._id);
    const joinedNow = !membership;
    if (!membership) {
      const membershipId = await ctx.db.insert('groupMembers', {
        groupId: group._id,
        userId: user._id,
        role: 'member',
        joinedAt: now,
      });
      membership = (await ctx.db.get(membershipId)) ?? undefined;
    }
    await ctx.db.patch(invite._id, { status: 'accepted' });
    await ctx.db.patch(group._id, { updatedAt: now });
    const [acceptedInvite, updatedGroup] = await Promise.all([
      ctx.db.get(invite._id),
      ctx.db.get(group._id),
    ]);
    const scopes = [...new Set([...memberships.map((member) => member.userId), user._id])];
    if (membership) {
      for (const scopeUserId of scopes)
        await recordSyncChange(
          ctx,
          scopeUserId,
          'groupMembers',
          String(membership._id),
          now,
          membership,
        );
    }
    for (const scopeUserId of scopes)
      await recordSyncChange(ctx, scopeUserId, 'groups', String(group._id), now, updatedGroup);
    for (const scopeUserId of [user._id, invite.inviterId])
      await recordSyncChange(
        ctx,
        scopeUserId,
        'groupInvites',
        String(invite._id),
        now,
        acceptedInvite,
      );
    await createNotification(
      ctx,
      invite.inviterId,
      `group-invitation:${invite._id}:accepted`,
      'group',
      'group',
      String(group._id),
      `${user.displayName ?? user.name ?? 'A user'} accepted your invitation`,
      `They’re now a member of ${group.name}.`,
    );
    if (joinedNow)
      await announceMemberJoined(
        ctx,
        group,
        user,
        memberships.map((member) => member.userId).filter((id) => id !== invite.inviterId),
        now,
      );
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.respondToInvitation',
      group._id,
      'groups',
      String(group._id),
      now,
      updatedGroup,
      scopes,
    );
    return group._id;
  },
});

async function hashInvitationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const INVITATION_LINK_DEFAULT_EXPIRY_MS = 7 * 86_400_000;
const INVITATION_LINK_EXPIRY_OPTIONS = [86_400_000, 7 * 86_400_000, 30 * 86_400_000] as const;

export const createInvitationLink = mutation({
  args: {
    groupId: v.id('groups'),
    expiresInMs: v.optional(
      v.union(
        v.literal(INVITATION_LINK_EXPIRY_OPTIONS[0]),
        v.literal(INVITATION_LINK_EXPIRY_OPTIONS[1]),
        v.literal(INVITATION_LINK_EXPIRY_OPTIONS[2]),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await requireUser(ctx);
    if (!actor) throw new Error('AUTH_REQUIRED');
    const [group, memberships] = await Promise.all([
      ctx.db.get(args.groupId),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
        .collect(),
    ]);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    requireAdmin(
      actor._id,
      String(group.ownerId),
      memberships.map((member) => ({ userId: String(member.userId), role: member.role })),
    );
    const now = Date.now();
    const expiresAt = now + (args.expiresInMs ?? INVITATION_LINK_DEFAULT_EXPIRY_MS);
    const activeLinks = await ctx.db
      .query('groupInvitationLinks')
      .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
      .collect();
    for (const link of activeLinks)
      if (link.revokedAt === undefined && link.expiresAt > now)
        await ctx.db.patch(link._id, { revokedAt: now });
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    await ctx.db.insert('groupInvitationLinks', {
      groupId: args.groupId,
      creatorId: actor._id,
      tokenHash: await hashInvitationToken(token),
      expiresAt,
      createdAt: now,
    });
    return { token, expiresAt };
  },
});

export const revokeInvitationLink = mutation({
  args: { groupId: v.id('groups') },
  handler: async (ctx, args) => {
    const actor = await requireUser(ctx);
    if (!actor) throw new Error('AUTH_REQUIRED');
    const [group, memberships] = await Promise.all([
      ctx.db.get(args.groupId),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
        .collect(),
    ]);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    requireAdmin(
      actor._id,
      String(group.ownerId),
      memberships.map((member) => ({ userId: String(member.userId), role: member.role })),
    );
    const now = Date.now();
    const links = await ctx.db
      .query('groupInvitationLinks')
      .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
      .collect();
    for (const link of links)
      if (link.revokedAt === undefined) await ctx.db.patch(link._id, { revokedAt: now });
    return null;
  },
});

export const joinByInvitationLink = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    if (!/^[\da-f]{64}$/.test(args.token)) return null;
    const tokenHash = await hashInvitationToken(args.token);
    const link = await ctx.db
      .query('groupInvitationLinks')
      .withIndex('by_token_hash', (query) => query.eq('tokenHash', tokenHash))
      .unique();
    if (!link || link.revokedAt !== undefined || link.expiresAt <= Date.now()) return null;
    const group = await ctx.db.get(link.groupId);
    if (!group || group.archivedAt !== undefined) return null;
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (query) => query.eq('groupId', group._id))
      .collect();
    if (memberships.some((member) => member.userId === user._id)) return group._id;
    const now = Date.now();
    const memberId = await ctx.db.insert('groupMembers', {
      groupId: group._id,
      userId: user._id,
      role: 'member',
      joinedAt: now,
    });
    await ctx.db.patch(group._id, { updatedAt: now });
    const [membership, updatedGroup] = await Promise.all([
      ctx.db.get(memberId),
      ctx.db.get(group._id),
    ]);
    const scopes = [...new Set([...memberships.map((member) => member.userId), user._id])];
    for (const scopeUserId of scopes) {
      await recordSyncChange(ctx, scopeUserId, 'groupMembers', String(memberId), now, membership);
      await recordSyncChange(ctx, scopeUserId, 'groups', String(group._id), now, updatedGroup);
    }
    await announceMemberJoined(
      ctx,
      group,
      user,
      memberships.map((member) => member.userId),
      now,
    );
    return group._id;
  },
});

/**
 * Moves a member out of a group. Refuses while they have an unsettled balance, so a debt can
 * never be orphaned. History keeps their name through formerGroupMembers.
 */
async function departMember(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  memberships: Doc<'groupMembers'>[],
  target: Doc<'groupMembers'>,
  actor: Doc<'users'>,
  kind: 'member.left' | 'member.removed',
): Promise<void> {
  const balance = (await groupBalances(ctx, group._id, group.currency))[target.userId] ?? 0n;
  if (balance !== 0n)
    throw new ConvexError({
      code: 'OUTSTANDING_BALANCE',
      balanceMinor: String(balance),
      currency: group.currency,
    });
  const now = Date.now();
  await ctx.db.delete(target._id);
  await ctx.db.insert('formerGroupMembers', {
    groupId: group._id,
    userId: target.userId,
    role: target.role,
    joinedAt: target.joinedAt,
    leftAt: now,
    ...(kind === 'member.removed' ? { removedBy: actor._id } : {}),
  });
  await ctx.db.patch(group._id, { updatedAt: now });
  const targetUser = await ctx.db.get(target.userId);
  const name = targetUser?.displayName ?? targetUser?.name ?? 'A member';
  await recordLedgerEvent(ctx, {
    groupId: group._id,
    actorId: actor._id,
    kind,
    entityType: 'member',
    entityId: String(target.userId),
    summary: kind === 'member.left' ? `${name} left` : `${name} was removed`,
    createdAt: now,
  });
  const updatedGroup = await ctx.db.get(group._id);
  const scopes = [...new Set(memberships.map((member) => member.userId))];
  for (const scopeUserId of scopes) {
    await recordSyncChange(
      ctx,
      scopeUserId,
      'groupMembers',
      String(target._id),
      now,
      undefined,
      now,
    );
    if (scopeUserId === target.userId)
      await recordSyncChange(ctx, scopeUserId, 'groups', String(group._id), now, undefined, now);
    else await recordSyncChange(ctx, scopeUserId, 'groups', String(group._id), now, updatedGroup);
  }
  if (kind === 'member.removed')
    await createNotification(
      ctx,
      target.userId,
      `group:${group._id}:removed:${now}`,
      'group',
      'group',
      String(group._id),
      `Removed from ${group.name}`,
      'Your balance in this group was settled, so nothing is left to pay.',
    );
  for (const member of memberships) {
    if (member.userId === target.userId || member.userId === actor._id) continue;
    await createNotification(
      ctx,
      member.userId,
      `group:${group._id}:${kind}:${target.userId}:${now}`,
      'group',
      'group',
      String(group._id),
      kind === 'member.left'
        ? `${name} left ${group.name}`
        : `${name} was removed from ${group.name}`,
      'Their past expenses stay in the group history.',
    );
  }
}

export const removeMember = mutation({
  args: { groupId: v.id('groups'), memberUserId: v.id('users') },
  handler: async (ctx, args) => {
    const actor = await requireUser(ctx);
    if (!actor) throw new Error('AUTH_REQUIRED');
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
      .collect();
    requireAdmin(
      actor._id,
      String(group.ownerId),
      memberships.map((member) => ({ userId: String(member.userId), role: member.role })),
    );
    if (args.memberUserId === group.ownerId) throw new Error('CANNOT_REMOVE_OWNER');
    const target = memberships.find((member) => member.userId === args.memberUserId);
    if (!target) throw new Error('NOT_MEMBER');
    await departMember(ctx, group, memberships, target, actor, 'member.removed');
    return target._id;
  },
});

/** Lets a member leave once their balance is settled. The owner must hand over the group first. */
export const leaveGroup = mutation({
  args: { groupId: v.id('groups') },
  handler: async (ctx, args) => {
    const actor = await requireUser(ctx);
    if (!actor) throw new Error('AUTH_REQUIRED');
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    if (group.ownerId === actor._id) throw new Error('OWNER_CANNOT_LEAVE');
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
      .collect();
    const target = memberships.find((member) => member.userId === actor._id);
    if (!target) throw new Error('NOT_MEMBER');
    await departMember(ctx, group, memberships, target, actor, 'member.left');
    return target._id;
  },
});

/** Sending ends typing and implies the sender has read everything before their message. */
async function afterChatSend(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  userId: Id<'users'>,
  createdAt: number,
) {
  const scope = { type: 'group' as const, id: groupId };
  await ctx.db.patch(groupId, { lastChatMessageAt: createdAt });
  await clearTyping(ctx, scope, userId);
  await advanceReadPointer(ctx, scope, userId, createdAt);
  await trackUsage(ctx, userId, 'chat.group_message');
  await trackGroupActivity(ctx, groupId);
}

async function liveChatMessageForMember(
  ctx: MutationCtx,
  messageId: Id<'groupMessages'>,
  userId: Id<'users'>,
) {
  const message = await ctx.db.get(messageId);
  if (!message || (message.expiresAt !== undefined && message.expiresAt <= Date.now()))
    throw new Error('MESSAGE_UNAVAILABLE');
  const group = await ctx.db.get(message.groupId);
  if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
  const membership = await ctx.db
    .query('groupMembers')
    .withIndex('by_group_user', (query) =>
      query.eq('groupId', message.groupId).eq('userId', userId),
    )
    .unique();
  if (!membership) throw new Error('NOT_MEMBER');
  return { message, membership };
}

/** Admins and owners may pin any message; members may pin or unpin their own. */
export const setChatMessagePinned = mutation({
  args: { messageId: v.id('groupMessages'), pinned: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { message, membership } = await liveChatMessageForMember(ctx, args.messageId, user._id);
    if (!isGroupAdmin(membership.role) && message.senderId !== user._id)
      throw new Error('INSUFFICIENT_PERMISSION');
    if (!args.pinned) {
      if (message.pinnedAt !== undefined)
        await ctx.db.patch(message._id, { pinnedAt: undefined, pinnedBy: undefined });
      return { pinned: false as const };
    }
    if (message.pinnedAt !== undefined) return { pinned: true as const };
    const pins = await ctx.db
      .query('groupMessages')
      .withIndex('by_group_pinnedAt', (query) =>
        query.eq('groupId', message.groupId).gt('pinnedAt', 0),
      )
      .take(CHAT_PIN_LIMIT);
    if (pins.length >= CHAT_PIN_LIMIT) throw new Error('PIN_LIMIT_REACHED');
    await ctx.db.patch(message._id, { pinnedAt: Date.now(), pinnedBy: user._id });
    return { pinned: true as const };
  },
});

/** One reaction per member per message; choosing the same emoji again removes it. */
export const toggleChatReaction = mutation({
  args: { messageId: v.id('groupMessages'), emoji: chatReactionEmoji },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { message } = await liveChatMessageForMember(ctx, args.messageId, user._id);
    const existing = await ctx.db
      .query('groupMessageReactions')
      .withIndex('by_message_user', (query) =>
        query.eq('messageId', message._id).eq('userId', user._id),
      )
      .unique();
    if (existing?.emoji === args.emoji) {
      await ctx.db.delete(existing._id);
      return { active: false as const, emoji: null };
    }
    if (existing) await ctx.db.patch(existing._id, { emoji: args.emoji, createdAt: Date.now() });
    else
      await ctx.db.insert('groupMessageReactions', {
        messageId: message._id,
        groupId: message.groupId,
        userId: user._id,
        emoji: args.emoji,
        createdAt: Date.now(),
      });
    return { active: true as const, emoji: args.emoji };
  },
});

// Chat bypasses the offline finance outbox so message authorization and attachment expiry stay server-owned.
export const createChatUploadUrl = mutation({
  args: { groupId: v.id('groups') },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (query) =>
        query.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
    return ctx.storage.generateUploadUrl();
  },
});

export const sendChatText = mutation({
  args: { groupId: v.id('groups'), text: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (query) =>
        query.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
    const text = args.text.trim();
    if (!text || text.length > CHAT_TEXT_LIMIT) throw new Error('INVALID_CHAT_TEXT');
    const now = Date.now();
    const expiresAt = group.messageRetentionMs ? now + group.messageRetentionMs : undefined;
    const messageId = await ctx.db.insert('groupMessages', {
      groupId: args.groupId,
      senderId: user._id,
      kind: 'text',
      text,
      createdAt: now,
      expiresAt,
    });
    if (expiresAt !== undefined)
      await ctx.scheduler.runAt(expiresAt, internal.groups.mutations.deleteExpiredMessage, {
        messageId,
      });
    await afterChatSend(ctx, args.groupId, user._id, now);
    await maybeScheduleFinaiReply(
      ctx,
      { type: 'group', id: args.groupId, expiresAt },
      user._id,
      String(messageId),
      text,
      now,
    );
    return messageId;
  },
});

export const sendBillAttachment = mutation({
  args: { groupId: v.id('groups'), storageId: v.id('_storage') },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (query) =>
        query.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
    if (await storageInUse(ctx, args.storageId)) throw new Error('BILL_IMAGE_ALREADY_ATTACHED');
    const metadata = await ctx.db.system.get('_storage', args.storageId);
    if (!metadata) return null;
    const mimeType = validateBillImageMetadata(metadata);
    if (!mimeType) {
      await deleteStorageIfUnused(ctx, args.storageId);
      return null;
    }
    const now = Date.now();
    const expiresAt = group.messageRetentionMs ? now + group.messageRetentionMs : undefined;
    const messageId = await ctx.db.insert('groupMessages', {
      groupId: args.groupId,
      senderId: user._id,
      kind: 'bill',
      storageId: args.storageId,
      mimeType,
      size: metadata.size,
      createdAt: now,
      expiresAt,
    });
    await trackUpload(ctx, user._id, metadata.size);
    if (expiresAt !== undefined)
      await ctx.scheduler.runAt(expiresAt, internal.groups.mutations.deleteExpiredMessage, {
        messageId,
      });
    await afterChatSend(ctx, args.groupId, user._id, now);
    return messageId;
  },
});

/** Attaches an uploaded voice clip to the group chat (members only; follows group retention). */
export const sendVoiceMessage = mutation({
  args: { groupId: v.id('groups'), storageId: v.id('_storage'), durationMs: v.number() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (query) =>
        query.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
    if (await storageInUse(ctx, args.storageId)) throw new Error('VOICE_ALREADY_ATTACHED');
    const metadata = await ctx.db.system.get('_storage', args.storageId);
    const mimeType = metadata ? validateVoiceMetadata(metadata) : null;
    if (!metadata || !mimeType || !validVoiceDuration(args.durationMs)) {
      if (metadata) await deleteStorageIfUnused(ctx, args.storageId);
      throw new Error('INVALID_VOICE_MESSAGE');
    }
    const now = Date.now();
    const expiresAt = group.messageRetentionMs ? now + group.messageRetentionMs : undefined;
    const messageId = await ctx.db.insert('groupMessages', {
      groupId: args.groupId,
      senderId: user._id,
      kind: 'audio',
      storageId: args.storageId,
      mimeType,
      size: metadata.size,
      durationMs: Math.round(args.durationMs),
      createdAt: now,
      expiresAt,
    });
    await trackUpload(ctx, user._id, metadata.size);
    if (expiresAt !== undefined)
      await ctx.scheduler.runAt(expiresAt, internal.groups.mutations.deleteExpiredMessage, {
        messageId,
      });
    await afterChatSend(ctx, args.groupId, user._id, now);
    return messageId;
  },
});

/** Messages re-timed per batch when a group's disappearing-message setting changes. */
const RETENTION_BATCH = 200;

/**
 * Applies a group's retention to its existing messages, oldest first, one batch at a time.
 * Stops if the setting changed again meanwhile (the newer run takes over).
 */
export const applyMessageRetention = internalMutation({
  args: {
    groupId: v.id('groups'),
    retentionMs: v.union(v.number(), v.null()),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const group = await ctx.db.get(args.groupId);
    if (!group || (group.messageRetentionMs ?? null) !== args.retentionMs) return;
    const page = await ctx.db
      .query('groupMessages')
      .withIndex('by_group_createdAt', (query) => query.eq('groupId', args.groupId))
      .paginate({ numItems: RETENTION_BATCH, cursor: args.cursor });
    for (const message of page.page) {
      const expiresAt =
        args.retentionMs === null ? undefined : message.createdAt + args.retentionMs;
      await ctx.db.patch(message._id, { expiresAt });
      if (expiresAt !== undefined)
        await ctx.scheduler.runAt(
          Math.max(Date.now(), expiresAt),
          internal.groups.mutations.deleteExpiredMessage,
          { messageId: message._id },
        );
    }
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.groups.mutations.applyMessageRetention, {
        ...args,
        cursor: page.continueCursor,
      });
  },
});

export const deleteExpiredMessage = internalMutation({
  args: { messageId: v.id('groupMessages') },
  handler: async (ctx, { messageId }) => {
    const message = await ctx.db.get(messageId);
    if (!message || message.expiresAt === undefined) return;
    const group = await ctx.db.get(message.groupId);
    const currentExpiresAt = !group
      ? message.expiresAt
      : group.messageRetentionMs == null
        ? undefined
        : message.createdAt + group.messageRetentionMs;
    if (currentExpiresAt !== message.expiresAt) {
      await ctx.db.patch(messageId, { expiresAt: currentExpiresAt });
      if (currentExpiresAt !== undefined)
        await ctx.scheduler.runAt(
          Math.max(Date.now(), currentExpiresAt),
          internal.groups.mutations.deleteExpiredMessage,
          { messageId },
        );
      return;
    }
    if (message.expiresAt > Date.now()) {
      await ctx.scheduler.runAt(message.expiresAt, internal.groups.mutations.deleteExpiredMessage, {
        messageId,
      });
      return;
    }
    const reads = await ctx.db
      .query('groupMessageReads')
      .withIndex('by_message_user', (query) => query.eq('messageId', messageId))
      .collect();
    const reactions = await ctx.db
      .query('groupMessageReactions')
      .withIndex('by_message_user', (query) => query.eq('messageId', messageId))
      .collect();
    await Promise.all([...reads, ...reactions].map((row) => ctx.db.delete(row._id)));
    await ctx.db.delete(messageId);
    if (message.storageId) await deleteStorageIfUnused(ctx, message.storageId);
  },
});

export const addExpense = mutation({
  args: {
    groupId: v.id('groups'),
    accountId: v.optional(v.id('accounts')),
    title: v.string(),
    amountMinor: v.int64(),
    currency: v.string(),
    occurredAt: v.number(),
    categoryId: v.optional(v.id('categories')),
    merchant: v.optional(v.string()),
    note: v.optional(v.string()),
    participants: v.array(
      v.object({
        userId: v.id('users'),
        amountMinor: v.int64(),
        method: participantMethodValidator,
        basisValue: v.optional(v.string()),
      }),
    ),
    /** Who paid. Omitted: the creator paid the full amount. */
    payers: v.optional(v.array(v.object({ userId: v.id('users'), amountMinor: v.int64() }))),
    /** Line items; required (non-empty) for the `itemized` split method. */
    items: v.optional(v.array(lineItemValidator)),
    clientMutationId: v.optional(v.string()),
    clientId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    assertClientId(args.clientId);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.addExpense',
    );
    if (replay.found) {
      const previousId = ctx.db.normalizeId('transactions', String(replay.result));
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    await assertClientIdAvailable(args.clientId, () =>
      ctx.db
        .query('transactions')
        .withIndex('by_clientId', (query) => query.eq('clientId', args.clientId!))
        .unique(),
    );
    if (args.amountMinor <= 0n || !args.title.trim()) throw new Error('INVALID_AMOUNT');
    const group = await ctx.db.get(args.groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_ARCHIVED');
    const currency = args.currency.toUpperCase();
    assertCurrency(currency);
    if (currency !== group.currency) throw new Error('CURRENCY_MISMATCH');
    if (args.categoryId !== undefined) {
      const category = await ctx.db.get(args.categoryId);
      if (!category || category.ownerId !== user._id || category.archivedAt !== undefined)
        throw new Error('INVALID_CATEGORY');
    }
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (query) =>
        query.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
    const nextPayers: { userId: Id<'users'>; amountMinor: bigint }[] = args.payers
      ? args.payers
      : [{ userId: user._id, amountMinor: args.amountMinor }];
    if (args.payers) {
      if (
        !args.payers.length ||
        new Set(args.payers.map((payer) => payer.userId)).size !== args.payers.length ||
        args.payers.some((payer) => payer.amountMinor < 0n) ||
        args.payers.reduce((sum, payer) => sum + payer.amountMinor, 0n) !== args.amountMinor
      )
        throw new Error('INVALID_SPLIT');
      for (const payer of args.payers) {
        const payerMembership = await ctx.db
          .query('groupMembers')
          .withIndex('by_group_user', (query) =>
            query.eq('groupId', args.groupId).eq('userId', payer.userId),
          )
          .unique();
        if (!payerMembership) throw new Error('NOT_MEMBER');
      }
    }
    const ownerPaid = nextPayers
      .filter((payer) => payer.userId === user._id)
      .reduce((sum, payer) => sum + payer.amountMinor, 0n);
    if (args.accountId !== undefined) {
      const account = await ctx.db.get(args.accountId);
      if (!account) throw new Error('AUTH_REQUIRED');
      if (account.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
      if (currency !== account.currency || account.archivedAt !== undefined)
        throw new Error('CURRENCY_MISMATCH');
    } else if (ownerPaid > 0n) {
      throw new Error('CURRENCY_MISMATCH');
    }
    const items = splitLineItems(
      normalizeLineItems(args.items ?? [], args.amountMinor),
      args.participants,
    );
    assertParticipantSplit(args.amountMinor, args.participants, items);
    for (const participant of args.participants) {
      const participantMembership = await ctx.db
        .query('groupMembers')
        .withIndex('by_group_user', (query) =>
          query.eq('groupId', args.groupId).eq('userId', participant.userId),
        )
        .unique();
      if (!participantMembership) throw new Error('NOT_MEMBER');
    }
    const now = Date.now();
    const transactionId = await ctx.db.insert('transactions', {
      ownerId: user._id,
      clientId: args.clientId,
      ...(args.accountId !== undefined ? { accountId: args.accountId } : {}),
      type: 'expense',
      amountMinor: args.amountMinor,
      ...(ownerPaid !== args.amountMinor ? { accountAmountMinor: ownerPaid } : {}),
      currency,
      groupId: args.groupId,
      title: args.title.trim(),
      categoryId: args.categoryId,
      merchant: args.merchant,
      note: args.note?.trim() || undefined,
      occurredAt: args.occurredAt,
      ...(items.length ? { items } : {}),
      status: 'posted',
      createdAt: now,
      updatedAt: now,
    });
    for (const payer of nextPayers) {
      await ctx.db.insert('expensePayers', {
        transactionId,
        userId: payer.userId,
        amountMinor: payer.amountMinor,
      });
    }
    for (const participant of args.participants) {
      await ctx.db.insert('expenseParticipants', {
        transactionId,
        userId: participant.userId,
        amountMinor: participant.amountMinor,
        method: participant.method,
        ...(participant.basisValue === undefined ? {} : { basisValue: participant.basisValue }),
      });
    }
    await ctx.db.patch(args.groupId, { updatedAt: now });
    const deltas = calculateNetBalances(nextPayers, args.participants, []);
    if (group.balancesStatus === 'ready') {
      await applyGroupBalanceDeltas(ctx, args.groupId, deltas);
    }
    await recordLedgerEvent(ctx, {
      groupId: args.groupId,
      actorId: user._id,
      kind: 'expense.created',
      entityType: 'transaction',
      entityId: String(transactionId),
      summary: args.title.trim(),
      balanceDeltas: deltas,
      version: 1,
      createdAt: now,
    });
    const [transaction, payers, participants, groupMembers] = await Promise.all([
      ctx.db.get(transactionId),
      ctx.db
        .query('expensePayers')
        .withIndex('by_transaction', (query) => query.eq('transactionId', transactionId))
        .collect(),
      ctx.db
        .query('expenseParticipants')
        .withIndex('by_transaction', (query) => query.eq('transactionId', transactionId))
        .collect(),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (query) => query.eq('groupId', args.groupId))
        .collect(),
    ]);
    await applyTransactionBalanceDelta(ctx, null, transaction);
    const scopes = groupMembers.map((member) => member.userId);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.addExpense',
      transactionId,
      'transactions',
      String(transactionId),
      now,
      transaction,
      scopes,
    );
    for (const scopeUserId of scopes) {
      for (const payer of payers)
        await recordSyncChange(ctx, scopeUserId, 'expensePayers', String(payer._id), now, payer);
      for (const participant of participants)
        await recordSyncChange(
          ctx,
          scopeUserId,
          'expenseParticipants',
          String(participant._id),
          now,
          participant,
        );
      await recordSyncChange(ctx, scopeUserId, 'groups', String(args.groupId), now, {
        ...group,
        updatedAt: now,
        _id: args.groupId,
      });
    }
    for (const participant of args.participants) {
      if (participant.userId !== user._id)
        await createNotification(
          ctx,
          participant.userId,
          `split:${transactionId}`,
          'split',
          'group',
          String(args.groupId),
          `New expense in ${group.name}`,
          args.title.trim(),
        );
    }
    return transactionId;
  },
});

const splitParticipantValidator = v.object({
  userId: v.id('users'),
  amountMinor: v.int64(),
  method: participantMethodValidator,
  basisValue: v.optional(v.string()),
});

type SplitParticipantInput = {
  userId: Id<'users'>;
  amountMinor: bigint;
  method: ParticipantSplitMethod;
  basisValue?: string;
};

/**
 * Items as stored for a split: `participantIds` only mean something for an itemized split,
 * so other methods keep the items as a plain breakdown.
 */
function splitLineItems<Item extends { participantIds?: Id<'users'>[] }>(
  items: readonly Item[],
  participants: readonly { method: ParticipantSplitMethod }[],
): Item[] {
  if (participants[0]?.method === 'itemized') return [...items];
  return items.map(({ participantIds: _participantIds, ...item }) => item as Item);
}

/**
 * Validates participant rows against the total. `equal` and `itemized` rows carry no
 * basisValue; `itemized` rows must equal the allocation of `items` (each item shared equally
 * by its participants), which therefore must be non-empty.
 */
function assertParticipantSplit(
  amountMinor: bigint,
  participants: readonly SplitParticipantInput[],
  items: readonly { amountMinor: bigint; participantIds?: readonly string[] }[] = [],
) {
  const method = participants[0]?.method;
  const withoutBasis = method === 'equal' || method === 'itemized';
  if (
    !method ||
    new Set(participants.map((item) => item.userId)).size !== participants.length ||
    participants.some(
      (item) =>
        item.method !== method ||
        item.amountMinor < 0n ||
        (withoutBasis ? item.basisValue !== undefined : !/^\d+$/.test(item.basisValue ?? '')),
    ) ||
    participants.reduce((sum, item) => sum + item.amountMinor, 0n) !== amountMinor
  )
    throw new Error('INVALID_SPLIT');
  if (method === 'itemized') {
    if (!items.length || !matchesItemizedAllocation(amountMinor, participants, items))
      throw new Error('INVALID_SPLIT');
    return;
  }
  if (
    !matchesAllocation(
      amountMinor,
      participants,
      method,
      method === 'equal' ? undefined : participants.map((item) => BigInt(item.basisValue!)),
    )
  )
    throw new Error('INVALID_SPLIT');
}

/** Patches rows matched by user, inserts new users and deletes dropped ones. */
async function replaceRows<
  Row extends { userId: Id<'users'> },
  Next extends { userId: Id<'users'> },
>(
  existingRows: readonly Row[],
  nextRows: readonly Next[],
  update: (existing: Row, next: Next) => Promise<unknown>,
  insert: (next: Next) => Promise<unknown>,
  remove: (row: Row) => Promise<unknown>,
): Promise<Row[]> {
  const remaining = new Map(existingRows.map((row) => [row.userId, row]));
  for (const next of nextRows) {
    const existing = remaining.get(next.userId);
    if (existing) {
      await update(existing, next);
      remaining.delete(next.userId);
    } else await insert(next);
  }
  for (const row of remaining.values()) await remove(row);
  return [...remaining.values()];
}

/**
 * Edits a group expense. The creator or a group admin may edit. Balances are recomputed and
 * existing settlements stay as real payments, so a lowered share becomes a credit. Affected
 * members are notified and the change is recorded in the ledger trail.
 */
export const updateExpense = mutation({
  args: {
    transactionId: v.id('transactions'),
    accountId: v.optional(v.id('accounts')),
    title: v.string(),
    amountMinor: v.int64(),
    currency: v.string(),
    occurredAt: v.number(),
    categoryId: v.optional(v.id('categories')),
    merchant: v.optional(v.string()),
    note: v.optional(v.string()),
    participants: v.array(splitParticipantValidator),
    /**
     * Line items. Omitted: existing items are kept while they still add up to the new amount
     * (an itemized split then reuses them); `[]` clears them.
     */
    items: v.optional(v.array(lineItemValidator)),
    /** Who paid. Omitted: existing payers are scaled to the new total. */
    payers: v.optional(v.array(v.object({ userId: v.id('users'), amountMinor: v.int64() }))),
    /** Version the client edited; a mismatch means someone else changed the expense. */
    expectedVersion: v.optional(v.number()),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.updateExpense',
    );
    if (replay.found) {
      const previousId = ctx.db.normalizeId('transactions', String(replay.result));
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    const transaction = await ctx.db.get(args.transactionId);
    if (
      !transaction ||
      !transaction.groupId ||
      transaction.type !== 'expense' ||
      transaction.deletedAt !== undefined ||
      transaction.status !== 'posted'
    )
      throw new Error('INSUFFICIENT_PERMISSION');
    const groupId = ctx.db.normalizeId('groups', transaction.groupId);
    if (!groupId) throw new Error('INSUFFICIENT_PERMISSION');
    const [group, members, payers, previousParticipants] = await Promise.all([
      ctx.db.get(groupId),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .collect(),
      ctx.db
        .query('expensePayers')
        .withIndex('by_transaction', (q) => q.eq('transactionId', args.transactionId))
        .collect(),
      ctx.db
        .query('expenseParticipants')
        .withIndex('by_transaction', (q) => q.eq('transactionId', args.transactionId))
        .collect(),
    ]);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_ARCHIVED');
    const editor = members.find((member) => member.userId === user._id);
    if (!editor) throw new Error('NOT_MEMBER');
    const isCreator = transaction.ownerId === user._id;
    if (!isCreator && !isGroupAdmin(editor.role)) throw new Error('INSUFFICIENT_PERMISSION');
    const currentVersion = transaction.version ?? 1;
    if (args.expectedVersion !== undefined && args.expectedVersion !== currentVersion)
      throw new Error('TRANSACTION_CHANGED');
    // Only the creator can move the expense to another of their own accounts.
    if (!isCreator && args.accountId !== transaction.accountId)
      throw new Error('INSUFFICIENT_PERMISSION');
    const currency = args.currency.toUpperCase();
    assertCurrency(currency);
    if (currency !== group.currency) throw new Error('CURRENCY_MISMATCH');
    if (args.amountMinor <= 0n || !args.title.trim()) throw new Error('INVALID_AMOUNT');
    if (!Number.isSafeInteger(args.occurredAt) || args.occurredAt <= 0)
      throw new Error('INVALID_TRANSACTION');
    if (args.categoryId !== undefined && args.categoryId !== transaction.categoryId) {
      const category = await ctx.db.get(args.categoryId);
      if (
        !category ||
        category.ownerId !== transaction.ownerId ||
        category.archivedAt !== undefined
      )
        throw new Error('INVALID_CATEGORY');
    }
    const items = splitLineItems(
      args.items !== undefined
        ? normalizeLineItems(args.items, args.amountMinor)
        : (keptLineItems(transaction.items, args.amountMinor) ?? []),
      args.participants,
    );
    assertParticipantSplit(args.amountMinor, args.participants, items);
    // Current members, plus anyone already on this expense (e.g. a member who has left).
    const allowedIds = new Set<string>([
      ...members.map((member) => member.userId),
      ...previousParticipants.map((participant) => participant.userId),
      ...payers.map((payer) => payer.userId),
    ]);
    if (args.participants.some((participant) => !allowedIds.has(participant.userId)))
      throw new Error('NOT_MEMBER');
    if (
      !payers.length ||
      new Set(payers.map((payer) => payer.userId)).size !== payers.length ||
      payers.some((payer) => payer.amountMinor < 0n) ||
      payers.reduce((sum, payer) => sum + payer.amountMinor, 0n) !== transaction.amountMinor
    )
      throw new Error('INVALID_SPLIT');
    let nextPayers: { userId: Id<'users'>; amountMinor: bigint }[];
    if (args.payers) {
      if (
        !args.payers.length ||
        new Set(args.payers.map((payer) => payer.userId)).size !== args.payers.length ||
        args.payers.some((payer) => payer.amountMinor < 0n) ||
        args.payers.reduce((sum, payer) => sum + payer.amountMinor, 0n) !== args.amountMinor
      )
        throw new Error('INVALID_SPLIT');
      if (args.payers.some((payer) => !allowedIds.has(payer.userId))) throw new Error('NOT_MEMBER');
      nextPayers = args.payers;
    } else {
      nextPayers = allocateParticipants(
        args.amountMinor,
        payers.map((payer) => payer.userId),
        'shares',
        payers.map((payer) => payer.amountMinor),
      ).map((payer) => ({ userId: payer.userId as Id<'users'>, amountMinor: payer.amountMinor }));
    }
    // The owner's account is charged only for what the owner paid; other payers' parts are
    // theirs. Stored only when it differs from the full amount.
    const ownerPaid = nextPayers
      .filter((payer) => payer.userId === transaction.ownerId)
      .reduce((sum, payer) => sum + payer.amountMinor, 0n);
    if (args.accountId !== undefined) {
      const account = await ctx.db.get(args.accountId);
      if (!account || account.ownerId !== transaction.ownerId)
        throw new Error('INSUFFICIENT_PERMISSION');
      if (
        currency !== account.currency ||
        (account.archivedAt !== undefined && args.accountId !== transaction.accountId)
      )
        throw new Error('CURRENCY_MISMATCH');
    } else if (ownerPaid > 0n) {
      throw new Error('CURRENCY_MISMATCH');
    }

    if (group.balancesStatus === 'incomplete') throw new Error('INCOMPLETE_GROUP_SPLITS');
    const deltas = expenseEditDeltas(
      transaction.currency === group.currency ? payers : [],
      transaction.currency === group.currency ? previousParticipants : [],
      nextPayers,
      args.participants,
    );
    const hasDeltas = Object.keys(deltas).length > 0;
    let balancesBefore: BalanceMap = {};
    let settledUserIds = new Set<string>();
    if (group.balancesStatus === 'ready') {
      if (hasDeltas) {
        const state = await readMaterializedGroupState(ctx, groupId);
        balancesBefore = state.balances;
        settledUserIds = state.settledUserIds;
      }
    } else {
      const ledgerBefore = await loadGroupLedger(ctx, groupId, group.currency);
      balancesBefore = ledgerBalances(ledgerBefore);
      settledUserIds = settledUsers(ledgerBefore);
    }
    const now = Date.now();
    const nextVersion = currentVersion + 1;
    await ctx.db.patch(args.transactionId, {
      accountId: args.accountId,
      title: args.title.trim(),
      amountMinor: args.amountMinor,
      accountAmountMinor: ownerPaid === args.amountMinor ? undefined : ownerPaid,
      currency,
      occurredAt: args.occurredAt,
      categoryId: args.categoryId,
      merchant: args.merchant?.trim() || undefined,
      note: args.note?.trim() || undefined,
      items: items.length ? items : undefined,
      version: nextVersion,
      updatedBy: user._id,
      updatedAt: now,
    });
    const removedPayers = await replaceRows(
      payers,
      nextPayers,
      (existing, next) => ctx.db.patch(existing._id, { amountMinor: next.amountMinor }),
      (next) =>
        ctx.db.insert('expensePayers', {
          transactionId: args.transactionId,
          userId: next.userId,
          amountMinor: next.amountMinor,
        }),
      (row) => ctx.db.delete(row._id),
    );
    const removedParticipants = await replaceRows(
      previousParticipants,
      args.participants,
      (existing, next) =>
        ctx.db.patch(existing._id, {
          amountMinor: next.amountMinor,
          method: next.method,
          basisValue: next.basisValue,
        }),
      (next) =>
        ctx.db.insert('expenseParticipants', { transactionId: args.transactionId, ...next }),
      (row) => ctx.db.delete(row._id),
    );
    await ctx.db.patch(groupId, { updatedAt: now });
    if (group.balancesStatus === 'ready' && hasDeltas) {
      await applyGroupBalanceDeltas(ctx, groupId, deltas);
    }

    const balancesAfter = applyBalanceDeltasToMap(balancesBefore, deltas);
    const impact = settledImpact(balancesBefore, balancesAfter, settledUserIds);
    await recordLedgerEvent(ctx, {
      groupId,
      actorId: user._id,
      kind: 'expense.updated',
      entityType: 'transaction',
      entityId: String(args.transactionId),
      summary: args.title.trim(),
      balanceDeltas: deltas,
      version: nextVersion,
      createdAt: now,
    });

    const [updated, updatedPayers, updatedParticipants] = await Promise.all([
      ctx.db.get(args.transactionId),
      ctx.db
        .query('expensePayers')
        .withIndex('by_transaction', (q) => q.eq('transactionId', args.transactionId))
        .collect(),
      ctx.db
        .query('expenseParticipants')
        .withIndex('by_transaction', (q) => q.eq('transactionId', args.transactionId))
        .collect(),
    ]);
    await applyTransactionBalanceDelta(ctx, transaction, updated);
    const scopes = members.map((member) => member.userId);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.updateExpense',
      args.transactionId,
      'transactions',
      String(args.transactionId),
      now,
      updated,
      scopes,
    );
    for (const scope of scopes) {
      for (const payer of updatedPayers)
        await recordSyncChange(ctx, scope, 'expensePayers', String(payer._id), now, payer);
      for (const payer of removedPayers)
        await recordSyncChange(ctx, scope, 'expensePayers', String(payer._id), now, undefined, now);
      for (const participant of updatedParticipants)
        await recordSyncChange(
          ctx,
          scope,
          'expenseParticipants',
          String(participant._id),
          now,
          participant,
        );
      for (const participant of removedParticipants)
        await recordSyncChange(
          ctx,
          scope,
          'expenseParticipants',
          String(participant._id),
          now,
          undefined,
          now,
        );
      await recordSyncChange(ctx, scope, 'groups', String(groupId), now, {
        ...group,
        updatedAt: now,
      });
    }
    // Former members who are still in the split can have their balance reopened: tell them.
    const memberIds = await notifiableIds(ctx, groupId, scopes);
    const title = args.title.trim();
    for (const [userId, delta] of Object.entries(deltas)) {
      if (userId === user._id || !memberIds.has(userId)) continue;
      const settled = impact.find((item) => item.userId === userId);
      const body = settled?.credit
        ? `“${title}” changed after you settled up. You are now owed ${formatMinor(settled.after, currency)}.`
        : settled
          ? `“${title}” changed after you settled up. Your balance moved by ${formatMinor(delta, currency)}.`
          : `“${title}” changed. Your balance moved by ${formatMinor(delta, currency)}.`;
      await createNotification(
        ctx,
        userId as Id<'users'>,
        `split-edit:${args.transactionId}:${nextVersion}`,
        'split',
        'transaction',
        String(args.transactionId),
        `Expense updated in ${group.name}`,
        body,
      );
    }
    return args.transactionId;
  },
});

/** Current members plus members who left the group: everyone whose balance it can change. */
async function notifiableIds(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  currentMemberIds: readonly Id<'users'>[],
): Promise<Set<string>> {
  const former = await ctx.db
    .query('formerGroupMembers')
    .withIndex('by_group', (query) => query.eq('groupId', groupId))
    .collect();
  return new Set<string>([...currentMemberIds, ...former.map((member) => member.userId)]);
}

/**
 * Soft-deletes a group expense. The creator or a group admin may delete; split rows are kept
 * for history and the projection ignores deleted expenses. Affected members are notified.
 */
export const deleteExpense = mutation({
  args: {
    transactionId: v.id('transactions'),
    expectedVersion: v.optional(v.number()),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.deleteExpense',
    );
    if (replay.found) {
      const previousId = ctx.db.normalizeId('transactions', String(replay.result));
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    const transaction = await ctx.db.get(args.transactionId);
    if (
      !transaction ||
      !transaction.groupId ||
      transaction.type !== 'expense' ||
      transaction.deletedAt !== undefined
    )
      throw new Error('INSUFFICIENT_PERMISSION');
    const groupId = ctx.db.normalizeId('groups', transaction.groupId);
    if (!groupId) throw new Error('INSUFFICIENT_PERMISSION');
    const [group, members] = await Promise.all([
      ctx.db.get(groupId),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .collect(),
    ]);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_ARCHIVED');
    const actor = members.find((member) => member.userId === user._id);
    if (!actor) throw new Error('NOT_MEMBER');
    if (transaction.ownerId !== user._id && !isGroupAdmin(actor.role))
      throw new Error('INSUFFICIENT_PERMISSION');
    const currentVersion = transaction.version ?? 1;
    if (args.expectedVersion !== undefined && args.expectedVersion !== currentVersion)
      throw new Error('TRANSACTION_CHANGED');

    if (group.balancesStatus === 'incomplete') throw new Error('INCOMPLETE_GROUP_SPLITS');
    const affectsLedger =
      transaction.status === 'posted' && transaction.currency === group.currency;
    let deltas: BalanceMap = {};
    if (affectsLedger) {
      const [payers, participants] = await Promise.all([
        ctx.db
          .query('expensePayers')
          .withIndex('by_transaction', (q) => q.eq('transactionId', args.transactionId))
          .collect(),
        ctx.db
          .query('expenseParticipants')
          .withIndex('by_transaction', (q) => q.eq('transactionId', args.transactionId))
          .collect(),
      ]);
      deltas = expenseDeleteDeltas(payers, participants);
    }
    const now = Date.now();
    const nextVersion = currentVersion + 1;
    await ctx.db.patch(args.transactionId, {
      deletedAt: now,
      deletedBy: user._id,
      version: nextVersion,
      updatedAt: now,
    });
    await ctx.db.patch(groupId, { updatedAt: now });
    if (group.balancesStatus === 'ready' && Object.keys(deltas).length > 0) {
      await applyGroupBalanceDeltas(ctx, groupId, deltas);
    }
    await recordLedgerEvent(ctx, {
      groupId,
      actorId: user._id,
      kind: 'expense.deleted',
      entityType: 'transaction',
      entityId: String(args.transactionId),
      summary: transaction.title,
      balanceDeltas: deltas,
      version: nextVersion,
      createdAt: now,
    });
    const deleted = await ctx.db.get(args.transactionId);
    await applyTransactionBalanceDelta(ctx, transaction, deleted);
    const scopes = members.map((member) => member.userId);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.deleteExpense',
      args.transactionId,
      'transactions',
      String(args.transactionId),
      now,
      deleted,
      scopes,
    );
    for (const scope of scopes)
      await recordSyncChange(ctx, scope, 'groups', String(groupId), now, {
        ...group,
        updatedAt: now,
      });
    const memberIds = await notifiableIds(ctx, groupId, scopes);
    for (const [userId, delta] of Object.entries(deltas)) {
      if (userId === user._id || !memberIds.has(userId)) continue;
      await createNotification(
        ctx,
        userId as Id<'users'>,
        `split-delete:${args.transactionId}`,
        'split',
        'group',
        String(groupId),
        `Expense removed from ${group.name}`,
        `“${transaction.title}” was deleted. Your balance moved by ${formatMinor(delta, group.currency)}.`,
      );
    }
    return args.transactionId;
  },
});

/**
 * Records a member joining: clears any former-member record, writes the audit event and tells
 * existing members. Past expenses are untouched; admins can opt the newcomer into them with
 * addMembersToExpenses.
 */
async function announceMemberJoined(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  user: Doc<'users'>,
  existingMemberIds: readonly Id<'users'>[],
  now: number,
) {
  const former = await ctx.db
    .query('formerGroupMembers')
    .withIndex('by_group_user', (q) => q.eq('groupId', group._id).eq('userId', user._id))
    .collect();
  for (const row of former) await ctx.db.delete(row._id);
  const name = user.displayName ?? user.name ?? 'A new member';
  await recordLedgerEvent(ctx, {
    groupId: group._id,
    actorId: user._id,
    kind: 'member.joined',
    entityType: 'member',
    entityId: String(user._id),
    summary: `${name} joined`,
    createdAt: now,
  });
  for (const memberId of existingMemberIds) {
    if (memberId === user._id) continue;
    await createNotification(
      ctx,
      memberId,
      `group:${group._id}:member-joined:${user._id}:${now}`,
      'group',
      'group',
      String(group._id),
      `${name} joined ${group.name}`,
      'Earlier expenses stay as they were. Admins can add them to past expenses if needed.',
    );
  }
}

/**
 * Adds members (typically late joiners) to existing expenses. Equal splits are recomputed
 * across everyone; share splits give each newcomer one share. Exact and percentage splits
 * need a manual edit, because the new amounts cannot be inferred.
 */
export const addMembersToExpenses = mutation({
  args: {
    groupId: v.id('groups'),
    expenseIds: v.array(v.id('transactions')),
    userIds: v.array(v.id('users')),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.addMembersToExpenses',
    );
    if (replay.found) return Number(replay.result);
    if (!args.expenseIds.length || !args.userIds.length) throw new Error('INVALID_SPLIT');
    if (args.expenseIds.length > 50 || args.userIds.length > 20) throw new Error('LIMIT_EXCEEDED');
    const [group, members] = await Promise.all([
      ctx.db.get(args.groupId),
      ctx.db
        .query('groupMembers')
        .withIndex('by_group', (q) => q.eq('groupId', args.groupId))
        .collect(),
    ]);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_ARCHIVED');
    const actor = members.find((member) => member.userId === user._id);
    if (!actor) throw new Error('NOT_MEMBER');
    const memberIds = new Set<string>(members.map((member) => member.userId));
    if (args.userIds.some((userId) => !memberIds.has(userId))) throw new Error('NOT_MEMBER');

    if (group.balancesStatus === 'incomplete') throw new Error('INCOMPLETE_GROUP_SPLITS');
    const now = Date.now();
    const changedRows: Doc<'expenseParticipants'>[] = [];
    const changedExpenses: Doc<'transactions'>[] = [];
    const beforeParticipants: ParticipantAmount[] = [];
    const afterParticipants: ParticipantAmount[] = [];
    const addedTo = new Map<Id<'users'>, string[]>();
    for (const expenseId of [...new Set(args.expenseIds)]) {
      const expense = await ctx.db.get(expenseId);
      if (
        !expense ||
        expense.groupId !== String(args.groupId) ||
        expense.type !== 'expense' ||
        expense.status !== 'posted' ||
        expense.deletedAt !== undefined
      )
        throw new Error('INSUFFICIENT_PERMISSION');
      if (expense.ownerId !== user._id && !isGroupAdmin(actor.role))
        throw new Error('INSUFFICIENT_PERMISSION');
      const participants = await ctx.db
        .query('expenseParticipants')
        .withIndex('by_transaction', (q) => q.eq('transactionId', expenseId))
        .collect();
      const method = participants[0]?.method;
      const newcomers = args.userIds.filter(
        (userId) => !participants.some((participant) => participant.userId === userId),
      );
      if (!newcomers.length || !method) continue;
      if (method !== 'equal' && method !== 'shares') throw new Error('MANUAL_SPLIT_REQUIRED');
      const userIds = [...participants.map((participant) => participant.userId), ...newcomers];
      const values =
        method === 'shares'
          ? [
              ...participants.map((participant) => BigInt(participant.basisValue ?? '1')),
              ...newcomers.map(() => 1n),
            ]
          : undefined;
      const allocation = allocateParticipants(expense.amountMinor, userIds, method, values);
      if (expense.currency === group.currency) {
        beforeParticipants.push(...participants);
        afterParticipants.push(...allocation);
      }
      for (const [index, row] of allocation.entries()) {
        const existing = participants[index];
        if (existing) {
          if (existing.amountMinor !== row.amountMinor)
            await ctx.db.patch(existing._id, { amountMinor: row.amountMinor });
        } else {
          const newcomer = row.userId as Id<'users'>;
          await ctx.db.insert('expenseParticipants', {
            transactionId: expenseId,
            userId: newcomer,
            amountMinor: row.amountMinor,
            method,
            ...(method === 'shares' ? { basisValue: '1' } : {}),
          });
          addedTo.set(newcomer, [...(addedTo.get(newcomer) ?? []), expense.title]);
        }
      }
      const version = (expense.version ?? 1) + 1;
      await ctx.db.patch(expenseId, { version, updatedBy: user._id, updatedAt: now });
      changedExpenses.push((await ctx.db.get(expenseId))!);
      changedRows.push(
        ...(await ctx.db
          .query('expenseParticipants')
          .withIndex('by_transaction', (q) => q.eq('transactionId', expenseId))
          .collect()),
      );
    }
    if (!changedExpenses.length) return 0;

    await ctx.db.patch(args.groupId, { updatedAt: now });
    const deltas = participantsEditDeltas(beforeParticipants, afterParticipants);
    if (group.balancesStatus === 'ready' && Object.keys(deltas).length > 0) {
      await applyGroupBalanceDeltas(ctx, args.groupId, deltas);
    }
    for (const expense of changedExpenses)
      await recordLedgerEvent(ctx, {
        groupId: args.groupId,
        actorId: user._id,
        kind: 'expense.membersAdded',
        entityType: 'transaction',
        entityId: String(expense._id),
        summary: expense.title,
        version: expense.version,
        createdAt: now,
      });
    const scopes = members.map((member) => member.userId);
    for (const scope of scopes) {
      for (const expense of changedExpenses)
        await recordSyncChange(ctx, scope, 'transactions', String(expense._id), now, expense);
      for (const row of changedRows)
        await recordSyncChange(ctx, scope, 'expenseParticipants', String(row._id), now, row);
      await recordSyncChange(ctx, scope, 'groups', String(args.groupId), now, {
        ...group,
        updatedAt: now,
      });
    }
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'group.addMembersToExpenses',
      changedExpenses.length,
      'groups',
      String(args.groupId),
      now,
      { ...group, updatedAt: now },
      scopes,
    );
    for (const [userId, delta] of Object.entries(deltas)) {
      if (userId === user._id || !memberIds.has(userId)) continue;
      const titles = addedTo.get(userId as Id<'users'>);
      await createNotification(
        ctx,
        userId as Id<'users'>,
        `split-members:${args.groupId}:${now}`,
        'split',
        'group',
        String(args.groupId),
        titles ? `Added to past expenses in ${group.name}` : `Shares updated in ${group.name}`,
        titles
          ? `You now share ${titles.length === 1 ? `“${titles[0]}”` : `${titles.length} earlier expenses`}. Your balance moved by ${formatMinor(delta, group.currency)}.`
          : `A member was added to earlier expenses. Your balance moved by ${formatMinor(delta, group.currency)}.`,
      );
    }
    return changedExpenses.length;
  },
});
