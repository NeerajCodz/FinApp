import { v } from 'convex/values';
import { mutation, type MutationCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { requireUser } from '../shared/auth';
import { createNotification } from '../notifications/mutations';
import {
  getListAccess,
  isIntrinsicListOwner,
  requireListAccess,
  requireListOwner,
  type ListRole,
} from './access';

const MAX_ITEMS = 300;
const MAX_RECIPIENTS = 100;
const listRole = v.union(v.literal('viewer'), v.literal('editor'), v.literal('owner'));
const linkRole = v.union(v.literal('viewer'), v.literal('editor'));

type ListDetails = {
  name: string;
  description?: string;
  icon?: string;
  color?: string;
};

type NormalizedRecipient = { email?: string; userId?: Id<'users'> };

function validateDetails(details: ListDetails) {
  const name = details.name.trim();
  const description = details.description?.trim();
  if (!name || name.length > 80) throw new Error('LIST_NAME_REQUIRED');
  if (description && description.length > 240) throw new Error('LIST_DESCRIPTION_TOO_LONG');
  if (details.icon && !/^phosphor:[A-Za-z0-9]{2,80}$/.test(details.icon))
    throw new Error('INVALID_LIST_ICON');
  if (details.color && !/^#[0-9a-f]{6}$/i.test(details.color))
    throw new Error('INVALID_LIST_COLOR');
  return {
    name,
    description: description || undefined,
    icon: details.icon,
    color: details.color?.toUpperCase(),
  };
}

function makePublicToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function validateExpiry(expiresAt: number | undefined, now: number) {
  if (expiresAt === undefined) return;
  if (!Number.isFinite(expiresAt) || expiresAt <= now) throw new Error('INVALID_LINK_EXPIRY');
}

async function validateOwnTransactions(
  ctx: MutationCtx,
  ownerId: Id<'users'>,
  transactionIds: readonly string[],
) {
  if (transactionIds.length > MAX_ITEMS) throw new Error('LIST_TOO_MANY_TRANSACTIONS');
  const uniqueIds = [...new Set(transactionIds)];
  if (uniqueIds.length !== transactionIds.length) throw new Error('DUPLICATE_LIST_TRANSACTION');
  const normalized = uniqueIds.map((value) => ctx.db.normalizeId('transactions', value));
  if (normalized.some((value) => value === null)) throw new Error('INVALID_LIST_TRANSACTION');
  const records = await Promise.all(normalized.map((id) => ctx.db.get(id!)));
  if (
    records.some(
      (record) =>
        !record ||
        record.ownerId !== ownerId ||
        record.deletedAt !== undefined ||
        record.status === 'voided',
    )
  )
    throw new Error('LIST_TRANSACTION_UNAVAILABLE');
  return normalized as Id<'transactions'>[];
}

async function insertItems(
  ctx: MutationCtx,
  listId: Id<'transactionLists'>,
  transactionIds: readonly Id<'transactions'>[],
  addedById: Id<'users'>,
  now: number,
) {
  const existing = await ctx.db
    .query('transactionListItems')
    .withIndex('by_list_position', (q) => q.eq('listId', listId))
    .collect();
  const existingTransactions = new Set(existing.map((item) => String(item.transactionId)));
  const additions = transactionIds.filter((id) => !existingTransactions.has(String(id)));
  if (existing.length + additions.length > MAX_ITEMS) throw new Error('LIST_TOO_MANY_TRANSACTIONS');
  let position = existing.reduce((largest, item) => Math.max(largest, item.position), -1) + 1;
  let added = 0;
  for (const transactionId of additions) {
    await ctx.db.insert('transactionListItems', {
      listId,
      transactionId,
      position: position++,
      addedById,
      createdAt: now,
    });
    added += 1;
  }
  return { existing, added };
}

async function updateCount(ctx: MutationCtx, listId: Id<'transactionLists'>, now: number) {
  const items = await ctx.db
    .query('transactionListItems')
    .withIndex('by_list_position', (q) => q.eq('listId', listId))
    .collect();
  await ctx.db.patch(listId, { transactionCount: items.length, updatedAt: now });
  return items.length;
}

async function resolveRecipient(ctx: MutationCtx, input: string): Promise<NormalizedRecipient> {
  const value = input.trim();
  if (!value) throw new Error('INVALID_LIST_RECIPIENT');
  if (value.startsWith('@')) {
    const username = value.slice(1).toLowerCase();
    if (!/^[a-z0-9_]{3,32}$/.test(username)) throw new Error('INVALID_LIST_RECIPIENT');
    const user = await ctx.db
      .query('users')
      .withIndex('by_username', (q) => q.eq('username', username))
      .unique();
    if (!user || user.deletedAt !== undefined) throw new Error('LIST_RECIPIENT_NOT_FOUND');
    return { userId: user._id, email: user.email?.trim().toLowerCase() || undefined };
  }
  if (value.includes('@')) {
    const email = value.toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error('INVALID_LIST_RECIPIENT');
    const user = await ctx.db
      .query('users')
      .withIndex('email', (q) => q.eq('email', email))
      .unique();
    return {
      email,
      ...(user && user.deletedAt === undefined ? { userId: user._id } : {}),
    };
  }
  const username = value.toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(username)) throw new Error('INVALID_LIST_RECIPIENT');
  const user = await ctx.db
    .query('users')
    .withIndex('by_username', (q) => q.eq('username', username))
    .unique();
  if (!user || user.deletedAt !== undefined) throw new Error('LIST_RECIPIENT_NOT_FOUND');
  return { userId: user._id, email: user.email?.trim().toLowerCase() || undefined };
}

async function sharesForRecipient(
  ctx: MutationCtx,
  listId: Id<'transactionLists'>,
  recipient: NormalizedRecipient,
) {
  const all = await ctx.db
    .query('transactionListShares')
    .withIndex('by_list', (q) => q.eq('listId', listId))
    .collect();
  const normalizedEmail = recipient.email?.trim().toLowerCase();
  return all.filter(
    (share) =>
      (recipient.userId && share.userId === recipient.userId) ||
      (!share.userId && normalizedEmail && share.email?.trim().toLowerCase() === normalizedEmail),
  );
}

async function notifyRecipient(
  ctx: MutationCtx,
  list: Doc<'transactionLists'>,
  owner: Doc<'users'>,
  recipient: NormalizedRecipient,
  now: number,
) {
  if (!recipient.userId || recipient.userId === owner._id) return;
  const ownerName = owner.displayName?.trim() || owner.username || 'Someone';
  await createNotification(
    ctx,
    recipient.userId,
    `list-share:${list._id}:${recipient.userId}:${now}`,
    'list',
    'transactionList',
    String(list._id),
    'A Finapp list was shared with you',
    `${ownerName} shared “${list.name}” with you.`,
    false,
  );
}

async function activeOwnerIds(
  ctx: MutationCtx,
  list: Doc<'transactionLists'>,
  shares: Doc<'transactionListShares'>[],
): Promise<Set<string>> {
  const ids = new Set<string>();
  ids.add(String(list.ownerId));
  const creatorId = list.creatorId ?? list.ownerId;
  if (list.creatorLeftAt === undefined) ids.add(String(creatorId));
  for (const share of shares) {
    if (share.role !== 'owner') continue;
    const email = share.email?.trim().toLowerCase();
    const owner = share.userId
      ? await ctx.db.get(share.userId)
      : email
        ? await ctx.db
            .query('users')
            .withIndex('email', (q) => q.eq('email', email))
            .unique()
        : null;
    if (!owner || owner.deletedAt !== undefined || ids.has(String(owner._id))) continue;
    const access = await getListAccess(ctx, list._id, owner);
    if (access?.role === 'owner') ids.add(String(owner._id));
  }
  return ids;
}

async function ensureOtherOwnerRemains(
  ctx: MutationCtx,
  list: Doc<'transactionLists'>,
  leavingUserId: Id<'users'>,
) {
  const shares = await ctx.db
    .query('transactionListShares')
    .withIndex('by_list', (q) => q.eq('listId', list._id))
    .collect();
  const remaining = [...(await activeOwnerIds(ctx, list, shares))].filter(
    (id) => id !== String(leavingUserId),
  );
  if (remaining.length === 0) throw new Error('LIST_MUST_HAVE_AN_OWNER');
  const nextPrimaryId = remaining.includes(String(list.ownerId))
    ? list.ownerId
    : remaining[0]
      ? ctx.db.normalizeId('users', remaining[0])
      : null;
  if (!nextPrimaryId) throw new Error('LIST_MUST_HAVE_AN_OWNER');
  return nextPrimaryId;
}

async function clearRemovedState(
  ctx: MutationCtx,
  listId: Id<'transactionLists'>,
  userId: Id<'users'>,
) {
  const states = await ctx.db
    .query('transactionListUserStates')
    .withIndex('by_list_user', (q) => q.eq('listId', listId).eq('userId', userId))
    .collect();
  for (const state of states) {
    if (state.removedAt !== undefined) await ctx.db.patch(state._id, { removedAt: undefined });
  }
}

async function upsertMember(
  ctx: MutationCtx,
  list: Doc<'transactionLists'>,
  owner: Doc<'users'>,
  recipient: NormalizedRecipient,
  role: ListRole,
  notify: boolean,
  now: number,
) {
  const existing = await sharesForRecipient(ctx, list._id, recipient);
  const creatorId = list.creatorId ?? list.ownerId;
  const isCreator = recipient.userId === creatorId && list.creatorLeftAt === undefined;
  if (isCreator && role !== 'owner') throw new Error('CREATOR_ROLE_LOCKED');
  if (recipient.userId && role === 'owner' && isIntrinsicListOwner(list, recipient.userId))
    return 'updated';
  let nextPrimaryId: Id<'users'> | undefined;
  if (
    (existing.some((share) => share.role === 'owner') || recipient.userId === list.ownerId) &&
    role !== 'owner' &&
    recipient.userId
  ) {
    nextPrimaryId = await ensureOtherOwnerRemains(ctx, list, recipient.userId);
  }
  const target = existing[0];
  if (target) {
    await ctx.db.patch(target._id, {
      ...(recipient.userId ? { userId: recipient.userId } : {}),
      ...(recipient.email ? { email: recipient.email } : {}),
      role,
    });
    for (const duplicate of existing.slice(1)) await ctx.db.delete(duplicate._id);
  } else {
    await ctx.db.insert('transactionListShares', {
      listId: list._id,
      ...(recipient.userId ? { userId: recipient.userId } : {}),
      ...(recipient.email ? { email: recipient.email } : {}),
      role,
      createdAt: now,
    });
  }
  if (nextPrimaryId) await ctx.db.patch(list._id, { ownerId: nextPrimaryId });
  if (recipient.userId) await clearRemovedState(ctx, list._id, recipient.userId);
  await ctx.db.patch(list._id, { updatedAt: now });
  if (!target && notify) await notifyRecipient(ctx, list, owner, recipient, now);
  return target ? 'updated' : 'added';
}

export const create = mutation({
  args: {
    name: v.string(),
    description: v.optional(v.string()),
    icon: v.optional(v.string()),
    color: v.optional(v.string()),
    transactionIds: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const details = validateDetails(args);
    const transactionIds = await validateOwnTransactions(ctx, user._id, args.transactionIds);
    const now = Date.now();
    const listId = await ctx.db.insert('transactionLists', {
      ownerId: user._id,
      creatorId: user._id,
      ...details,
      showCategory: false,
      showDateTime: false,
      shareMode: 'private',
      transactionCount: transactionIds.length,
      createdAt: now,
      updatedAt: now,
    });
    for (const [position, transactionId] of transactionIds.entries())
      await ctx.db.insert('transactionListItems', {
        listId,
        transactionId,
        position,
        addedById: user._id,
        createdAt: now,
      });
    return listId;
  },
});

/** Owner-only settings update. Existing shared items may be retained or removed, but new items must belong to the actor. */
export const update = mutation({
  args: {
    listId: v.id('transactionLists'),
    name: v.string(),
    description: v.optional(v.string()),
    icon: v.optional(v.string()),
    color: v.optional(v.string()),
    transactionIds: v.optional(v.array(v.string())),
    showCategory: v.optional(v.boolean()),
    showDateTime: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, args.listId, user);
    const details = validateDetails(args);
    const now = Date.now();
    await ctx.db.patch(list._id, {
      ...details,
      ...(args.showCategory !== undefined ? { showCategory: args.showCategory } : {}),
      ...(args.showDateTime !== undefined ? { showDateTime: args.showDateTime } : {}),
      updatedAt: now,
    });

    if (args.transactionIds !== undefined) {
      if (args.transactionIds.length > MAX_ITEMS) throw new Error('LIST_TOO_MANY_TRANSACTIONS');
      const uniqueIds = [...new Set(args.transactionIds)];
      if (uniqueIds.length !== args.transactionIds.length)
        throw new Error('DUPLICATE_LIST_TRANSACTION');
      const current = await ctx.db
        .query('transactionListItems')
        .withIndex('by_list_position', (q) => q.eq('listId', list._id))
        .collect();
      const currentByTransaction = new Map(
        current.map((item) => [String(item.transactionId), item]),
      );
      const currentByItem = new Map(current.map((item) => [String(item._id), item]));
      const requestedIds = await Promise.all(
        uniqueIds.map(async (value) => {
          const itemId = ctx.db.normalizeId('transactionListItems', value);
          if (itemId) {
            const item = currentByItem.get(value) ?? (await ctx.db.get(itemId));
            if (!item || item.listId !== list._id) throw new Error('INVALID_LIST_TRANSACTION');
            return item.transactionId;
          }
          const transactionId = ctx.db.normalizeId('transactions', value);
          if (!transactionId) throw new Error('INVALID_LIST_TRANSACTION');
          return transactionId;
        }),
      );
      if (new Set(requestedIds.map(String)).size !== requestedIds.length)
        throw new Error('DUPLICATE_LIST_TRANSACTION');
      const requestedSet = new Set(requestedIds.map(String));
      const additions = requestedIds.filter((id) => !currentByTransaction.has(String(id)));
      const ownedAdditions = await validateOwnTransactions(ctx, user._id, additions.map(String));
      const available = await Promise.all(
        requestedIds.map(async (id) => ({ id, transaction: await ctx.db.get(id) })),
      );
      if (
        available.some(
          ({ transaction }) =>
            !transaction || transaction.deletedAt !== undefined || transaction.status === 'voided',
        )
      )
        throw new Error('LIST_TRANSACTION_UNAVAILABLE');
      const ownedSet = new Set(ownedAdditions.map(String));
      for (const item of current) {
        if (!requestedSet.has(String(item.transactionId))) await ctx.db.delete(item._id);
      }
      const addedAt = new Map(ownedAdditions.map((id) => [String(id), id]));
      for (const [position, transactionId] of requestedIds.entries()) {
        const currentItem = currentByTransaction.get(String(transactionId));
        if (currentItem) {
          if (currentItem.position !== position) await ctx.db.patch(currentItem._id, { position });
        } else if (ownedSet.has(String(transactionId))) {
          await ctx.db.insert('transactionListItems', {
            listId: list._id,
            transactionId: addedAt.get(String(transactionId))!,
            position,
            addedById: user._id,
            createdAt: now,
          });
        }
      }
      await ctx.db.patch(list._id, { transactionCount: requestedIds.length, updatedAt: now });
    }
    return list._id;
  },
});

/** Add only the authenticated actor's transactions as a list owner/editor. */
export const addItems = mutation({
  args: {
    listId: v.id('transactionLists'),
    transactionIds: v.array(v.string()),
    linkToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    await requireListAccess(ctx, args.listId, user, {
      minimumRole: 'editor',
      ...(args.linkToken ? { presentedLink: { token: args.linkToken } } : {}),
    });
    const transactionIds = await validateOwnTransactions(ctx, user._id, args.transactionIds);
    const now = Date.now();
    const { added } = await insertItems(ctx, args.listId, transactionIds, user._id, now);
    const transactionCount = await updateCount(ctx, args.listId, now);
    return { added, transactionCount };
  },
});

/** Remove an item relation. Owners can remove any item; editors only their own transactions. */
export const removeItem = mutation({
  args: {
    listId: v.id('transactionLists'),
    itemId: v.id('transactionListItems'),
    linkToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const access = await requireListAccess(ctx, args.listId, user, {
      minimumRole: 'editor',
      ...(args.linkToken ? { presentedLink: { token: args.linkToken } } : {}),
    });
    const item = await ctx.db.get(args.itemId);
    if (!item || item.listId !== args.listId) throw new Error('LIST_ITEM_NOT_FOUND');
    const transaction = await ctx.db.get(item.transactionId);
    if (!transaction) throw new Error('LIST_TRANSACTION_UNAVAILABLE');
    if (access.role !== 'owner' && transaction.ownerId !== user._id)
      throw new Error('INSUFFICIENT_PERMISSION');
    await ctx.db.delete(item._id);
    return { transactionCount: await updateCount(ctx, args.listId, Date.now()) };
  },
});

/** Add or update an email/username grant. Only list owners can manage collaborators. */
export const setMember = mutation({
  args: {
    listId: v.id('transactionLists'),
    recipient: v.string(),
    role: listRole,
    notify: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, args.listId, user);
    const recipient = await resolveRecipient(ctx, args.recipient);
    if (recipient.userId === user._id && args.role !== 'owner')
      throw new Error('CANNOT_CHANGE_OWN_OWNER_ROLE');
    const result = await upsertMember(
      ctx,
      list,
      user,
      recipient,
      args.role,
      args.notify ?? false,
      Date.now(),
    );
    return { result, role: args.role };
  },
});

/** Revoke one named user's or pending-email collaborator grant. */
export const removeMember = mutation({
  args: { listId: v.id('transactionLists'), recipient: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, args.listId, user);
    const recipient = await resolveRecipient(ctx, args.recipient);
    const creatorId = list.creatorId ?? list.ownerId;
    if (recipient.userId === user._id) throw new Error('USE_LIST_LEAVE_ACTION');
    if (recipient.userId === creatorId && list.creatorLeftAt === undefined)
      throw new Error('CREATOR_ROLE_LOCKED');
    const shares = await sharesForRecipient(ctx, list._id, recipient);
    const removingPrimary = recipient.userId === list.ownerId;
    if ((shares.some((share) => share.role === 'owner') || removingPrimary) && recipient.userId) {
      const nextPrimaryId = await ensureOtherOwnerRemains(ctx, list, recipient.userId);
      if (removingPrimary)
        await ctx.db.patch(list._id, { ownerId: nextPrimaryId, updatedAt: Date.now() });
    }
    for (const share of shares) await ctx.db.delete(share._id);
    await ctx.db.patch(list._id, { updatedAt: Date.now() });
    return { removed: shares.length > 0 || removingPrimary };
  },
});

/** An owner leaves a collaborator role; the immutable creator may leave only after another owner exists. */
export const leave = mutation({
  args: { listId: v.id('transactionLists') },
  handler: async (ctx, { listId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const list = await ctx.db.get(listId);
    if (!list || list.deletedAt !== undefined || list.trashedAt !== undefined)
      throw new Error('LIST_NOT_FOUND_OR_ACCESS_DENIED');
    const creatorId = list.creatorId ?? list.ownerId;
    const isCreator = user._id === creatorId && list.creatorLeftAt === undefined;
    const ownShares = await sharesForRecipient(ctx, listId, {
      userId: user._id,
      email: user.email?.trim().toLowerCase() || undefined,
    });
    const access = await requireListAccess(ctx, listId, user);
    if (
      !isIntrinsicListOwner(list, user._id) &&
      (access.source !== 'grant' || ownShares.length === 0)
    )
      throw new Error('LIST_NOT_FOUND_OR_ACCESS_DENIED');
    if (access.role === 'owner') {
      const nextPrimaryId = await ensureOtherOwnerRemains(ctx, list, user._id);
      if (list.ownerId === user._id || isCreator)
        await ctx.db.patch(listId, {
          ownerId: nextPrimaryId,
          ...(isCreator ? { creatorId, creatorLeftAt: Date.now() } : {}),
          updatedAt: Date.now(),
        });
      for (const share of ownShares) await ctx.db.delete(share._id);
    } else {
      for (const share of ownShares) await ctx.db.delete(share._id);
      await ctx.db.patch(listId, { updatedAt: Date.now() });
    }
    return true;
  },
});

/** Create a bearer viewer/editor link. The token is returned only to the authenticated owner. */
export const createLink = mutation({
  args: {
    listId: v.id('transactionLists'),
    role: linkRole,
    expiresAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, args.listId, user);
    const now = Date.now();
    validateExpiry(args.expiresAt, now);
    const token = makePublicToken();
    const linkId = await ctx.db.insert('transactionListLinks', {
      listId: list._id,
      token,
      role: args.role,
      ...(args.expiresAt !== undefined ? { expiresAt: args.expiresAt } : {}),
      createdBy: user._id,
      createdAt: now,
    });
    await ctx.db.patch(list._id, { shareMode: 'link', updatedAt: now });
    return { linkId, token, role: args.role, expiresAt: args.expiresAt };
  },
});

/** Revoke a link immediately; every access path checks this timestamp. */
export const revokeLink = mutation({
  args: { listId: v.id('transactionLists'), linkId: v.id('transactionListLinks') },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, args.listId, user);
    const link = await ctx.db.get(args.linkId);
    if (!link || link.listId !== list._id) throw new Error('LIST_LINK_NOT_FOUND');
    if (link.revokedAt === undefined) await ctx.db.patch(link._id, { revokedAt: Date.now() });
    return true;
  },
});

/** Revoke a legacy publicToken link that may not yet have a transactionListLinks row. */
export const revokeLegacyLink = mutation({
  args: { listId: v.id('transactionLists') },
  handler: async (ctx, { listId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, listId, user);
    const token = list.publicToken;
    if (!token) return false;
    const links = await ctx.db
      .query('transactionListLinks')
      .withIndex('by_list', (q) => q.eq('listId', listId))
      .collect();
    const now = Date.now();
    for (const link of links) {
      if (link.token === token && link.revokedAt === undefined)
        await ctx.db.patch(link._id, { revokedAt: now });
    }
    await ctx.db.patch(list._id, { publicToken: undefined, updatedAt: now });
    return true;
  },
});

/** Replace one link with a fresh token, invalidating the old token in the same mutation. */
export const rotateLink = mutation({
  args: {
    listId: v.id('transactionLists'),
    linkId: v.id('transactionListLinks'),
    role: linkRole,
    expiresAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, args.listId, user);
    const oldLink = await ctx.db.get(args.linkId);
    if (!oldLink || oldLink.listId !== list._id) throw new Error('LIST_LINK_NOT_FOUND');
    const now = Date.now();
    validateExpiry(args.expiresAt, now);
    await ctx.db.patch(oldLink._id, { revokedAt: oldLink.revokedAt ?? now });
    const token = makePublicToken();
    const linkId = await ctx.db.insert('transactionListLinks', {
      listId: list._id,
      token,
      role: args.role,
      ...(args.expiresAt !== undefined ? { expiresAt: args.expiresAt } : {}),
      createdBy: user._id,
      createdAt: now,
    });
    await ctx.db.patch(list._id, { shareMode: 'link', updatedAt: now });
    return { linkId, token, role: args.role, expiresAt: args.expiresAt };
  },
});

/** Legacy single-mode share mutation retained for older web/mobile clients. New UI uses setMember/createLink. */
export const updateSharing = mutation({
  args: {
    listId: v.id('transactionLists'),
    mode: v.union(v.literal('private'), v.literal('link'), v.literal('people')),
    recipients: v.array(v.string()),
    notify: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, args.listId, user);
    if (args.recipients.length > MAX_RECIPIENTS) throw new Error('LIST_TOO_MANY_RECIPIENTS');
    const recipients =
      args.mode === 'people'
        ? await Promise.all(args.recipients.map((value) => resolveRecipient(ctx, value)))
        : [];
    const now = Date.now();
    const previousShares = await ctx.db
      .query('transactionListShares')
      .withIndex('by_list', (q) => q.eq('listId', list._id))
      .collect();
    const ownerShares = previousShares.filter((share) => share.role === 'owner');
    const creatorId = list.creatorId ?? list.ownerId;
    const acceptedByKey = new Map<string, NormalizedRecipient>();
    for (const recipient of recipients) {
      if (
        recipient.userId === user._id ||
        recipient.userId === creatorId ||
        (recipient.email && recipient.email === user.email?.trim().toLowerCase()) ||
        ownerShares.some(
          (share) =>
            (recipient.userId && share.userId === recipient.userId) ||
            (recipient.email && share.email?.trim().toLowerCase() === recipient.email),
        )
      )
        continue;
      acceptedByKey.set(
        recipient.userId ? String(recipient.userId) : `email:${recipient.email}`,
        recipient,
      );
    }
    const accepted = [...acceptedByKey.values()];
    if (args.mode === 'people' && accepted.length === 0) throw new Error('LIST_RECIPIENT_REQUIRED');
    const previousRecipients = new Set(
      previousShares
        .filter((share) => share.role !== 'owner')
        .flatMap((share) => [
          ...(share.userId ? [String(share.userId)] : []),
          ...(share.email ? [`email:${share.email.trim().toLowerCase()}`] : []),
        ]),
    );
    for (const share of previousShares) if (share.role !== 'owner') await ctx.db.delete(share._id);
    for (const recipient of accepted) {
      await ctx.db.insert('transactionListShares', {
        listId: list._id,
        ...(recipient.userId ? { userId: recipient.userId } : {}),
        ...(recipient.email ? { email: recipient.email } : {}),
        role: 'viewer',
        createdAt: now,
      });
      if (recipient.userId) await clearRemovedState(ctx, list._id, recipient.userId);
      const wasShared =
        (recipient.userId && previousRecipients.has(String(recipient.userId))) ||
        (recipient.email && previousRecipients.has(`email:${recipient.email.toLowerCase()}`));
      if (args.notify && !wasShared) await notifyRecipient(ctx, list, user, recipient, now);
    }

    // The old mutually-exclusive control replaces its old grants and link. The new UI uses
    // setMember/createLink for independent people and general-access channels.
    const currentLinks = await ctx.db
      .query('transactionListLinks')
      .withIndex('by_list', (q) => q.eq('listId', list._id))
      .collect();
    for (const link of currentLinks)
      if (link.revokedAt === undefined) await ctx.db.patch(link._id, { revokedAt: now });
    let token: string | undefined;
    if (args.mode === 'link') {
      token = makePublicToken();
      await ctx.db.insert('transactionListLinks', {
        listId: list._id,
        token,
        role: 'viewer',
        createdBy: user._id,
        createdAt: now,
      });
    }
    await ctx.db.patch(list._id, {
      shareMode: args.mode,
      publicToken: token,
      updatedAt: now,
    });
    return { shareMode: args.mode, publicToken: token };
  },
});

/** Trash a list without deleting its transaction records or item relations. */
export const remove = mutation({
  args: { listId: v.id('transactionLists') },
  handler: async (ctx, { listId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const { list } = await requireListOwner(ctx, listId, user);
    const now = Date.now();
    const links = await ctx.db
      .query('transactionListLinks')
      .withIndex('by_list', (q) => q.eq('listId', listId))
      .collect();
    for (const link of links) {
      if (link.revokedAt === undefined) await ctx.db.patch(link._id, { revokedAt: now });
    }
    await ctx.db.patch(list._id, {
      trashedAt: now,
      trashedBy: user._id,
      publicToken: undefined,
      updatedAt: now,
    });
    return true;
  },
});
