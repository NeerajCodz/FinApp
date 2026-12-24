import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import { defaultNotificationPreferences } from '../../convex/notifications/domain';

const modules = import.meta.glob('../../convex/**/*.ts');

async function fixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const verified = { emailVerificationTime: Date.now(), defaultCurrency: 'USD' };
    const firstId = await ctx.db.insert('users', {
      ...verified,
      email: 'first@example.com',
      username: 'first_user',
      displayName: 'First',
    });
    const secondId = await ctx.db.insert('users', {
      ...verified,
      email: 'second@example.com',
      username: 'second_user',
      displayName: 'Second',
    });
    const thirdId = await ctx.db.insert('users', {
      ...verified,
      email: 'third@example.com',
      username: 'third_user',
    });
    return { firstId, secondId, thirdId };
  });
  const signedIn = (id: string) => t.withIdentity({ subject: `${id}|session` });
  return {
    t,
    ids,
    first: signedIn(ids.firstId),
    second: signedIn(ids.secondId),
    third: signedIn(ids.thirdId),
  };
}

describe('social.mutations.removeFriend', () => {
  it('ends the friendship from either side and allows a fresh request afterwards', async () => {
    const { first, second, ids } = await fixture();
    const request = await first.mutation(api.social.mutations.sendRequest, {
      recipientId: ids.secondId,
    });
    await second.mutation(api.social.mutations.respondToRequest, {
      requestId: request.requestId,
      response: 'accept',
    });
    expect(await first.query(api.social.queries.friends, {})).toHaveLength(1);

    await second.mutation(api.social.mutations.removeFriend, { userId: ids.firstId });
    expect(await first.query(api.social.queries.friends, {})).toEqual([]);
    expect(await second.query(api.social.queries.friends, {})).toEqual([]);
    const relationship = await first.query(api.social.queries.relationship, {
      userId: ids.secondId,
    });
    expect(relationship?.status).toBe('none');

    const again = await first.mutation(api.social.mutations.sendRequest, {
      recipientId: ids.secondId,
    });
    expect(again.status).toBe('pending');
  });

  it('rejects removing yourself or someone who is not a friend', async () => {
    const { first, ids } = await fixture();
    await expect(
      first.mutation(api.social.mutations.removeFriend, { userId: ids.firstId }),
    ).rejects.toThrow('CANNOT_FRIEND_SELF');
    await expect(
      first.mutation(api.social.mutations.removeFriend, { userId: ids.thirdId }),
    ).rejects.toThrow('NOT_FRIENDS');
  });

  it('requires a signed-in user', async () => {
    const { t, ids } = await fixture();
    await expect(
      t.mutation(api.social.mutations.removeFriend, { userId: ids.secondId }),
    ).rejects.toThrow('AUTH_REQUIRED');
  });
});

describe('mcp.notificationState', () => {
  it('counts only the caller’s unread notifications and resolves preferences', async () => {
    const { t, first, ids } = await fixture();
    await t.run(async (ctx) => {
      await ctx.db.insert('userSettings', {
        userId: ids.firstId,
        currency: 'USD',
        timezone: 'UTC',
        firstDayOfWeek: 1,
        financialMonthStart: 1,
        language: 'en',
        appearance: 'system',
        notificationPreferences: { goal: false },
        appLockPreferences: { enabled: false, fallback: 'device-pin' },
        updatedAt: 1,
      });
      const base = { type: 'goal', title: 'Goal', body: 'Body' };
      await ctx.db.insert('notifications', { ...base, recipientId: ids.firstId, createdAt: 1 });
      await ctx.db.insert('notifications', { ...base, recipientId: ids.firstId, createdAt: 2 });
      await ctx.db.insert('notifications', {
        ...base,
        recipientId: ids.firstId,
        createdAt: 3,
        readAt: 4,
      });
      await ctx.db.insert('notifications', { ...base, recipientId: ids.secondId, createdAt: 5 });
    });
    const state = await first.query(api.mcp.notificationState, {});
    expect(state).toEqual({
      unreadCount: 2,
      unreadCapped: false,
      preferences: { ...defaultNotificationPreferences, goal: false },
    });
  });

  it('uses default preferences without settings and requires sign-in', async () => {
    const { t, second } = await fixture();
    expect(await second.query(api.mcp.notificationState, {})).toEqual({
      unreadCount: 0,
      unreadCapped: false,
      preferences: defaultNotificationPreferences,
    });
    await expect(t.query(api.mcp.notificationState, {})).rejects.toThrow('AUTH_REQUIRED');
  });
});

describe('mcp guard helpers', () => {
  const DAY = 86_400_000;
  const validPage = { numItems: 25, cursor: null };

  async function guardFixture() {
    const base = await fixture();
    const now = Date.now();
    const extra = await base.t.run(async (ctx) => {
      const deletedId = await ctx.db.insert('users', {
        email: 'deleted@example.com',
        emailVerificationTime: now,
        defaultCurrency: 'USD',
        username: 'deleted_user',
        deletedAt: now,
      });
      const accountId = await ctx.db.insert('accounts', {
        ownerId: base.ids.firstId,
        name: 'Checking',
        type: 'bank',
        currency: 'USD',
        openingBalanceMinor: 0n,
        isIncludedInTotal: true,
        createdAt: now,
        updatedAt: now,
      });
      const groupId = await ctx.db.insert('groups', {
        ownerId: base.ids.firstId,
        name: 'Shared',
        currency: 'USD',
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert('groupMembers', {
        groupId,
        userId: base.ids.firstId,
        role: 'owner',
        joinedAt: now,
      });
      const [userLowId, userHighId] =
        base.ids.firstId < base.ids.secondId
          ? [base.ids.firstId, base.ids.secondId]
          : [base.ids.secondId, base.ids.firstId];
      const conversationId = await ctx.db.insert('directConversations', {
        userLowId,
        userHighId,
        createdAt: now,
        updatedAt: now,
      });
      const deletedPersonalTxId = await ctx.db.insert('transactions', {
        ownerId: base.ids.firstId,
        accountId,
        type: 'expense',
        amountMinor: 1000n,
        currency: 'USD',
        title: 'Deleted',
        status: 'posted',
        occurredAt: now - DAY,
        createdAt: now,
        updatedAt: now,
        deletedAt: now,
      });
      const groupTxId = await ctx.db.insert('transactions', {
        ownerId: base.ids.firstId,
        accountId,
        groupId,
        type: 'expense',
        amountMinor: 2000n,
        currency: 'USD',
        title: 'Group Dinner',
        status: 'posted',
        occurredAt: now - DAY,
        createdAt: now,
        updatedAt: now,
      });
      return { deletedId, groupId, conversationId, deletedPersonalTxId, groupTxId };
    });
    return {
      ...base,
      ...extra,
      now,
      deleted: base.t.withIdentity({ subject: `${extra.deletedId}|session` }),
    };
  }

  it('rejects unauthenticated and soft-deleted callers with AUTH_REQUIRED', async () => {
    const { t, deleted, groupId, conversationId, groupTxId, now } = await guardFixture();
    const startAt = now - 7 * DAY;
    const endAt = now;

    for (const caller of [t, deleted]) {
      await expect(
        caller.query(api.mcp.listTransactions, { startAt, endAt, paginationOpts: validPage }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listOwnedRecords, { resource: 'accounts', paginationOpts: validPage }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(caller.query(api.mcp.listGroups, { paginationOpts: validPage })).rejects.toThrow(
        'AUTH_REQUIRED',
      );
      await expect(
        caller.query(api.mcp.listGroupExpenses, {
          groupId,
          startAt,
          endAt,
          paginationOpts: validPage,
        }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listGroupMessages, {
          groupId,
          startAt,
          endAt,
          paginationOpts: validPage,
        }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listFriends, { side: 'low', paginationOpts: validPage }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listFriendRequests, {
          direction: 'incoming',
          paginationOpts: validPage,
        }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listGroupSettlements, {
          groupId,
          startAt,
          endAt,
          paginationOpts: validPage,
        }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.dashboardPreview, { startAt, endAt, paginationOpts: validPage }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(caller.query(api.mcp.groupSummary, { groupId })).rejects.toThrow(
        'AUTH_REQUIRED',
      );
      await expect(caller.query(api.mcp.searchPeople, { query: 'first' })).rejects.toThrow(
        'AUTH_REQUIRED',
      );
      await expect(
        caller.query(api.mcp.analyticsPreview, {
          startAt,
          endAt,
          previousStartAt: startAt - 7 * DAY,
          paginationOpts: validPage,
        }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listGroupMembers, { groupId, paginationOpts: validPage }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listGroupInvitations, {
          lookup: 'user',
          paginationOpts: validPage,
        }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listDirectConversations, { side: 'low', paginationOpts: validPage }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.getTransaction, { transactionId: groupTxId }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(
        caller.query(api.mcp.listDirectMessages, {
          conversationId,
          startAt,
          endAt,
          paginationOpts: validPage,
        }),
      ).rejects.toThrow('AUTH_REQUIRED');
      await expect(caller.query(api.mcp.notificationState, {})).rejects.toThrow('AUTH_REQUIRED');
    }
  });

  it('throws INVALID_PAGE_SIZE for invalid page sizes and preserves INVALID_DATE_RANGE on listOwnedRecords', async () => {
    const { first, groupId, now } = await guardFixture();
    const badPages = [
      { numItems: 0, cursor: null },
      { numItems: 101, cursor: null },
      { numItems: 1.5, cursor: null },
    ];

    for (const paginationOpts of badPages) {
      await expect(
        first.query(api.mcp.listOwnedRecords, {
          resource: 'accounts',
          startAt: now,
          endAt: now - DAY,
          paginationOpts,
        }),
      ).rejects.toThrow('INVALID_PAGE_SIZE');
      await expect(first.query(api.mcp.listGroups, { paginationOpts })).rejects.toThrow(
        'INVALID_PAGE_SIZE',
      );
      await expect(
        first.query(api.mcp.listFriends, { side: 'low', paginationOpts }),
      ).rejects.toThrow('INVALID_PAGE_SIZE');
      await expect(
        first.query(api.mcp.listFriendRequests, { direction: 'incoming', paginationOpts }),
      ).rejects.toThrow('INVALID_PAGE_SIZE');
      await expect(
        first.query(api.mcp.listGroupMembers, { groupId, paginationOpts }),
      ).rejects.toThrow('INVALID_PAGE_SIZE');
      await expect(
        first.query(api.mcp.listGroupInvitations, { lookup: 'user', paginationOpts }),
      ).rejects.toThrow('INVALID_PAGE_SIZE');
      await expect(
        first.query(api.mcp.listDirectConversations, { side: 'low', paginationOpts }),
      ).rejects.toThrow('INVALID_PAGE_SIZE');
    }

    await expect(
      first.query(api.mcp.listOwnedRecords, {
        resource: 'notifications',
        startAt: now - DAY,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_DATE_RANGE');
    await expect(
      first.query(api.mcp.listOwnedRecords, {
        resource: 'notifications',
        startAt: now,
        endAt: now,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_DATE_RANGE');
    await expect(
      first.query(api.mcp.listOwnedRecords, {
        resource: 'notifications',
        startAt: now - 367 * DAY,
        endAt: now,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_DATE_RANGE');
  });

  it('throws INVALID_FILTERS for invalid page size, date windows, and analytics bounds', async () => {
    const { first, groupId, conversationId, now } = await guardFixture();
    const validStart = now - 7 * DAY;
    const validEnd = now;
    const tooWideStart = now - 367 * DAY;
    const badPage = { numItems: 101, cursor: null };

    await expect(
      first.query(api.mcp.listTransactions, {
        startAt: tooWideStart,
        endAt: validEnd,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.listTransactions, {
        startAt: validStart,
        endAt: validEnd,
        paginationOpts: badPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.listGroupExpenses, {
        groupId,
        startAt: tooWideStart,
        endAt: validEnd,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.listGroupExpenses, {
        groupId,
        startAt: validStart,
        endAt: validEnd,
        paginationOpts: badPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.listGroupMessages, {
        groupId,
        startAt: tooWideStart,
        endAt: validEnd,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.listGroupMessages, {
        groupId,
        startAt: validStart,
        endAt: validEnd,
        paginationOpts: badPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.listGroupSettlements, {
        groupId,
        startAt: tooWideStart,
        endAt: validEnd,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.dashboardPreview, {
        startAt: validEnd,
        endAt: validStart,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.dashboardPreview, {
        startAt: validStart,
        endAt: validEnd,
        paginationOpts: badPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.analyticsPreview, {
        startAt: validStart,
        endAt: validEnd,
        previousStartAt: validStart,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.analyticsPreview, {
        startAt: now - 300 * DAY,
        endAt: validEnd,
        previousStartAt: now - 733 * DAY,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.analyticsPreview, {
        startAt: validStart,
        endAt: validEnd,
        previousStartAt: validStart - 7 * DAY,
        paginationOpts: badPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.listDirectMessages, {
        conversationId,
        startAt: tooWideStart,
        endAt: validEnd,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
    await expect(
      first.query(api.mcp.listDirectMessages, {
        conversationId,
        startAt: validStart,
        endAt: validEnd,
        paginationOpts: badPage,
      }),
    ).rejects.toThrow('INVALID_FILTERS');
  });

  it('throws NOT_MEMBER for non-members on group-scoped queries and preserves TRANSACTION_UNAVAILABLE in getTransaction', async () => {
    const { first, second, groupId, deletedPersonalTxId, groupTxId, now } = await guardFixture();
    const startAt = now - 7 * DAY;
    const endAt = now;

    await expect(
      second.query(api.mcp.listGroupExpenses, {
        groupId,
        startAt,
        endAt,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('NOT_MEMBER');
    await expect(
      second.query(api.mcp.listGroupMessages, {
        groupId,
        startAt,
        endAt,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('NOT_MEMBER');
    await expect(
      second.query(api.mcp.listGroupSettlements, {
        groupId,
        startAt,
        endAt,
        paginationOpts: validPage,
      }),
    ).rejects.toThrow('NOT_MEMBER');
    await expect(second.query(api.mcp.groupSummary, { groupId })).rejects.toThrow('NOT_MEMBER');
    await expect(
      second.query(api.mcp.listGroupMembers, { groupId, paginationOpts: validPage }),
    ).rejects.toThrow('NOT_MEMBER');

    const summary = await first.query(api.mcp.groupSummary, { groupId });
    expect(summary.memberRole).toBe('owner');

    await expect(
      second.query(api.mcp.getTransaction, { transactionId: groupTxId }),
    ).rejects.toThrow('TRANSACTION_UNAVAILABLE');
    await expect(
      first.query(api.mcp.getTransaction, { transactionId: deletedPersonalTxId }),
    ).rejects.toThrow('TRANSACTION_UNAVAILABLE');
  });

  it('keeps deprecated listFriends and analyticsPreview compatibility aliases in parity with canonical queries', async () => {
    const {
      t,
      first,
      second,
      ids: { firstId, secondId },
      now,
    } = await guardFixture();
    const [userLowId, userHighId] =
      String(firstId) < String(secondId) ? [firstId, secondId] : [secondId, firstId];
    const firstSide = userLowId === firstId ? 'low' : 'high';
    const otherSide = firstSide === 'low' ? 'high' : 'low';
    await t.run(async (ctx) => {
      await ctx.db.insert('friendships', {
        userLowId,
        userHighId,
        createdAt: now,
      });
    });

    const canonicalFriends = await first.query(api.social.queries.friends, {});
    const deprecatedFriends = await first.query(api.mcp.listFriends, {
      side: firstSide,
      paginationOpts: validPage,
    });
    const emptyOtherSide = await first.query(api.mcp.listFriends, {
      side: otherSide,
      paginationOpts: validPage,
    });
    expect(deprecatedFriends.items.map((item) => item.id)).toEqual(
      canonicalFriends.map((friend) => friend.id),
    );
    expect(deprecatedFriends.isDone).toBe(true);
    expect(emptyOtherSide.items).toEqual([]);

    const secondSide = userLowId === secondId ? 'low' : 'high';
    const reverseFriends = await second.query(api.mcp.listFriends, {
      side: secondSide,
      paginationOpts: validPage,
    });
    expect(reverseFriends.items.map((item) => item.id)).toEqual([firstId]);

    const week = 7 * DAY;
    const startAt = now - 3 * DAY;
    const endAt = startAt + week;
    const previousStartAt = startAt - week;
    const canonicalAnalytics = await first.query(api.analytics.queries.summary, {
      period: 'week',
      startAt,
      endAt,
      previousStartAt,
    });
    const deprecatedAnalytics = await first.query(api.mcp.analyticsPreview, {
      startAt,
      endAt,
      previousStartAt,
      paginationOpts: validPage,
    });
    if (canonicalAnalytics === null) throw new Error('Expected a canonical analytics summary');
    expect(deprecatedAnalytics).toMatchObject({
      currency: canonicalAnalytics.currency,
      currentIncomeMinor: canonicalAnalytics.incomeMinor,
      currentSpentMinor: canonicalAnalytics.spentMinor,
      isDone: true,
    });
  });
});
