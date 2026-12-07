import { v } from 'convex/values';
import { mutation, type MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { requireUser } from '../shared/auth';
import { createNotification } from '../notifications/mutations';

const MAX_ITEMS = 300;
const MAX_RECIPIENTS = 100;

type ListDetails = {
  name: string;
  description?: string;
  icon?: string;
  color?: string;
};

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

async function validateTransactions(
  ctx: MutationCtx,
  ownerId: Id<'users'>,
  transactionIds: string[],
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

async function replaceItems(
  ctx: MutationCtx,
  listId: Id<'transactionLists'>,
  transactionIds: readonly Id<'transactions'>[],
  now: number,
) {
  const existing = await ctx.db
    .query('transactionListItems')
    .withIndex('by_list_position', (q) => q.eq('listId', listId))
    .collect();
  for (const item of existing) await ctx.db.delete(item._id);
  for (const [position, transactionId] of transactionIds.entries())
    await ctx.db.insert('transactionListItems', {
      listId,
      transactionId,
      position,
      createdAt: now,
    });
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
    const transactionIds = await validateTransactions(ctx, user._id, args.transactionIds);
    const now = Date.now();
    const listId = await ctx.db.insert('transactionLists', {
      ownerId: user._id,
      ...details,
      shareMode: 'private',
      transactionCount: transactionIds.length,
      createdAt: now,
      updatedAt: now,
    });
    await replaceItems(ctx, listId, transactionIds, now);
    return listId;
  },
});

export const update = mutation({
  args: {
    listId: v.id('transactionLists'),
    name: v.string(),
    description: v.optional(v.string()),
    icon: v.optional(v.string()),
    color: v.optional(v.string()),
    transactionIds: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const list = await ctx.db.get(args.listId);
    if (!list) throw new Error('LIST_NOT_FOUND');
    if (list.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
    const details = validateDetails(args);
    const transactionIds = await validateTransactions(ctx, user._id, args.transactionIds);
    const now = Date.now();
    await ctx.db.patch(list._id, {
      ...details,
      transactionCount: transactionIds.length,
      updatedAt: now,
    });
    await replaceItems(ctx, list._id, transactionIds, now);
    return list._id;
  },
});

type NormalizedRecipient = { email?: string; userId?: Id<'users'> };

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

async function resolveRecipients(ctx: MutationCtx, input: readonly string[]) {
  if (input.length > MAX_RECIPIENTS) throw new Error('LIST_TOO_MANY_RECIPIENTS');
  const results = await Promise.all(input.map((value) => resolveRecipient(ctx, value)));
  const unique = new Map<string, NormalizedRecipient>();
  for (const recipient of results) {
    const key = recipient.userId ? String(recipient.userId) : `email:${recipient.email}`;
    unique.set(key, recipient);
  }
  return [...unique.values()];
}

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
    const list = await ctx.db.get(args.listId);
    if (!list) throw new Error('LIST_NOT_FOUND');
    if (list.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
    if (args.mode === 'people' && args.recipients.length === 0)
      throw new Error('LIST_RECIPIENT_REQUIRED');

    const recipients = args.mode === 'people' ? await resolveRecipients(ctx, args.recipients) : [];
    const selfEmail = user.email?.trim().toLowerCase();
    const accepted = recipients.filter(
      (recipient) =>
        recipient.userId !== user._id && (!recipient.email || recipient.email !== selfEmail),
    );
    if (args.mode === 'people' && accepted.length === 0) throw new Error('LIST_RECIPIENT_REQUIRED');

    const now = Date.now();
    const token =
      args.mode === 'link'
        ? list.shareMode === 'link' && list.publicToken
          ? list.publicToken
          : makePublicToken()
        : undefined;
    const previous = await ctx.db
      .query('transactionListShares')
      .withIndex('by_list', (q) => q.eq('listId', list._id))
      .collect();
    const previouslyShared = new Set(
      previous.map((share) => share.userId && String(share.userId)).filter(Boolean),
    );
    for (const share of previous) await ctx.db.delete(share._id);
    for (const recipient of accepted)
      await ctx.db.insert('transactionListShares', {
        listId: list._id,
        ...(recipient.userId ? { userId: recipient.userId } : {}),
        ...(recipient.email ? { email: recipient.email } : {}),
        createdAt: now,
      });
    await ctx.db.patch(list._id, { shareMode: args.mode, publicToken: token, updatedAt: now });

    if (args.mode === 'people' && args.notify) {
      const ownerName = user.displayName?.trim() || user.username || 'Someone';
      for (const recipient of accepted) {
        if (!recipient.userId || previouslyShared.has(String(recipient.userId))) continue;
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
    }
    return { shareMode: args.mode, publicToken: token };
  },
});

export const remove = mutation({
  args: { listId: v.id('transactionLists') },
  handler: async (ctx, { listId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const list = await ctx.db.get(listId);
    if (!list) return false;
    if (list.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
    const [items, shares] = await Promise.all([
      ctx.db
        .query('transactionListItems')
        .withIndex('by_list_position', (q) => q.eq('listId', listId))
        .collect(),
      ctx.db
        .query('transactionListShares')
        .withIndex('by_list', (q) => q.eq('listId', listId))
        .collect(),
    ]);
    for (const item of items) await ctx.db.delete(item._id);
    for (const share of shares) await ctx.db.delete(share._id);
    await ctx.db.delete(listId);
    return true;
  },
});
