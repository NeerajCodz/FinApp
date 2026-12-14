import { afterAll, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import schema from '../../convex/schema';
import { groupBalances, ledgerBalances, loadGroupLedger } from '../../convex/groups/ledger';
import { addMembersToExpenses, deleteExpense, updateExpense } from '../../convex/groups/mutations';
import { create as createSettlement } from '../../convex/settlements/mutations';
import { sharedLedger } from '../../convex/ai/chatContext';

vi.stubEnv('AUTH_RESEND_KEY', 're_test_key');
vi.stubEnv('AUTH_EMAIL_FROM', 'Finapp <mail@example.com>');
afterAll(() => vi.unstubAllEnvs());

const modules = import.meta.glob('../../convex/**/*.ts');

type Person = 'owner' | 'admin' | 'member' | 'fourth';
const people: Record<Person, { subject: string; email: string; name: string }> = {
  owner: { subject: 'mat-owner', email: 'mat-owner@example.com', name: 'Owner' },
  admin: { subject: 'mat-admin', email: 'mat-admin@example.com', name: 'Admin' },
  member: { subject: 'mat-member', email: 'mat-member@example.com', name: 'Member' },
  fourth: { subject: 'mat-fourth', email: 'mat-fourth@example.com', name: 'Fourth' },
};

function equalSplit(total: bigint, users: Id<'users'>[]) {
  const base = total / BigInt(users.length);
  let remainder = total % BigInt(users.length);
  return [...users]
    .sort()
    .map((userId) => {
      const extra = remainder > 0n ? 1n : 0n;
      remainder -= extra;
      return { userId, amountMinor: base + extra, method: 'equal' as const };
    })
    .sort((left, right) => users.indexOf(left.userId) - users.indexOf(right.userId));
}

async function setupFourMemberGroup() {
  const t = convexTest(schema, modules);
  const ids = {} as Record<Person, Id<'users'>>;
  for (const [key, person] of Object.entries(people) as [Person, (typeof people)[Person]][]) {
    ids[key] = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: person.subject,
        email: person.email,
        name: person.name,
        username: `${key}_mat_user`,
      }),
    );
  }
  const as = (person: Person) => t.withIdentity(people[person]);
  const accounts = {} as Record<Person, Id<'accounts'>>;
  for (const person of Object.keys(people) as Person[]) {
    accounts[person] = await as(person).mutation(api.accounts.mutations.create, {
      name: `${person} bank`,
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
  }
  const groupId = await as('owner').mutation(api.groups.mutations.create, {
    name: 'Materialized Flat',
    currency: 'INR',
    memberUsernames: [],
  });
  await t.run(async (ctx) => {
    await ctx.db.insert('groupMembers', {
      groupId,
      userId: ids.admin,
      role: 'admin',
      joinedAt: Date.UTC(2026, 0, 1),
    });
    await ctx.db.insert('groupMembers', {
      groupId,
      userId: ids.member,
      role: 'member',
      joinedAt: Date.UTC(2026, 0, 1),
    });
    await ctx.db.insert('groupMembers', {
      groupId,
      userId: ids.fourth,
      role: 'member',
      joinedAt: Date.UTC(2026, 0, 1),
    });
  });
  return { t, ids, as, accounts, groupId };
}

function normalizeNonZero(map: Record<string, bigint>): Record<string, bigint> {
  return Object.fromEntries(Object.entries(map).filter(([, value]) => value !== 0n));
}

type DbMetrics = {
  queries: number;
  docReads: number;
  readsByTable: Map<string, number>;
  queriesByTable: Map<string, number>;
};

function createInstrumentedDb<Db extends object>(db: Db): { db: Db; metrics: DbMetrics } {
  const metrics: DbMetrics = {
    queries: 0,
    docReads: 0,
    readsByTable: new Map<string, number>(),
    queriesByTable: new Map<string, number>(),
  };
  const bumpRead = (table: string, count: number) => {
    metrics.docReads += count;
    metrics.readsByTable.set(table, (metrics.readsByTable.get(table) ?? 0) + count);
  };
  const bumpQuery = (table: string) => {
    metrics.queries += 1;
    metrics.queriesByTable.set(table, (metrics.queriesByTable.get(table) ?? 0) + 1);
  };

  const wrapQuery = (table: string, q: unknown): unknown =>
    new Proxy(q as object, {
      get(target, prop, receiver) {
        if (prop === Symbol.asyncIterator) {
          return () => {
            bumpQuery(table);
            const iter = (target as AsyncIterable<unknown>)[Symbol.asyncIterator]();
            return {
              async next() {
                const res = await iter.next();
                if (!res.done) bumpRead(table, 1);
                return res;
              },
              return: iter.return ? () => iter.return!() : undefined,
              throw: iter.throw ? (err: unknown) => iter.throw!(err) : undefined,
            };
          };
        }
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        if (prop === 'collect' || prop === 'take') {
          return async (...args: unknown[]) => {
            bumpQuery(table);
            const rows = (await value.apply(target, args)) as unknown[];
            bumpRead(table, rows.length);
            return rows;
          };
        }
        if (prop === 'paginate') {
          return async (...args: unknown[]) => {
            bumpQuery(table);
            const result = (await value.apply(target, args)) as { page: unknown[] };
            bumpRead(table, result.page.length);
            return result;
          };
        }
        if (prop === 'unique' || prop === 'first') {
          return async (...args: unknown[]) => {
            bumpQuery(table);
            const row = await value.apply(target, args);
            if (row !== null) bumpRead(table, 1);
            return row;
          };
        }
        return (...args: unknown[]) => wrapQuery(table, value.apply(target, args));
      },
    });

  const instrumentedDb = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === 'query') {
        return (table: string) =>
          wrapQuery(table, (target as { query: (t: string) => unknown }).query(table));
      }
      if (prop === 'get') {
        return async (id: unknown) => {
          const row = await (target as { get: (i: unknown) => Promise<unknown> }).get(id);
          if (row !== null) bumpRead('_get', 1);
          return row;
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  return { db: instrumentedDb, metrics };
}

type HandlerContainer<Args, Res> = {
  _handler: (ctx: unknown, args: Args) => Promise<Res>;
};

describe('materialized group balances', () => {
  it('maintains exact BalanceMap parity, deltas, settledImpact, and notifications across all six mutations', async () => {
    const { t, ids, as, accounts, groupId } = await setupFourMemberGroup();
    const allMembers = [ids.owner, ids.admin, ids.member, ids.fourth];

    const assertParity = async () => {
      await t.run(async (ctx) => {
        const materialized = await groupBalances(ctx, groupId, 'INR');
        const projected = ledgerBalances(await loadGroupLedger(ctx, groupId, 'INR'));
        expect(normalizeNonZero(materialized)).toEqual(normalizeNonZero(projected));
        for (const id of allMembers) {
          expect(materialized[id] ?? 0n).toBe(projected[id] ?? 0n);
        }
      });
    };

    // New group starts materialized with zero balances.
    const groupDoc = await t.run((ctx) => ctx.db.get(groupId));
    expect(groupDoc?.balancesStatus).toBe('ready');
    await assertParity();

    // 1. addExpense (multi-payer)
    const exp1 = await as('owner').mutation(api.groups.mutations.addExpense, {
      groupId,
      accountId: accounts.owner,
      title: 'Groceries',
      amountMinor: 4_000n,
      currency: 'INR',
      occurredAt: Date.UTC(2026, 5, 1),
      participants: equalSplit(4_000n, [ids.owner, ids.admin, ids.member]),
      payers: [
        { userId: ids.owner, amountMinor: 3_000n },
        { userId: ids.admin, amountMinor: 1_000n },
      ],
    });
    await assertParity();

    // 2. addMembersToExpenses (add fourth to exp1)
    const addedCount = await as('owner').mutation(api.groups.mutations.addMembersToExpenses, {
      groupId,
      expenseIds: [exp1],
      userIds: [ids.fourth],
    });
    expect(addedCount).toBe(1);
    await assertParity();

    // Now: owner paid 3000, share 1000 => +2000; admin paid 1000, share 1000 => 0;
    // member share 1000 => -1000; fourth share 1000 => -1000.
    const balancesAfterAdd = await as('owner').query(api.groups.queries.balances, { groupId });
    expect(balancesAfterAdd?.status).toBe('ready');
    expect(new Map(balancesAfterAdd?.members.map((m) => [m.userId, m.amountMinor]))).toEqual(
      new Map([
        [ids.owner, 2_000n],
        [ids.admin, 0n],
        [ids.member, -1_000n],
        [ids.fourth, -1_000n],
      ]),
    );

    // 3. settlements.create (member settles 1000 with owner) + SETTLEMENT_EXCEEDS_BALANCE check
    await expect(
      as('member').mutation(api.settlements.mutations.create, {
        groupId,
        fromUserId: ids.member,
        toUserId: ids.owner,
        accountId: accounts.member,
        amountMinor: 1_001n,
        currency: 'INR',
        occurredAt: Date.UTC(2026, 5, 2),
        clientMutationId: 'over-settle-1',
      }),
    ).rejects.toThrow('SETTLEMENT_EXCEEDS_BALANCE');

    const settlementId = await as('member').mutation(api.settlements.mutations.create, {
      groupId,
      fromUserId: ids.member,
      toUserId: ids.owner,
      accountId: accounts.member,
      amountMinor: 1_000n,
      currency: 'INR',
      occurredAt: Date.UTC(2026, 5, 2),
      clientMutationId: 'settle-1',
    });
    await assertParity();

    // Member is now at 0n with settlementCount 1 (row must be preserved for settledImpact!).
    const memberBalanceRow = await t.run((ctx) =>
      ctx.db
        .query('groupMemberBalances')
        .withIndex('by_group_user', (q) => q.eq('groupId', groupId).eq('userId', ids.member))
        .unique(),
    );
    expect(memberBalanceRow).toMatchObject({ balanceMinor: 0n, settlementCount: 1 });

    // 4. updateExpense after settlement: lower amount to 2000 so member becomes owed 500n (credit = true).
    await as('owner').mutation(api.groups.mutations.updateExpense, {
      transactionId: exp1,
      accountId: accounts.owner,
      title: 'Groceries',
      amountMinor: 2_000n,
      currency: 'INR',
      occurredAt: Date.UTC(2026, 5, 1),
      participants: equalSplit(2_000n, allMembers),
      payers: [{ userId: ids.owner, amountMinor: 2_000n }],
      expectedVersion: 2,
    });
    await assertParity();

    const memberNotifications = await t.run((ctx) =>
      ctx.db
        .query('notifications')
        .withIndex('by_recipient_createdAt', (q) => q.eq('recipientId', ids.member))
        .collect(),
    );
    expect(
      memberNotifications.some((n) =>
        n.body.includes('changed after you settled up. You are now owed'),
      ),
    ).toBe(true);

    // Metadata-only update produces no deltas and no extra notifications.
    await as('owner').mutation(api.groups.mutations.updateExpense, {
      transactionId: exp1,
      accountId: accounts.owner,
      title: 'Groceries Renamed',
      amountMinor: 2_000n,
      currency: 'INR',
      occurredAt: Date.UTC(2026, 5, 1),
      participants: equalSplit(2_000n, allMembers),
      payers: [{ userId: ids.owner, amountMinor: 2_000n }],
      expectedVersion: 3,
    });
    await assertParity();

    // 5. settlements.remove (undo settlement -> member settlementCount returns to 0)
    await as('member').mutation(api.settlements.mutations.remove, {
      settlementId,
      clientMutationId: 'undo-settle-1',
    });
    await assertParity();

    const memberRowAfterUndo = await t.run((ctx) =>
      ctx.db
        .query('groupMemberBalances')
        .withIndex('by_group_user', (q) => q.eq('groupId', groupId).eq('userId', ids.member))
        .unique(),
    );
    expect(memberRowAfterUndo).toMatchObject({ balanceMinor: -500n, settlementCount: 0 });

    // 6. deleteExpense
    await as('owner').mutation(api.groups.mutations.deleteExpense, {
      transactionId: exp1,
      expectedVersion: 4,
    });
    await assertParity();

    const remainingRows = await t.run((ctx) =>
      ctx.db
        .query('groupMemberBalances')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .collect(),
    );
    expect(remainingRows).toHaveLength(0);
  });

  it('backfills legacy groups idempotently without touching updatedAt or syncChanges and flags incomplete groups', async () => {
    const t = convexTest(schema, modules);
    const { ownerId, memberId, accountId, cleanGroupIds, corruptGroupId, alreadyReadyGroupId } =
      await t.run(async (ctx) => {
        const owner = await ctx.db.insert('users', {
          emailVerificationTime: 1,
          identityId: 'bf-owner',
          email: 'bf-owner@example.com',
          name: 'BF Owner',
          username: 'bf_owner',
        });
        const member = await ctx.db.insert('users', {
          emailVerificationTime: 1,
          identityId: 'bf-member',
          email: 'bf-member@example.com',
          name: 'BF Member',
          username: 'bf_member',
        });
        const acc = await ctx.db.insert('accounts', {
          ownerId: owner,
          name: 'Bank',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 0n,
          balanceMinor: 0n,
          isIncludedInTotal: true,
          createdAt: 100,
          updatedAt: 100,
        });

        // Create 12 legacy groups (spans multiple pages since page size is 10).
        const cleanIds: Id<'groups'>[] = [];
        for (let i = 0; i < 12; i += 1) {
          const gid = await ctx.db.insert('groups', {
            ownerId: owner,
            name: `Legacy ${i}`,
            currency: 'INR',
            createdAt: 100,
            updatedAt: 200 + i,
          });
          await ctx.db.insert('groupMembers', {
            groupId: gid,
            userId: owner,
            role: 'owner',
            joinedAt: 100,
          });
          await ctx.db.insert('groupMembers', {
            groupId: gid,
            userId: member,
            role: 'member',
            joinedAt: 100,
          });
          const txId = await ctx.db.insert('transactions', {
            ownerId: owner,
            accountId: acc,
            type: 'expense',
            amountMinor: 1_000n,
            currency: 'INR',
            groupId: gid,
            title: `Expense ${i}`,
            occurredAt: 300,
            status: 'posted',
            createdAt: 300,
            updatedAt: 300,
          });
          await ctx.db.insert('expensePayers', {
            transactionId: txId,
            userId: owner,
            amountMinor: 1_000n,
          });
          await ctx.db.insert('expenseParticipants', {
            transactionId: txId,
            userId: owner,
            amountMinor: 500n,
            method: 'equal',
          });
          await ctx.db.insert('expenseParticipants', {
            transactionId: txId,
            userId: member,
            amountMinor: 500n,
            method: 'equal',
          });
          if (i === 0) {
            // Settle up group 0 completely to test 0n balance with settlementCount = 1.
            await ctx.db.insert('settlements', {
              groupId: gid,
              fromUserId: member,
              toUserId: owner,
              amountMinor: 500n,
              currency: 'INR',
              accountId: acc,
              occurredAt: 400,
              createdBy: member,
              createdAt: 400,
            });
          }
          cleanIds.push(gid);
        }

        // Corrupt legacy group (missing participant rows).
        const corruptId = await ctx.db.insert('groups', {
          ownerId: owner,
          name: 'Corrupt Legacy',
          currency: 'INR',
          createdAt: 100,
          updatedAt: 999,
        });
        await ctx.db.insert('groupMembers', {
          groupId: corruptId,
          userId: owner,
          role: 'owner',
          joinedAt: 100,
        });
        await ctx.db.insert('transactions', {
          ownerId: owner,
          accountId: acc,
          type: 'expense',
          amountMinor: 500n,
          currency: 'INR',
          groupId: corruptId,
          title: 'Broken split',
          occurredAt: 300,
          status: 'posted',
          createdAt: 300,
          updatedAt: 300,
        });

        // Already-materialized group.
        const readyId = await ctx.db.insert('groups', {
          ownerId: owner,
          name: 'Already Ready',
          currency: 'INR',
          balancesStatus: 'ready',
          createdAt: 100,
          updatedAt: 777,
        });

        return {
          ownerId: owner,
          memberId: member,
          accountId: acc,
          cleanGroupIds: cleanIds,
          corruptGroupId: corruptId,
          alreadyReadyGroupId: readyId,
        };
      });

    void accountId;
    const asOwner = t.withIdentity({
      subject: 'bf-owner',
      email: 'bf-owner@example.com',
      name: 'BF Owner',
    });

    // Before backfill: unbackfilled groups fall back safely, and corrupt group returns incomplete.
    const preCorruptView = await asOwner.query(api.groups.queries.balances, {
      groupId: corruptGroupId,
    });
    expect(preCorruptView).toMatchObject({ status: 'incomplete', members: [], transfers: [] });
    const preCorruptAi = await t.query(internal.ai.chatContext.sharedLedger, {
      groupId: corruptGroupId,
      viewerIds: [ownerId],
    });
    expect(preCorruptAi).toMatchObject({ status: 'incomplete', members: [], transfers: [] });

    // Run paginated backfill until done.
    let cursor: string | null = null;
    let totalMaterialized = 0;
    let totalIncomplete = 0;
    let totalSkipped = 0;
    let pages = 0;
    do {
      const step: {
        cursor: string | null;
        done: boolean;
        materialized: number;
        incomplete: number;
        skipped: number;
      } = await t.mutation(internal.migrations.backfillGroupBalances, { cursor });
      totalMaterialized += step.materialized;
      totalIncomplete += step.incomplete;
      totalSkipped += step.skipped;
      cursor = step.done ? null : step.cursor;
      pages += 1;
    } while (cursor !== null);

    expect(pages).toBeGreaterThanOrEqual(2);
    expect(totalMaterialized).toBe(12);
    expect(totalIncomplete).toBe(1);
    expect(totalSkipped).toBe(1);

    // Verify updatedAt untouched and zero syncChanges emitted.
    const [group0, corruptDoc, readyDoc, syncChanges] = await t.run((ctx) =>
      Promise.all([
        ctx.db.get(cleanGroupIds[0]!),
        ctx.db.get(corruptGroupId),
        ctx.db.get(alreadyReadyGroupId),
        ctx.db.query('syncChanges').collect(),
      ]),
    );
    expect(group0?.balancesStatus).toBe('ready');
    expect(group0?.updatedAt).toBe(200);
    expect(corruptDoc?.balancesStatus).toBe('incomplete');
    expect(corruptDoc?.updatedAt).toBe(999);
    expect(readyDoc?.updatedAt).toBe(777);
    expect(syncChanges).toHaveLength(0);

    // Settled group 0 keeps 0n balance rows with settlementCount: 1.
    const group0Rows = await t.run((ctx) =>
      ctx.db
        .query('groupMemberBalances')
        .withIndex('by_group', (q) => q.eq('groupId', cleanGroupIds[0]!))
        .collect(),
    );
    expect(new Map(group0Rows.map((r) => [r.userId, [r.balanceMinor, r.settlementCount]]))).toEqual(
      new Map([
        [ownerId, [0n, 1]],
        [memberId, [0n, 1]],
      ]),
    );

    // After backfill: corrupt group still surfaces INCOMPLETE_GROUP_SPLITS in both queries.
    const postCorruptView = await asOwner.query(api.groups.queries.balances, {
      groupId: corruptGroupId,
    });
    expect(postCorruptView).toMatchObject({ status: 'incomplete', members: [], transfers: [] });
    const postCorruptAi = await t.query(internal.ai.chatContext.sharedLedger, {
      groupId: corruptGroupId,
      viewerIds: [ownerId],
    });
    expect(postCorruptAi).toMatchObject({ status: 'incomplete', members: [], transfers: [] });

    // Re-running backfill is completely idempotent (0 materialized, 0 incomplete, all 14 skipped).
    let rerunCursor: string | null = null;
    let rerunMaterialized = 0;
    let rerunIncomplete = 0;
    let rerunSkipped = 0;
    do {
      const step: {
        cursor: string | null;
        done: boolean;
        materialized: number;
        incomplete: number;
        skipped: number;
      } = await t.mutation(internal.migrations.backfillGroupBalances, { cursor: rerunCursor });
      rerunMaterialized += step.materialized;
      rerunIncomplete += step.incomplete;
      rerunSkipped += step.skipped;
      rerunCursor = step.done ? null : step.cursor;
    } while (rerunCursor !== null);

    expect(rerunMaterialized).toBe(0);
    expect(rerunIncomplete).toBe(0);
    expect(rerunSkipped).toBe(14);
  });

  it('executes constant queries and document reads at 50, 200, and 500 expenses on a 4-member group', async () => {
    type BenchRow = {
      expenseCount: number;
      baselineLoadLedger: { queries: number; docReads: number };
      groupBalances: { queries: number; docReads: number };
      updateExpense: { queries: number; docReads: number; splitReads: number };
      deleteExpense: { queries: number; docReads: number; splitReads: number };
      addMembersToExpenses: { queries: number; docReads: number; splitReads: number };
      settlementCreate: { queries: number; docReads: number; splitReads: number };
      sharedLedger: {
        queries: number;
        docReads: number;
        expenseCount: number;
        settlementCount: number;
      };
    };

    const results: BenchRow[] = [];

    for (const expenseCount of [50, 200, 500]) {
      const { t, ids, accounts, groupId } = await setupFourMemberGroup();
      const allMembers = [ids.owner, ids.admin, ids.member, ids.fourth];

      // Seed `expenseCount` expenses + 12 settlements directly, then backfill to materialize.
      const { targetUpdateTxId, targetDeleteTxId, targetAddMemberTxId } = await t.run(
        async (ctx) => {
          // Temporarily clear balancesStatus to simulate seeding historical expenses before backfill.
          await ctx.db.patch(groupId, { balancesStatus: undefined });
          let updateId: Id<'transactions'> | null = null;
          let deleteId: Id<'transactions'> | null = null;
          let addMemberId: Id<'transactions'> | null = null;
          const baseTime = Date.UTC(2026, 0, 1);
          for (let i = 0; i < expenseCount; i += 1) {
            const txId = await ctx.db.insert('transactions', {
              ownerId: ids.owner,
              accountId: accounts.owner,
              type: 'expense',
              amountMinor: 1_200n,
              currency: 'INR',
              groupId,
              title: `Expense ${i}`,
              occurredAt: baseTime + i * 1_000,
              status: 'posted',
              createdAt: baseTime + i * 1_000,
              updatedAt: baseTime + i * 1_000,
            });
            await ctx.db.insert('expensePayers', {
              transactionId: txId,
              userId: ids.owner,
              amountMinor: 1_200n,
            });
            if (i === expenseCount - 3) {
              // 3-member expense so addMembersToExpenses can add `fourth`.
              addMemberId = txId;
              for (const uid of [ids.owner, ids.admin, ids.member]) {
                await ctx.db.insert('expenseParticipants', {
                  transactionId: txId,
                  userId: uid,
                  amountMinor: 400n,
                  method: 'equal',
                });
              }
            } else {
              if (i === expenseCount - 2) updateId = txId;
              if (i === expenseCount - 1) deleteId = txId;
              for (const uid of allMembers) {
                await ctx.db.insert('expenseParticipants', {
                  transactionId: txId,
                  userId: uid,
                  amountMinor: 300n,
                  method: 'equal',
                });
              }
            }
          }
          for (let s = 0; s < 12; s += 1) {
            await ctx.db.insert('settlements', {
              groupId,
              fromUserId: ids.member,
              toUserId: ids.owner,
              amountMinor: 100n,
              currency: 'INR',
              accountId: accounts.member,
              occurredAt: baseTime + (expenseCount + s) * 1_000,
              createdBy: ids.member,
              createdAt: baseTime + (expenseCount + s) * 1_000,
            });
          }
          return {
            targetUpdateTxId: updateId!,
            targetDeleteTxId: deleteId!,
            targetAddMemberTxId: addMemberId!,
          };
        },
      );

      // Measure baseline full-history loadGroupLedger (before materialization).
      const baselineLoadLedger = await t.run(async (ctx) => {
        const { db, metrics } = createInstrumentedDb(ctx.db);
        await loadGroupLedger({ ...ctx, db }, groupId, 'INR');
        return { queries: metrics.queries, docReads: metrics.docReads };
      });

      // Materialize via backfillGroupBalances.
      await t.mutation(internal.migrations.backfillGroupBalances, { cursor: null });

      const ownerAuth = {
        getUserIdentity: async () => people.owner,
      };
      const memberAuth = {
        getUserIdentity: async () => people.member,
      };

      // 1. groupBalances (materialized)
      const matBalancesMetrics = await t.run(async (ctx) => {
        const { db, metrics } = createInstrumentedDb(ctx.db);
        await groupBalances({ ...ctx, db }, groupId, 'INR');
        return { queries: metrics.queries, docReads: metrics.docReads };
      });

      // 2. updateExpense (materialized)
      const updateMetrics = await t.run(async (ctx) => {
        const { db, metrics } = createInstrumentedDb(ctx.db);
        const handler = (
          updateExpense as unknown as HandlerContainer<
            {
              transactionId: Id<'transactions'>;
              accountId: Id<'accounts'>;
              title: string;
              amountMinor: bigint;
              currency: string;
              occurredAt: number;
              participants: { userId: Id<'users'>; amountMinor: bigint; method: 'equal' }[];
              expectedVersion: number;
            },
            Id<'transactions'>
          >
        )._handler;
        await handler(
          { ...ctx, db, auth: ownerAuth },
          {
            transactionId: targetUpdateTxId,
            accountId: accounts.owner,
            title: 'Updated Expense',
            amountMinor: 1_600n,
            currency: 'INR',
            occurredAt: Date.UTC(2026, 5, 1),
            participants: equalSplit(1_600n, allMembers),
            expectedVersion: 1,
          },
        );
        return {
          queries: metrics.queries,
          docReads: metrics.docReads,
          splitReads:
            (metrics.readsByTable.get('expensePayers') ?? 0) +
            (metrics.readsByTable.get('expenseParticipants') ?? 0),
        };
      });

      // 3. deleteExpense (materialized)
      const deleteMetrics = await t.run(async (ctx) => {
        const { db, metrics } = createInstrumentedDb(ctx.db);
        const handler = (
          deleteExpense as unknown as HandlerContainer<
            { transactionId: Id<'transactions'>; expectedVersion: number },
            Id<'transactions'>
          >
        )._handler;
        await handler(
          { ...ctx, db, auth: ownerAuth },
          { transactionId: targetDeleteTxId, expectedVersion: 1 },
        );
        return {
          queries: metrics.queries,
          docReads: metrics.docReads,
          splitReads:
            (metrics.readsByTable.get('expensePayers') ?? 0) +
            (metrics.readsByTable.get('expenseParticipants') ?? 0),
        };
      });

      // 4. addMembersToExpenses (materialized)
      const addMembersMetrics = await t.run(async (ctx) => {
        const { db, metrics } = createInstrumentedDb(ctx.db);
        const handler = (
          addMembersToExpenses as unknown as HandlerContainer<
            { groupId: Id<'groups'>; expenseIds: Id<'transactions'>[]; userIds: Id<'users'>[] },
            number
          >
        )._handler;
        await handler(
          { ...ctx, db, auth: ownerAuth },
          { groupId, expenseIds: [targetAddMemberTxId], userIds: [ids.fourth] },
        );
        return {
          queries: metrics.queries,
          docReads: metrics.docReads,
          splitReads:
            (metrics.readsByTable.get('expensePayers') ?? 0) +
            (metrics.readsByTable.get('expenseParticipants') ?? 0),
        };
      });

      // 5. settlements.create (materialized)
      const settlementMetrics = await t.run(async (ctx) => {
        const { db, metrics } = createInstrumentedDb(ctx.db);
        const handler = (
          createSettlement as unknown as HandlerContainer<
            {
              groupId: Id<'groups'>;
              fromUserId: Id<'users'>;
              toUserId: Id<'users'>;
              accountId: Id<'accounts'>;
              amountMinor: bigint;
              currency: string;
              occurredAt: number;
              clientMutationId: string;
            },
            Id<'settlements'>
          >
        )._handler;
        await handler(
          { ...ctx, db, auth: memberAuth },
          {
            groupId,
            fromUserId: ids.member,
            toUserId: ids.owner,
            accountId: accounts.member,
            amountMinor: 100n,
            currency: 'INR',
            occurredAt: Date.UTC(2026, 6, 1),
            clientMutationId: `bench-settle-${expenseCount}`,
          },
        );
        return {
          queries: metrics.queries,
          docReads: metrics.docReads,
          splitReads:
            (metrics.readsByTable.get('expensePayers') ?? 0) +
            (metrics.readsByTable.get('expenseParticipants') ?? 0),
        };
      });

      // 6. ai.chatContext.sharedLedger (materialized)
      const sharedLedgerMetrics = await t.run(async (ctx) => {
        const { db, metrics } = createInstrumentedDb(ctx.db);
        const handler = (
          sharedLedger as unknown as HandlerContainer<
            { groupId: string; viewerIds: Id<'users'>[] },
            { expenses: unknown[]; settlements: unknown[]; status: string } | null
          >
        )._handler;
        const res = await handler(
          { ...ctx, db },
          { groupId: String(groupId), viewerIds: [ids.owner, ids.member] },
        );
        expect(res?.status).toBe('ready');
        return {
          queries: metrics.queries,
          docReads: metrics.docReads,
          expenseCount: res?.expenses.length ?? 0,
          settlementCount: res?.settlements.length ?? 0,
        };
      });

      results.push({
        expenseCount,
        baselineLoadLedger,
        groupBalances: matBalancesMetrics,
        updateExpense: updateMetrics,
        deleteExpense: deleteMetrics,
        addMembersToExpenses: addMembersMetrics,
        settlementCreate: settlementMetrics,
        sharedLedger: sharedLedgerMetrics,
      });
    }

    const [at50, at200, at500] = results as [BenchRow, BenchRow, BenchRow];

    // Confirm baseline scales linearly (2E + 2 queries) while materialized stays strictly constant.
    expect(at500.baselineLoadLedger.queries).toBe(1_002);
    expect(at50.groupBalances).toEqual({ queries: 1, docReads: 5 });
    expect(at200.groupBalances).toEqual(at50.groupBalances);
    expect(at500.groupBalances).toEqual(at50.groupBalances);

    // updateExpense: constant queries & doc reads, never scans lifetime splits.
    expect(at200.updateExpense).toEqual(at50.updateExpense);
    expect(at500.updateExpense).toEqual(at50.updateExpense);
    expect(at500.updateExpense.splitReads).toBeLessThanOrEqual(15);

    // deleteExpense: constant queries & doc reads, never scans lifetime splits.
    expect(at200.deleteExpense).toEqual(at50.deleteExpense);
    expect(at500.deleteExpense).toEqual(at50.deleteExpense);
    expect(at500.deleteExpense.splitReads).toBeLessThanOrEqual(10);

    // addMembersToExpenses: constant queries & doc reads, never scans lifetime splits.
    expect(at200.addMembersToExpenses).toEqual(at50.addMembersToExpenses);
    expect(at500.addMembersToExpenses).toEqual(at50.addMembersToExpenses);
    expect(at500.addMembersToExpenses.splitReads).toBeLessThanOrEqual(10);

    // settlements.create: constant queries & doc reads, zero split reads.
    expect(at200.settlementCreate).toEqual(at50.settlementCreate);
    expect(at500.settlementCreate).toEqual(at50.settlementCreate);
    expect(at500.settlementCreate.splitReads).toBe(0);

    // ai.chatContext.sharedLedger: bounded to 15 expenses and 10 settlements, constant across 50/200/500.
    expect(at500.sharedLedger.expenseCount).toBe(15);
    expect(at500.sharedLedger.settlementCount).toBe(10);
    expect(at200.sharedLedger).toEqual(at50.sharedLedger);
    expect(at500.sharedLedger).toEqual(at50.sharedLedger);
  }, 30_000);
});
