import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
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
