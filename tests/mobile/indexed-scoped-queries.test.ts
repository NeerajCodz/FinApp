import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const sqliteHarness = vi.hoisted(() => ({
  executedQueries: [] as { sql: string; params: unknown[] }[],
  nativeDb: null as import('node:sqlite').DatabaseSync | null,
}));

vi.mock('expo-crypto', () => {
  let sequence = 0;
  return {
    randomUUID: vi.fn(() => {
      sequence += 1;
      return `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
    }),
    getRandomBytesAsync: async (byteCount: number) => new Uint8Array(byteCount).fill(1),
  };
});

vi.mock('expo-file-system', () => ({
  File: class {
    constructor(_uri: string) {}
    get exists() {
      return false;
    }
    delete() {}
    async move(_destination: unknown) {}
  },
}));

vi.mock('expo-constants', () => ({
  default: {
    appOwnership: null,
    executionEnvironment: 'standalone',
    expoConfig: {
      owner: 'neerajcodz',
      slug: 'finapp',
      extra: { eas: { projectId: 'project-test' } },
    },
  },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: async () => 'test-key',
  setItemAsync: async () => undefined,
}));

vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const nativeDb = new DatabaseSync(':memory:');
  sqliteHarness.nativeDb = nativeDb;
  let keyApplied = false;
  const db = {
    databasePath: 'memory://finapp-indexed-queries.db',
    execSync(source: string) {
      if (/^\s*PRAGMA\s+key\b/i.test(source)) {
        keyApplied = true;
        return;
      }
      if (/^\s*PRAGMA\s+rekey\b/i.test(source)) return;
      nativeDb.exec(source);
    },
    runSync(source: string, ...params: unknown[]) {
      return nativeDb.prepare(source).run(...(params as never[]));
    },
    getFirstSync<T>(source: string, ...params: unknown[]): T | null {
      if (/^\s*SELECT\s+name\s+FROM\s+sqlite_master/i.test(source) && !keyApplied) {
        throw new Error('SQLITE_NOTADB');
      }
      if (/^\s*PRAGMA\s+cipher_version/i.test(source)) return { cipher_version: 'mock' } as T;
      if (/^\s*PRAGMA\s+user_version/i.test(source) && !keyApplied) {
        throw new Error('SQLITE_NOTADB');
      }
      sqliteHarness.executedQueries.push({ sql: source, params });
      return (nativeDb.prepare(source).get(...(params as never[])) as T | undefined) ?? null;
    },
    getAllSync<T>(source: string, ...params: unknown[]): T[] {
      sqliteHarness.executedQueries.push({ sql: source, params });
      return nativeDb.prepare(source).all(...(params as never[])) as T[];
    },
    withTransactionSync(task: () => void) {
      nativeDb.exec('BEGIN');
      try {
        task();
        nativeDb.exec('COMMIT');
      } catch (error) {
        nativeDb.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { defaultDatabaseDirectory: 'memory://', openDatabaseAsync: async () => db };
});

import * as repo from '../../apps/mobile/local/repository';
import { projectGroupBalances } from '../../apps/mobile/lib/groupBalances';

function explainCapturedQueries(queries: readonly { sql: string; params: unknown[] }[]): string[] {
  const nativeDb = sqliteHarness.nativeDb;
  if (!nativeDb) throw new Error('SQLITE_HARNESS_NOT_INITIALIZED');
  const plans: string[] = [];
  for (const { sql, params } of queries) {
    if (!/^\s*SELECT\b/i.test(sql)) continue;
    const rows = nativeDb.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(params as never[])) as {
      detail: string;
    }[];
    for (const row of rows) plans.push(row.detail);
  }
  return plans;
}

async function capturePlans(run: () => Promise<unknown>): Promise<string[]> {
  sqliteHarness.executedQueries.length = 0;
  await run();
  return explainCapturedQueries([...sqliteHarness.executedQueries]);
}

describe('indexed scoped SQLite queries', () => {
  it('resolves local and cloud ID aliases identically across point and scoped helpers', async () => {
    const userId = 'user-alias-parity';
    await repo.upsertCloudPages(userId, [
      {
        entityType: 'category',
        records: [
          {
            clientId: 'cat-local-food',
            _id: 'cat-cloud-food',
            ownerId: userId,
            name: 'Food',
          },
          {
            clientId: 'cat-local-travel',
            _id: 'cat-cloud-travel',
            ownerId: userId,
            name: 'Travel',
          },
        ],
      },
      {
        entityType: 'group',
        records: [
          {
            clientId: 'grp-local-1',
            _id: 'grp-cloud-1',
            ownerId: userId,
            name: 'Goa Trip',
            currency: 'INR',
          },
          {
            clientId: 'grp-local-2',
            _id: 'grp-cloud-2',
            ownerId: userId,
            name: 'Office Lunch',
            currency: 'INR',
          },
        ],
      },
      {
        entityType: 'groupMember',
        records: [
          {
            groupId: 'grp-local-1',
            memberId: userId,
            userId,
            displayName: 'Alice',
          },
          {
            groupId: 'grp-cloud-1',
            memberId: 'user-bob',
            userId: 'user-bob',
            displayName: 'Bob',
          },
          {
            groupId: 'grp-local-2',
            memberId: 'user-charlie',
            userId: 'user-charlie',
            displayName: 'Charlie',
          },
        ],
      },
      {
        entityType: 'transaction',
        records: [
          {
            clientId: 'tx-local-1',
            _id: 'tx-cloud-1',
            ownerId: userId,
            accountId: 'acc-1',
            categoryId: 'cat-local-food',
            occurredAt: 1_000,
            amountMinor: 500n,
            currency: 'INR',
            type: 'expense',
            status: 'posted',
            title: 'Lunch',
          },
          {
            clientId: 'tx-local-2',
            _id: 'tx-cloud-2',
            ownerId: userId,
            accountId: 'acc-1',
            categoryId: 'cat-cloud-food',
            occurredAt: 2_000,
            amountMinor: 900n,
            currency: 'INR',
            type: 'expense',
            status: 'posted',
            title: 'Dinner',
          },
          {
            clientId: 'tx-local-group-1',
            _id: 'tx-cloud-group-1',
            ownerId: userId,
            accountId: 'acc-1',
            categoryId: 'cat-local-travel',
            groupId: 'grp-local-1',
            occurredAt: 3_000,
            amountMinor: 2_000n,
            currency: 'INR',
            type: 'expense',
            status: 'posted',
            title: 'Hotel',
          },
          {
            clientId: 'tx-local-group-2',
            _id: 'tx-cloud-group-2',
            ownerId: userId,
            accountId: 'acc-1',
            groupId: 'grp-local-2',
            occurredAt: 4_000,
            amountMinor: 1_500n,
            currency: 'INR',
            type: 'expense',
            status: 'posted',
            title: 'Pizza',
          },
        ],
      },
      {
        entityType: 'transactionTag',
        records: [
          { transactionId: 'tx-local-1', tag: 'lunch' },
          { transactionId: 'tx-cloud-1', tag: 'work' },
          { transactionId: 'tx-local-2', tag: 'dinner' },
        ],
      },
      {
        entityType: 'expensePayer',
        records: [
          { transactionId: 'tx-local-group-1', memberId: userId, userId, amountMinor: 2_000n },
          {
            transactionId: 'tx-local-group-2',
            memberId: 'user-charlie',
            userId: 'user-charlie',
            amountMinor: 1_500n,
          },
        ],
      },
      {
        entityType: 'expenseParticipant',
        records: [
          { transactionId: 'tx-local-group-1', memberId: userId, userId, amountMinor: 1_000n },
          {
            transactionId: 'tx-cloud-group-1',
            memberId: 'user-bob',
            userId: 'user-bob',
            amountMinor: 1_000n,
          },
          {
            transactionId: 'tx-local-group-2',
            memberId: 'user-charlie',
            userId: 'user-charlie',
            amountMinor: 1_500n,
          },
        ],
      },
      {
        entityType: 'settlement',
        records: [
          {
            clientId: 'settle-local-1',
            _id: 'settle-cloud-1',
            groupId: 'grp-local-1',
            fromUserId: 'user-bob',
            toUserId: userId,
            amountMinor: 400n,
            currency: 'INR',
            occurredAt: 3_500,
          },
          {
            clientId: 'settle-local-2',
            _id: 'settle-cloud-2',
            groupId: 'grp-local-2',
            fromUserId: userId,
            toUserId: 'user-charlie',
            amountMinor: 300n,
            currency: 'INR',
            occurredAt: 4_500,
          },
        ],
      },
    ]);

    // Single-record lookup parity (local ID vs cloud ID)
    const txByLocal = await repo.getLocalRecord(userId, 'transaction', 'tx-local-1');
    const txByCloud = await repo.getLocalRecord(userId, 'transaction', 'tx-cloud-1');
    expect(txByLocal).toEqual(txByCloud);
    expect(txByLocal?.title).toBe('Lunch');

    const groupByLocal = await repo.getLocalRecord(userId, 'group', 'grp-local-1');
    const groupByCloud = await repo.getLocalRecord(userId, 'group', 'grp-cloud-1');
    expect(groupByLocal).toEqual(groupByCloud);

    // Transaction tags parity
    const tagsByLocal = await repo.readTransactionTags(userId, 'tx-local-1');
    const tagsByCloud = await repo.readTransactionTags(userId, 'tx-cloud-1');
    expect(tagsByLocal.map((item) => item.tag).sort()).toEqual(['lunch', 'work']);
    expect(tagsByCloud).toEqual(tagsByLocal);

    // Category transactions parity & DESC ordering
    const catByLocal = await repo.readCategoryTransactions(userId, 'cat-local-food');
    const catByCloud = await repo.readCategoryTransactions(userId, 'cat-cloud-food');
    expect(catByLocal.map((item) => item.id)).toEqual(['tx-local-2', 'tx-local-1']);
    expect(catByCloud).toEqual(catByLocal);
    const catLimited = await repo.readCategoryTransactions(userId, 'cat-local-food', { limit: 1 });
    expect(catLimited.map((item) => item.id)).toEqual(['tx-local-2']);

    // Group members parity
    const membersByLocal = await repo.readGroupMembers(userId, 'grp-local-1');
    const membersByCloud = await repo.readGroupMembers(userId, 'grp-cloud-1');
    expect(membersByLocal.map((item) => item.userId).sort()).toEqual([userId, 'user-bob']);
    expect(membersByCloud).toEqual(membersByLocal);

    // Group payers, participants, settlements parity
    const payersByLocal = await repo.readGroupExpensePayers(userId, 'grp-local-1');
    const payersByCloud = await repo.readGroupExpensePayers(userId, 'grp-cloud-1');
    expect(payersByLocal).toHaveLength(1);
    expect(payersByCloud).toEqual(payersByLocal);

    const participantsByLocal = await repo.readGroupExpenseParticipants(userId, 'grp-local-1');
    const participantsByCloud = await repo.readGroupExpenseParticipants(userId, 'grp-cloud-1');
    expect(participantsByLocal).toHaveLength(2);
    expect(participantsByCloud).toEqual(participantsByLocal);

    const settlementsByLocal = await repo.readGroupSettlements(userId, 'grp-local-1');
    const settlementsByCloud = await repo.readGroupSettlements(userId, 'grp-cloud-1');
    expect(settlementsByLocal.map((item) => item.id)).toEqual(['settle-local-1']);
    expect(settlementsByCloud).toEqual(settlementsByLocal);

    // Balance equivalence vs full-table readLocal
    const [allMembers, allTransactions, allPayers, allParticipants, allSettlements] =
      await Promise.all([
        repo.readLocal(userId, 'groupMember'),
        repo.readLocal(userId, 'transaction'),
        repo.readLocal(userId, 'expensePayer'),
        repo.readLocal(userId, 'expenseParticipant'),
        repo.readLocal(userId, 'settlement'),
      ]);
    const scopedTransactions = await repo.readGroupTransactions(userId, 'grp-local-1');
    const fullProjection = projectGroupBalances(
      groupByLocal!,
      allMembers,
      allTransactions,
      allPayers,
      allParticipants,
      allSettlements,
    );
    const scopedProjection = projectGroupBalances(
      groupByLocal!,
      membersByLocal,
      scopedTransactions,
      payersByLocal,
      participantsByLocal,
      settlementsByLocal,
    );
    expect(scopedProjection).toEqual(fullProjection);
    expect(scopedProjection.balances).toEqual({
      [userId]: 600n,
      'user-bob': -600n,
    });
  });

  it('filters soft-deleted and non-posted rows when reading recent group transactions', async () => {
    const userId = 'user-recent-group-filter';
    await repo.upsertCloudPage(userId, 'group', [
      { _id: 'grp-recent', ownerId: userId, name: 'Recent', currency: 'INR' },
    ]);
    const records: repo.LocalRecord[] = [];
    for (let index = 1; index <= 25; index += 1) {
      records.push({
        _id: `tx-posted-${index}`,
        ownerId: userId,
        accountId: 'acc-1',
        groupId: 'grp-recent',
        occurredAt: index * 1000,
        amountMinor: BigInt(index * 100),
        currency: 'INR',
        type: 'expense',
        status: 'posted',
        title: `Posted ${index}`,
      });
    }
    records.push(
      {
        _id: 'tx-deleted-newest',
        ownerId: userId,
        accountId: 'acc-1',
        groupId: 'grp-recent',
        occurredAt: 99_000,
        amountMinor: 500n,
        currency: 'INR',
        type: 'expense',
        status: 'posted',
        deletedAt: 99_500,
        title: 'Deleted',
      },
      {
        _id: 'tx-pending-newest',
        ownerId: userId,
        accountId: 'acc-1',
        groupId: 'grp-recent',
        occurredAt: 98_000,
        amountMinor: 500n,
        currency: 'INR',
        type: 'expense',
        status: 'pending',
        title: 'Pending',
      },
    );
    await repo.upsertCloudPage(userId, 'transaction', records);

    const recent = await repo.readRecentGroupTransactions(userId, 'grp-recent', 20, {
      status: 'posted',
      excludeDeleted: true,
    });
    expect(recent).toHaveLength(20);
    expect(recent[0]?.id).toBe('tx-posted-25');
    expect(recent[19]?.id).toBe('tx-posted-6');
    expect(recent.some((item) => item.deletedAt !== undefined)).toBe(false);
    expect(recent.every((item) => item.status === 'posted')).toBe(true);
  });

  it('uses SQLite indexes (SEARCH, zero SCAN) in EXPLAIN QUERY PLAN for every scoped helper', async () => {
    const userId = 'user-explain-plan';
    await repo.upsertCloudPages(userId, [
      {
        entityType: 'category',
        records: [
          { clientId: 'cat-plan-local', _id: 'cat-plan-cloud', ownerId: userId, name: 'Dining' },
        ],
      },
      {
        entityType: 'group',
        records: [
          {
            clientId: 'grp-plan-local',
            _id: 'grp-plan-cloud',
            ownerId: userId,
            name: 'Plan Group',
            currency: 'INR',
          },
        ],
      },
      {
        entityType: 'groupMember',
        records: [{ groupId: 'grp-plan-local', memberId: userId, userId, displayName: 'Tester' }],
      },
      {
        entityType: 'transaction',
        records: [
          {
            clientId: 'tx-plan-local',
            _id: 'tx-plan-cloud',
            ownerId: userId,
            accountId: 'acc-1',
            categoryId: 'cat-plan-local',
            groupId: 'grp-plan-local',
            occurredAt: 10_000,
            amountMinor: 1_000n,
            currency: 'INR',
            type: 'expense',
            status: 'posted',
            title: 'Indexed Tx',
          },
        ],
      },
      {
        entityType: 'transactionTag',
        records: [{ transactionId: 'tx-plan-local', tag: 'indexed' }],
      },
      {
        entityType: 'expensePayer',
        records: [
          { transactionId: 'tx-plan-local', memberId: userId, userId, amountMinor: 1_000n },
        ],
      },
      {
        entityType: 'expenseParticipant',
        records: [
          { transactionId: 'tx-plan-local', memberId: userId, userId, amountMinor: 1_000n },
        ],
      },
      {
        entityType: 'settlement',
        records: [
          {
            _id: 'settle-plan-1',
            groupId: 'grp-plan-local',
            fromUserId: userId,
            toUserId: 'user-2',
            amountMinor: 500n,
            currency: 'INR',
            occurredAt: 11_000,
          },
        ],
      },
    ]);

    const assertIndexedPlan = (plans: string[], expectedIndexPattern: RegExp) => {
      expect(plans.length).toBeGreaterThan(0);
      for (const plan of plans) {
        expect(plan).not.toMatch(/\bSCAN\b/);
      }
      expect(plans.some((plan) => /\bSEARCH\b/.test(plan) && expectedIndexPattern.test(plan))).toBe(
        true,
      );
    };

    assertIndexedPlan(
      await capturePlans(() => repo.getLocalRecord(userId, 'transaction', 'tx-plan-local')),
      /sqlite_autoindex_transactions_1/,
    );
    assertIndexedPlan(
      await capturePlans(() => repo.getLocalRecord(userId, 'transaction', 'tx-plan-cloud')),
      /sqlite_autoindex_transactions_1/,
    );
    assertIndexedPlan(
      await capturePlans(() => repo.readTransactionTags(userId, 'tx-plan-local')),
      /sqlite_autoindex_transactionTags_1/,
    );
    assertIndexedPlan(
      await capturePlans(() => repo.readCategoryTransactions(userId, 'cat-plan-local')),
      /transactions_category_date/,
    );
    assertIndexedPlan(
      await capturePlans(() =>
        repo.readRecentGroupTransactions(userId, 'grp-plan-local', 20, {
          status: 'posted',
          excludeDeleted: true,
        }),
      ),
      /transactions_group_date/,
    );
    assertIndexedPlan(
      await capturePlans(() => repo.readGroupTransactions(userId, 'grp-plan-local')),
      /transactions_group_date/,
    );
    assertIndexedPlan(
      await capturePlans(() => repo.readGroupMembers(userId, 'grp-plan-local')),
      /sqlite_autoindex_groupMembers_1/,
    );
    const payerPlans = await capturePlans(() =>
      repo.readGroupExpensePayers(userId, 'grp-plan-local'),
    );
    assertIndexedPlan(payerPlans, /transactions_group_date/);
    assertIndexedPlan(payerPlans, /expensePayers_user_tx|sqlite_autoindex_expensePayers_1/);

    const participantPlans = await capturePlans(() =>
      repo.readGroupExpenseParticipants(userId, 'grp-plan-local'),
    );
    assertIndexedPlan(participantPlans, /transactions_group_date/);
    assertIndexedPlan(
      participantPlans,
      /expenseParticipants_user_tx|sqlite_autoindex_expenseParticipants_1/,
    );

    assertIndexedPlan(
      await capturePlans(() => repo.readGroupSettlements(userId, 'grp-plan-local')),
      /settlements_group_date/,
    );
  });

  it('prevents migrated screens and hooks from calling full-table useLocalRecords on heavy tables', () => {
    const repoRoot = resolve(import.meta.dirname, '../..');
    const migratedFiles = [
      'apps/mobile/app/transaction/[id].tsx',
      'apps/mobile/app/transaction/[id]/edit.tsx',
      'apps/mobile/app/group/[id]/chat.tsx',
      'apps/mobile/app/category/[id].tsx',
      'apps/mobile/hooks/useExpenseLedger.ts',
      'apps/mobile/hooks/useGroupLedger.ts',
    ];
    const forbiddenPattern =
      /useLocalRecords(?:<[^>]+>)?\([^)]*['"](?:transaction|transactionTag|groupMember|expensePayer|expenseParticipant|settlement)['"]\s*\)/g;
    for (const relativePath of migratedFiles) {
      const source = readFileSync(resolve(repoRoot, relativePath), 'utf8');
      expect(
        source.match(forbiddenPattern),
        `Unexpected full-table scan in ${relativePath}`,
      ).toBeNull();
    }

    const settleSource = readFileSync(resolve(repoRoot, 'apps/mobile/app/settle/new.tsx'), 'utf8');
    const useGroupLedgerCalls = settleSource.match(/\buseGroupLedger\s*\(/g) ?? [];
    expect(useGroupLedgerCalls).toHaveLength(1);
    expect(settleSource).toMatch(/const\s*\{\s*userId\b[^}]*\}\s*=\s*useLocalSync\(\)/);
  });
});
