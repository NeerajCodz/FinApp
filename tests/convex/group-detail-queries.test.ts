import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import type { QueryCtx } from '../../convex/_generated/server';
import * as groupQueries from '../../convex/groups/queries';
import schema from '../../convex/schema';

vi.stubEnv('AUTH_RESEND_KEY', 're_test_key');
vi.stubEnv('AUTH_EMAIL_FROM', 'Finapp <mail@example.com>');
afterAll(() => vi.unstubAllEnvs());

const modules = import.meta.glob('../../convex/**/*.ts');
const REPO_ROOT = resolve(import.meta.dirname, '../..');

type Person = 'owner' | 'member' | 'outsider' | 'former';
const people: Record<Person, { subject: string; email: string; name: string }> = {
  owner: { subject: 'detail-owner', email: 'detail-owner@example.com', name: 'Owner' },
  member: { subject: 'detail-member', email: 'detail-member@example.com', name: 'Member' },
  outsider: { subject: 'detail-outsider', email: 'detail-outsider@example.com', name: 'Outsider' },
  former: { subject: 'detail-former', email: 'detail-former@example.com', name: 'Former' },
};

async function setupFixture() {
  const t = convexTest(schema, modules);
  const ids = {} as Record<Person, Id<'users'>>;
  for (const [key, person] of Object.entries(people) as [Person, (typeof people)[Person]][]) {
    ids[key] = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: person.subject,
        email: person.email,
        name: person.name,
        username: `${key}_detail`,
      }),
    );
  }
  const as = (person: Person) => t.withIdentity(people[person]);
  const ownerAccountId = await as('owner').mutation(api.accounts.mutations.create, {
    name: 'Owner bank',
    type: 'bank',
    currency: 'INR',
    openingBalanceMinor: 0n,
    isIncludedInTotal: true,
  });
  const groupId = await as('owner').mutation(api.groups.mutations.create, {
    name: 'Trip',
    currency: 'INR',
    memberUsernames: [],
  });
  await t.run(async (ctx) => {
    await ctx.db.insert('groupMembers', {
      groupId,
      userId: ids.member,
      role: 'member',
      joinedAt: Date.UTC(2026, 0, 2),
    });
    await ctx.db.insert('formerGroupMembers', {
      groupId,
      userId: ids.former,
      role: 'member',
      joinedAt: Date.UTC(2026, 0, 1),
      leftAt: Date.UTC(2026, 0, 10),
    });
  });
  return { t, ids, as, ownerAccountId, groupId };
}

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next' || entry === 'dist') continue;
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

describe('group detail, metadata, and rosters queries', () => {
  it('bounds detail to the 20 newest live expenses in descending occurredAt order and excludes deleted and voided rows', async () => {
    const { t, ids, as, ownerAccountId, groupId } = await setupFixture();
    const baseTime = Date.UTC(2026, 1, 1);

    await t.run(async (ctx) => {
      // Seed 25 live expenses with ascending timestamps.
      for (let i = 1; i <= 25; i++) {
        await ctx.db.insert('transactions', {
          ownerId: ids.owner,
          accountId: ownerAccountId,
          type: 'expense',
          amountMinor: BigInt(i * 100),
          currency: 'INR',
          title: `Live ${i}`,
          groupId,
          occurredAt: baseTime + i * 1_000,
          status: 'posted',
          createdAt: baseTime + i * 1_000,
          updatedAt: baseTime + i * 1_000,
        });
      }
      // Seed newer deleted and voided rows that must be excluded even though they sort first.
      await ctx.db.insert('transactions', {
        ownerId: ids.owner,
        accountId: ownerAccountId,
        type: 'expense',
        amountMinor: 9999n,
        currency: 'INR',
        title: 'Deleted newest',
        groupId,
        occurredAt: baseTime + 30 * 1_000,
        status: 'posted',
        deletedAt: baseTime + 31 * 1_000,
        createdAt: baseTime + 30 * 1_000,
        updatedAt: baseTime + 30 * 1_000,
      });
      await ctx.db.insert('transactions', {
        ownerId: ids.owner,
        accountId: ownerAccountId,
        type: 'expense',
        amountMinor: 8888n,
        currency: 'INR',
        title: 'Voided newest',
        groupId,
        occurredAt: baseTime + 29 * 1_000,
        status: 'voided',
        createdAt: baseTime + 29 * 1_000,
        updatedAt: baseTime + 29 * 1_000,
      });
      // Seed a deleted row interleaved among the top 20.
      await ctx.db.insert('transactions', {
        ownerId: ids.owner,
        accountId: ownerAccountId,
        type: 'expense',
        amountMinor: 7777n,
        currency: 'INR',
        title: 'Deleted middle',
        groupId,
        occurredAt: baseTime + 20 * 1_000 + 500,
        status: 'posted',
        deletedAt: baseTime + 21 * 1_000,
        createdAt: baseTime + 20 * 1_000,
        updatedAt: baseTime + 20 * 1_000,
      });
    });

    const detail = await as('owner').query(api.groups.queries.detail, { groupId });
    expect(detail).not.toBeNull();
    expect(detail!.expenses).toHaveLength(20);
    expect(detail!.expenses.map((expense) => expense.title)).toEqual(
      Array.from({ length: 20 }, (_, idx) => `Live ${25 - idx}`),
    );
    expect(
      detail!.expenses.every(
        (expense) => expense.deletedAt === undefined && expense.status !== 'voided',
      ),
    ).toBe(true);
    for (let i = 1; i < detail!.expenses.length; i++) {
      expect(detail!.expenses[i - 1]!.occurredAt).toBeGreaterThanOrEqual(
        detail!.expenses[i]!.occurredAt,
      );
    }

    // Preserve null handling for malformed IDs, non-members, unauthenticated users, and archived groups.
    expect(await as('owner').query(api.groups.queries.detail, { groupId: 'not-a-valid-id' })).toBe(
      null,
    );
    expect(await as('outsider').query(api.groups.queries.detail, { groupId })).toBeNull();
    expect(await t.query(api.groups.queries.detail, { groupId })).toBeNull();
  });

  it('returns group metadata, active members, and formerMembers without expenses in metadata query', async () => {
    const { t, ids, as, groupId } = await setupFixture();

    const meta = await as('owner').query(api.groups.queries.metadata, { groupId });
    expect(meta).not.toBeNull();
    expect(meta).toMatchObject({
      _id: groupId,
      name: 'Trip',
      currency: 'INR',
      ownerId: ids.owner,
    });
    expect('expenses' in meta!).toBe(false);
    expect(meta!.members.map((member) => member.id).sort()).toEqual([ids.owner, ids.member].sort());
    expect(meta!.formerMembers).toMatchObject([{ id: ids.former, displayName: 'Former' }]);

    // Null handling matches detail.
    expect(
      await as('owner').query(api.groups.queries.metadata, { groupId: 'malformed-id' }),
    ).toBeNull();
    expect(await as('outsider').query(api.groups.queries.metadata, { groupId })).toBeNull();
    expect(await t.query(api.groups.queries.metadata, { groupId })).toBeNull();

    // Archived group returns null for both metadata and detail.
    await t.run((ctx) => ctx.db.patch(groupId, { archivedAt: Date.now() }));
    expect(await as('owner').query(api.groups.queries.metadata, { groupId })).toBeNull();
    expect(await as('owner').query(api.groups.queries.detail, { groupId })).toBeNull();
  });

  it('batches active member rosters for all non-archived groups of the signed-in user', async () => {
    const { t, ids, as, groupId } = await setupFixture();
    const secondGroupId = await as('member').mutation(api.groups.mutations.create, {
      name: 'House',
      currency: 'INR',
      memberUsernames: [],
    });
    const archivedGroupId = await as('owner').mutation(api.groups.mutations.create, {
      name: 'Old trip',
      currency: 'INR',
      memberUsernames: [],
    });
    const outsiderGroupId = await as('outsider').mutation(api.groups.mutations.create, {
      name: 'Private',
      currency: 'INR',
      memberUsernames: [],
    });

    await t.run(async (ctx) => {
      await ctx.db.insert('groupMembers', {
        groupId: secondGroupId,
        userId: ids.owner,
        role: 'member',
        joinedAt: Date.UTC(2026, 0, 3),
      });
      await ctx.db.patch(archivedGroupId, { archivedAt: Date.now() });
    });

    const rosters = await as('owner').query(api.groups.queries.rosters, {});
    expect(Object.keys(rosters).sort()).toEqual([groupId, secondGroupId].sort());
    expect(rosters[archivedGroupId]).toBeUndefined();
    expect(rosters[outsiderGroupId]).toBeUndefined();

    // Active members only (former member is excluded).
    expect(rosters[groupId]!.map((member) => member.id).sort()).toEqual(
      [ids.owner, ids.member].sort(),
    );
    expect(rosters[groupId]!.some((member) => member.id === ids.former)).toBe(false);
    expect(rosters[secondGroupId]!.map((member) => member.id).sort()).toEqual(
      [ids.member, ids.owner].sort(),
    );

    // Unauthenticated returns empty record.
    expect(await t.query(api.groups.queries.rosters, {})).toEqual({});
  });

  it('benchmarks bounded detail query vs unbounded collect on 1,000 group transactions', async () => {
    const { t, ids, as, ownerAccountId, groupId } = await setupFixture();
    const baseTime = Date.UTC(2026, 0, 1);

    await t.run(async (ctx) => {
      for (let i = 1; i <= 1_000; i++) {
        await ctx.db.insert('transactions', {
          ownerId: ids.owner,
          accountId: ownerAccountId,
          type: 'expense',
          amountMinor: BigInt(i * 10),
          currency: 'INR',
          title: `Expense ${i}`,
          groupId,
          occurredAt: baseTime + i * 1_000,
          status: 'posted',
          createdAt: baseTime + i * 1_000,
          updatedAt: baseTime + i * 1_000,
        });
      }
    });

    // Compare before (unbounded .collect()) vs after (bounded .order('desc').filter(...).take(20))
    // on the same 1,000-row dataset.
    const iterations = 15;

    let beforeRowsRead = 0;
    let beforeTopIds: Id<'transactions'>[] = [];
    const beforeStart = performance.now();
    for (let run = 0; run < iterations; run++) {
      const result = await t.run(async (ctx) => {
        const all = await ctx.db
          .query('transactions')
          .withIndex('by_group_occurredAt', (q) => q.eq('groupId', groupId))
          .collect();
        const top = all
          .filter((expense) => expense.deletedAt === undefined && expense.status !== 'voided')
          .sort((left, right) => right.occurredAt - left.occurredAt)
          .slice(0, 20);
        return { scanned: all.length, ids: top.map((row) => row._id) };
      });
      beforeRowsRead = result.scanned;
      beforeTopIds = result.ids;
    }
    const beforeMs = performance.now() - beforeStart;

    let afterRowsRead = 0;
    let afterTopIds: Id<'transactions'>[] = [];
    const afterStart = performance.now();
    for (let run = 0; run < iterations; run++) {
      const result = await t.run(async (ctx) => {
        const top = await ctx.db
          .query('transactions')
          .withIndex('by_group_occurredAt', (q) => q.eq('groupId', groupId))
          .order('desc')
          .filter((q) =>
            q.and(q.eq(q.field('deletedAt'), undefined), q.neq(q.field('status'), 'voided')),
          )
          .take(20);
        return { scanned: top.length, ids: top.map((row) => row._id) };
      });
      afterRowsRead = result.scanned;
      afterTopIds = result.ids;
    }
    const afterMs = performance.now() - afterStart;

    // Verify actual api.groups.queries.detail matches the exact same 20 newest rows.
    const detail = await as('owner').query(api.groups.queries.detail, { groupId });
    expect(detail).not.toBeNull();
    expect(detail!.expenses).toHaveLength(20);
    expect(detail!.expenses.map((row) => row._id)).toEqual(beforeTopIds);
    expect(afterTopIds).toEqual(beforeTopIds);
    expect(beforeRowsRead).toBe(1_000);
    expect(afterRowsRead).toBeLessThanOrEqual(20);
    expect(afterMs).toBeLessThan(beforeMs);
  });

  it('guards against regressions in convex/groups/queries.ts and web/mobile callers', () => {
    const queriesSource = readFileSync(join(REPO_ROOT, 'convex/groups/queries.ts'), 'utf8');
    const detailMatch = queriesSource.match(/export const detail = query\(\{[\s\S]*?\n\}\);/);
    expect(detailMatch).not.toBeNull();
    const detailBlock = detailMatch![0];
    expect(detailBlock).toContain("withIndex('by_group_occurredAt'");
    expect(detailBlock).toContain(".order('desc')");
    expect(detailBlock).toContain('.take(20)');
    expect(detailBlock).not.toContain('.collect()');

    const metadataMatch = queriesSource.match(/export const metadata = query\(\{[\s\S]*?\n\}\);/);
    expect(metadataMatch).not.toBeNull();
    expect(metadataMatch![0]).not.toContain("'transactions'");

    const rostersMatch = queriesSource.match(/export const rosters = query\(\{[\s\S]*?\n\}\);/);
    expect(rostersMatch).not.toBeNull();
    expect(rostersMatch![0]).not.toContain("'transactions'");
    expect(rostersMatch![0]).not.toContain("'formerGroupMembers'");

    const appDirs = [join(REPO_ROOT, 'apps/web'), join(REPO_ROOT, 'apps/mobile')];
    for (const dir of appDirs) {
      for (const file of collectSourceFiles(dir)) {
        const content = readFileSync(file, 'utf8');
        expect(content, `${file} should not subscribe to api.groups.queries.detail`).not.toContain(
          'api.groups.queries.detail',
        );
      }
    }

    const hookSource = readFileSync(
      join(REPO_ROOT, 'apps/mobile/hooks/useGroupRecords.ts'),
      'utf8',
    );
    expect(hookSource).not.toContain('useQueries');
    expect(hookSource).toContain('api.groups.queries.rosters');
  });
});

type DbStats = {
  waves: number;
  totalReads: number;
  getIds: string[];
};

const TERMINAL_QUERY_METHODS = new Set(['collect', 'unique', 'first', 'take', 'paginate']);

function instrumentDb<TDb extends object>(db: TDb): { db: TDb; stats: DbStats } {
  const stats: DbStats = { waves: 0, totalReads: 0, getIds: [] };
  let pendingBatch: Array<() => void> = [];
  let flushScheduled = false;

  const scheduleFlush = () => {
    if (flushScheduled) return;
    flushScheduled = true;
    setTimeout(() => {
      flushScheduled = false;
      const batch = pendingBatch;
      pendingBatch = [];
      stats.waves += 1;
      for (const run of batch) run();
    }, 0);
  };

  const trackRead = <T>(execute: () => Promise<T>): Promise<T> => {
    stats.totalReads += 1;
    return new Promise<T>((resolve, reject) => {
      pendingBatch.push(() => {
        execute().then(resolve, reject);
      });
      scheduleFlush();
    });
  };

  const wrapQueryBuilder = (builder: object): object =>
    new Proxy(builder, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        if (typeof prop === 'string' && TERMINAL_QUERY_METHODS.has(prop)) {
          return (...args: unknown[]) =>
            trackRead(() => Reflect.apply(value, target, args) as Promise<unknown>);
        }
        return (...args: unknown[]) => {
          const next = Reflect.apply(value, target, args);
          return next && typeof next === 'object' ? wrapQueryBuilder(next) : next;
        };
      },
    });

  const wrappedDb = new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === 'get' && typeof value === 'function') {
        return (...args: unknown[]) => {
          const id = args.length === 2 ? args[1] : args[0];
          if (typeof id === 'string') stats.getIds.push(id);
          return trackRead(() => Reflect.apply(value, target, args) as Promise<unknown>);
        };
      }
      if (prop === 'query' && typeof value === 'function') {
        return (...args: unknown[]) => {
          const builder = Reflect.apply(value, target, args);
          return builder && typeof builder === 'object' ? wrapQueryBuilder(builder) : builder;
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  return { db: wrappedDb, stats };
}

type RegisteredQueryHandler<TArgs, TResult> = {
  _handler: (ctx: QueryCtx, args: TArgs) => Promise<TResult>;
};

async function runInstrumentedQuery<TArgs, TResult>(
  runner: ReturnType<ReturnType<typeof convexTest>['withIdentity']>,
  queryRef: unknown,
  args: TArgs,
): Promise<{ result: TResult; stats: DbStats }> {
  const { _handler } = queryRef as RegisteredQueryHandler<TArgs, TResult>;
  return runner.run(async (ctx) => {
    const { db, stats } = instrumentDb(ctx.db);
    const instrumentedCtx = { ...ctx, db } as unknown as QueryCtx;
    const result = await _handler(instrumentedCtx, args);
    return { result, stats };
  });
}

describe('parallelized group query reads and constant wave counts', () => {
  it('returns exact sorted groups and rosters for mixed ownership while handling archived, deleted, and unauthenticated cases', async () => {
    const { t, ids, as, groupId } = await setupFixture();
    const baseTime = Date.UTC(2026, 2, 1);

    const { memberGroupId, archivedOwnedId, archivedMemberId } = await t.run(async (ctx) => {
      await ctx.db.patch(groupId, { updatedAt: baseTime + 1_000 });

      const memberGroupId = await ctx.db.insert('groups', {
        ownerId: ids.member,
        name: 'Shared House',
        currency: 'INR',
        createdAt: baseTime,
        updatedAt: baseTime + 5_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: memberGroupId,
        userId: ids.member,
        role: 'owner',
        joinedAt: baseTime,
      });
      await ctx.db.insert('groupMembers', {
        groupId: memberGroupId,
        userId: ids.owner,
        role: 'member',
        joinedAt: baseTime + 100,
      });

      const archivedOwnedId = await ctx.db.insert('groups', {
        ownerId: ids.owner,
        name: 'Archived Owned',
        currency: 'INR',
        archivedAt: baseTime + 2_000,
        createdAt: baseTime,
        updatedAt: baseTime + 9_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: archivedOwnedId,
        userId: ids.owner,
        role: 'owner',
        joinedAt: baseTime,
      });

      const archivedMemberId = await ctx.db.insert('groups', {
        ownerId: ids.member,
        name: 'Archived Member',
        currency: 'INR',
        archivedAt: baseTime + 2_500,
        createdAt: baseTime,
        updatedAt: baseTime + 8_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: archivedMemberId,
        userId: ids.owner,
        role: 'member',
        joinedAt: baseTime,
      });

      // Dangling membership whose group document was deleted.
      const deletedGroupId = await ctx.db.insert('groups', {
        ownerId: ids.outsider,
        name: 'Deleted Group',
        currency: 'INR',
        createdAt: baseTime,
        updatedAt: baseTime + 10_000,
      });
      await ctx.db.insert('groupMembers', {
        groupId: deletedGroupId,
        userId: ids.owner,
        role: 'member',
        joinedAt: baseTime,
      });
      await ctx.db.delete(deletedGroupId);

      return { memberGroupId, archivedOwnedId, archivedMemberId };
    });

    const groups = await as('owner').query(api.groups.queries.list, {});
    expect(groups.map((group) => group._id)).toEqual([memberGroupId, groupId]);
    expect(groups.some((group) => group._id === archivedOwnedId)).toBe(false);
    expect(groups.some((group) => group._id === archivedMemberId)).toBe(false);

    const rosters = await as('owner').query(api.groups.queries.rosters, {});
    expect(Object.keys(rosters).sort()).toEqual([groupId, memberGroupId].sort());
    expect(rosters[groupId]!.map((member) => member.id).sort()).toEqual(
      [ids.owner, ids.member].sort(),
    );
    expect(rosters[memberGroupId]!.map((member) => member.id).sort()).toEqual(
      [ids.member, ids.owner].sort(),
    );

    // Unauthenticated callers keep empty return values.
    expect(await t.query(api.groups.queries.list, {})).toEqual([]);
    expect(await t.query(api.groups.queries.rosters, {})).toEqual({});
  });

  it('merges multi-group personTimeline with limit, handles self lookup, non-overlapping users, and unauthenticated callers', async () => {
    const { t, ids, as, ownerAccountId, groupId } = await setupFixture();
    const baseTime = Date.UTC(2026, 3, 1);

    await t.run(async (ctx) => {
      const sharedGroup2 = await ctx.db.insert('groups', {
        ownerId: ids.member,
        name: 'Shared 2',
        currency: 'INR',
        createdAt: baseTime,
        updatedAt: baseTime,
      });
      await ctx.db.insert('groupMembers', {
        groupId: sharedGroup2,
        userId: ids.member,
        role: 'owner',
        joinedAt: baseTime,
      });
      await ctx.db.insert('groupMembers', {
        groupId: sharedGroup2,
        userId: ids.owner,
        role: 'member',
        joinedAt: baseTime,
      });

      const ownerOnlyGroup = await ctx.db.insert('groups', {
        ownerId: ids.owner,
        name: 'Owner Only',
        currency: 'INR',
        createdAt: baseTime,
        updatedAt: baseTime,
      });
      await ctx.db.insert('groupMembers', {
        groupId: ownerOnlyGroup,
        userId: ids.owner,
        role: 'owner',
        joinedAt: baseTime,
      });

      const insertTx = (gId: Id<'groups'>, title: string, occurredAt: number, amount: bigint) =>
        ctx.db.insert('transactions', {
          ownerId: ids.owner,
          accountId: ownerAccountId,
          type: 'expense',
          amountMinor: amount,
          currency: 'INR',
          title,
          groupId: gId,
          occurredAt,
          status: 'posted',
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });

      await insertTx(groupId, 'G1 Old', baseTime + 1_000, 100n);
      await insertTx(groupId, 'G1 New', baseTime + 4_000, 400n);
      await insertTx(sharedGroup2, 'G2 Mid', baseTime + 3_000, 300n);
      await insertTx(sharedGroup2, 'G2 Newest', baseTime + 5_000, 500n);
      await insertTx(ownerOnlyGroup, 'Private Newest', baseTime + 9_000, 900n);
    });

    const limited = await as('owner').query(api.groups.queries.personTimeline, {
      username: 'member_detail',
      limit: 3,
    });
    expect(limited.map((row) => row.title)).toEqual(['G2 Newest', 'G1 New', 'G2 Mid']);
    expect(limited[0]).toMatchObject({
      title: 'G2 Newest',
      amountMinor: 500n,
      currency: 'INR',
      type: 'expense',
      status: 'posted',
    });

    const unlimited = await as('owner').query(api.groups.queries.personTimeline, {
      username: 'member_detail',
    });
    expect(unlimited.map((row) => row.title)).toEqual(['G2 Newest', 'G1 New', 'G2 Mid', 'G1 Old']);

    // Self lookup includes all groups where the viewer is a member (including owner-only groups).
    const selfTimeline = await as('owner').query(api.groups.queries.personTimeline, {
      username: 'owner_detail',
      limit: 2,
    });
    expect(selfTimeline.map((row) => row.title)).toEqual(['Private Newest', 'G2 Newest']);

    // No overlapping groups, unknown username, and unauthenticated return [].
    expect(
      await as('owner').query(api.groups.queries.personTimeline, { username: 'outsider_detail' }),
    ).toEqual([]);
    expect(
      await as('owner').query(api.groups.queries.personTimeline, { username: 'nobody_here' }),
    ).toEqual([]);
    expect(await t.query(api.groups.queries.personTimeline, { username: 'member_detail' })).toEqual(
      [],
    );
  });

  it('batches multi-actor expenseHistory with Former member fallback and oldest-first ordering', async () => {
    const { t, ids, as, ownerAccountId, groupId } = await setupFixture();
    const baseTime = Date.UTC(2026, 4, 1);

    const { transactionId, deletedActorId } = await t.run(async (ctx) => {
      await ctx.db.patch(ids.owner, { displayName: 'Owner Display' });
      const deletedActorId = await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'deleted-actor',
        email: 'deleted-actor@example.com',
        name: 'Ghost',
        username: 'deleted_actor',
      });
      await ctx.db.delete(deletedActorId);

      const transactionId = await ctx.db.insert('transactions', {
        ownerId: ids.owner,
        accountId: ownerAccountId,
        type: 'expense',
        amountMinor: 2500n,
        currency: 'INR',
        title: 'Dinner',
        groupId,
        occurredAt: baseTime,
        status: 'posted',
        createdAt: baseTime,
        updatedAt: baseTime,
      });

      // Insert out of chronological order to verify oldest-first sorting.
      await ctx.db.insert('ledgerEvents', {
        groupId,
        actorId: deletedActorId,
        kind: 'expense.updated',
        entityType: 'transaction',
        entityId: String(transactionId),
        summary: 'Deleted actor edited split',
        balanceDeltas: { [ids.owner]: '100' },
        version: 3,
        createdAt: baseTime + 3_000,
      });
      await ctx.db.insert('ledgerEvents', {
        groupId,
        actorId: ids.owner,
        kind: 'expense.created',
        entityType: 'transaction',
        entityId: String(transactionId),
        summary: 'Owner created expense',
        version: 1,
        createdAt: baseTime + 1_000,
      });
      await ctx.db.insert('ledgerEvents', {
        groupId,
        actorId: ids.member,
        kind: 'expense.updated',
        entityType: 'transaction',
        entityId: String(transactionId),
        summary: 'Member updated note',
        version: 2,
        createdAt: baseTime + 2_000,
      });
      return { transactionId, deletedActorId };
    });

    const history = await as('owner').query(api.groups.queries.expenseHistory, { transactionId });
    expect(history).not.toBeNull();
    expect(
      history!.map((event) => ({
        actorId: event.actorId,
        actorName: event.actorName,
        summary: event.summary,
        balanceDeltas: event.balanceDeltas,
        version: event.version,
      })),
    ).toEqual([
      {
        actorId: ids.owner,
        actorName: 'Owner Display',
        summary: 'Owner created expense',
        balanceDeltas: {},
        version: 1,
      },
      {
        actorId: ids.member,
        actorName: 'Member',
        summary: 'Member updated note',
        balanceDeltas: {},
        version: 2,
      },
      {
        actorId: deletedActorId,
        actorName: 'Former member',
        summary: 'Deleted actor edited split',
        balanceDeltas: { [ids.owner]: '100' },
        version: 3,
      },
    ]);

    // Preserve null responses for unauthenticated, non-member, and malformed ids.
    expect(await t.query(api.groups.queries.expenseHistory, { transactionId })).toBeNull();
    expect(
      await as('outsider').query(api.groups.queries.expenseHistory, { transactionId }),
    ).toBeNull();
    expect(
      await as('owner').query(api.groups.queries.expenseHistory, { transactionId: 'bad-id' }),
    ).toBeNull();
  });

  it('maintains constant DB wave counts and zero redundant owned-group reads at 5, 10, and 25 items', async () => {
    const sizes = [5, 10, 25] as const;
    const waveCounts: Record<'list' | 'rosters' | 'personTimeline' | 'expenseHistory', number[]> = {
      list: [],
      rosters: [],
      personTimeline: [],
      expenseHistory: [],
    };

    for (const count of sizes) {
      const t = convexTest(schema, modules);
      const baseTime = Date.UTC(2026, 5, 1);

      const viewerIdentity = {
        subject: `scale-viewer-${count}`,
        email: `scale-viewer-${count}@example.com`,
        name: 'Scale Viewer',
      };
      const peerIdentity = {
        subject: `scale-peer-${count}`,
        email: `scale-peer-${count}@example.com`,
        name: 'Scale Peer',
      };

      const { ownedGroupIds, transactionId } = await t.run(async (ctx) => {
        const viewerId = await ctx.db.insert('users', {
          emailVerificationTime: 1,
          identityId: viewerIdentity.subject,
          email: viewerIdentity.email,
          name: viewerIdentity.name,
          username: `scale_viewer_${count}`,
        });
        const peerId = await ctx.db.insert('users', {
          emailVerificationTime: 1,
          identityId: peerIdentity.subject,
          email: peerIdentity.email,
          name: peerIdentity.name,
          username: `scale_peer_${count}`,
        });
        const accountId = await ctx.db.insert('accounts', {
          ownerId: viewerId,
          name: 'Scale Bank',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 0n,
          isIncludedInTotal: true,
          createdAt: baseTime,
          updatedAt: baseTime,
        });

        const ownedCount = Math.ceil(count / 2);
        const ownedGroupIds: Id<'groups'>[] = [];
        let primaryGroupId: Id<'groups'> | null = null;

        for (let i = 0; i < count; i++) {
          const isOwned = i < ownedCount;
          const gId = await ctx.db.insert('groups', {
            ownerId: isOwned ? viewerId : peerId,
            name: `Group ${i}`,
            currency: 'INR',
            createdAt: baseTime + i * 1_000,
            updatedAt: baseTime + i * 1_000,
          });
          if (!primaryGroupId) primaryGroupId = gId;
          if (isOwned) ownedGroupIds.push(gId);

          // Mirror production invariant: group creation always inserts an owner row in groupMembers.
          await ctx.db.insert('groupMembers', {
            groupId: gId,
            userId: isOwned ? viewerId : peerId,
            role: 'owner',
            joinedAt: baseTime + i * 1_000,
          });
          await ctx.db.insert('groupMembers', {
            groupId: gId,
            userId: isOwned ? peerId : viewerId,
            role: 'member',
            joinedAt: baseTime + i * 1_000 + 100,
          });

          await ctx.db.insert('transactions', {
            ownerId: viewerId,
            accountId,
            type: 'expense',
            amountMinor: BigInt((i + 1) * 100),
            currency: 'INR',
            title: `Shared Expense ${i}`,
            groupId: gId,
            occurredAt: baseTime + i * 2_000,
            status: 'posted',
            createdAt: baseTime + i * 2_000,
            updatedAt: baseTime + i * 2_000,
          });
        }

        const transactionId = await ctx.db.insert('transactions', {
          ownerId: viewerId,
          accountId,
          type: 'expense',
          amountMinor: 5000n,
          currency: 'INR',
          title: 'Multi-actor expense',
          groupId: primaryGroupId!,
          occurredAt: baseTime + 100_000,
          status: 'posted',
          createdAt: baseTime + 100_000,
          updatedAt: baseTime + 100_000,
        });

        for (let i = 0; i < count; i++) {
          const actorId = await ctx.db.insert('users', {
            emailVerificationTime: 1,
            identityId: `actor-${count}-${i}`,
            email: `actor-${count}-${i}@example.com`,
            name: `Actor ${i}`,
            username: `actor_${count}_${i}`,
          });
          // Delete the last actor to exercise the 'Former member' fallback in the same batch.
          if (i === count - 1) {
            await ctx.db.delete(actorId);
          }
          await ctx.db.insert('ledgerEvents', {
            groupId: primaryGroupId!,
            actorId,
            kind: i === 0 ? 'expense.created' : 'expense.updated',
            entityType: 'transaction',
            entityId: String(transactionId),
            summary: `Event ${i}`,
            version: i + 1,
            createdAt: baseTime + i * 500,
          });
        }

        return { ownedGroupIds, transactionId };
      });

      const asViewer = t.withIdentity(viewerIdentity);

      // 1. list: exact equivalence, constant wave count, zero redundant owned-group reads.
      const listPublic = await asViewer.query(api.groups.queries.list, {});
      const listInstrumented = await runInstrumentedQuery(asViewer, groupQueries.list, {});
      expect(listInstrumented.result).toEqual(listPublic);
      expect(listPublic).toHaveLength(count);
      for (const ownedId of ownedGroupIds) {
        expect(listInstrumented.stats.getIds).not.toContain(ownedId);
      }
      expect(listInstrumented.stats.getIds).toHaveLength(count - ownedGroupIds.length);
      waveCounts.list.push(listInstrumented.stats.waves);

      // 2. rosters: exact equivalence, constant wave count, zero redundant owned-group reads.
      const rostersPublic = await asViewer.query(api.groups.queries.rosters, {});
      const rostersInstrumented = await runInstrumentedQuery(asViewer, groupQueries.rosters, {});
      expect(rostersInstrumented.result).toEqual(rostersPublic);
      expect(Object.keys(rostersPublic)).toHaveLength(count);
      for (const ownedId of ownedGroupIds) {
        expect(rostersInstrumented.stats.getIds).not.toContain(ownedId);
      }
      waveCounts.rosters.push(rostersInstrumented.stats.waves);

      // 3. personTimeline: exact equivalence, constant wave count.
      const timelineArgs = { username: `scale_peer_${count}`, limit: 10 };
      const timelinePublic = await asViewer.query(api.groups.queries.personTimeline, timelineArgs);
      const timelineInstrumented = await runInstrumentedQuery(
        asViewer,
        groupQueries.personTimeline,
        timelineArgs,
      );
      expect(timelineInstrumented.result).toEqual(timelinePublic);
      expect(timelinePublic).toHaveLength(Math.min(10, count + 1));
      waveCounts.personTimeline.push(timelineInstrumented.stats.waves);

      // 4. expenseHistory: exact equivalence, constant wave count.
      const historyArgs = { transactionId };
      const historyPublic = await asViewer.query(api.groups.queries.expenseHistory, historyArgs);
      const historyInstrumented = await runInstrumentedQuery(
        asViewer,
        groupQueries.expenseHistory,
        historyArgs,
      );
      expect(historyInstrumented.result).toEqual(historyPublic);
      expect(historyPublic).toHaveLength(count);
      expect(historyPublic![count - 1]!.actorName).toBe('Former member');
      waveCounts.expenseHistory.push(historyInstrumented.stats.waves);
    }

    // All four queries must stay at a constant wave count across 5, 10, and 25 items.
    expect(waveCounts.list).toEqual([4, 4, 4]);
    expect(waveCounts.rosters).toEqual([6, 6, 6]);
    expect(waveCounts.personTimeline).toEqual([5, 5, 5]);
    expect(waveCounts.expenseHistory).toEqual([6, 6, 6]);
  });
});
