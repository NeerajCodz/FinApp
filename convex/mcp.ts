import {
  makeFunctionReference,
  paginationOptsValidator,
  type ApiFromModules,
  type FunctionReturnType,
} from 'convex/server';
import { v } from 'convex/values';
import { createInlineReconciliationBudget, resolveAccountBalance } from './accounts/balance';
import { avatarUrlForUser } from './avatars/helpers';
import type * as groupQueries from './groups/queries';
import { getOptionalUser } from './shared/auth';
import { query, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { normalizeNotificationPreferences } from './notifications/domain';
import { privacyFor } from './security';

type GroupQueries = ApiFromModules<{ groupQueries: typeof groupQueries }>['groupQueries'];

// Import only the group query types so these wrappers don't cycle through api.mcp's inferred types.
const groupBalancesRef = makeFunctionReference<
  'query',
  { groupId: string },
  FunctionReturnType<GroupQueries['balances']>
>('groups/queries:balances');
const groupExpenseHistoryRef = makeFunctionReference<
  'query',
  { transactionId: string },
  FunctionReturnType<GroupQueries['expenseHistory']>
>('groups/queries:expenseHistory');

const MAX_PAGE_SIZE = 100;
const MAX_WINDOW_MS = 366 * 86_400_000;

async function requireMcpUser(ctx: QueryCtx): Promise<Doc<'users'>> {
  const user = await getOptionalUser(ctx);
  if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
  return user;
}

function assertPageSize(numItems: number, errorCode: string): void {
  if (!Number.isInteger(numItems) || numItems < 1 || numItems > MAX_PAGE_SIZE) {
    throw new Error(errorCode);
  }
}

function assertDateWindow(
  startAt: number | undefined,
  endAt: number | undefined,
  errorCode: string,
): void {
  if (
    startAt === undefined ||
    endAt === undefined ||
    !Number.isFinite(startAt) ||
    !Number.isFinite(endAt) ||
    endAt <= startAt ||
    endAt - startAt > MAX_WINDOW_MS
  ) {
    throw new Error(errorCode);
  }
}

async function findGroupMembership(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  userId: Id<'users'>,
): Promise<Doc<'groupMembers'> | null> {
  return ctx.db
    .query('groupMembers')
    .withIndex('by_group_user', (index) => index.eq('groupId', groupId).eq('userId', userId))
    .unique();
}

async function requireGroupMember(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  userId: Id<'users'>,
): Promise<Doc<'groupMembers'>> {
  const membership = await findGroupMembership(ctx, groupId, userId);
  if (!membership) throw new Error('NOT_MEMBER');
  return membership;
}

/** Line items for output; an empty list reads as "no items". */
function lineItems(transaction: Doc<'transactions'>) {
  return transaction.items?.length ? transaction.items : undefined;
}

// Calls for the same key share the pending read, including when the document doesn't exist.
function keyedLoader<K, T>(load: (key: K) => Promise<T>) {
  const cache = new Map<K, Promise<T>>();
  return (key: K) => {
    let pending = cache.get(key);
    if (!pending) {
      pending = load(key);
      cache.set(key, pending);
    }
    return pending;
  };
}

async function avatarFields(ctx: QueryCtx, profile: Doc<'users'> | null) {
  return profile && profile.deletedAt === undefined
    ? { avatarId: profile.avatarId, avatarUrl: await avatarUrlForUser(ctx, profile) }
    : { avatarUrl: null };
}

function personLoader(ctx: QueryCtx, viewer: Doc<'users'>) {
  return keyedLoader(async (id: Id<'users'>) => {
    const profile = id === viewer._id ? viewer : await ctx.db.get(id);
    return { profile, ...(await avatarFields(ctx, profile)) };
  });
}

function personName(person: Doc<'users'> | null, fallback = 'Finapp user') {
  return person?.displayName ?? person?.name ?? fallback;
}

function messageVisuals(ctx: QueryCtx, viewer: Doc<'users'>, person = personLoader(ctx, viewer)) {
  return async (message: Doc<'groupMessages'> | Doc<'directMessages'>) => {
    const sender = await person(message.senderId);
    return {
      id: message._id,
      kind: message.kind,
      text: message.text,
      createdAt: message.createdAt,
      senderId: message.senderId,
      senderName: personName(sender.profile),
      senderAvatarId: sender.avatarId,
      senderAvatarUrl: sender.avatarUrl,
      mine: message.senderId === viewer._id,
    };
  };
}

function categoryLoader(ctx: QueryCtx, ownerId: Id<'users'>) {
  return keyedLoader(async (key: string | undefined) => {
    if (!key) return {};
    const id = ctx.db.normalizeId('categories', key);
    const category = id
      ? await ctx.db.get(id)
      : await ctx.db
          .query('categories')
          .withIndex('by_clientId', (q) => q.eq('clientId', key))
          .filter((q) => q.eq(q.field('ownerId'), ownerId))
          .first();
    return category?.ownerId === ownerId
      ? { categoryName: category.name, categoryIcon: category.icon, categoryColor: category.color }
      : {};
  });
}

function accountLoader(ctx: QueryCtx, ownerId: Id<'users'>) {
  return keyedLoader(async (id: Id<'accounts'> | null | undefined) => {
    const account = id ? await ctx.db.get(id) : null;
    return account?.ownerId === ownerId
      ? {
          accountName: account.name,
          accountType: account.type,
          accountIcon: account.icon,
          accountColor: account.color,
          accountProvider: account.provider,
        }
      : {};
  });
}

// The HTTP API reuses several MCP queries. Widget-only fields are opt-in, so those callers
// keep their existing response contracts and do not incur identity or appearance lookups.
const includeVisuals = v.optional(v.literal(true));

export const ownedCategoryVisuals = query({
  args: { keys: v.array(v.string()) },
  handler: async (ctx, { keys }) => {
    const user = await requireMcpUser(ctx);
    assertPageSize(keys.length, 'INVALID_PAGE_SIZE');
    const category = categoryLoader(ctx, user._id);
    return Promise.all([...new Set(keys)].map(async (key) => ({ key, ...(await category(key)) })));
  },
});

export const listAccounts = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireMcpUser(ctx);
    const accounts = await ctx.db
      .query('accounts')
      .withIndex('by_owner_archivedAt', (q) =>
        q.eq('ownerId', user._id).eq('archivedAt', undefined),
      )
      .collect();
    const budget = createInlineReconciliationBudget();
    const items = [];
    for (const account of accounts) {
      items.push({
        id: account._id,
        name: account.name,
        type: account.type,
        customType: account.customType,
        currency: account.currency,
        icon: account.icon,
        color: account.color,
        provider: account.provider,
        isIncludedInTotal: account.isIncludedInTotal,
        createdAt: account.createdAt,
        ...(await resolveAccountBalance(ctx, account, budget)),
      });
    }
    return items;
  },
});

const resourceValidator = v.union(
  v.literal('accounts'),
  v.literal('categories'),
  v.literal('goals'),
  v.literal('goalContributions'),
  v.literal('recurringRules'),
  v.literal('notifications'),
);

export const listTransactions = query({
  args: {
    startAt: v.number(),
    endAt: v.number(),
    accountId: v.optional(v.string()),
    categoryId: v.optional(v.string()),
    type: v.optional(
      v.union(
        v.literal('expense'),
        v.literal('income'),
        v.literal('transfer'),
        v.literal('refund'),
        v.literal('adjustment'),
      ),
    ),
    search: v.optional(v.string()),
    minAmountMinor: v.optional(v.int64()),
    maxAmountMinor: v.optional(v.int64()),
    personalOnly: v.optional(v.literal(true)),
    includeVisuals,
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    if (
      args.minAmountMinor !== undefined &&
      args.maxAmountMinor !== undefined &&
      args.minAmountMinor > args.maxAmountMinor
    ) {
      throw new Error('INVALID_FILTERS');
    }
    assertDateWindow(args.startAt, args.endAt, 'INVALID_FILTERS');
    assertPageSize(args.paginationOpts.numItems, 'INVALID_FILTERS');
    const page = await ctx.db
      .query('transactions')
      .withIndex('by_owner_occurredAt', (index) =>
        index.eq('ownerId', user._id).gte('occurredAt', args.startAt).lt('occurredAt', args.endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    const search = args.search?.trim().toLowerCase();
    const category = categoryLoader(ctx, user._id);
    const account = accountLoader(ctx, user._id);
    const visible = page.page.filter(
      (transaction) =>
        transaction.deletedAt === undefined &&
        transaction.status !== 'voided' &&
        (!args.personalOnly || transaction.groupId === undefined) &&
        (!args.accountId || String(transaction.accountId) === args.accountId) &&
        (!args.categoryId || transaction.categoryId === args.categoryId) &&
        (!args.type || transaction.type === args.type) &&
        (args.minAmountMinor === undefined || transaction.amountMinor >= args.minAmountMinor) &&
        (args.maxAmountMinor === undefined || transaction.amountMinor <= args.maxAmountMinor) &&
        (!search ||
          transaction.title.toLowerCase().includes(search) ||
          transaction.merchant?.toLowerCase().includes(search) ||
          transaction.note?.toLowerCase().includes(search) ||
          lineItems(transaction)?.some((item) => item.title.toLowerCase().includes(search))),
    );
    const results = await Promise.all(
      visible.map(async (transaction) => ({
        id: transaction._id,
        title: transaction.title,
        type: transaction.type,
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
        accountId: transaction.accountId,
        categoryId: transaction.categoryId,
        merchant: transaction.merchant,
        note: transaction.note,
        occurredAt: transaction.occurredAt,
        updatedAt: transaction.updatedAt,
        status: transaction.status,
        groupId: transaction.groupId,
        items: lineItems(transaction),
        ...(args.includeVisuals
          ? {
              ...(await category(transaction.categoryId)),
              ...(await account(transaction.accountId)),
            }
          : {}),
      })),
    );
    return {
      items: results,
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const listOwnedRecords = query({
  args: {
    resource: resourceValidator,
    startAt: v.optional(v.number()),
    endAt: v.optional(v.number()),
    includeVisuals,
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertPageSize(args.paginationOpts.numItems, 'INVALID_PAGE_SIZE');
    if (args.startAt !== undefined || args.endAt !== undefined) {
      assertDateWindow(args.startAt, args.endAt, 'INVALID_DATE_RANGE');
    }

    let page;
    if (args.resource === 'accounts') {
      page = await ctx.db
        .query('accounts')
        .withIndex('by_owner', (index) => index.eq('ownerId', user._id))
        .order('desc')
        .paginate(args.paginationOpts);
      return {
        items: page.page
          .filter((row) => row.archivedAt === undefined)
          .map((row) => ({
            id: row._id,
            name: row.name,
            type: row.type,
            currency: row.currency,
            openingBalanceMinor: row.openingBalanceMinor,
            isIncludedInTotal: row.isIncludedInTotal,
            includeInAnalytics: row.includeInAnalytics,
          })),
        nextCursor: page.isDone ? null : page.continueCursor,
        isDone: page.isDone,
      };
    }
    if (args.resource === 'categories') {
      page = await ctx.db
        .query('categories')
        .withIndex('by_owner', (index) => index.eq('ownerId', user._id))
        .order('desc')
        .paginate(args.paginationOpts);
      return {
        items: page.page
          .filter((row) => row.archivedAt === undefined)
          .map((row) => ({
            id: row._id,
            name: row.name,
            kind: row.kind,
            icon: row.icon,
            color: row.color,
            monthlyLimitMinor: row.monthlyLimitMinor,
            limitCurrency: row.limitCurrency,
            limitAlertPercent: row.limitAlertPercent,
          })),
        nextCursor: page.isDone ? null : page.continueCursor,
        isDone: page.isDone,
      };
    }
    if (args.resource === 'goals') {
      page = await ctx.db
        .query('goals')
        .withIndex('by_owner', (index) => index.eq('ownerId', user._id))
        .order('desc')
        .paginate(args.paginationOpts);
      return {
        items: page.page
          .filter((row) => row.archivedAt === undefined)
          .map((row) => ({
            id: row._id,
            name: row.name,
            targetAmountMinor: row.targetAmountMinor,
            currency: row.currency,
            targetDate: row.targetDate,
            monthlyContributionMinor: row.monthlyContributionMinor,
            completedAt: row.completedAt,
            ...(args.includeVisuals ? { icon: row.icon, color: row.color } : {}),
          })),
        nextCursor: page.isDone ? null : page.continueCursor,
        isDone: page.isDone,
      };
    }
    if (args.resource === 'goalContributions') {
      const startAt = args.startAt ?? 0;
      const endAt = args.endAt ?? Date.now();
      page = await ctx.db
        .query('goalContributions')
        .withIndex('by_owner_occurredAt', (index) =>
          index.eq('ownerId', user._id).gte('occurredAt', startAt).lt('occurredAt', endAt),
        )
        .order('desc')
        .paginate(args.paginationOpts);
      const goal = keyedLoader(async (id: Id<'goals'>) => {
        const row = await ctx.db.get(id);
        return row?.ownerId === user._id
          ? { goalName: row.name, goalIcon: row.icon, goalColor: row.color }
          : {};
      });
      const account = accountLoader(ctx, user._id);
      return {
        items: await Promise.all(
          page.page.map(async (row) => ({
            id: row._id,
            goalId: row.goalId,
            amountMinor: row.amountMinor,
            currency: row.currency,
            accountId: row.accountId,
            occurredAt: row.occurredAt,
            ...(args.includeVisuals
              ? {
                  ...(await goal(row.goalId)),
                  accountName: (
                    await account(
                      row.accountId ? ctx.db.normalizeId('accounts', row.accountId) : null,
                    )
                  ).accountName,
                }
              : {}),
          })),
        ),
        nextCursor: page.isDone ? null : page.continueCursor,
        isDone: page.isDone,
      };
    }
    if (args.resource === 'recurringRules') {
      page = await ctx.db
        .query('recurringRules')
        .withIndex('by_owner_nextOccurrence', (index) => index.eq('ownerId', user._id))
        .order('desc')
        .paginate(args.paginationOpts);
      const category = categoryLoader(ctx, user._id);
      return {
        items: await Promise.all(
          page.page.map(async (row) => {
            const template = row.template as {
              amountMinor?: unknown;
              categoryId?: unknown;
              currency?: unknown;
              type?: unknown;
            } | null;
            return {
              id: row._id,
              name: row.name,
              frequency: row.frequency,
              interval: row.interval,
              nextOccurrence: row.nextOccurrence,
              endDate: row.endDate,
              enabled: row.enabled,
              autoCreate: row.autoCreate,
              ...(args.includeVisuals && template
                ? {
                    amountMinor:
                      typeof template.amountMinor === 'bigint' ||
                      typeof template.amountMinor === 'number' ||
                      typeof template.amountMinor === 'string'
                        ? template.amountMinor
                        : undefined,
                    currency: typeof template.currency === 'string' ? template.currency : undefined,
                    type: typeof template.type === 'string' ? template.type : undefined,
                    ...(await category(
                      typeof template.categoryId === 'string' ? template.categoryId : undefined,
                    )),
                  }
                : {}),
            };
          }),
        ),
        nextCursor: page.isDone ? null : page.continueCursor,
        isDone: page.isDone,
      };
    }
    const startAt = args.startAt ?? 0;
    const endAt = args.endAt ?? Date.now();
    page = await ctx.db
      .query('notifications')
      .withIndex('by_recipient_createdAt', (index) =>
        index.eq('recipientId', user._id).gte('createdAt', startAt).lt('createdAt', endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    const person = personLoader(ctx, user);
    return {
      items: await Promise.all(
        page.page.map(async (row) => {
          const actorId =
            args.includeVisuals && row.actorId ? ctx.db.normalizeId('users', row.actorId) : null;
          const actor = actorId ? await person(actorId) : null;
          return {
            id: row._id,
            type: row.type,
            title: row.title,
            body: row.body,
            entityType: row.entityType,
            entityId: row.entityId,
            createdAt: row.createdAt,
            readAt: row.readAt,
            ...(actor?.profile && actor.profile.deletedAt === undefined
              ? {
                  actorName: personName(actor.profile),
                  actorAvatarId: actor.avatarId,
                  actorAvatarUrl: actor.avatarUrl,
                }
              : {}),
          };
        }),
      ),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});
export const listGroups = query({
  args: { paginationOpts: paginationOptsValidator, includeVisuals },
  handler: async (ctx, { paginationOpts, includeVisuals }) => {
    const user = await requireMcpUser(ctx);
    assertPageSize(paginationOpts.numItems, 'INVALID_PAGE_SIZE');
    const membershipPage = await ctx.db
      .query('groupMembers')
      .withIndex('by_user', (index) => index.eq('userId', user._id))
      .order('desc')
      .paginate(paginationOpts);
    const groupRows = await Promise.all(
      membershipPage.page.map(async (membership) => ({
        group: await ctx.db.get(membership.groupId),
        membership,
      })),
    );
    return {
      items: groupRows.flatMap(({ group, membership }) =>
        group && group.archivedAt === undefined
          ? [
              {
                id: group._id,
                name: group.name,
                currency: group.currency,
                memberRole: membership.role,
                updatedAt: group.updatedAt,
                ...(includeVisuals
                  ? { groupType: group.groupType, icon: group.icon, color: group.color }
                  : {}),
              },
            ]
          : [],
      ),
      nextCursor: membershipPage.isDone ? null : membershipPage.continueCursor,
      isDone: membershipPage.isDone,
    };
  },
});

export const listGroupExpenses = query({
  args: {
    groupId: v.id('groups'),
    startAt: v.number(),
    endAt: v.number(),
    includeVisuals,
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertDateWindow(args.startAt, args.endAt, 'INVALID_FILTERS');
    assertPageSize(args.paginationOpts.numItems, 'INVALID_FILTERS');
    await requireGroupMember(ctx, args.groupId, user._id);
    const page = await ctx.db
      .query('transactions')
      .withIndex('by_group_occurredAt', (index) =>
        index
          .eq('groupId', args.groupId)
          .gte('occurredAt', args.startAt)
          .lt('occurredAt', args.endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    const category = categoryLoader(ctx, user._id);
    const account = accountLoader(ctx, user._id);
    return {
      items: await Promise.all(
        page.page
          .filter((row) => row.deletedAt === undefined && row.status !== 'voided')
          .map(async (row) => ({
            id: row._id,
            title: row.title,
            type: row.type,
            amountMinor: row.amountMinor,
            currency: row.currency,
            occurredAt: row.occurredAt,
            accountId: row.accountId,
            categoryId: row.categoryId,
            createdById: row.ownerId,
            version: row.version ?? 1,
            items: lineItems(row),
            ...(args.includeVisuals && row.ownerId === user._id
              ? { ...(await category(row.categoryId)), ...(await account(row.accountId)) }
              : {}),
          })),
      ),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const listGroupMessages = query({
  args: {
    groupId: v.id('groups'),
    startAt: v.optional(v.number()),
    endAt: v.optional(v.number()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    const startAt = args.startAt ?? 0;
    const endAt = args.endAt ?? Date.now() + 1;
    assertDateWindow(startAt, endAt, 'INVALID_FILTERS');
    assertPageSize(args.paginationOpts.numItems, 'INVALID_FILTERS');
    await requireGroupMember(ctx, args.groupId, user._id);
    const now = Date.now();
    const page = await ctx.db
      .query('groupMessages')
      .withIndex('by_group_createdAt', (index) =>
        index.eq('groupId', args.groupId).gte('createdAt', startAt).lt('createdAt', endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    const visible = page.page.filter(
      (message) => message.expiresAt === undefined || message.expiresAt > now,
    );
    const [group, items] = await Promise.all([
      ctx.db.get(args.groupId),
      Promise.all(visible.map(messageVisuals(ctx, user))),
    ]);
    return {
      ...(group && group.archivedAt === undefined
        ? { groupName: group.name, groupIcon: group.icon, groupColor: group.color }
        : {}),
      meName: personName(user),
      items,
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

/**
 * @deprecated Use `api.social.queries.friends` instead. Retained as a compatibility alias
 * until deployed-client rollout is verified.
 */
export const listFriends = query({
  args: {
    side: v.union(v.literal('low'), v.literal('high')),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertPageSize(args.paginationOpts.numItems, 'INVALID_PAGE_SIZE');
    const page =
      args.side === 'low'
        ? await ctx.db
            .query('friendships')
            .withIndex('by_low', (index) => index.eq('userLowId', user._id))
            .paginate(args.paginationOpts)
        : await ctx.db
            .query('friendships')
            .withIndex('by_high', (index) => index.eq('userHighId', user._id))
            .paginate(args.paginationOpts);
    const friendIds = page.page.map((row) =>
      args.side === 'low' ? row.userHighId : row.userLowId,
    );
    const friends = await Promise.all(friendIds.map((id) => ctx.db.get(id)));
    return {
      items: friends.flatMap((friend) =>
        friend && friend.deletedAt === undefined
          ? [
              {
                id: friend._id,
                username: friend.username,
                displayName: friend.displayName ?? friend.name ?? 'Finapp user',
              },
            ]
          : [],
      ),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const listFriendRequests = query({
  args: {
    direction: v.union(v.literal('incoming'), v.literal('outgoing')),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertPageSize(args.paginationOpts.numItems, 'INVALID_PAGE_SIZE');
    const page =
      args.direction === 'incoming'
        ? await ctx.db
            .query('friendRequests')
            .withIndex('by_recipient_status', (index) =>
              index.eq('recipientId', user._id).eq('status', 'pending'),
            )
            .paginate(args.paginationOpts)
        : await ctx.db
            .query('friendRequests')
            .withIndex('by_requester_status', (index) =>
              index.eq('requesterId', user._id).eq('status', 'pending'),
            )
            .paginate(args.paginationOpts);
    const otherIds = page.page.map((row) =>
      args.direction === 'incoming' ? row.requesterId : row.recipientId,
    );
    const loadPerson = personLoader(ctx, user);
    const people = await Promise.all(otherIds.map(loadPerson));
    return {
      direction: args.direction,
      items: page.page.flatMap((request, index) => {
        const { profile: person, ...avatar } = people[index]!;
        return person && person.deletedAt === undefined
          ? [
              {
                id: request._id,
                createdAt: request.createdAt,
                person: {
                  id: person._id,
                  username: person.username,
                  displayName: personName(person),
                  ...avatar,
                },
              },
            ]
          : [];
      }),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});
export const listGroupSettlements = query({
  args: {
    groupId: v.id('groups'),
    startAt: v.number(),
    endAt: v.number(),
    includeVisuals,
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertDateWindow(args.startAt, args.endAt, 'INVALID_FILTERS');
    assertPageSize(args.paginationOpts.numItems, 'INVALID_FILTERS');
    await requireGroupMember(ctx, args.groupId, user._id);
    const page = await ctx.db
      .query('settlements')
      .withIndex('by_group_occurredAt', (index) =>
        index
          .eq('groupId', args.groupId)
          .gte('occurredAt', args.startAt)
          .lt('occurredAt', args.endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    const person = personLoader(ctx, user);
    async function settlementVisuals(settlement: Doc<'settlements'>) {
      const [from, to] = await Promise.all([
        person(settlement.fromUserId),
        person(settlement.toUserId),
      ]);
      return {
        fromName: personName(from.profile, 'Former member'),
        fromAvatarId: from.avatarId,
        fromAvatarUrl: from.avatarUrl,
        toName: personName(to.profile, 'Former member'),
        toAvatarId: to.avatarId,
        toAvatarUrl: to.avatarUrl,
        note: settlement.note,
      };
    }
    return {
      // Undone payments stay in the table for history but are not part of the ledger.
      items: await Promise.all(
        page.page
          .filter((settlement) => settlement.deletedAt === undefined)
          .map(async (settlement) => ({
            id: settlement._id,
            fromUserId: settlement.fromUserId,
            toUserId: settlement.toUserId,
            amountMinor: settlement.amountMinor,
            currency: settlement.currency,
            occurredAt: settlement.occurredAt,
            accountId: settlement.accountId,
            ...(args.includeVisuals ? await settlementVisuals(settlement) : {}),
          })),
      ),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});
export const dashboardPreview = query({
  args: {
    startAt: v.number(),
    endAt: v.number(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertDateWindow(args.startAt, args.endAt, 'INVALID_FILTERS');
    assertPageSize(args.paginationOpts.numItems, 'INVALID_FILTERS');
    const page = await ctx.db
      .query('transactions')
      .withIndex('by_owner_occurredAt', (index) =>
        index.eq('ownerId', user._id).gte('occurredAt', args.startAt).lt('occurredAt', args.endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    let incomeMinor = 0n;
    let spentMinor = 0n;
    for (const transaction of page.page) {
      if (transaction.deletedAt !== undefined || transaction.status !== 'posted') continue;
      if (transaction.currency !== (user.defaultCurrency ?? 'INR')) continue;
      if (transaction.type === 'income') incomeMinor += transaction.amountMinor;
      if (transaction.type === 'expense') spentMinor += transaction.amountMinor;
      if (transaction.type === 'refund') spentMinor -= transaction.amountMinor;
    }
    return {
      currency: user.defaultCurrency ?? 'INR',
      incomeMinor,
      spentMinor,
      pageCount: page.page.length,
      partial: !page.isDone,
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
      startAt: args.startAt,
      endAt: args.endAt,
    };
  },
});

export const groupSummary = query({
  args: { groupId: v.id('groups'), includeVisuals },
  handler: async (ctx, { groupId, includeVisuals }) => {
    const user = await requireMcpUser(ctx);
    const membership = await requireGroupMember(ctx, groupId, user._id);
    const group = await ctx.db.get(groupId);
    if (!group || group.archivedAt !== undefined) throw new Error('GROUP_UNAVAILABLE');
    return {
      id: group._id,
      name: group.name,
      currency: group.currency,
      description: group.description,
      groupType: group.groupType,
      purpose: group.purpose,
      location: group.location,
      startAt: group.startAt,
      endAt: group.endAt,
      memberRole: membership.role,
      updatedAt: group.updatedAt,
      ...(includeVisuals ? { icon: group.icon, color: group.color } : {}),
    };
  },
});

export const groupBalanceVisuals = query({
  args: { groupId: v.string() },
  handler: async (ctx, { groupId }) => {
    const user = await requireMcpUser(ctx);
    const balances = await ctx.runQuery(groupBalancesRef, { groupId });
    if (!balances) return null;
    if (balances.status !== 'ready') return { ...balances, meId: user._id };
    const person = personLoader(ctx, user);
    const members = await Promise.all(
      balances.members.map(async (member) => {
        const id = ctx.db.normalizeId('users', member.userId);
        const profile = id ? await person(id) : null;
        return { ...member, avatarId: profile?.avatarId, avatarUrl: profile?.avatarUrl ?? null };
      }),
    );
    return { ...balances, members, meId: user._id };
  },
});

export const groupExpenseHistory = query({
  args: { transactionId: v.string() },
  handler: async (ctx, { transactionId }) => {
    const user = await requireMcpUser(ctx);
    const id = ctx.db.normalizeId('transactions', transactionId);
    const expense = id ? await ctx.db.get(id) : null;
    if (!expense) throw new Error('TRANSACTION_UNAVAILABLE');
    const events = await ctx.runQuery(groupExpenseHistoryRef, { transactionId });
    if (!events) {
      if (!expense.groupId && expense.ownerId === user._id && expense.deletedAt === undefined)
        throw new Error('NOT_MEMBER');
      throw new Error('TRANSACTION_UNAVAILABLE');
    }
    const person = personLoader(ctx, user);
    return {
      currency: expense.currency,
      title: expense.title,
      events: await Promise.all(
        events.map(async (event) => {
          const actor = await person(event.actorId);
          return { ...event, actorAvatarId: actor.avatarId, actorAvatarUrl: actor.avatarUrl };
        }),
      ),
    };
  },
});

const MAX_PEOPLE_SEARCH_RESULTS = 20;
const MAX_PEOPLE_SEARCH_SCAN = 1_000;

export const searchPeople = query({
  args: { query: v.string() },
  handler: async (ctx, { query: rawQuery }) => {
    const current = await requireMcpUser(ctx);
    const prefix = rawQuery.trim().replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9_]{2,32}$/.test(prefix)) throw new Error('INVALID_SEARCH');
    const visible: Doc<'users'>[] = [];
    let scanned = 0;
    const candidates = ctx.db
      .query('users')
      .withIndex('by_username', (index) =>
        index.gte('username', prefix).lt('username', `${prefix}\uffff`),
      );
    for await (const person of candidates) {
      scanned += 1;
      if (person._id !== current._id && person.deletedAt === undefined) {
        if (person.username === prefix || (await privacyFor(ctx, person._id)).discoverable) {
          visible.push(person);
          if (visible.length >= MAX_PEOPLE_SEARCH_RESULTS) break;
        }
      }
      if (scanned >= MAX_PEOPLE_SEARCH_SCAN) break;
    }
    return Promise.all(
      visible.map(async (person) => ({
        id: person._id,
        username: person.username,
        displayName: personName(person),
        ...(await avatarFields(ctx, person)),
      })),
    );
  },
});

/**
 * @deprecated Use `api.analytics.queries.summary` instead. Retained as a compatibility alias
 * until deployed-client rollout is verified.
 */
export const analyticsPreview = query({
  args: {
    startAt: v.number(),
    endAt: v.number(),
    previousStartAt: v.number(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertDateWindow(args.startAt, args.endAt, 'INVALID_FILTERS');
    if (
      !Number.isFinite(args.previousStartAt) ||
      args.startAt <= args.previousStartAt ||
      args.endAt - args.previousStartAt > 2 * MAX_WINDOW_MS
    ) {
      throw new Error('INVALID_FILTERS');
    }
    assertPageSize(args.paginationOpts.numItems, 'INVALID_FILTERS');
    const page = await ctx.db
      .query('transactions')
      .withIndex('by_owner_occurredAt', (index) =>
        index
          .eq('ownerId', user._id)
          .gte('occurredAt', args.previousStartAt)
          .lt('occurredAt', args.endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    const accountIds = [
      ...new Set(
        page.page.flatMap((transaction) => (transaction.accountId ? [transaction.accountId] : [])),
      ),
    ];
    const accounts = await Promise.all(accountIds.map((accountId) => ctx.db.get(accountId)));
    const includedAccounts = new Set(
      accounts
        .filter((account) => account?.includeInAnalytics !== false)
        .map((account) => String(account?._id)),
    );
    let currentIncomeMinor = 0n;
    let currentSpentMinor = 0n;
    let previousIncomeMinor = 0n;
    let previousSpentMinor = 0n;
    for (const transaction of page.page) {
      if (
        transaction.deletedAt !== undefined ||
        transaction.status !== 'posted' ||
        transaction.currency !== user.defaultCurrency ||
        !includedAccounts.has(String(transaction.accountId))
      ) {
        continue;
      }
      const current = transaction.occurredAt >= args.startAt;
      if (transaction.type === 'income') {
        if (current) currentIncomeMinor += transaction.amountMinor;
        else previousIncomeMinor += transaction.amountMinor;
      } else if (transaction.type === 'expense' || transaction.type === 'refund') {
        const spending =
          transaction.type === 'refund' ? -transaction.amountMinor : transaction.amountMinor;
        if (current) currentSpentMinor += spending;
        else previousSpentMinor += spending;
      }
    }
    return {
      currency: user.defaultCurrency,
      currentIncomeMinor,
      currentSpentMinor,
      previousIncomeMinor,
      previousSpentMinor,
      recordsRead: page.page.length,
      partial: !page.isDone,
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
      previousStartAt: args.previousStartAt,
      startAt: args.startAt,
      endAt: args.endAt,
    };
  },
});

export const listGroupMembers = query({
  args: { groupId: v.id('groups'), paginationOpts: paginationOptsValidator, includeVisuals },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertPageSize(args.paginationOpts.numItems, 'INVALID_PAGE_SIZE');
    await requireGroupMember(ctx, args.groupId, user._id);
    const page = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (index) => index.eq('groupId', args.groupId))
      .paginate(args.paginationOpts);
    const profileOf = keyedLoader(async (id: Id<'users'>) => {
      const profile = id === user._id ? user : await ctx.db.get(id);
      return {
        profile,
        ...(args.includeVisuals ? await avatarFields(ctx, profile) : {}),
      };
    });
    const members = await Promise.all(
      page.page.map(async (member) => {
        const { profile, ...avatar } = await profileOf(member.userId);
        return profile && profile.deletedAt === undefined
          ? [
              {
                id: member.userId,
                role: member.role,
                joinedAt: member.joinedAt,
                username: profile.username,
                displayName: personName(profile),
                ...avatar,
              },
            ]
          : [];
      }),
    );
    return {
      items: members.flat(),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const listGroupInvitations = query({
  args: {
    lookup: v.union(v.literal('user'), v.literal('username'), v.literal('email')),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertPageSize(args.paginationOpts.numItems, 'INVALID_PAGE_SIZE');
    let page;
    if (args.lookup === 'user') {
      page = await ctx.db
        .query('groupInvites')
        .withIndex('by_invitee_user_status', (index) =>
          index.eq('inviteeUserId', user._id).eq('status', 'pending'),
        )
        .paginate(args.paginationOpts);
    } else if (args.lookup === 'username') {
      if (!user.username) throw new Error('USERNAME_UNAVAILABLE');
      page = await ctx.db
        .query('groupInvites')
        .withIndex('by_invitee_username', (index) =>
          index.eq('inviteeUsername', user.username!.toLowerCase()),
        )
        .paginate(args.paginationOpts);
    } else {
      if (!user.email) throw new Error('EMAIL_UNAVAILABLE');
      page = await ctx.db
        .query('groupInvites')
        .withIndex('by_invitee_email', (index) =>
          index.eq('inviteeEmail', user.email!.trim().toLowerCase()),
        )
        .paginate(args.paginationOpts);
    }
    const pending = page.page.filter((invite) => invite.status === 'pending');
    const groupOf = keyedLoader((id: Id<'groups'>) => ctx.db.get(id));
    const person = personLoader(ctx, user);
    const invitations = await Promise.all(
      pending.map(async (invite) => {
        const group = await groupOf(invite.groupId);
        if (!group || group.archivedAt !== undefined) return [];
        const { profile: inviter, ...avatar } = await person(invite.inviterId);
        return [
          {
            id: invite._id,
            groupId: group._id,
            groupName: group.name,
            groupIcon: group.icon,
            groupColor: group.color,
            createdAt: invite.createdAt,
            inviter: inviter
              ? { id: inviter._id, displayName: personName(inviter), ...avatar }
              : null,
          },
        ];
      }),
    );
    return {
      items: invitations.flat(),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
      lookup: args.lookup,
    };
  },
});
export const listDirectConversations = query({
  args: {
    side: v.union(v.literal('low'), v.literal('high')),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertPageSize(args.paginationOpts.numItems, 'INVALID_PAGE_SIZE');
    const page =
      args.side === 'low'
        ? await ctx.db
            .query('directConversations')
            .withIndex('by_pair', (index) => index.eq('userLowId', user._id))
            .paginate(args.paginationOpts)
        : await ctx.db
            .query('directConversations')
            .withIndex('by_high', (index) => index.eq('userHighId', user._id))
            .paginate(args.paginationOpts);
    const person = personLoader(ctx, user);
    const people = await Promise.all(
      page.page.map((conversation) =>
        person(args.side === 'low' ? conversation.userHighId : conversation.userLowId),
      ),
    );
    return {
      items: page.page.flatMap((conversation, index) => {
        const { profile: person, ...avatar } = people[index]!;
        if (!person || person.deletedAt !== undefined) return [];
        return [
          {
            id: conversation._id,
            updatedAt: conversation.updatedAt,
            person: {
              id: person._id,
              username: person.username,
              displayName: personName(person),
              ...avatar,
            },
          },
        ];
      }),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

/**
 * One transaction with its line items and, for group expenses, the payer and participant split.
 * Readable by its owner, or by a current member of the expense's group (deleted group expenses
 * stay readable so their audit history keeps context).
 */
export const getTransaction = query({
  args: { transactionId: v.string(), includeVisuals },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    const transactionId = ctx.db.normalizeId('transactions', args.transactionId);
    const transaction = transactionId ? await ctx.db.get(transactionId) : null;
    if (!transactionId || !transaction) throw new Error('TRANSACTION_UNAVAILABLE');
    const groupId = transaction.groupId ? ctx.db.normalizeId('groups', transaction.groupId) : null;
    const membership = groupId ? await findGroupMembership(ctx, groupId, user._id) : null;
    const isOwner = transaction.ownerId === user._id;
    const readable = groupId ? membership !== null : isOwner && transaction.deletedAt === undefined;
    if (!readable) throw new Error('TRANSACTION_UNAVAILABLE');
    const profileOf = keyedLoader(async (id: Id<'users'>) => {
      const profile = id === user._id ? user : await ctx.db.get(id);
      const avatar = args.includeVisuals ? await avatarFields(ctx, profile) : undefined;
      return {
        displayName: personName(profile, 'Former member'),
        avatarId: avatar?.avatarId,
        avatarUrl: avatar?.avatarUrl,
      };
    });
    const [group, payers, participants] = groupId
      ? await Promise.all([
          ctx.db.get(groupId),
          ctx.db
            .query('expensePayers')
            .withIndex('by_transaction', (index) => index.eq('transactionId', transactionId))
            .collect(),
          ctx.db
            .query('expenseParticipants')
            .withIndex('by_transaction', (index) => index.eq('transactionId', transactionId))
            .collect(),
        ])
      : [null, [], []];
    const categoryKey =
      args.includeVisuals || !transaction.categoryId
        ? transaction.categoryId
        : (ctx.db.normalizeId('categories', transaction.categoryId) ?? undefined);
    const [creator, category, account] = await Promise.all([
      profileOf(transaction.ownerId),
      isOwner ? categoryLoader(ctx, user._id)(categoryKey) : null,
      isOwner ? accountLoader(ctx, user._id)(transaction.accountId) : null,
    ]);
    return {
      id: transaction._id,
      title: transaction.title,
      type: transaction.type,
      status: transaction.status,
      amountMinor: transaction.amountMinor,
      currency: transaction.currency,
      occurredAt: transaction.occurredAt,
      updatedAt: transaction.updatedAt,
      merchant: transaction.merchant,
      note: transaction.note,
      ...(isOwner
        ? {
            accountId: transaction.accountId,
            accountName: account?.accountName,
            categoryId: transaction.categoryId,
            categoryName: category?.categoryName,
            ...(args.includeVisuals ? { ...account, ...category } : {}),
          }
        : {}),
      createdById: transaction.ownerId,
      createdByName: creator.displayName,
      ...(args.includeVisuals
        ? { createdByAvatarId: creator.avatarId, createdByAvatarUrl: creator.avatarUrl }
        : {}),
      deleted: transaction.deletedAt !== undefined,
      items: lineItems(transaction),
      group: group
        ? {
            id: group._id,
            name: group.name,
            ...(args.includeVisuals ? { icon: group.icon, color: group.color } : {}),
            version: transaction.version ?? 1,
            payers: await Promise.all(
              payers.map(async (payer) => ({
                userId: payer.userId,
                ...(await profileOf(payer.userId)),
                amountMinor: payer.amountMinor,
              })),
            ),
            participants: await Promise.all(
              participants.map(async (participant) => ({
                userId: participant.userId,
                ...(await profileOf(participant.userId)),
                amountMinor: participant.amountMinor,
                method: participant.method,
                basisValue: participant.basisValue,
              })),
            ),
          }
        : null,
    };
  },
});

export const listDirectMessages = query({
  args: {
    conversationId: v.id('directConversations'),
    startAt: v.number(),
    endAt: v.number(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireMcpUser(ctx);
    assertDateWindow(args.startAt, args.endAt, 'INVALID_FILTERS');
    assertPageSize(args.paginationOpts.numItems, 'INVALID_FILTERS');
    const conversation = await ctx.db.get(args.conversationId);
    if (
      !conversation ||
      (conversation.userLowId !== user._id && conversation.userHighId !== user._id)
    ) {
      throw new Error('CONVERSATION_UNAVAILABLE');
    }
    const page = await ctx.db
      .query('directMessages')
      .withIndex('by_conversation_createdAt', (index) =>
        index
          .eq('conversationId', args.conversationId)
          .gte('createdAt', args.startAt)
          .lt('createdAt', args.endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    const person = personLoader(ctx, user);
    const peerId =
      conversation.userLowId === user._id ? conversation.userHighId : conversation.userLowId;
    const [peer, items] = await Promise.all([
      person(peerId),
      Promise.all(page.page.map(messageVisuals(ctx, user, person))),
    ]);
    return {
      withName: personName(peer.profile),
      avatarId: peer.avatarId,
      avatarUrl: peer.avatarUrl,
      meName: personName(user),
      items,
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

/** Unread notifications are counted among this many of the newest; more reads as "500+". */
const NOTIFICATION_UNREAD_SCAN = 500;

/** The caller's unread notification count and per-type notification preferences. */
export const notificationState = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireMcpUser(ctx);
    const [recent, settings] = await Promise.all([
      ctx.db
        .query('notifications')
        .withIndex('by_recipient_createdAt', (index) => index.eq('recipientId', user._id))
        .order('desc')
        .take(NOTIFICATION_UNREAD_SCAN + 1),
      ctx.db
        .query('userSettings')
        .withIndex('by_user', (index) => index.eq('userId', user._id))
        .unique(),
    ]);
    const scanned = recent.slice(0, NOTIFICATION_UNREAD_SCAN);
    return {
      unreadCount: scanned.filter((row) => row.readAt === undefined).length,
      unreadCapped: recent.length > NOTIFICATION_UNREAD_SCAN,
      preferences: normalizeNotificationPreferences(settings?.notificationPreferences),
    };
  },
});
