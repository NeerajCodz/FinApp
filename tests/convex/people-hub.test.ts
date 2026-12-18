import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import schema from '../../convex/schema';
import {
  formatLowerBound,
  isAnalyticsLinkAvailable,
  isTimestampInRange,
  matchesHubSearch,
  personStatus,
  unreadBadge,
} from '../../packages/ui/src/finance/peopleHub';

const modules = import.meta.glob('../../convex/**/*.ts');

async function seed() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const meId = await ctx.db.insert('users', { email: 'me@example.com', name: 'Me' });
    const annaId = await ctx.db.insert('users', {
      email: 'anna@example.com',
      displayName: 'Anna',
      username: 'anna',
    });
    const benId = await ctx.db.insert('users', { email: 'ben@example.com', displayName: 'Ben' });
    const strangerId = await ctx.db.insert('users', { email: 'x@example.com', name: 'Stranger' });
    const [fLow, fHigh] = [meId, benId].sort();
    await ctx.db.insert('friendships', { userLowId: fLow!, userHighId: fHigh!, createdAt: now });
    const [cLow, cHigh] = [meId, annaId].sort();
    const conversationId = await ctx.db.insert('directConversations', {
      userLowId: cLow!,
      userHighId: cHigh!,
      createdAt: now - 1000,
      updatedAt: now,
    });
    const messageIds: Id<'directMessages'>[] = [];
    for (const [senderId, text, createdAt] of [
      [annaId, 'hi', now - 400],
      [annaId, 'lunch?', now - 300],
      [meId, 'sure', now - 200],
    ] as const)
      messageIds.push(
        await ctx.db.insert('directMessages', {
          conversationId,
          senderId,
          kind: 'text',
          text,
          createdAt,
        }),
      );
    await ctx.db.insert('presence', {
      userId: annaId,
      activeUntil: now + 60_000,
      lastSeenAt: now,
      updatedAt: now,
    });
    await ctx.db.insert('userSettings', {
      userId: benId,
      currency: 'USD',
      timezone: 'UTC',
      firstDayOfWeek: 1,
      financialMonthStart: 1,
      language: 'en',
      appearance: 'system',
      notificationPreferences: {},
      appLockPreferences: {},
      updatedAt: now,
      showActive: false,
      showLastSeen: false,
    });
    return { meId, annaId, benId, strangerId, conversationId, messageIds };
  });
  const me = t.withIdentity({ subject: `${ids.meId}|session` });
  return { t, ids, me };
}

describe('people hub', () => {
  it('lists friends and conversation contacts, unread first, honouring presence privacy', async () => {
    const { ids, me } = await seed();
    const result = await me.query(api.social.queries.peopleHub, {});
    const people = result.people;
    expect(result.truncated).toBe(false);
    expect(people.map((person) => person.displayName)).toEqual(['Anna', 'Ben']);
    const [anna, ben] = people;
    // Anna: 3 messages, 1 is mine → 2 unread from her.
    expect(anna).toMatchObject({
      unreadCount: 2,
      active: true,
      conversationId: ids.conversationId,
    });
    expect(ben).toMatchObject({
      unreadCount: 0,
      active: null,
      lastSeenAt: null,
      conversationId: null,
    });
  });

  it('returns nothing signed out', async () => {
    const { t } = await seed();
    expect(await t.query(api.social.queries.peopleHub, {})).toMatchObject({
      people: [],
      truncated: false,
    });
  });

  it('uses legacy direct-message receipts as read pointers', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert('directMessageReads', {
        messageId: ids.messageIds[1]!,
        conversationId: ids.conversationId,
        userId: ids.meId,
        seenAt: now,
      });
      await ctx.db.insert('directMessages', {
        conversationId: ids.conversationId,
        senderId: ids.annaId,
        kind: 'text',
        text: 'new after read',
        createdAt: now,
      });
    });
    const anna = (await me.query(api.social.queries.peopleHub, {})).people.find(
      (person) => person.id === ids.annaId,
    );
    expect(anna).toMatchObject({ unreadCount: 1, unreadCapped: false });
  });

  it('does not hide older unread messages behind newer sent messages', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 60; index += 1)
        await ctx.db.insert('directMessages', {
          conversationId: ids.conversationId,
          senderId: ids.meId,
          kind: 'text',
          text: `sent ${index}`,
          createdAt: now + index,
        });
    });
    const anna = (await me.query(api.social.queries.peopleHub, {})).people.find(
      (person) => person.id === ids.annaId,
    );
    expect(anna).toMatchObject({ unreadCount: 2, unreadCapped: false });
  });

  it('ranks conversations before limiting hub candidates', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 120; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `peer${index}@example.com`,
          displayName: `Peer ${index}`,
        });
        const [userLowId, userHighId] = [ids.meId, peerId].sort();
        await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 100_000,
          updatedAt: now - 100_000,
        });
      }
      const [low, high] = await Promise.all([
        ctx.db
          .query('directConversations')
          .withIndex('by_pair', (q) => q.eq('userLowId', ids.meId))
          .collect(),
        ctx.db
          .query('directConversations')
          .withIndex('by_high', (q) => q.eq('userHighId', ids.meId))
          .collect(),
      ]);
      const ordered = [...low, ...high];
      for (const conversation of ordered)
        await ctx.db.patch(conversation._id, { updatedAt: now - 100_000 });
      const latest = ordered.at(-1)!;
      const latestPeer = latest.userLowId === ids.meId ? latest.userHighId : latest.userLowId;
      await ctx.db.patch(latestPeer, { displayName: 'Latest' });
      await ctx.db.patch(latest._id, { updatedAt: now + 1 });
      await ctx.db.insert('directMessages', {
        conversationId: latest._id,
        senderId: latestPeer,
        kind: 'text',
        text: 'latest unread',
        createdAt: now + 1,
      });
    });
    const result = await me.query(api.social.queries.peopleHub, {});
    expect(result.people[0]?.displayName).toBe('Latest');
    expect(result.people.some((person) => person.id === ids.annaId)).toBe(true);
    expect(result.truncated).toBe(true);
  });

  it('finds older unread conversations beyond 250 newer read conversations', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 251; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `newer${index}@example.com`,
          displayName: `Newer ${index}`,
        });
        const [userLowId, userHighId] = [ids.meId, peerId].sort();
        await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now + index + 1,
          updatedAt: now + index + 1,
        });
      }
    });
    const result = await me.query(api.social.queries.peopleHub, {});
    expect(result.people[0]).toMatchObject({
      id: ids.annaId,
      unreadCount: 2,
    });
  });

  it('marks bounded People and unread results as lower bounds when source caps are reached', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 251; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `bounded${index}@example.com`,
          displayName: `Bounded ${index}`,
        });
        await ctx.db.insert('directConversations', {
          userLowId: ids.meId,
          userHighId: peerId,
          createdAt: now - index,
          updatedAt: now - index,
        });
      }
    });
    const people = await me.query(api.social.queries.peopleHub, {});
    expect(people.people).toHaveLength(60);
    expect(people.truncated).toBe(true);
    expect((await me.query(api.social.queries.peopleHubUnreadTotal, {})).capped).toBe(true);
  });

  it('returns an uncapped unread aggregate across DMs and groups', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 10; index += 1)
        await ctx.db.insert('directMessages', {
          conversationId: ids.conversationId,
          senderId: ids.annaId,
          kind: 'text',
          text: `unread ${index}`,
          createdAt: now + index,
        });
      const groupId = await ctx.db.insert('groups', {
        ownerId: ids.meId,
        name: 'Team',
        currency: 'USD',
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert('groupMembers', {
        groupId,
        userId: ids.meId,
        role: 'owner',
        joinedAt: now,
      });
      await ctx.db.insert('groupMembers', {
        groupId,
        userId: ids.annaId,
        role: 'member',
        joinedAt: now,
      });
      for (let index = 0; index < 3; index += 1)
        await ctx.db.insert('groupMessages', {
          groupId,
          senderId: ids.annaId,
          kind: 'text',
          text: `group unread ${index}`,
          createdAt: now + index,
        });
      const deletedId = await ctx.db.insert('users', {
        email: 'deleted@example.com',
        displayName: 'Deleted',
        deletedAt: now,
      });
      const [userLowId, userHighId] = [ids.meId, deletedId].sort();
      const deletedConversationId = await ctx.db.insert('directConversations', {
        userLowId: userLowId!,
        userHighId: userHighId!,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert('directMessages', {
        conversationId: deletedConversationId,
        senderId: deletedId,
        kind: 'text',
        text: 'hidden unread',
        createdAt: now,
      });
    });
    const anna = (await me.query(api.social.queries.peopleHub, {})).people.find(
      (person) => person.id === ids.annaId,
    );
    expect(anna).toMatchObject({ unreadCount: 9, unreadCapped: true });
    expect(await me.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: 15,
      capped: false,
    });
  });

  it('counts unread totals accurately across multi-batch DMs, groups, legacy receipts, expired messages, and deleted peers', async () => {
    const { t, ids, me } = await seed();
    let expectedUnread = 2; // Seeded unread messages from Anna
    await t.run(async (ctx) => {
      const now = Date.now();

      // 35 direct conversations (spans > 25 batch size)
      for (let index = 0; index < 35; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `batch-dm-${index}@example.com`,
          displayName: `Batch DM ${index}`,
        });
        const [userLowId, userHighId] = [ids.meId, peerId].sort();
        const conversationId = await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 10_000,
          updatedAt: now - index,
        });

        const oldMsgId = await ctx.db.insert('directMessages', {
          conversationId,
          senderId: peerId,
          kind: 'text',
          text: `old ${index}`,
          createdAt: now - 3_000,
        });

        if (index % 3 === 0) {
          // Read pointer before new messages (including stale updatedAt on index 0)
          await ctx.db.insert('chatReadPointers', {
            scopeType: 'direct',
            scopeId: conversationId,
            userId: ids.meId,
            lastReadAt: now - 2_000,
            updatedAt: now - 2_000,
          });
        } else if (index % 3 === 1) {
          // Legacy directMessageReads receipt fallback (no chatReadPointers row)
          await ctx.db.insert('directMessageReads', {
            messageId: oldMsgId,
            conversationId,
            userId: ids.meId,
            seenAt: now - 2_500,
          });
        } else {
          // No read pointer or legacy receipt -> oldMsgId is also unread
          expectedUnread += 1;
        }

        // Self-sent message after read pointer (must not be counted)
        await ctx.db.insert('directMessages', {
          conversationId,
          senderId: ids.meId,
          kind: 'text',
          text: `self ${index}`,
          createdAt: now - 1_500,
        });

        // 2 unread messages from peer
        for (let msg = 0; msg < 2; msg += 1) {
          await ctx.db.insert('directMessages', {
            conversationId,
            senderId: peerId,
            kind: 'text',
            text: `unread ${index}-${msg}`,
            createdAt: now - 1_000 + msg,
          });
          expectedUnread += 1;
        }
      }

      // Deleted peer with unread messages (must be excluded)
      const deletedPeerId = await ctx.db.insert('users', {
        email: 'deleted-batch@example.com',
        displayName: 'Deleted Batch Peer',
        deletedAt: now - 500,
      });
      const [delLow, delHigh] = [ids.meId, deletedPeerId].sort();
      const deletedConvId = await ctx.db.insert('directConversations', {
        userLowId: delLow!,
        userHighId: delHigh!,
        createdAt: now - 5_000,
        updatedAt: now,
      });
      await ctx.db.insert('directMessages', {
        conversationId: deletedConvId,
        senderId: deletedPeerId,
        kind: 'text',
        text: 'from deleted peer',
        createdAt: now,
      });

      // 20 groups (pushing total scopes well past 2 batches)
      for (let index = 0; index < 20; index += 1) {
        const groupId = await ctx.db.insert('groups', {
          ownerId: ids.meId,
          name: `Batch Group ${index}`,
          currency: 'USD',
          createdAt: now - 10_000,
          updatedAt: now - index,
        });
        await ctx.db.insert('groupMembers', {
          groupId,
          userId: ids.meId,
          role: 'owner',
          joinedAt: now - 10_000,
        });
        await ctx.db.insert('groupMembers', {
          groupId,
          userId: ids.annaId,
          role: 'member',
          joinedAt: now - 10_000,
        });

        const oldGroupMsgId = await ctx.db.insert('groupMessages', {
          groupId,
          senderId: ids.annaId,
          kind: 'text',
          text: `group old ${index}`,
          createdAt: now - 3_000,
        });

        if (index % 2 === 0) {
          await ctx.db.insert('chatReadPointers', {
            scopeType: 'group',
            scopeId: groupId,
            userId: ids.meId,
            lastReadAt: now - 2_000,
            updatedAt: now - 2_000,
          });
        } else {
          await ctx.db.insert('groupMessageReads', {
            messageId: oldGroupMsgId,
            groupId,
            userId: ids.meId,
            seenAt: now - 2_500,
          });
        }

        // Expired group message (must not be counted)
        await ctx.db.insert('groupMessages', {
          groupId,
          senderId: ids.annaId,
          kind: 'text',
          text: `expired ${index}`,
          createdAt: now - 1_500,
          expiresAt: now - 500,
        });

        // Self-sent group message (must not be counted)
        await ctx.db.insert('groupMessages', {
          groupId,
          senderId: ids.meId,
          kind: 'text',
          text: `self group ${index}`,
          createdAt: now - 1_200,
        });

        // Unexpired unread group message (must be counted)
        await ctx.db.insert('groupMessages', {
          groupId,
          senderId: ids.annaId,
          kind: 'text',
          text: `active ${index}`,
          createdAt: now - 800,
          expiresAt: now + 60_000,
        });
        expectedUnread += 1;
      }
    });

    expect(await me.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: expectedUnread,
      capped: false,
    });
  });

  it('re-queries scopes that exceed the parallel probe budget without losing unread accuracy', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      // Create 30 additional DM scopes so batch.length === 25 (probeBudget === 400)
      for (let index = 0; index < 30; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `probe-${index}@example.com`,
          displayName: `Probe ${index}`,
        });
        const [userLowId, userHighId] = [ids.meId, peerId].sort();
        const conversationId = await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 10_000,
          updatedAt: now - index,
        });
        const messageCount = index === 0 ? 450 : 2;
        for (let msg = 0; msg < messageCount; msg += 1) {
          await ctx.db.insert('directMessages', {
            conversationId,
            senderId: peerId,
            kind: 'text',
            text: `msg ${index}-${msg}`,
            createdAt: now - 5_000 + msg,
          });
        }
      }
    });

    // 2 (seeded Anna) + 450 (index 0) + 29 * 2 = 510
    expect(await me.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: 510,
      capped: false,
    });
  });

  it('enforces total unread cap and per-scope scan limit across batched scopes', async () => {
    // 1) Total unread cap (2000) reached across multiple scopes
    const totalCapTest = convexTest(schema, modules);
    const totalCapUserId = await totalCapTest.run(async (ctx) => {
      const now = Date.now();
      const meId = await ctx.db.insert('users', { email: 'cap-me@example.com', name: 'Cap Me' });
      for (let index = 0; index < 30; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `cap-peer-${index}@example.com`,
          displayName: `Cap Peer ${index}`,
        });
        const [userLowId, userHighId] = [meId, peerId].sort();
        const conversationId = await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 10_000,
          updatedAt: now - index,
        });
        const unreadInScope = index < 4 ? 600 : 1;
        for (let msg = 0; msg < unreadInScope; msg += 1) {
          await ctx.db.insert('directMessages', {
            conversationId,
            senderId: peerId,
            kind: 'text',
            text: `cap ${index}-${msg}`,
            createdAt: now - 5_000 + msg,
          });
        }
      }
      return meId;
    });
    const capMe = totalCapTest.withIdentity({ subject: `${totalCapUserId}|session` });
    expect(await capMe.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: 2000,
      capped: true,
    });

    // 2) Per-scope scan limit (2000) exceeded by self-messages sets capped=true even with count < 2000
    const scopeLimitTest = convexTest(schema, modules);
    const scopeLimitUserId = await scopeLimitTest.run(async (ctx) => {
      const now = Date.now();
      const meId = await ctx.db.insert('users', {
        email: 'scope-me@example.com',
        name: 'Scope Me',
      });
      for (let index = 0; index < 26; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `scope-peer-${index}@example.com`,
          displayName: `Scope Peer ${index}`,
        });
        const [userLowId, userHighId] = [meId, peerId].sort();
        const conversationId = await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 10_000,
          updatedAt: now - index,
        });
        if (index === 0) {
          for (let msg = 0; msg < 2001; msg += 1) {
            await ctx.db.insert('directMessages', {
              conversationId,
              senderId: meId,
              kind: 'text',
              text: `self ${msg}`,
              createdAt: now - 5_000 + msg,
            });
          }
        } else if (index === 1) {
          for (let msg = 0; msg < 5; msg += 1) {
            await ctx.db.insert('directMessages', {
              conversationId,
              senderId: peerId,
              kind: 'text',
              text: `peer ${msg}`,
              createdAt: now - 1_000 + msg,
            });
          }
        }
      }
      return meId;
    });
    const scopeMe = scopeLimitTest.withIdentity({ subject: `${scopeLimitUserId}|session` });
    expect(await scopeMe.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: 5,
      capped: true,
    });
  });

  it('enforces the global scan limit (10,000 rows) across scopes', async () => {
    const scanLimitTest = convexTest(schema, modules);
    const scanUserId = await scanLimitTest.run(async (ctx) => {
      const now = Date.now();
      const meId = await ctx.db.insert('users', { email: 'scan-me@example.com', name: 'Scan Me' });
      // 5 direct conversations with 2,000 self-sent messages each = 10,000 scanned rows
      for (let index = 0; index < 5; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `scan-peer-${index}@example.com`,
          displayName: `Scan Peer ${index}`,
        });
        const [userLowId, userHighId] = [meId, peerId].sort();
        const conversationId = await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 10_000,
          updatedAt: now - index,
        });
        for (let msg = 0; msg < 2000; msg += 1) {
          await ctx.db.insert('directMessages', {
            conversationId,
            senderId: meId,
            kind: 'text',
            text: `self ${index}-${msg}`,
            createdAt: now - 5_000 + msg,
          });
        }
      }
      // 1 group scope processed after the 5 DMs -> should not be scanned because global scan limit (10,000) is hit
      const peerId = await ctx.db.insert('users', {
        email: 'scan-group-peer@example.com',
        displayName: 'Scan Group Peer',
      });
      const groupId = await ctx.db.insert('groups', {
        ownerId: meId,
        name: 'Overflow Group',
        currency: 'USD',
        createdAt: now - 10_000,
        updatedAt: now,
      });
      await ctx.db.insert('groupMembers', {
        groupId,
        userId: meId,
        role: 'owner',
        joinedAt: now - 10_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId,
        senderId: peerId,
        kind: 'text',
        text: 'beyond scan limit',
        createdAt: now,
      });
      return meId;
    });
    const scanMe = scanLimitTest.withIdentity({ subject: `${scanUserId}|session` });
    expect(await scanMe.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: 0,
      capped: true,
    });
  });

  it('computes exact unread totals across a 100-scope multi-batch fixture', async () => {
    const benchTest = convexTest(schema, modules);
    const benchUserId = await benchTest.run(async (ctx) => {
      const now = Date.now();
      const meId = await ctx.db.insert('users', {
        email: 'bench-me@example.com',
        name: 'Bench Me',
      });
      const groupSenderId = await ctx.db.insert('users', {
        email: 'bench-sender@example.com',
        displayName: 'Bench Sender',
      });
      for (let index = 0; index < 60; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `bench-dm-${index}@example.com`,
          displayName: `Bench DM ${index}`,
        });
        const [userLowId, userHighId] = [meId, peerId].sort();
        const conversationId = await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 10_000,
          updatedAt: now - index,
        });
        await ctx.db.insert('chatReadPointers', {
          scopeType: 'direct',
          scopeId: conversationId,
          userId: meId,
          lastReadAt: now - 2_000,
          updatedAt: now - 2_000,
        });
        await ctx.db.insert('directMessages', {
          conversationId,
          senderId: peerId,
          kind: 'text',
          text: `read ${index}`,
          createdAt: now - 3_000,
        });
        for (let msg = 0; msg < 2; msg += 1) {
          await ctx.db.insert('directMessages', {
            conversationId,
            senderId: peerId,
            kind: 'text',
            text: `unread ${index}-${msg}`,
            createdAt: now - 1_000 + msg,
          });
        }
      }
      for (let index = 0; index < 40; index += 1) {
        const groupId = await ctx.db.insert('groups', {
          ownerId: meId,
          name: `Bench Group ${index}`,
          currency: 'USD',
          createdAt: now - 10_000,
          updatedAt: now - index,
        });
        await ctx.db.insert('groupMembers', {
          groupId,
          userId: meId,
          role: 'owner',
          joinedAt: now - 10_000,
        });
        await ctx.db.insert('chatReadPointers', {
          scopeType: 'group',
          scopeId: groupId,
          userId: meId,
          lastReadAt: now - 2_000,
          updatedAt: now - 2_000,
        });
        for (let msg = 0; msg < 2; msg += 1) {
          await ctx.db.insert('groupMessages', {
            groupId,
            senderId: groupSenderId,
            kind: 'text',
            text: `group unread ${index}-${msg}`,
            createdAt: now - 1_000 + msg,
          });
        }
      }
      return meId;
    });
    const benchMe = benchTest.withIdentity({ subject: `${benchUserId}|session` });
    const start = performance.now();
    const result = await benchMe.query(api.social.queries.peopleHubUnreadTotal, {});
    const elapsedMs = performance.now() - start;
    expect(result).toEqual({ count: 200, capped: false });
    expect(elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('prefilters read DMs and groups while still checking unset lastChatMessageAt and legacy receipts', async () => {
    const { t, ids, me } = await seed();
    const anna = t.withIdentity({ subject: `${ids.annaId}|session` });
    const fixture = await t.run(async (ctx) => {
      const now = Date.now();
      // Mark seeded Anna conversation as read via pointer
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'direct',
        scopeId: ids.conversationId,
        userId: ids.meId,
        lastReadAt: now + 10,
        updatedAt: now + 10,
      });

      // Read group with lastChatMessageAt <= lastReadAt (prefiltered out)
      const readGroupId = await ctx.db.insert('groups', {
        ownerId: ids.meId,
        name: 'Read Group',
        currency: 'USD',
        lastChatMessageAt: now - 5_000,
        createdAt: now - 10_000,
        updatedAt: now - 5_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: readGroupId,
        userId: ids.meId,
        role: 'owner',
        joinedAt: now - 10_000,
      });
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'group',
        scopeId: readGroupId,
        userId: ids.meId,
        lastReadAt: now - 1_000,
        updatedAt: now - 1_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId: readGroupId,
        senderId: ids.annaId,
        kind: 'text',
        text: 'already read',
        createdAt: now - 5_000,
      });

      // Legacy group with unset lastChatMessageAt (must NOT be prefiltered out)
      const legacyTimestampGroupId = await ctx.db.insert('groups', {
        ownerId: ids.meId,
        name: 'Legacy Group',
        currency: 'USD',
        createdAt: now - 10_000,
        updatedAt: now - 5_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: legacyTimestampGroupId,
        userId: ids.meId,
        role: 'owner',
        joinedAt: now - 10_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: legacyTimestampGroupId,
        userId: ids.annaId,
        role: 'member',
        joinedAt: now - 10_000,
      });
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'group',
        scopeId: legacyTimestampGroupId,
        userId: ids.meId,
        lastReadAt: now - 2_000,
        updatedAt: now - 2_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId: legacyTimestampGroupId,
        senderId: ids.annaId,
        kind: 'text',
        text: 'unread in legacy group',
        createdAt: now - 1_000,
      });

      // Legacy groupMessageReads fallback without chatReadPointers row
      const legacyReceiptGroupId = await ctx.db.insert('groups', {
        ownerId: ids.meId,
        name: 'Legacy Receipt Group',
        currency: 'USD',
        lastChatMessageAt: now - 500,
        createdAt: now - 10_000,
        updatedAt: now - 500,
      });
      await ctx.db.insert('groupMembers', {
        groupId: legacyReceiptGroupId,
        userId: ids.meId,
        role: 'owner',
        joinedAt: now - 10_000,
      });
      const oldGroupMsg = await ctx.db.insert('groupMessages', {
        groupId: legacyReceiptGroupId,
        senderId: ids.annaId,
        kind: 'text',
        text: 'seen via legacy receipt',
        createdAt: now - 2_000,
      });
      await ctx.db.insert('groupMessageReads', {
        messageId: oldGroupMsg,
        groupId: legacyReceiptGroupId,
        userId: ids.meId,
        seenAt: now - 1_500,
      });
      await ctx.db.insert('groupMessages', {
        groupId: legacyReceiptGroupId,
        senderId: ids.annaId,
        kind: 'text',
        text: 'unread after legacy receipt',
        createdAt: now - 500,
      });

      // Group whose only unread message has already expired (must count 0)
      const expiredGroupId = await ctx.db.insert('groups', {
        ownerId: ids.meId,
        name: 'Expired Group',
        currency: 'USD',
        lastChatMessageAt: now - 500,
        createdAt: now - 10_000,
        updatedAt: now - 500,
      });
      await ctx.db.insert('groupMembers', {
        groupId: expiredGroupId,
        userId: ids.meId,
        role: 'owner',
        joinedAt: now - 10_000,
      });
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'group',
        scopeId: expiredGroupId,
        userId: ids.meId,
        lastReadAt: now - 2_000,
        updatedAt: now - 2_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId: expiredGroupId,
        senderId: ids.annaId,
        kind: 'text',
        text: 'expired',
        createdAt: now - 500,
        expiresAt: now - 100,
      });

      return { legacyTimestampGroupId };
    });

    // 1 unread from legacyTimestampGroup + 1 unread from legacyReceiptGroup = 2
    expect(await me.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: 2,
      capped: false,
    });
    const annaRow = (await me.query(api.social.queries.peopleHub, {})).people.find(
      (person) => person.id === ids.annaId,
    );
    expect(annaRow).toMatchObject({ unreadCount: 0, unreadCapped: false });

    // Sending a group chat message patches groups.lastChatMessageAt and increments unread for others
    await anna.mutation(api.groups.mutations.sendChatText, {
      groupId: fixture.legacyTimestampGroupId,
      text: 'fresh group message',
    });
    const updatedGroup = await t.run((ctx) => ctx.db.get(fixture.legacyTimestampGroupId));
    expect(updatedGroup?.lastChatMessageAt).toBeTypeOf('number');
    expect(await me.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: 3,
      capped: false,
    });
  });

  it('patches conversation and group timestamps on @finai mention replies so replyAt = createdAt + 1 is detected as unread', async () => {
    const { t, ids, me } = await seed();
    const anna = t.withIdentity({ subject: `${ids.annaId}|session` });
    const groupId = await t.run(async (ctx) => {
      const now = Date.now();
      const id = await ctx.db.insert('groups', {
        ownerId: ids.meId,
        name: 'FinAI Group',
        currency: 'USD',
        createdAt: now - 10_000,
        updatedAt: now - 10_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: id,
        userId: ids.meId,
        role: 'owner',
        joinedAt: now - 10_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: id,
        userId: ids.annaId,
        role: 'member',
        joinedAt: now - 10_000,
      });
      return id;
    });

    const dmPromptId = await anna.mutation(api.directMessages.mutations.sendText, {
      conversationId: ids.conversationId,
      text: 'Hey @finai what is our balance?',
    });
    const groupPromptId = await anna.mutation(api.groups.mutations.sendChatText, {
      groupId,
      text: 'Hey @finai summarize this group',
    });

    const state = await t.run(async (ctx) => {
      const dmPrompt = await ctx.db.get(dmPromptId);
      const groupPrompt = await ctx.db.get(groupPromptId);
      const conv = await ctx.db.get(ids.conversationId);
      const group = await ctx.db.get(groupId);
      // Set me's read pointers exactly to the prompt createdAt (1ms before replyAt = createdAt + 1)
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'direct',
        scopeId: ids.conversationId,
        userId: ids.meId,
        lastReadAt: dmPrompt!.createdAt,
        updatedAt: dmPrompt!.createdAt,
      });
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'group',
        scopeId: groupId,
        userId: ids.meId,
        lastReadAt: groupPrompt!.createdAt,
        updatedAt: groupPrompt!.createdAt,
      });
      return {
        dmPromptCreatedAt: dmPrompt!.createdAt,
        groupPromptCreatedAt: groupPrompt!.createdAt,
        convUpdatedAt: conv!.updatedAt,
        groupLastChatMessageAt: group!.lastChatMessageAt,
      };
    });

    expect(state.convUpdatedAt).toBeGreaterThanOrEqual(state.dmPromptCreatedAt + 1);
    expect(state.groupLastChatMessageAt).toBeGreaterThanOrEqual(state.groupPromptCreatedAt + 1);

    const hub = await me.query(api.social.queries.peopleHub, {});
    const annaRow = hub.people.find((person) => person.id === ids.annaId);
    expect(annaRow?.unreadCount).toBe(1);
    // 1 unread AI reply in DM + 1 unread AI reply in group = 2
    expect(await me.query(api.social.queries.peopleHubUnreadTotal, {})).toEqual({
      count: 2,
      capped: false,
    });
  });

  it('refills peopleHub to 60 active contacts when top-ranked peers are soft-deleted', async () => {
    const t = convexTest(schema, modules);
    const meId = await t.run(async (ctx) => {
      const now = Date.now();
      const userId = await ctx.db.insert('users', {
        email: 'refill-me@example.com',
        name: 'Refill Me',
      });

      // 5 soft-deleted peers with the highest unread timestamps
      for (let index = 0; index < 5; index += 1) {
        const deletedPeerId = await ctx.db.insert('users', {
          email: `deleted-${index}@example.com`,
          displayName: `Deleted ${index}`,
          deletedAt: now - 10,
        });
        const [userLowId, userHighId] = [userId, deletedPeerId].sort();
        const convId = await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 10_000,
          updatedAt: now + 1_000 - index,
        });
        await ctx.db.insert('directMessages', {
          conversationId: convId,
          senderId: deletedPeerId,
          kind: 'text',
          text: 'from deleted peer',
          createdAt: now + 1_000 - index,
        });
      }

      // 65 active peers (first 3 unread, remaining 62 read)
      for (let index = 0; index < 65; index += 1) {
        const peerId = await ctx.db.insert('users', {
          email: `active-${index}@example.com`,
          displayName: `Active ${String(index).padStart(2, '0')}`,
        });
        const [userLowId, userHighId] = [userId, peerId].sort();
        const updatedAt = now - index * 10;
        const convId = await ctx.db.insert('directConversations', {
          userLowId: userLowId!,
          userHighId: userHighId!,
          createdAt: now - 10_000,
          updatedAt,
        });
        if (index < 3) {
          await ctx.db.insert('directMessages', {
            conversationId: convId,
            senderId: peerId,
            kind: 'text',
            text: `unread ${index}`,
            createdAt: updatedAt,
          });
        } else {
          await ctx.db.insert('chatReadPointers', {
            scopeType: 'direct',
            scopeId: convId,
            userId,
            lastReadAt: updatedAt,
            updatedAt,
          });
        }
      }
      return userId;
    });

    const me = t.withIdentity({ subject: `${meId}|session` });
    const result = await me.query(api.social.queries.peopleHub, {});
    expect(result.people).toHaveLength(60);
    expect(result.truncated).toBe(true);
    expect(result.people.every((person) => !person.displayName.startsWith('Deleted'))).toBe(true);
    expect(result.people.slice(0, 3).map((person) => person.displayName)).toEqual([
      'Active 00',
      'Active 01',
      'Active 02',
    ]);
    expect(result.people.slice(0, 3).every((person) => person.unreadCount === 1)).toBe(true);
    expect(result.people[59]?.displayName).toBe('Active 59');
  });

  it('builds 30-day person analytics only for connected people', async () => {
    const { ids, me } = await seed();
    const anna = await me.query(api.social.queries.personAnalytics, { userId: ids.annaId });
    expect(anna?.days).toHaveLength(30);
    expect(anna?.totalMessagesCapped).toBe(false);
    const sent = anna!.days.reduce((sum, day) => sum + day.sent, 0);
    const received = anna!.days.reduce((sum, day) => sum + day.received, 0);
    expect([sent, received]).toEqual([1, 2]);
    expect(anna?.mix.text).toBe(3);
    expect(
      await me.query(api.social.queries.personAnalytics, { userId: ids.strangerId }),
    ).toBeNull();
    expect(await me.query(api.social.queries.personAnalytics, { userId: ids.meId })).toBeNull();
  });

  it('uses timezone calendar days rather than a fixed offset', async () => {
    const { ids, me } = await seed();
    const zone = 'America/Los_Angeles';
    const analytics = await me.query(api.social.queries.personAnalytics, {
      userId: ids.annaId,
      timeZone: zone,
      tzOffsetMinutes: 0,
    });
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const localDates = analytics!.days.map((day) => {
      const parts = formatter.formatToParts(day.dayStart);
      const value = (type: string) => parts.find((part) => part.type === type)?.value;
      expect([value('hour'), value('minute')]).toEqual(['00', '00']);
      return `${value('year')}-${value('month')}-${value('day')}`;
    });
    expect(new Set(localDates).size).toBe(30);
    for (let index = 1; index < analytics!.days.length; index += 1) {
      const duration = analytics!.days[index]!.dayStart - analytics!.days[index - 1]!.dayStart;
      expect(duration).toBeGreaterThanOrEqual(23 * 60 * 60_000);
      expect(duration).toBeLessThanOrEqual(25 * 60 * 60_000);
    }
  });
  it('uses the caller east-of-UTC offset instead of the saved timezone', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert('userSettings', {
        userId: ids.meId,
        currency: 'USD',
        timezone: 'America/Los_Angeles',
        firstDayOfWeek: 1,
        financialMonthStart: 1,
        language: 'en',
        appearance: 'system',
        notificationPreferences: {},
        appLockPreferences: {},
        updatedAt: now,
      });
    });
    const analytics = await me.query(api.social.queries.personAnalytics, {
      userId: ids.annaId,
      tzOffsetMinutes: 330,
    });
    const expectedOffset = 330 * 60_000;
    expect(
      analytics!.days.every((day) => {
        const localTime = day.dayStart + expectedOffset;
        return ((localTime % 86_400_000) + 86_400_000) % 86_400_000 === 0;
      }),
    ).toBe(true);
  });

  it('keeps newest analytics messages and marks capped totals as lower bounds', async () => {
    const { t, ids, me } = await seed();
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 2000; index += 1)
        await ctx.db.insert('directMessages', {
          conversationId: ids.conversationId,
          senderId: ids.annaId,
          kind: 'text',
          text: `older ${index}`,
          createdAt: now - 10 * 24 * 60 * 60_000 + index,
        });
      await ctx.db.insert('directMessages', {
        conversationId: ids.conversationId,
        senderId: ids.annaId,
        kind: 'text',
        text: 'newest',
        createdAt: now,
      });
    });
    const anna = await me.query(api.social.queries.personAnalytics, { userId: ids.annaId });
    expect(anna?.totalMessages).toBe(2000);
    expect(anna?.totalMessagesCapped).toBe(true);
    expect(anna?.days[29]?.received).toBeGreaterThan(0);
  });
});

describe('people hub model', () => {
  it('formats status, badges and search', () => {
    const now = 10 * 60 * 60_000;
    expect(personStatus({ active: true }, now)).toBe('Active now');
    expect(personStatus({ active: false, lastSeenAt: now - 5 * 60_000 }, now)).toBe(
      'Active 5m ago',
    );
    expect(personStatus({ active: null, lastSeenAt: null }, now)).toBe('');
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(3)).toBe('3');
    expect(formatLowerBound(2000, true)).toBe('2000+');
    expect(formatLowerBound(8, false)).toBe('8');
    expect(isAnalyticsLinkAvailable(null, false, 1)).toBe(false);
    expect(isAnalyticsLinkAvailable({ conversationId: null }, false, 1)).toBe(true);
    expect(isAnalyticsLinkAvailable({ conversationId: null }, false, 0)).toBe(false);
    expect(isAnalyticsLinkAvailable(null, true, 0)).toBe(false);
    expect(isTimestampInRange(90, 100, 200)).toBe(false);
    expect(isTimestampInRange(100, 100, 200)).toBe(true);
    expect(isTimestampInRange(200, 100, 200)).toBe(false);
    expect(unreadBadge(9, true)).toBe('9+');
    expect(matchesHubSearch({ displayName: 'Anna', username: 'anna_k' }, '@ANNA_')).toBe(true);
    expect(matchesHubSearch({ name: 'Trip' }, 'rent')).toBe(false);
  });
});
