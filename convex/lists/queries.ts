import { v } from 'convex/values';
import { query, type QueryCtx } from '../_generated/server';
import type { Doc } from '../_generated/dataModel';
import { getOptionalUser } from '../shared/auth';
import { avatarUrlForUser } from '../avatars/helpers';
import {
  activeLinkByToken,
  getListAccess,
  verifiedNormalizedEmail,
  type ListRole,
  type ResolvedListAccess,
} from './access';

const pickerLimit = 300;

type SafeListItem = {
  id: string;
  title: string;
  type: Doc<'transactions'>['type'];
  contributor: string;
  amountMinor: bigint;
  currency: string;
  canRemove: boolean;
  occurredAt?: number;
  categoryName?: string;
  categoryIcon?: string;
  privateDetails?: { merchant?: string; note?: string };
};

/**
 * Shared list projections contain no transaction ID, account, attachment, or category ID.
 * Merchant and note are returned only to the authenticated owner of the underlying transaction.
 * `id` is the list-item ID only when the authenticated actor may remove that item;
 * otherwise it is a position-based display key for existing clients.
 */
export async function visibleItems(
  ctx: QueryCtx,
  list: Doc<'transactionLists'>,
  user: Doc<'users'> | null,
  role: ListRole,
): Promise<SafeListItem[]> {
  const rows = await ctx.db
    .query('transactionListItems')
    .withIndex('by_list_position', (q) => q.eq('listId', list._id))
    .collect();
  const categories = new Map<string, Promise<Doc<'categories'> | null>>();
  // Assign labels in list order so no user IDs or profile details leave the server.
  const visible = await Promise.all(
    rows.map(async (row, index) => {
      const transaction = await ctx.db.get(row.transactionId);
      if (!transaction || transaction.deletedAt !== undefined || transaction.status === 'voided')
        return null;

      const categoryId =
        list.showCategory && transaction.categoryId
          ? ctx.db.normalizeId('categories', transaction.categoryId)
          : null;
      let category = null;
      if (categoryId) {
        let categoryPromise = categories.get(categoryId);
        if (!categoryPromise) {
          categoryPromise = ctx.db.get(categoryId);
          categories.set(categoryId, categoryPromise);
        }
        category = await categoryPromise;
      }
      const canRemove = Boolean(
        user && (role === 'owner' || (role === 'editor' && transaction.ownerId === user._id)),
      );
      return {
        // An authorized remover gets the relation ID, never the underlying transaction ID.
        id: canRemove ? String(row._id) : `item-${index}`,
        contributorId: row.addedById ?? transaction.ownerId,
        title: transaction.title,
        type: transaction.type,
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
        canRemove,
        ...(list.showDateTime ? { occurredAt: transaction.occurredAt } : {}),
        ...(category ? { categoryName: category.name, categoryIcon: category.icon } : {}),
        ...(user && transaction.ownerId === user._id && (transaction.merchant || transaction.note)
          ? {
              privateDetails: {
                ...(transaction.merchant ? { merchant: transaction.merchant } : {}),
                ...(transaction.note ? { note: transaction.note } : {}),
              },
            }
          : {}),
      };
    }),
  );
  const contributors = new Map<Doc<'users'>['_id'], string>();
  const projected: SafeListItem[] = [];
  for (const row of visible) {
    if (!row) continue;
    const { contributorId, ...item } = row;
    if (!contributors.has(contributorId))
      contributors.set(contributorId, `Contributor ${contributors.size + 1}`);
    projected.push({
      ...item,
      contributor: contributorId === user?._id ? 'You' : contributors.get(contributorId)!,
    });
  }
  return projected;
}

function latestStateByList(states: Doc<'transactionListUserStates'>[]) {
  const result = new Map<string, Doc<'transactionListUserStates'>>();
  for (const state of states) {
    const key = String(state.listId);
    const previous = result.get(key);
    if (!previous || state.updatedAt > previous.updatedAt) result.set(key, state);
  }
  return result;
}

function hasSharing(
  list: Doc<'transactionLists'>,
  user: Doc<'users'>,
  shares: Doc<'transactionListShares'>[],
  links: Doc<'transactionListLinks'>[],
) {
  const email = verifiedNormalizedEmail(user);
  const now = Date.now();
  return Boolean(
    list.publicToken ||
    list.ownerId !== user._id ||
    (list.creatorId && list.creatorId !== user._id && list.creatorLeftAt === undefined) ||
    shares.some((share) =>
      share.userId ? share.userId !== user._id : share.email?.trim().toLowerCase() !== email,
    ) ||
    links.some((link) => link.revokedAt === undefined && (link.expiresAt ?? Infinity) > now),
  );
}

async function isSharedInDirectory(ctx: QueryCtx, access: ResolvedListAccess, user: Doc<'users'>) {
  if (access.source !== 'owner') return true;
  const [shares, links] = await Promise.all([
    ctx.db
      .query('transactionListShares')
      .withIndex('by_list', (q) => q.eq('listId', access.list._id))
      .collect(),
    ctx.db
      .query('transactionListLinks')
      .withIndex('by_list', (q) => q.eq('listId', access.list._id))
      .collect(),
  ]);
  return hasSharing(access.list, user, shares, links);
}

/** Lists active owned, shared, and link-recorded lists in the current user's directory. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];

    const email = verifiedNormalizedEmail(user);
    const [owned, created, userShares, emailShares, states] = await Promise.all([
      ctx.db
        .query('transactionLists')
        .withIndex('by_owner_updatedAt', (q) => q.eq('ownerId', user._id))
        .order('desc')
        .take(100),
      ctx.db
        .query('transactionLists')
        .withIndex('by_creator_updatedAt', (q) => q.eq('creatorId', user._id))
        .order('desc')
        .take(100),
      ctx.db
        .query('transactionListShares')
        .withIndex('by_user', (q) => q.eq('userId', user._id))
        .collect(),
      email
        ? ctx.db
            .query('transactionListShares')
            .withIndex('by_email', (q) => q.eq('email', email))
            .collect()
        : Promise.resolve([]),
      ctx.db
        .query('transactionListUserStates')
        .withIndex('by_user', (q) => q.eq('userId', user._id))
        .collect(),
    ]);

    const candidateIds = new Set<string>();
    for (const list of owned) candidateIds.add(String(list._id));
    for (const list of created) candidateIds.add(String(list._id));
    for (const share of [...userShares, ...emailShares]) candidateIds.add(String(share.listId));
    for (const state of states) {
      if (state.sourceLinkId || state.sourceLinkToken) candidateIds.add(String(state.listId));
    }

    const statesByList = latestStateByList(states);
    const rows = await Promise.all(
      [...candidateIds].map(async (value) => {
        const listId = ctx.db.normalizeId('transactionLists', value);
        if (!listId) return null;
        const state = statesByList.get(value);
        const access = await getListAccess(ctx, listId, user);
        if (!access) return null;
        if (
          access.role !== 'owner' &&
          (state?.archivedAt !== undefined || state?.removedAt !== undefined)
        )
          return null;
        return { access };
      }),
    );

    const visible = rows
      .filter((row): row is { access: ResolvedListAccess } => row !== null)
      .sort((left, right) => right.access.list.updatedAt - left.access.list.updatedAt);
    return Promise.all(
      visible.map(async ({ access }) => {
        return {
          id: String(access.list._id),
          name: access.list.name,
          description: access.list.description,
          icon: access.list.icon,
          color: access.list.color,
          shareMode: access.list.shareMode,
          transactionCount: access.list.transactionCount,
          updatedAt: access.list.updatedAt,
          // Preserve the legacy field while exposing the finer-grained role for newer clients.
          access: access.role === 'owner' ? ('owner' as const) : ('shared' as const),
          role: access.role,
          isShared: await isSharedInDirectory(ctx, access, user),
        };
      }),
    );
  },
});

/** Lists only this user's archived lists, while rechecking the underlying access route. */
export const archived = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const states = await ctx.db
      .query('transactionListUserStates')
      .withIndex('by_user', (q) => q.eq('userId', user._id))
      .collect();
    const statesByList = latestStateByList(states);
    const candidates = [...statesByList.entries()].filter(
      ([, state]) => state.archivedAt !== undefined && state.removedAt === undefined,
    );
    const rows = await Promise.all(
      candidates.map(async ([value]) => {
        const listId = ctx.db.normalizeId('transactionLists', value);
        if (!listId) return null;
        const access = await getListAccess(ctx, listId, user);
        return access && access.role !== 'owner' ? { access } : null;
      }),
    );
    return rows
      .filter((row): row is { access: ResolvedListAccess } => row !== null)
      .sort((left, right) => right.access.list.updatedAt - left.access.list.updatedAt)
      .map(({ access }) => ({
        id: String(access.list._id),
        name: access.list.name,
        description: access.list.description,
        icon: access.list.icon,
        color: access.list.color,
        shareMode: access.list.shareMode,
        transactionCount: access.list.transactionCount,
        updatedAt: access.list.updatedAt,
        access: access.role === 'owner' ? ('owner' as const) : ('shared' as const),
        role: access.role,
        isShared: true,
      }));
  },
});

/** The authenticated transaction picker returns only records owned by the current actor. */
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

/** Opens a list through a direct grant or an optional active bearer link. */
export const get = query({
  args: {
    listId: v.id('transactionLists'),
    linkToken: v.optional(v.string()),
  },
  handler: async (ctx, { listId, linkToken }) => {
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    const access = await getListAccess(
      ctx,
      listId,
      user,
      linkToken ? { token: linkToken } : undefined,
    );
    if (!access) return null;

    const isOwner = access.role === 'owner';
    const creatorId = access.list.creatorId ?? access.list.ownerId;
    const [items, owner, grants, links] = await Promise.all([
      visibleItems(ctx, access.list, user, access.role),
      ctx.db.get(access.list.ownerId),
      isOwner
        ? ctx.db
            .query('transactionListShares')
            .withIndex('by_list', (q) => q.eq('listId', access.list._id))
            .collect()
        : Promise.resolve([]),
      isOwner
        ? ctx.db
            .query('transactionListLinks')
            .withIndex('by_list', (q) => q.eq('listId', access.list._id))
            .collect()
        : Promise.resolve([]),
    ]);
    const creator =
      isOwner && access.list.creatorLeftAt === undefined && creatorId !== access.list.ownerId
        ? await ctx.db.get(creatorId)
        : null;

    const grantMembers = await Promise.all(
      grants.map(async (grant) => {
        const invited = grant.userId ? await ctx.db.get(grant.userId) : null;
        return {
          email: grant.email,
          username: invited?.username,
          displayName: invited?.displayName ?? invited?.name,
          avatarId: invited?.avatarId,
          avatarUrl: invited ? await avatarUrlForUser(ctx, invited) : null,
          userId: invited ? String(invited._id) : undefined,
          recipient: invited?.username ?? grant.email,
          role:
            invited &&
            (invited._id === access.list.ownerId ||
              (invited._id === creatorId && access.list.creatorLeftAt === undefined))
              ? 'owner'
              : (grant.role ?? 'viewer'),
          isSelf: invited?._id === user._id,
          isCreator: invited?._id === creatorId,
          isPrimaryOwner: invited?._id === access.list.ownerId,
        };
      }),
    );
    const memberUserIds = new Set(
      grantMembers.flatMap((member) => (member.userId ? [member.userId] : [])),
    );
    const members = [...grantMembers];
    const addOwnerRow = async (
      person: Doc<'users'> | null,
      flags: { creator: boolean; primary: boolean },
    ) => {
      if (!person || memberUserIds.has(String(person._id))) return;
      members.push({
        email: person.email,
        username: person.username,
        displayName: person.displayName ?? person.name,
        avatarId: person.avatarId,
        avatarUrl: await avatarUrlForUser(ctx, person),
        userId: String(person._id),
        recipient: person.username ?? person.email,
        role: 'owner',
        isSelf: person._id === user._id,
        isCreator: flags.creator,
        isPrimaryOwner: flags.primary,
      });
      memberUserIds.add(String(person._id));
    };
    if (isOwner) {
      await addOwnerRow(owner, {
        creator: owner?._id === creatorId,
        primary: true,
      });
      await addOwnerRow(creator, { creator: true, primary: false });
    }

    return {
      id: String(access.list._id),
      name: access.list.name,
      description: access.list.description,
      icon: access.list.icon,
      color: access.list.color,
      shareMode: access.list.shareMode,
      showCategory: access.list.showCategory ?? false,
      showDateTime: access.list.showDateTime ?? false,
      ...(isOwner
        ? {
            publicToken: access.list.publicToken,
            members,
            // Keep the pre-role clients' recipient shape while exposing each explicit role.
            recipients: members,
            links: links.map((link) => ({
              id: String(link._id),
              token: link.token,
              role: link.role,
              expiresAt: link.expiresAt,
              revokedAt: link.revokedAt,
              createdAt: link.createdAt,
            })),
          }
        : {}),
      transactionCount: access.list.transactionCount,
      updatedAt: access.list.updatedAt,
      access: isOwner ? ('owner' as const) : ('shared' as const),
      role: access.role,
      isShared: access.source !== 'owner' || hasSharing(access.list, user, grants, links),
      canAdd: Boolean(user && (access.role === 'owner' || access.role === 'editor')),
      ownerName: owner?.displayName ?? owner?.username ?? 'Finapp user',
      items,
    };
  },
});

/** Anonymous bearer-link projection. Even an editor link is view-only through this endpoint. */
export const getPublic = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const link = await activeLinkByToken(ctx, token);
    if (!link) return null;
    const [items, owner] = await Promise.all([
      visibleItems(ctx, link.list, null, 'viewer'),
      ctx.db.get(link.list.ownerId),
    ]);
    return {
      id: String(link.list._id),
      name: link.list.name,
      description: link.list.description,
      icon: link.list.icon,
      color: link.list.color,
      showCategory: link.list.showCategory ?? false,
      showDateTime: link.list.showDateTime ?? false,
      transactionCount: link.list.transactionCount,
      canAdd: false,
      linkRole: link.role,
      ownerName: owner?.displayName ?? owner?.username ?? 'Finapp user',
      items,
    };
  },
});
