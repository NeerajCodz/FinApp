import { query, type QueryCtx } from '../_generated/server';
import type { Doc } from '../_generated/dataModel';
import { v } from 'convex/values';
import { getOptionalUser } from '../shared/auth';

const pickerLimit = 300;

async function visibleItems(ctx: QueryCtx, listId: Doc<'transactionLists'>['_id']) {
  const rows = await ctx.db
    .query('transactionListItems')
    .withIndex('by_list_position', (q) => q.eq('listId', listId))
    .collect();
  const ordered = rows.sort((left, right) => left.position - right.position);
  const items = await Promise.all(
    ordered.map(async (row) => {
      const transaction = await ctx.db.get(row.transactionId);
      if (!transaction || transaction.deletedAt !== undefined || transaction.status === 'voided')
        return null;
      const categoryId = transaction.categoryId
        ? ctx.db.normalizeId('categories', transaction.categoryId)
        : null;
      const category = categoryId ? await ctx.db.get(categoryId) : null;
      return {
        id: String(transaction._id),
        title: transaction.title,
        merchant: transaction.merchant,
        type: transaction.type,
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
        occurredAt: transaction.occurredAt,
        categoryName: category?.name,
        categoryIcon: category?.icon,
        categoryColor: category?.color,
      };
    }),
  );
  return items.filter((item): item is NonNullable<typeof item> => item !== null);
}

async function hasPeopleAccess(
  ctx: QueryCtx,
  listId: Doc<'transactionLists'>['_id'],
  user: Doc<'users'>,
) {
  const byUser = await ctx.db
    .query('transactionListShares')
    .withIndex('by_user', (q) => q.eq('userId', user._id))
    .collect();
  if (byUser.some((share) => share.listId === listId)) return true;
  const email = user.email?.trim().toLowerCase();
  if (!email) return false;
  const byEmail = await ctx.db
    .query('transactionListShares')
    .withIndex('by_email', (q) => q.eq('email', email))
    .collect();
  return byEmail.some((share) => share.listId === listId);
}

/** Lists the current user's own and explicitly shared transaction lists. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const owned = await ctx.db
      .query('transactionLists')
      .withIndex('by_owner_updatedAt', (q) => q.eq('ownerId', user._id))
      .order('desc')
      .take(100);
    const userShares = await ctx.db
      .query('transactionListShares')
      .withIndex('by_user', (q) => q.eq('userId', user._id))
      .collect();
    const email = user.email?.trim().toLowerCase();
    const emailShares = email
      ? await ctx.db
          .query('transactionListShares')
          .withIndex('by_email', (q) => q.eq('email', email))
          .collect()
      : [];
    const sharedIds = new Set([...userShares, ...emailShares].map((share) => String(share.listId)));
    const shared = await Promise.all(
      [...sharedIds].map(async (id) => {
        const normalized = ctx.db.normalizeId('transactionLists', id);
        return normalized ? ctx.db.get(normalized) : null;
      }),
    );
    const rows = new Map<string, { list: Doc<'transactionLists'>; access: 'owner' | 'shared' }>();
    for (const list of owned) rows.set(String(list._id), { list, access: 'owner' });
    for (const list of shared) {
      if (
        list &&
        list.ownerId !== user._id &&
        list.shareMode === 'people' &&
        (await hasPeopleAccess(ctx, list._id, user))
      )
        rows.set(String(list._id), { list, access: 'shared' });
    }
    return [...rows.values()]
      .sort((left, right) => right.list.updatedAt - left.list.updatedAt)
      .map(({ list, access }) => ({
        id: String(list._id),
        name: list.name,
        description: list.description,
        icon: list.icon,
        color: list.color,
        shareMode: list.shareMode,
        transactionCount: list.transactionCount,
        updatedAt: list.updatedAt,
        access,
      }));
  },
});

/** The authenticated transaction picker used when creating and editing a list. */
export const transactionsForPicker = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const transactions = await ctx.db
      .query('transactions')
      .withIndex('by_owner_occurredAt', (q) => q.eq('ownerId', user._id))
      .order('desc')
      .take(pickerLimit);
    return Promise.all(
      transactions
        .filter(
          (transaction) => transaction.deletedAt === undefined && transaction.status !== 'voided',
        )
        .map(async (transaction) => {
          const categoryId = transaction.categoryId
            ? ctx.db.normalizeId('categories', transaction.categoryId)
            : null;
          const category = categoryId ? await ctx.db.get(categoryId) : null;
          return {
            id: String(transaction._id),
            title: transaction.title,
            merchant: transaction.merchant,
            type: transaction.type,
            amountMinor: transaction.amountMinor,
            currency: transaction.currency,
            occurredAt: transaction.occurredAt,
            categoryName: category?.name,
          };
        }),
    );
  },
});

/** Opens a list for its owner or an explicitly invited Finapp account. */
export const get = query({
  args: { listId: v.id('transactionLists') },
  handler: async (ctx, { listId }) => {
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    const list = await ctx.db.get(listId);
    if (!list) return null;
    const isOwner = list.ownerId === user._id;
    if (!isOwner && (list.shareMode !== 'people' || !(await hasPeopleAccess(ctx, listId, user))))
      return null;
    const [items, owner, grants] = await Promise.all([
      visibleItems(ctx, listId),
      ctx.db.get(list.ownerId),
      isOwner
        ? ctx.db
            .query('transactionListShares')
            .withIndex('by_list', (q) => q.eq('listId', listId))
            .collect()
        : Promise.resolve([]),
    ]);
    const recipients = await Promise.all(
      grants.map(async (grant) => {
        const invited = grant.userId ? await ctx.db.get(grant.userId) : null;
        return {
          email: grant.email,
          username: invited?.username,
          displayName: invited?.displayName ?? invited?.name,
        };
      }),
    );
    return {
      id: String(list._id),
      name: list.name,
      description: list.description,
      icon: list.icon,
      color: list.color,
      shareMode: list.shareMode,
      ...(isOwner ? { publicToken: list.publicToken, recipients } : {}),
      transactionCount: list.transactionCount,
      updatedAt: list.updatedAt,
      access: isOwner ? ('owner' as const) : ('shared' as const),
      ownerName: owner?.displayName ?? owner?.username ?? 'Finapp user',
      items,
    };
  },
});

/** Bearer-link access returns only the selected transaction fields needed to display the list. */
export const getPublic = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (!/^[0-9a-f]{64}$/.test(token)) return null;
    const list = await ctx.db
      .query('transactionLists')
      .withIndex('by_publicToken', (q) => q.eq('publicToken', token))
      .unique();
    if (!list || list.shareMode !== 'link' || list.publicToken !== token) return null;
    const [items, owner] = await Promise.all([
      visibleItems(ctx, list._id),
      ctx.db.get(list.ownerId),
    ]);
    return {
      name: list.name,
      description: list.description,
      icon: list.icon,
      color: list.color,
      transactionCount: list.transactionCount,
      ownerName: owner?.displayName ?? owner?.username ?? 'Finapp user',
      items,
    };
  },
});
