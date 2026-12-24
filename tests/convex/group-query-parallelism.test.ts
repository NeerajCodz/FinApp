import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import type { QueryCtx } from '../../convex/_generated/server';
import {
  chatUnreadCounts,
  expenseHistory,
  list,
  personTimeline,
  rosters,
} from '../../convex/groups/queries';
import schema from '../../convex/schema';

vi.stubEnv('AUTH_RESEND_KEY', 're_test_key');
vi.stubEnv('AUTH_EMAIL_FROM', 'Finapp <mail@example.com>');
afterAll(() => vi.unstubAllEnvs());

const modules = import.meta.glob('../../convex/**/*.ts');
const REPO_ROOT = resolve(import.meta.dirname, '../..');

type QueryHandler<Args, Result> = {
  _handler: (ctx: QueryCtx, args: Args) => Promise<Result>;
};

interface DbMetrics {
  waves: number;
  getIds: string[];
  queryCounts: Record<string, number>;
  chatReadPointerIndexes: string[];
  chatReadPointerRows: number;
}

/**
 * Wraps `ctx.db` to count sequential async database await waves, `db.get` targets,
 * and `chatReadPointers` index usage / row counts without altering behavior.
 */
function instrumentDb(db: QueryCtx['db']) {
  const metrics: DbMetrics = {
    waves: 0,
    getIds: [],
    queryCounts: {},
    chatReadPointerIndexes: [],
    chatReadPointerRows: 0,
  };

  let waveOpen = false;
  function trackWave<T>(run: () => Promise<T>): Promise<T> {
    if (!waveOpen) {
      metrics.waves += 1;
      waveOpen = true;
      queueMicrotask(() => {
        waveOpen = false;
      });
    }
    return run();
  }

  function wrapQueryChain(table: string, chain: unknown, indexName?: string): unknown {
    return new Proxy(chain as object, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;

        if (prop === 'withIndex') {
          return (name: string, ...rest: unknown[]) =>
            wrapQueryChain(table, value.apply(target, [name, ...rest]), name);
        }
        if (prop === 'order' || prop === 'filter' || prop === 'fullTableScan') {
          return (...args: unknown[]) =>
            wrapQueryChain(table, value.apply(target, args), indexName);
        }
        if (
          prop === 'collect' ||
          prop === 'take' ||
          prop === 'first' ||
          prop === 'unique' ||
          prop === 'paginate'
        ) {
          return (...args: unknown[]) =>
            trackWave(async () => {
              const key = `${table}:${indexName ?? 'scan'}:${String(prop)}`;
              metrics.queryCounts[key] = (metrics.queryCounts[key] ?? 0) + 1;
              if (table === 'chatReadPointers' && indexName) {
                metrics.chatReadPointerIndexes.push(indexName);
              }
              const result = await value.apply(target, args);
              if (table === 'chatReadPointers') {
                if (Array.isArray(result)) {
                  metrics.chatReadPointerRows += result.length;
                } else if (result !== null && result !== undefined) {
                  metrics.chatReadPointerRows += 1;
                }
              }
              return result;
            });
        }
        return value.bind(target);
      },
    });
  }

  const wrappedDb = new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === 'get') {
        return (id: string) =>
          trackWave(() => {
            metrics.getIds.push(String(id));
            return (value as (id: string) => Promise<unknown>).call(target, id);
          });
      }
      if (prop === 'query') {
        return (table: string) =>
          wrapQueryChain(table, (value as (table: string) => unknown).call(target, table));
      }
      if (typeof value === 'function') {
        return value.bind(target);
      }
      return value;
    },
  });

  return { db: wrappedDb, metrics };
}

describe('parallelized group queries - functional behavior', () => {
  it('list deduplicates owned and member groups, excludes archived and dangling groups, and sorts descending by updatedAt', async () => {
    const t = convexTest(schema, modules);
    const { viewerId, otherOwnerId, ownedNewest, memberMiddle, ownedOldest, archivedId } =
      await t.run(async (ctx) => {
        const viewerId = await ctx.db.insert('users', {
          identityId: 'list-viewer',
          email: 'viewer@example.com',
          name: 'Viewer',
          username: 'list_viewer',
        });
        const otherOwnerId = await ctx.db.insert('users', {
          identityId: 'list-other',
          email: 'other@example.com',
          name: 'Other',
          username: 'list_other',
        });
        const ownedOldest = await ctx.db.insert('groups', {
          ownerId: viewerId,
          name: 'Owned Oldest',
          currency: 'INR',
          createdAt: 100,
          updatedAt: 100,
        });
        const memberMiddle = await ctx.db.insert('groups', {
          ownerId: otherOwnerId,
          name: 'Member Middle',
          currency: 'INR',
          createdAt: 200,
          updatedAt: 200,
        });
        const ownedNewest = await ctx.db.insert('groups', {
          ownerId: viewerId,
          name: 'Owned Newest',
          currency: 'INR',
          createdAt: 300,
          updatedAt: 300,
        });
        const archivedId = await ctx.db.insert('groups', {
          ownerId: otherOwnerId,
          name: 'Archived Group',
          currency: 'INR',
          archivedAt: 400,
          createdAt: 50,
          updatedAt: 500,
        });
        const deletedId = await ctx.db.insert('groups', {
          ownerId: otherOwnerId,
          name: 'Deleted Group',
          currency: 'INR',
          createdAt: 50,
          updatedAt: 600,
        });
        await ctx.db.delete(deletedId);

        for (const groupId of [ownedOldest, ownedNewest, memberMiddle, archivedId, deletedId]) {
          await ctx.db.insert('groupMembers', {
            groupId,
            userId: viewerId,
            role: groupId === ownedOldest || groupId === ownedNewest ? 'owner' : 'member',
            joinedAt: 100,
          });
        }
        // Duplicate membership row should not produce duplicate output.
        await ctx.db.insert('groupMembers', {
          groupId: memberMiddle,
          userId: viewerId,
          role: 'member',
          joinedAt: 101,
        });

        return { viewerId, otherOwnerId, ownedNewest, memberMiddle, ownedOldest, archivedId };
      });

    expect(viewerId).toBeDefined();
    expect(otherOwnerId).toBeDefined();
    expect(await t.query(api.groups.queries.list, {})).toEqual([]);

    const result = await t
      .withIdentity({ subject: 'list-viewer', email: 'viewer@example.com' })
      .query(api.groups.queries.list, {});

    expect(result.map((group) => group._id)).toEqual([ownedNewest, memberMiddle, ownedOldest]);
    expect(result.some((group) => group._id === archivedId)).toBe(false);
  });

  it('personTimeline intersects shared groups in memory, clamps limit, sorts descending by occurredAt, and preserves projection', async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      const viewerId = await ctx.db.insert('users', {
        identityId: 'timeline-viewer',
        email: 'viewer@example.com',
        name: 'Viewer',
        username: 'timeline_viewer',
      });
      const personId = await ctx.db.insert('users', {
        identityId: 'timeline-person',
        email: 'person@example.com',
        name: 'Person',
        username: 'timeline_person',
      });
      const outsiderId = await ctx.db.insert('users', {
        identityId: 'timeline-outsider',
        email: 'outsider@example.com',
        name: 'Outsider',
        username: 'timeline_outsider',
      });
      const accountId = await ctx.db.insert('accounts', {
        ownerId: viewerId,
        name: 'Bank',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 0n,
        isIncludedInTotal: true,
        createdAt: 1,
        updatedAt: 1,
      });

      const sharedA = await ctx.db.insert('groups', {
        ownerId: viewerId,
        name: 'Shared A',
        currency: 'INR',
        createdAt: 1,
        updatedAt: 1,
      });
      const sharedB = await ctx.db.insert('groups', {
        ownerId: personId,
        name: 'Shared B',
        currency: 'INR',
        createdAt: 1,
        updatedAt: 1,
      });
      const viewerOnly = await ctx.db.insert('groups', {
        ownerId: viewerId,
        name: 'Viewer Only',
        currency: 'INR',
        createdAt: 1,
        updatedAt: 1,
      });

      await ctx.db.insert('groupMembers', {
        groupId: sharedA,
        userId: viewerId,
        role: 'owner',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: sharedA,
        userId: personId,
        role: 'member',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: sharedB,
        userId: personId,
        role: 'owner',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: sharedB,
        userId: viewerId,
        role: 'member',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: viewerOnly,
        userId: viewerId,
        role: 'owner',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: viewerOnly,
        userId: outsiderId,
        role: 'member',
        joinedAt: 1,
      });

      const seedTx = (groupId: Id<'groups'>, title: string, occurredAt: number, amount: bigint) =>
        ctx.db.insert('transactions', {
          ownerId: viewerId,
          accountId,
          type: 'expense',
          amountMinor: amount,
          currency: 'INR',
          title,
          groupId,
          occurredAt,
          status: 'posted',
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });

      await seedTx(sharedA, 'A-100', 100, 100n);
      await seedTx(sharedA, 'A-300', 300, 300n);
      await seedTx(sharedB, 'B-200', 200, 200n);
      await seedTx(sharedB, 'B-400', 400, 400n);
      await seedTx(viewerOnly, 'Private-500', 500, 500n);
    });

    const asViewer = t.withIdentity({ subject: 'timeline-viewer', email: 'viewer@example.com' });

    // Unauthenticated and unknown username return empty.
    expect(
      await t.query(api.groups.queries.personTimeline, { username: 'timeline_person' }),
    ).toEqual([]);
    expect(await asViewer.query(api.groups.queries.personTimeline, { username: 'nobody' })).toEqual(
      [],
    );

    const all = await asViewer.query(api.groups.queries.personTimeline, {
      username: '@Timeline_Person',
    });
    expect(all.map((row) => row.title)).toEqual(['B-400', 'A-300', 'B-200', 'A-100']);
    expect(Object.keys(all[0]!).sort()).toEqual([
      'amountMinor',
      'currency',
      'id',
      'occurredAt',
      'status',
      'title',
      'type',
    ]);

    const limited = await asViewer.query(api.groups.queries.personTimeline, {
      username: 'timeline_person',
      limit: 2,
    });
    expect(limited.map((row) => row.title)).toEqual(['B-400', 'A-300']);

    // Limit < 1 clamps to 1.
    const clampedMin = await asViewer.query(api.groups.queries.personTimeline, {
      username: 'timeline_person',
      limit: 0,
    });
    expect(clampedMin.map((row) => row.title)).toEqual(['B-400']);
  });

  it('chatUnreadCounts uses single-user pointer, preserves legacy groupMessageReads fallback, and omits zero-count groups', async () => {
    const t = convexTest(schema, modules);
    const { groupWithPointer, groupWithLegacyRead, groupAllRead } = await t.run(async (ctx) => {
      const viewerId = await ctx.db.insert('users', {
        identityId: 'chat-viewer',
        email: 'chat-viewer@example.com',
        name: 'Viewer',
      });
      const peerId = await ctx.db.insert('users', {
        identityId: 'chat-peer',
        email: 'chat-peer@example.com',
        name: 'Peer',
      });
      const now = Date.now();

      const makeGroup = async (name: string) => {
        const groupId = await ctx.db.insert('groups', {
          ownerId: viewerId,
          name,
          currency: 'INR',
          createdAt: now,
          updatedAt: now,
        });
        await ctx.db.insert('groupMembers', {
          groupId,
          userId: viewerId,
          role: 'owner',
          joinedAt: now,
        });
        await ctx.db.insert('groupMembers', {
          groupId,
          userId: peerId,
          role: 'member',
          joinedAt: now,
        });
        return groupId;
      };

      const groupWithPointer = await makeGroup('Pointer Group');
      const groupWithLegacyRead = await makeGroup('Legacy Group');
      const groupAllRead = await makeGroup('All Read Group');

      // Group 1: viewer has chatReadPointer at now - 5_000; 2 peer messages after + 1 own message + 1 expired message.
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'group',
        scopeId: groupWithPointer,
        userId: viewerId,
        lastReadAt: now - 5_000,
        updatedAt: now - 5_000,
      });
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'group',
        scopeId: groupWithPointer,
        userId: peerId,
        lastReadAt: now,
        updatedAt: now,
      });
      await ctx.db.insert('groupMessages', {
        groupId: groupWithPointer,
        senderId: peerId,
        kind: 'text',
        text: 'Already read',
        createdAt: now - 6_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId: groupWithPointer,
        senderId: peerId,
        kind: 'text',
        text: 'Unread 1',
        createdAt: now - 4_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId: groupWithPointer,
        senderId: peerId,
        kind: 'text',
        text: 'Unread 2',
        createdAt: now - 3_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId: groupWithPointer,
        senderId: viewerId,
        kind: 'text',
        text: 'Own message',
        createdAt: now - 2_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId: groupWithPointer,
        senderId: peerId,
        kind: 'text',
        text: 'Expired message',
        createdAt: now - 1_000,
        expiresAt: now - 500,
      });

      // Group 2: no chatReadPointers row for viewer, but legacy groupMessageReads receipt exists.
      const legacyMsgId = await ctx.db.insert('groupMessages', {
        groupId: groupWithLegacyRead,
        senderId: peerId,
        kind: 'text',
        text: 'Seen via legacy receipt',
        createdAt: now - 10_000,
      });
      await ctx.db.insert('groupMessageReads', {
        groupId: groupWithLegacyRead,
        messageId: legacyMsgId,
        userId: viewerId,
        seenAt: now - 9_000,
      });
      await ctx.db.insert('groupMessages', {
        groupId: groupWithLegacyRead,
        senderId: peerId,
        kind: 'text',
        text: 'Newer than legacy receipt',
        createdAt: now - 2_000,
      });

      // Group 3: all messages read -> omitted from result.
      await ctx.db.insert('chatReadPointers', {
        scopeType: 'group',
        scopeId: groupAllRead,
        userId: viewerId,
        lastReadAt: now,
        updatedAt: now,
      });
      await ctx.db.insert('groupMessages', {
        groupId: groupAllRead,
        senderId: peerId,
        kind: 'text',
        text: 'Old',
        createdAt: now - 10_000,
      });

      return { groupWithPointer, groupWithLegacyRead, groupAllRead };
    });

    expect(await t.query(api.groups.queries.chatUnreadCounts, {})).toEqual({});

    const counts = await t
      .withIdentity({ subject: 'chat-viewer', email: 'chat-viewer@example.com' })
      .query(api.groups.queries.chatUnreadCounts, {});

    expect(counts).toEqual({
      [String(groupWithPointer)]: 2,
      [String(groupWithLegacyRead)]: 1,
    });
    expect(counts[String(groupAllRead)]).toBeUndefined();
  });

  it('expenseHistory fetches deduplicated actors in parallel, maps missing actors to Former member, enforces auth, and sorts ascending by createdAt', async () => {
    const t = convexTest(schema, modules);
    const { transactionId, personalTxId } = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert('users', {
        identityId: 'hist-owner',
        email: 'hist-owner@example.com',
        name: 'Owner Name',
        displayName: 'Owner Display',
      });
      const memberId = await ctx.db.insert('users', {
        identityId: 'hist-member',
        email: 'hist-member@example.com',
        name: 'Member Fallback',
      });
      const deletedActorId = await ctx.db.insert('users', {
        identityId: 'hist-deleted',
        email: 'hist-deleted@example.com',
        name: 'Gone',
      });
      await ctx.db.delete(deletedActorId);

      await ctx.db.insert('users', {
        identityId: 'hist-outsider',
        email: 'hist-outsider@example.com',
        name: 'Outsider',
      });

      const accountId = await ctx.db.insert('accounts', {
        ownerId,
        name: 'Bank',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 0n,
        isIncludedInTotal: true,
        createdAt: 1,
        updatedAt: 1,
      });
      const groupId = await ctx.db.insert('groups', {
        ownerId,
        name: 'History Group',
        currency: 'INR',
        createdAt: 1,
        updatedAt: 1,
      });
      const otherGroupId = await ctx.db.insert('groups', {
        ownerId,
        name: 'Other Group',
        currency: 'INR',
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId,
        userId: ownerId,
        role: 'owner',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId,
        userId: memberId,
        role: 'member',
        joinedAt: 1,
      });

      const transactionId = await ctx.db.insert('transactions', {
        ownerId,
        accountId,
        type: 'expense',
        amountMinor: 1000n,
        currency: 'INR',
        title: 'Dinner',
        groupId,
        occurredAt: 1_000,
        status: 'posted',
        createdAt: 1_000,
        updatedAt: 1_000,
      });
      const personalTxId = await ctx.db.insert('transactions', {
        ownerId,
        accountId,
        type: 'expense',
        amountMinor: 500n,
        currency: 'INR',
        title: 'Personal Coffee',
        occurredAt: 1_000,
        status: 'posted',
        createdAt: 1_000,
        updatedAt: 1_000,
      });

      // Insert out of order to verify ascending sort.
      await ctx.db.insert('ledgerEvents', {
        groupId,
        entityType: 'transaction',
        entityId: String(transactionId),
        kind: 'expense.updated',
        actorId: deletedActorId,
        summary: 'Edited by departed user',
        version: 3,
        createdAt: 3_000,
      });
      await ctx.db.insert('ledgerEvents', {
        groupId,
        entityType: 'transaction',
        entityId: String(transactionId),
        kind: 'expense.created',
        actorId: ownerId,
        summary: 'Created',
        version: 1,
        createdAt: 1_000,
      });
      await ctx.db.insert('ledgerEvents', {
        groupId,
        entityType: 'transaction',
        entityId: String(transactionId),
        kind: 'expense.updated',
        actorId: memberId,
        summary: 'Edited by member',
        version: 2,
        createdAt: 2_000,
      });
      // Event belonging to a different groupId must be filtered out.
      await ctx.db.insert('ledgerEvents', {
        groupId: otherGroupId,
        entityType: 'transaction',
        entityId: String(transactionId),
        kind: 'expense.updated',
        actorId: ownerId,
        summary: 'Wrong group',
        version: 4,
        createdAt: 4_000,
      });

      return { transactionId, personalTxId };
    });

    const asOwner = t.withIdentity({ subject: 'hist-owner', email: 'hist-owner@example.com' });
    const asOutsider = t.withIdentity({
      subject: 'hist-outsider',
      email: 'hist-outsider@example.com',
    });

    // Malformed ID, unauthenticated, outsider, and non-group transaction all return null.
    expect(
      await asOwner.query(api.groups.queries.expenseHistory, { transactionId: 'bad-id' }),
    ).toBe(null);
    expect(await t.query(api.groups.queries.expenseHistory, { transactionId })).toBeNull();
    expect(await asOutsider.query(api.groups.queries.expenseHistory, { transactionId })).toBeNull();
    expect(
      await asOwner.query(api.groups.queries.expenseHistory, { transactionId: personalTxId }),
    ).toBeNull();

    const history = await asOwner.query(api.groups.queries.expenseHistory, { transactionId });
    expect(history).not.toBeNull();
    expect(
      history!.map((event) => ({ summary: event.summary, actorName: event.actorName })),
    ).toEqual([
      { summary: 'Created', actorName: 'Owner Display' },
      { summary: 'Edited by member', actorName: 'Member Fallback' },
      { summary: 'Edited by departed user', actorName: 'Former member' },
    ]);
  });
});

describe('parallelized group queries - constant wave counts and zero overscan', () => {
  it('runs list, rosters, personTimeline, and chatUnreadCounts in constant await waves across 10, 30, and 50 groups', async () => {
    for (const groupCount of [10, 30, 50]) {
      const t = convexTest(schema, modules);
      const { ownedGroupIds } = await t.run(async (ctx) => {
        const viewerId = await ctx.db.insert('users', {
          identityId: `bench-viewer-${groupCount}`,
          email: 'bench-viewer@example.com',
          name: 'Viewer',
          username: 'bench_viewer',
        });
        const peerId = await ctx.db.insert('users', {
          identityId: `bench-peer-${groupCount}`,
          email: 'bench-peer@example.com',
          name: 'Peer',
          username: 'bench_peer',
        });
        const extraMembers: Id<'users'>[] = [];
        for (let m = 0; m < 6; m++) {
          extraMembers.push(
            await ctx.db.insert('users', {
              identityId: `bench-extra-${groupCount}-${m}`,
              email: `extra-${m}@example.com`,
              name: `Extra ${m}`,
            }),
          );
        }
        const accountId = await ctx.db.insert('accounts', {
          ownerId: viewerId,
          name: 'Bank',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 0n,
          isIncludedInTotal: true,
          createdAt: 1,
          updatedAt: 1,
        });

        const ownedGroupIds = new Set<string>();
        const now = Date.now();
        for (let i = 0; i < groupCount; i++) {
          const isOwned = i % 2 === 0;
          const groupId = await ctx.db.insert('groups', {
            ownerId: isOwned ? viewerId : peerId,
            name: `Group ${i}`,
            currency: 'INR',
            createdAt: now - i * 1_000,
            updatedAt: now - i * 1_000,
          });
          if (isOwned) ownedGroupIds.add(String(groupId));

          await ctx.db.insert('groupMembers', {
            groupId,
            userId: viewerId,
            role: isOwned ? 'owner' : 'member',
            joinedAt: now,
          });
          await ctx.db.insert('groupMembers', {
            groupId,
            userId: peerId,
            role: isOwned ? 'member' : 'owner',
            joinedAt: now,
          });
          for (const extraId of extraMembers) {
            await ctx.db.insert('groupMembers', {
              groupId,
              userId: extraId,
              role: 'member',
              joinedAt: now,
            });
            await ctx.db.insert('chatReadPointers', {
              scopeType: 'group',
              scopeId: groupId,
              userId: extraId,
              lastReadAt: now - 5_000,
              updatedAt: now - 5_000,
            });
          }
          await ctx.db.insert('chatReadPointers', {
            scopeType: 'group',
            scopeId: groupId,
            userId: viewerId,
            lastReadAt: now - 5_000,
            updatedAt: now - 5_000,
          });
          await ctx.db.insert('chatReadPointers', {
            scopeType: 'group',
            scopeId: groupId,
            userId: peerId,
            lastReadAt: now - 5_000,
            updatedAt: now - 5_000,
          });
          await ctx.db.insert('groupMessages', {
            groupId,
            senderId: peerId,
            kind: 'text',
            text: `Unread ${i}`,
            createdAt: now - 1_000,
          });
          await ctx.db.insert('transactions', {
            ownerId: viewerId,
            accountId,
            type: 'expense',
            amountMinor: 100n,
            currency: 'INR',
            title: `Tx ${i}`,
            groupId,
            occurredAt: now - i * 1_000,
            status: 'posted',
            createdAt: now - i * 1_000,
            updatedAt: now - i * 1_000,
          });
        }
        return { ownedGroupIds: [...ownedGroupIds] };
      });
      const ownedGroupIdSet = new Set(ownedGroupIds);

      const asViewer = t.withIdentity({
        subject: `bench-viewer-${groupCount}`,
        email: 'bench-viewer@example.com',
      });

      // 1. list: 4 waves, 0 redundant owned-group reads.
      const listMetrics = await asViewer.run(async (ctx) => {
        const { db, metrics } = instrumentDb(ctx.db);
        const rows = await (
          list as unknown as QueryHandler<Record<string, never>, unknown[]>
        )._handler({ ...ctx, db } as unknown as QueryCtx, {});
        expect(rows).toHaveLength(groupCount);
        return metrics;
      });
      expect(listMetrics.waves).toBe(4);
      const redundantOwnedGets = listMetrics.getIds.filter((id) => ownedGroupIdSet.has(id));
      expect(redundantOwnedGets).toEqual([]);

      // 2. rosters: 6 waves.
      const rostersMetrics = await asViewer.run(async (ctx) => {
        const { db, metrics } = instrumentDb(ctx.db);
        const result = await (
          rosters as unknown as QueryHandler<Record<string, never>, Record<string, unknown[]>>
        )._handler({ ...ctx, db } as unknown as QueryCtx, {});
        expect(Object.keys(result)).toHaveLength(groupCount);
        return metrics;
      });
      expect(rostersMetrics.waves).toBe(6);

      // 3. personTimeline: 5 waves.
      const timelineMetrics = await asViewer.run(async (ctx) => {
        const { db, metrics } = instrumentDb(ctx.db);
        const rows = await (
          personTimeline as unknown as QueryHandler<{ username: string; limit?: number }, unknown[]>
        )._handler({ ...ctx, db } as unknown as QueryCtx, { username: 'bench_peer', limit: 20 });
        expect(rows).toHaveLength(Math.min(groupCount, 20));
        return metrics;
      });
      expect(timelineMetrics.waves).toBe(5);

      // 4. chatUnreadCounts: exactly G chatReadPointers rows scanned via by_scope_user, 0 excess.
      const unreadMetrics = await asViewer.run(async (ctx) => {
        const { db, metrics } = instrumentDb(ctx.db);
        const counts = await (
          chatUnreadCounts as unknown as QueryHandler<Record<string, never>, Record<string, number>>
        )._handler({ ...ctx, db } as unknown as QueryCtx, {});
        expect(Object.keys(counts)).toHaveLength(groupCount);
        return metrics;
      });
      expect(unreadMetrics.chatReadPointerRows).toBe(groupCount);
      expect(unreadMetrics.chatReadPointerIndexes).toHaveLength(groupCount);
      expect(unreadMetrics.chatReadPointerIndexes.every((idx) => idx === 'by_scope_user')).toBe(
        true,
      );
    }
  });

  it('runs expenseHistory in 6 constant await waves across 5, 10, and 20 distinct actors', async () => {
    for (const actorCount of [5, 10, 20]) {
      const t = convexTest(schema, modules);
      const { transactionId } = await t.run(async (ctx) => {
        const ownerId = await ctx.db.insert('users', {
          identityId: `eh-owner-${actorCount}`,
          email: 'eh-owner@example.com',
          name: 'Owner',
        });
        const accountId = await ctx.db.insert('accounts', {
          ownerId,
          name: 'Bank',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 0n,
          isIncludedInTotal: true,
          createdAt: 1,
          updatedAt: 1,
        });
        const groupId = await ctx.db.insert('groups', {
          ownerId,
          name: 'Group',
          currency: 'INR',
          createdAt: 1,
          updatedAt: 1,
        });
        await ctx.db.insert('groupMembers', {
          groupId,
          userId: ownerId,
          role: 'owner',
          joinedAt: 1,
        });
        const transactionId = await ctx.db.insert('transactions', {
          ownerId,
          accountId,
          type: 'expense',
          amountMinor: 1000n,
          currency: 'INR',
          title: 'Expense',
          groupId,
          occurredAt: 1_000,
          status: 'posted',
          createdAt: 1_000,
          updatedAt: 1_000,
        });

        for (let i = 0; i < actorCount; i++) {
          const actorId = await ctx.db.insert('users', {
            identityId: `eh-actor-${actorCount}-${i}`,
            email: `actor-${i}@example.com`,
            name: `Actor ${i}`,
          });
          await ctx.db.insert('ledgerEvents', {
            groupId,
            entityType: 'transaction',
            entityId: String(transactionId),
            kind: i === 0 ? 'expense.created' : 'expense.updated',
            actorId,
            summary: `Step ${i}`,
            version: i + 1,
            createdAt: 1_000 + i * 100,
          });
        }
        return { transactionId };
      });

      const metrics = await t
        .withIdentity({ subject: `eh-owner-${actorCount}`, email: 'eh-owner@example.com' })
        .run(async (ctx) => {
          const { db, metrics } = instrumentDb(ctx.db);
          const events = await (
            expenseHistory as unknown as QueryHandler<{ transactionId: string }, unknown[] | null>
          )._handler({ ...ctx, db } as unknown as QueryCtx, { transactionId });
          expect(events).toHaveLength(actorCount);
          return metrics;
        });

      expect(metrics.waves).toBe(6);
    }
  });
});

describe('parallelized group queries - regression guards', () => {
  const source = readFileSync(join(REPO_ROOT, 'convex/groups/queries.ts'), 'utf8');

  function extractExportedQuery(name: string): string {
    const match = source.match(
      new RegExp(`export const ${name} = query\\(\\{[\\s\\S]*?\\n\\}\\);`),
    );
    expect(match, `Expected exported query ${name} in convex/groups/queries.ts`).not.toBeNull();
    return match![0];
  }

  it('prevents sequential awaits inside for loops in all five optimized handlers', () => {
    for (const name of [
      'list',
      'personTimeline',
      'rosters',
      'chatUnreadCounts',
      'expenseHistory',
    ]) {
      const block = extractExportedQuery(name);
      // Match any `for (...) { ... await ... }` or single-statement `for (...) await ...`
      expect(block, `${name} must not contain await inside a for loop`).not.toMatch(
        /\bfor\s*\([^)]*\)\s*(?:\{[^{}]*\bawait\b|[^;\n]*\bawait\b)/s,
      );
    }
  });

  it('uses loadReadPointer in chatUnreadCounts and keeps loadReadPointers in chatMessages and chatMeta', () => {
    const unreadBlock = extractExportedQuery('chatUnreadCounts');
    expect(unreadBlock).toContain('loadReadPointer(');
    expect(unreadBlock).not.toContain('loadReadPointers(');

    expect(extractExportedQuery('chatMessages')).toContain('loadReadPointers(');
    expect(extractExportedQuery('chatMeta')).toContain('loadReadPointers(');
  });
});
