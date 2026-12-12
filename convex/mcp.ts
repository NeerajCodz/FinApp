import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { getOptionalUser } from './shared/auth';
import { query } from './_generated/server';
import type { Doc } from './_generated/dataModel';
import { normalizeNotificationPreferences } from './notifications/domain';
import { privacyFor } from './security';

/** Line items for output; an empty list reads as "no items". */
function lineItems(transaction: Doc<'transactions'>) {
  return transaction.items?.length ? transaction.items : undefined;
}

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
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      (args.minAmountMinor !== undefined &&
        args.maxAmountMinor !== undefined &&
        args.minAmountMinor > args.maxAmountMinor) ||
      !Number.isFinite(args.startAt) ||
      !Number.isFinite(args.endAt) ||
      args.endAt <= args.startAt ||
      args.endAt - args.startAt > 366 * 86_400_000 ||
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_FILTERS');
    }
    const page = await ctx.db
      .query('transactions')
      .withIndex('by_owner_occurredAt', (index) =>
        index.eq('ownerId', user._id).gte('occurredAt', args.startAt).lt('occurredAt', args.endAt),
      )
      .order('desc')
      .paginate(args.paginationOpts);
    const search = args.search?.trim().toLowerCase();
    const results = page.page
      .filter(
        (transaction) =>
          transaction.deletedAt === undefined &&
          transaction.status !== 'voided' &&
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
      )
      .map((transaction) => ({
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
      }));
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
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const { numItems } = args.paginationOpts;
    if (!Number.isInteger(numItems) || numItems < 1 || numItems > 100) {
      throw new Error('INVALID_PAGE_SIZE');
    }
    if (
      (args.startAt !== undefined || args.endAt !== undefined) &&
      (!Number.isFinite(args.startAt) ||
        !Number.isFinite(args.endAt) ||
        args.endAt! <= args.startAt! ||
        args.endAt! - args.startAt! > 366 * 86_400_000)
    ) {
      throw new Error('INVALID_DATE_RANGE');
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
      return {
        items: page.page.map((row) => ({
          id: row._id,
          goalId: row.goalId,
          amountMinor: row.amountMinor,
          currency: row.currency,
          accountId: row.accountId,
          occurredAt: row.occurredAt,
        })),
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
      return {
        items: page.page.map((row) => ({
          id: row._id,
          name: row.name,
          frequency: row.frequency,
          interval: row.interval,
          nextOccurrence: row.nextOccurrence,
          endDate: row.endDate,
          enabled: row.enabled,
          autoCreate: row.autoCreate,
        })),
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
    return {
      items: page.page.map((row) => ({
        id: row._id,
        type: row.type,
        title: row.title,
        body: row.body,
        entityType: row.entityType,
        entityId: row.entityId,
        createdAt: row.createdAt,
        readAt: row.readAt,
      })),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});
export const listGroups = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isInteger(paginationOpts.numItems) ||
      paginationOpts.numItems < 1 ||
      paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_PAGE_SIZE');
    }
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
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isFinite(args.startAt) ||
      !Number.isFinite(args.endAt) ||
      args.endAt <= args.startAt ||
      args.endAt - args.startAt > 366 * 86_400_000 ||
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_FILTERS');
    }
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (index) =>
        index.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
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
    return {
      items: page.page
        .filter((row) => row.deletedAt === undefined && row.status !== 'voided')
        .map((row) => ({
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
        })),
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
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const startAt = args.startAt ?? 0;
    const endAt = args.endAt ?? Date.now() + 1;
    if (
      !Number.isFinite(startAt) ||
      !Number.isFinite(endAt) ||
      endAt <= startAt ||
      endAt - startAt > 366 * 86_400_000 ||
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_FILTERS');
    }
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (index) =>
        index.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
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
    const senders = await Promise.all(visible.map((message) => ctx.db.get(message.senderId)));
    return {
      items: visible.map((message, index) => ({
        id: message._id,
        kind: message.kind,
        text: message.text,
        createdAt: message.createdAt,
        senderName: senders[index]?.displayName ?? senders[index]?.name ?? 'Finapp user',
      })),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const listFriends = query({
  args: {
    side: v.union(v.literal('low'), v.literal('high')),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_PAGE_SIZE');
    }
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
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_PAGE_SIZE');
    }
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
    const people = await Promise.all(otherIds.map((id) => ctx.db.get(id)));
    return {
      items: page.page.flatMap((request, index) => {
        const person = people[index];
        return person && person.deletedAt === undefined
          ? [
              {
                id: request._id,
                createdAt: request.createdAt,
                person: {
                  id: person._id,
                  username: person.username,
                  displayName: person.displayName ?? person.name ?? 'Finapp user',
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
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isFinite(args.startAt) ||
      !Number.isFinite(args.endAt) ||
      args.endAt <= args.startAt ||
      args.endAt - args.startAt > 366 * 86_400_000 ||
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_FILTERS');
    }
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (index) =>
        index.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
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
    return {
      // Undone payments stay in the table for history but are not part of the ledger.
      items: page.page
        .filter((settlement) => settlement.deletedAt === undefined)
        .map((settlement) => ({
          id: settlement._id,
          fromUserId: settlement.fromUserId,
          toUserId: settlement.toUserId,
          amountMinor: settlement.amountMinor,
          currency: settlement.currency,
          occurredAt: settlement.occurredAt,
          accountId: settlement.accountId,
        })),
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
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isFinite(args.startAt) ||
      !Number.isFinite(args.endAt) ||
      args.endAt <= args.startAt ||
      args.endAt - args.startAt > 366 * 86_400_000 ||
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_FILTERS');
    }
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
  args: { groupId: v.id('groups') },
  handler: async (ctx, { groupId }) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (index) => index.eq('groupId', groupId).eq('userId', user._id))
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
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
    };
  },
});

const MAX_PEOPLE_SEARCH_RESULTS = 20;
const MAX_PEOPLE_SEARCH_SCAN = 1_000;

export const searchPeople = query({
  args: { query: v.string() },
  handler: async (ctx, { query: rawQuery }) => {
    const current = await getOptionalUser(ctx);
    if (!current || current.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const prefix = rawQuery.trim().replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9_]{2,32}$/.test(prefix)) throw new Error('INVALID_SEARCH');
    const visible: Array<{
      id: Doc<'users'>['_id'];
      username: Doc<'users'>['username'];
      displayName: string;
    }> = [];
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
          visible.push({
            id: person._id,
            username: person.username,
            displayName: person.displayName ?? person.name ?? 'Finapp user',
          });
          if (visible.length >= MAX_PEOPLE_SEARCH_RESULTS) break;
        }
      }
      if (scanned >= MAX_PEOPLE_SEARCH_SCAN) break;
    }
    return visible;
  },
});
export const analyticsPreview = query({
  args: {
    startAt: v.number(),
    endAt: v.number(),
    previousStartAt: v.number(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isFinite(args.startAt) ||
      !Number.isFinite(args.endAt) ||
      !Number.isFinite(args.previousStartAt) ||
      args.endAt <= args.startAt ||
      args.startAt <= args.previousStartAt ||
      args.endAt - args.startAt > 366 * 86_400_000 ||
      args.endAt - args.previousStartAt > 732 * 86_400_000 ||
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_FILTERS');
    }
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
  args: { groupId: v.id('groups'), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_PAGE_SIZE');
    }
    const membership = await ctx.db
      .query('groupMembers')
      .withIndex('by_group_user', (index) =>
        index.eq('groupId', args.groupId).eq('userId', user._id),
      )
      .unique();
    if (!membership) throw new Error('NOT_MEMBER');
    const page = await ctx.db
      .query('groupMembers')
      .withIndex('by_group', (index) => index.eq('groupId', args.groupId))
      .paginate(args.paginationOpts);
    const profiles = await Promise.all(page.page.map((member) => ctx.db.get(member.userId)));
    return {
      items: page.page.flatMap((member, index) => {
        const profile = profiles[index];
        return profile && profile.deletedAt === undefined
          ? [
              {
                id: member.userId,
                role: member.role,
                joinedAt: member.joinedAt,
                username: profile.username,
                displayName: profile.displayName ?? profile.name ?? 'Finapp user',
              },
            ]
          : [];
      }),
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
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_PAGE_SIZE');
    }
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
    const groups = await Promise.all(pending.map((invite) => ctx.db.get(invite.groupId)));
    const inviters = await Promise.all(pending.map((invite) => ctx.db.get(invite.inviterId)));
    return {
      items: pending.flatMap((invite, index) => {
        const group = groups[index];
        const inviter = inviters[index];
        return group && group.archivedAt === undefined
          ? [
              {
                id: invite._id,
                groupId: group._id,
                groupName: group.name,
                createdAt: invite.createdAt,
                inviter: inviter
                  ? {
                      id: inviter._id,
                      displayName: inviter.displayName ?? inviter.name ?? 'Finapp user',
                    }
                  : null,
              },
            ]
          : [];
      }),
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
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_PAGE_SIZE');
    }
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
    const people = await Promise.all(
      page.page.map((conversation) =>
        ctx.db.get(args.side === 'low' ? conversation.userHighId : conversation.userLowId),
      ),
    );
    return {
      items: page.page.flatMap((conversation, index) => {
        const person = people[index];
        if (!person || person.deletedAt !== undefined) return [];
        return [
          {
            id: conversation._id,
            updatedAt: conversation.updatedAt,
            person: {
              id: person._id,
              username: person.username,
              displayName: person.displayName ?? person.name ?? 'Finapp user',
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
  args: { transactionId: v.string() },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const transactionId = ctx.db.normalizeId('transactions', args.transactionId);
    const transaction = transactionId ? await ctx.db.get(transactionId) : null;
    if (!transactionId || !transaction) throw new Error('TRANSACTION_UNAVAILABLE');
    const groupId = transaction.groupId ? ctx.db.normalizeId('groups', transaction.groupId) : null;
    const membership = groupId
      ? await ctx.db
          .query('groupMembers')
          .withIndex('by_group_user', (index) =>
            index.eq('groupId', groupId).eq('userId', user._id),
          )
          .unique()
      : null;
    const isOwner = transaction.ownerId === user._id;
    const readable = groupId ? membership !== null : isOwner && transaction.deletedAt === undefined;
    if (!readable) throw new Error('TRANSACTION_UNAVAILABLE');
    const names = new Map<string, string>();
    const nameOf = async (userId: Doc<'users'>['_id']) => {
      const cached = names.get(userId);
      if (cached) return cached;
      const profile = await ctx.db.get(userId);
      const name = profile?.displayName ?? profile?.name ?? 'Former member';
      names.set(userId, name);
      return name;
    };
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
    const categoryId = transaction.categoryId
      ? ctx.db.normalizeId('categories', transaction.categoryId)
      : null;
    const category = isOwner && categoryId ? await ctx.db.get(categoryId) : null;
    const account =
      isOwner && transaction.accountId ? await ctx.db.get(transaction.accountId) : null;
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
            accountName: account?.name,
            categoryId: transaction.categoryId,
            categoryName: category?.name,
          }
        : {}),
      createdById: transaction.ownerId,
      createdByName: await nameOf(transaction.ownerId),
      deleted: transaction.deletedAt !== undefined,
      items: lineItems(transaction),
      group: group
        ? {
            id: group._id,
            name: group.name,
            version: transaction.version ?? 1,
            payers: await Promise.all(
              payers.map(async (payer) => ({
                userId: payer.userId,
                displayName: await nameOf(payer.userId),
                amountMinor: payer.amountMinor,
              })),
            ),
            participants: await Promise.all(
              participants.map(async (participant) => ({
                userId: participant.userId,
                displayName: await nameOf(participant.userId),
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
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (
      !Number.isFinite(args.startAt) ||
      !Number.isFinite(args.endAt) ||
      args.endAt <= args.startAt ||
      args.endAt - args.startAt > 366 * 86_400_000 ||
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    ) {
      throw new Error('INVALID_FILTERS');
    }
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
    const senders = await Promise.all(page.page.map((message) => ctx.db.get(message.senderId)));
    return {
      items: page.page.map((message, index) => ({
        id: message._id,
        kind: message.kind,
        text: message.text,
        createdAt: message.createdAt,
        senderName: senders[index]?.displayName ?? senders[index]?.name ?? 'Finapp user',
      })),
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
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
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
