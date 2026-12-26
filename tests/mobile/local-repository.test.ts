import { describe, expect, it, vi } from 'vitest';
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
import * as Crypto from 'expo-crypto';
import { performance } from 'node:perf_hooks';
import * as repo from '../../apps/mobile/local/repository';
import * as sqliteDb from '../../apps/mobile/local/sqlite/database';
import { getLocalDatabase, initializeLocalDatabase } from '../../apps/mobile/local/sqlite/database';
import { commitLocalWrite } from '../../apps/mobile/local/commands';
import { createOutboxEntry } from '../../apps/mobile/local/outbox/queue';
import { enqueueOffline, updateOutboxStatus } from '../../apps/mobile/local/outbox/storage';
import {
  MAX_TRANSIENT_RETRIES,
  rejectedDefault,
  syncOutbox,
} from '../../apps/mobile/local/sync/engine';
import { pullStart, revisionCursor } from '../../apps/mobile/local/sync/pull';
import {
  refreshAccountSnapshots,
  repairAccountSnapshots,
} from '../../apps/mobile/local/sync/accounts';
import { transactionRelatedRecords } from '../../apps/mobile/local/sync/transaction-page';
import { deserializeLocalValue } from '../../apps/mobile/local/serialization';
import { projectGroupBalances } from '../../convex/splits/domain';
import { projectAccountBalanceDeltas } from '../../packages/ui/src/finance/accountBalances';
import {
  planExpenseDelete,
  planExpenseUpdate,
  planSettlementRemoval,
  type QueuedWritePlan,
} from '../../packages/ui/src/finance/groupExpenseOutbox';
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
  const native = new DatabaseSync(':memory:');
  let keyApplied = false;
  const db = {
    databasePath: 'memory://finapp.db',
    execSync(source: string) {
      if (/^\s*PRAGMA\s+key\b/i.test(source)) {
        keyApplied = true;
        return;
      }
      if (/^\s*PRAGMA\s+rekey\b/i.test(source)) return;
      native.exec(source);
    },
    runSync(source: string, ...params: unknown[]) {
      return native.prepare(source).run(...(params as never[]));
    },
    getFirstSync<T>(source: string, ...params: unknown[]): T | null {
      if (/^\s*SELECT\s+name\s+FROM\s+sqlite_master/i.test(source) && !keyApplied) {
        throw new Error('SQLITE_NOTADB');
      }
      if (/^\s*PRAGMA\s+cipher_version/i.test(source)) return { cipher_version: 'mock' } as T;
      if (/^\s*PRAGMA\s+user_version/i.test(source) && !keyApplied) {
        throw new Error('SQLITE_NOTADB');
      }
      return (native.prepare(source).get(...(params as never[])) as T | undefined) ?? null;
    },
    getAllSync<T>(source: string, ...params: unknown[]): T[] {
      return native.prepare(source).all(...(params as never[])) as T[];
    },
    withTransactionSync(task: () => void) {
      native.exec('BEGIN');
      try {
        task();
        native.exec('COMMIT');
      } catch (error) {
        native.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { defaultDatabaseDirectory: 'memory://', openDatabaseAsync: async () => db };
});

describe('local financial repository', () => {
  it('does not store projected transaction accounts from bootstrap or range pulls', async () => {
    const userId = 'user-related-account-projection';
    await repo.upsertCloudPage(userId, 'account', [
      {
        _id: 'account-projection',
        ownerId: userId,
        name: 'Savings',
        includeInAnalytics: false,
        isIncludedInTotal: false,
        balanceMinor: 451n,
      },
    ]);
    const related = {
      accounts: [
        { _id: 'account-projection', ownerId: userId, name: 'Savings' },
        { _id: 'foreign-account', ownerId: 'other-user', name: 'Private' },
      ],
      categories: [
        { _id: 'own-category', ownerId: userId },
        { _id: 'foreign-category', ownerId: 'other-user' },
      ],
      groups: [],
      payers: [],
      participants: [],
      tags: [],
      receipts: [],
    };
    const records = transactionRelatedRecords(userId, related);
    expect(records.account).toBeUndefined();
    expect(records.category).toEqual([related.categories[0]]);
    for (const [entity, page] of Object.entries(records) as [
      repo.LocalEntity,
      repo.LocalRecord[],
    ][]) {
      await repo.upsertCloudPage(userId, entity, page);
    }
    expect(await repo.readLocal(userId, 'account')).toMatchObject([
      {
        _id: 'account-projection',
        includeInAnalytics: false,
        isIncludedInTotal: false,
        balanceMinor: 451n,
      },
    ]);
  });

  it('repairs old account caches once after all pages succeed, independently per user', async () => {
    const userId = 'user-account-repair';
    await repo.upsertCloudPage(userId, 'account', [
      { _id: 'repair-account-1', ownerId: userId, name: 'Old projection' },
      { _id: 'repair-account-2', ownerId: userId, name: 'Other projection' },
    ]);
    const db = await getLocalDatabase();
    db.runSync(
      "INSERT INTO localMetadata (userId, key, value) VALUES (?, 'accountSnapshotVersion', '3')",
      userId,
    );
    expect((await repo.getLocalSyncStatus(userId)).accountBalancesPending).toBe(true);
    const fetchPage = vi.fn(async (cursor: string | null) =>
      cursor === null
        ? {
            latestRevision: 0n,
            page: [
              {
                _id: 'repair-account-1',
                ownerId: userId,
                name: 'First',
                balanceMinor: 99n,
                includeInAnalytics: false,
              },
            ],
            related: [],
            isDone: false,
            continueCursor: 'next',
          }
        : {
            latestRevision: 0n,
            page: [
              {
                _id: 'repair-account-2',
                ownerId: userId,
                name: 'Second',
                balanceMinor: 42n,
                isIncludedInTotal: false,
              },
            ],
            related: [],
            isDone: true,
            continueCursor: '',
          },
    );
    await repairAccountSnapshots(userId, fetchPage);
    expect(fetchPage.mock.calls).toEqual([[null], ['next']]);
    expect(await repo.readLocal(userId, 'account')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          _id: 'repair-account-1',
          balanceMinor: 99n,
          includeInAnalytics: false,
        }),
        expect.objectContaining({
          _id: 'repair-account-2',
          balanceMinor: 42n,
          isIncludedInTotal: false,
        }),
      ]),
    );
    await repairAccountSnapshots(userId, fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(await repo.hasCompletedAccountSnapshotRepair('another-repair-user')).toBe(false);
  });

  it('retries interrupted repair and merges only derived fields into pending account edits', async () => {
    const userId = 'user-account-repair-pending';
    const account = {
      _id: 'cloud-repair-pending',
      clientId: 'local-repair-pending',
      ownerId: userId,
      name: 'Cloud',
      openingBalanceMinor: 100n,
      balanceMinor: 100n,
      includeInAnalytics: false,
    };
    await repo.upsertCloudPage(userId, 'account', [account]);
    const entry = createOutboxEntry(
      'account.rename',
      { accountId: account._id, name: 'Local edit' },
      'repair-pending-mutation',
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      {
        ...account,
        id: account.clientId,
        cloudId: account._id,
        name: 'Local edit',
        openingBalanceMinor: 125n,
        balanceMinor: 125n,
      },
      entry,
    );
    const fetchPage = vi.fn(async () => ({
      latestRevision: 0n,
      page: [{ ...account, balanceMinor: 90n, balanceStatus: 'ready' }],
      related: [],
      isDone: true,
      continueCursor: '',
    }));
    await expect(
      repairAccountSnapshots(userId, async () => {
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
    expect(await repo.hasCompletedAccountSnapshotRepair(userId)).toBe(false);
    await repairAccountSnapshots(userId, fetchPage);
    expect(await repo.readLocal(userId, 'account')).toMatchObject([
      { name: 'Local edit', openingBalanceMinor: 125n, balanceMinor: 115n, balanceStatus: 'ready' },
    ]);
    expect(await repo.hasCompletedAccountSnapshotRepair(userId)).toBe(true);
    await repo.markSynced(userId, entry.localId, 'account', account.clientId, {
      serverId: account._id,
      revision: '1',
      updatedAt: 10,
    });
    expect(await repo.getAccountSnapshotTarget(userId)).toBeNull();
    await repo.applyCloudChanges(userId, [], revisionCursor(1n));
    await repairAccountSnapshots(userId, async () => ({
      latestRevision: 1n,
      page: [{ ...account, name: 'Local edit', openingBalanceMinor: 125n, balanceMinor: 115n }],
      related: [],
      isDone: true,
      continueCursor: '',
    }));
    expect(await repo.readLocal(userId, 'account')).toMatchObject([
      {
        name: 'Local edit',
        balanceMinor: 115n,
        includeInAnalytics: false,
      },
    ]);
    expect(await repo.hasCompletedAccountSnapshotRepair(userId)).toBe(true);
  });

  it('keeps an unresolved account conflict through change pulls and repair', async () => {
    const userId = 'user-account-repair-conflict';
    const cloud = { _id: 'conflict-account', ownerId: userId, name: 'Cloud', balanceMinor: 200n };
    await repo.upsertCloudPage(userId, 'account', [cloud]);
    const entry = createOutboxEntry(
      'account.rename',
      { accountId: cloud._id, name: 'Local' },
      'repair-conflict-mutation',
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      {
        ...cloud,
        id: cloud._id,
        name: 'Local',
        includeInAnalytics: false,
      },
      entry,
    );
    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'account',
          documentId: cloud._id,
          revision: '1',
          updatedAt: Number.MAX_SAFE_INTEGER,
          document: { ...cloud, name: 'Remote' },
        },
      ],
      revisionCursor(1n),
    );
    const conflicts = await repo.readConflicts(userId);
    expect(conflicts).toHaveLength(1);
    await repairAccountSnapshots(userId, async () => ({
      latestRevision: 1n,
      page: [{ ...cloud, name: 'Remote', balanceMinor: 250n }],
      related: [],
      isDone: true,
      continueCursor: '',
    }));
    expect(await repo.readLocal(userId, 'account')).toMatchObject([
      {
        name: 'Local',
        balanceMinor: 250n,
        includeInAnalytics: false,
      },
    ]);
    expect(await repo.hasCompletedAccountSnapshotRepair(userId)).toBe(true);
    expect((await repo.readConflicts(userId))[0]?.resolvedAt).toBeNull();
    await repo.resolveConflict(userId, conflicts[0]!.id, 'cloud');
    expect(await repo.readLocal(userId, 'account')).toMatchObject([
      { name: 'Remote', balanceMinor: 250n },
    ]);
    expect(await repo.hasCompletedAccountSnapshotRepair(userId)).toBe(true);
  });

  it('does not publish a repair if an edit is acknowledged during pagination', async () => {
    const userId = 'user-account-repair-race';
    const account = { _id: 'race-account', ownerId: userId, name: 'Cloud', balanceMinor: 50n };
    await repo.upsertCloudPage(userId, 'account', [account]);
    const entry = createOutboxEntry('account.rename', { name: 'Local' }, 'repair-race-mutation');
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      {
        ...account,
        id: account._id,
        name: 'Local',
      },
      entry,
    );
    await repairAccountSnapshots(userId, async (cursor) => {
      if (cursor === null)
        return {
          latestRevision: 0n,
          page: [{ ...account, balanceMinor: 999n }],
          related: [],
          isDone: false,
          continueCursor: 'next',
        };
      await repo.markSynced(userId, entry.localId, 'account', account._id, {
        serverId: account._id,
        revision: '1',
        updatedAt: 10,
      });
      return { latestRevision: 0n, page: [], related: [], isDone: true, continueCursor: '' };
    });
    expect(await repo.hasCompletedAccountSnapshotRepair(userId)).toBe(false);
    expect(await repo.readLocal(userId, 'account')).toMatchObject([
      { name: 'Local', balanceMinor: 50n, balanceStatus: 'pending_sync' },
    ]);
    await repo.applyCloudChanges(userId, [], revisionCursor(1n));
    await repairAccountSnapshots(userId, async () => ({
      latestRevision: 1n,
      page: [{ ...account, name: 'Local', balanceMinor: 75n }],
      related: [],
      isDone: true,
      continueCursor: '',
    }));
    expect(await repo.readLocal(userId, 'account')).toMatchObject([
      { name: 'Local', balanceMinor: 75n },
    ]);
    expect(await repo.hasCompletedAccountSnapshotRepair(userId)).toBe(true);
  });

  it('retains stale balances after an interrupted refresh, then commits only a complete single-revision snapshot', async () => {
    const userId = 'user-account-snapshot-interrupted';
    const first = { _id: 'interrupted-first', balanceMinor: 1000n, balanceStatus: 'ready' };
    const second = { _id: 'interrupted-second', balanceStatus: 'pending_migration' };
    const fetchPage = (latestRevision: bigint, cursor: string | null) => ({
      latestRevision,
      page: cursor === null ? [{ ...first, balanceMinor: 900n }] : [second],
      related: cursor === null ? [{ accountId: first._id, memberId: userId }] : [],
      isDone: cursor !== null,
      continueCursor: cursor === null ? 'next' : '',
    });
    await repairAccountSnapshots(userId, async () => ({
      latestRevision: 0n,
      page: [first, second],
      related: [],
      isDone: true,
      continueCursor: '',
    }));
    expect((await repo.getLocalSyncStatus(userId)).accountBalancesPending).toBe(false);
    const accountChanged = vi.fn();
    const unsubscribe = repo.subscribeLocalData(userId, accountChanged, ['account']);
    try {
      await repo.applyCloudChanges(
        userId,
        [{ entityType: 'account', documentId: first._id, revision: 1n, updatedAt: 1 }],
        revisionCursor(1n),
      );
      expect(accountChanged).toHaveBeenCalledTimes(1);
      await expect(
        repairAccountSnapshots(userId, async (cursor) => {
          if (cursor !== null) throw new Error('Disconnected');
          return fetchPage(1n, cursor);
        }),
      ).rejects.toThrow('Disconnected');
      expect(await repo.getSyncCursor(userId)).toBe(revisionCursor(1n));
      expect((await repo.getLocalSyncStatus(userId)).accountBalancesPending).toBe(true);
      expect(await repo.readLocal(userId, 'account')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ ...first, balanceStatus: 'pending_sync' }),
          expect.objectContaining(second),
        ]),
      );
      expect(await repo.readLocal(userId, 'accountMember')).toEqual([]);

      expect(
        await repairAccountSnapshots(userId, async (cursor) => fetchPage(cursor ? 2n : 1n, cursor)),
      ).toBe(false);
      expect(
        await repairAccountSnapshots(userId, async (cursor) => ({
          ...fetchPage(1n, cursor),
          latestRevision: undefined,
        })),
      ).toBe(false);
      expect(accountChanged).toHaveBeenCalledTimes(1);
      expect(await repo.readLocal(userId, 'accountMember')).toEqual([]);

      expect(await repairAccountSnapshots(userId, async (cursor) => fetchPage(1n, cursor))).toBe(
        true,
      );
      expect((await repo.getLocalSyncStatus(userId)).accountBalancesPending).toBe(false);
      expect(accountChanged).toHaveBeenCalledTimes(2);
      expect(await repo.readLocal(userId, 'account')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ ...first, balanceMinor: 900n }),
          expect.objectContaining(second),
        ]),
      );
      expect(await repo.readLocal(userId, 'accountMember')).toMatchObject([
        { accountId: first._id, memberId: userId },
      ]);
    } finally {
      unsubscribe();
    }
  });

  it('keeps account balances pending when SQLite snapshot persistence fails after the cursor advances', async () => {
    const userId = 'user-account-publish-storage-failure';
    const account = { _id: 'account-publish-storage-failure', balanceMinor: 30n };
    await repo.upsertCloudPage(userId, 'account', [account]);
    await repo.applyCloudChanges(
      userId,
      [{ entityType: 'account', documentId: account._id, revision: 1n, updatedAt: 5 }],
      revisionCursor(1n),
    );
    const fetchPage = async () => ({
      latestRevision: 1n,
      page: [{ ...account, balanceMinor: 40n, balanceStatus: 'ready' }],
      related: [],
      isDone: true,
      continueCursor: '',
    });
    const persistence = vi
      .spyOn(sqliteDb, 'persistLocalDatabase')
      .mockRejectedValueOnce(new Error('Storage unavailable'));
    try {
      await expect(repairAccountSnapshots(userId, fetchPage)).rejects.toThrow(
        'Storage unavailable',
      );
      expect(await repo.getSyncCursor(userId)).toBe(revisionCursor(1n));
      expect((await repo.getLocalSyncStatus(userId)).accountBalancesPending).toBe(true);
      expect(await repo.readLocal(userId, 'account')).toMatchObject([
        { balanceStatus: 'pending_sync' },
      ]);
      expect(await repairAccountSnapshots(userId, fetchPage)).toBe(true);
      expect(await repo.readLocal(userId, 'account')).toMatchObject([
        { balanceStatus: 'ready', balanceMinor: 40n },
      ]);
    } finally {
      persistence.mockRestore();
    }
  });

  it('does not turn derived account balance changes into metadata conflicts or persist pending_sync', async () => {
    const userId = 'user-account-balance-conflict-isolation';
    const account = { _id: 'same-metadata-account', name: 'Cloud', balanceMinor: 200n };
    await repairAccountSnapshots(userId, async () => ({
      latestRevision: 0n,
      page: [{ ...account, balanceStatus: 'ready' }],
      related: [],
      isDone: true,
      continueCursor: '',
    }));
    await repo.requestAccountSnapshotRepair(userId);
    const local = (await repo.readLocal(userId, 'account'))[0]!;
    expect(local.balanceStatus).toBe('pending_sync');
    const entry = createOutboxEntry('account.rename', { name: 'Local' }, 'same-metadata-rename');
    await repo.applyLocalMutationAndEnqueue(userId, 'account', { ...local, name: 'Local' }, entry);
    expect((await repo.getLocalRecord(userId, 'account', account._id))?.balanceStatus).toBe(
      'ready',
    );

    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'account',
          documentId: account._id,
          revision: 1n,
          updatedAt: 100,
          document: {
            ...account,
            balanceMinor: 220n,
            balanceVersion: 1,
            balanceReconcileGeneration: 2,
          },
        },
      ],
      revisionCursor(1n),
    );
    expect(await repo.readConflicts(userId)).toEqual([]);
    expect((await repo.getOutboxEntry(userId, entry.localId))?.status).toBe('pending');
    expect(await repo.readLocal(userId, 'account')).toMatchObject([{ name: 'Local' }]);
  });

  it('rebases a new transaction to its own pull echo before receipt recovery', async () => {
    const userId = 'user-transaction-echo-before-receipt';
    const entry = createOutboxEntry('transaction.create', {}, 'echo-before-receipt');
    const local = { id: 'local-echo', accountId: 'account-echo', occurredAt: 20, amountMinor: 50n };
    await repo.applyLocalMutationAndEnqueue(userId, 'transaction', local, entry);
    expect(await repo.readLocal(userId, 'transaction')).toMatchObject([{ balanceBaseline: null }]);

    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-echo',
          revision: 1n,
          updatedAt: 21,
          clientMutationId: entry.clientMutationId,
          document: {
            accountId: 'account-echo',
            amountMinor: 50n,
            occurredAt: 20,
            status: 'posted',
          },
        },
      ],
      revisionCursor(1n),
    );
    expect(await repo.readConflicts(userId)).toEqual([]);
    expect(await repo.readTransactionRange(userId, 0, 30)).toMatchObject([
      {
        id: local.id,
        cloudId: 'cloud-echo',
        amountMinor: 50n,
        status: 'posted',
        balanceBaseline: { amountMinor: 50n, status: 'posted' },
      },
    ]);
    await repo.markSynced(userId, entry.localId, 'transaction', local.id, {
      serverId: 'cloud-echo',
      revision: '1',
      updatedAt: 21,
    });
    expect((await repo.readLocal(userId, 'transaction'))[0]).not.toHaveProperty('balanceBaseline');
  });

  it('rebases a second edit on a pruned receipt echo without reapplying the first edit', async () => {
    const userId = 'user-transaction-rebase-second-edit';
    const cloud = {
      _id: 'cloud-transfer',
      accountId: 'from',
      transferAccountId: 'to',
      amountMinor: 100n,
      occurredAt: 10,
      status: 'posted',
    };
    await repo.upsertCloudPage(userId, 'transaction', [cloud]);
    const first = createOutboxEntry('transaction.update', {}, 'first-transfer-edit');
    const second = createOutboxEntry('transaction.update', {}, 'second-transfer-edit');
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      { ...cloud, amountMinor: 150n },
      first,
    );
    const projected = (await repo.readLocal(userId, 'transaction'))[0]!;
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      { ...projected, transferAccountId: 'other', amountMinor: 200n },
      second,
    );
    expect(await repo.getLocalRecord(userId, 'transaction', cloud._id)).not.toHaveProperty(
      'balanceBaseline',
    );
    await repo.markSynced(userId, first.localId, 'transaction', cloud._id, {
      serverId: cloud._id,
      revision: '1',
      updatedAt: 100,
    });
    await repo.pruneSyncedOutbox(userId, { maxRetained: 0 });
    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: cloud._id,
          revision: 1n,
          updatedAt: 100,
          clientMutationId: first.clientMutationId,
          document: { ...cloud, amountMinor: 150n },
        },
      ],
      revisionCursor(1n),
    );
    expect(await repo.readConflicts(userId)).toEqual([]);
    expect(await repo.readLocal(userId, 'transaction')).toMatchObject([
      {
        amountMinor: 200n,
        transferAccountId: 'other',
        balanceBaseline: { amountMinor: 150n, transferAccountId: 'to' },
      },
    ]);
    expect((await repo.getOutboxEntry(userId, second.localId))?.status).toBe('pending');
  });

  it('keeps a newer pulled transaction when its earlier receipt is recovered', async () => {
    const userId = 'user-transaction-late-receipt';
    const entry = createOutboxEntry('transaction.update', {}, 'late-transaction-receipt');
    const tx = {
      _id: 'late-receipt-transaction',
      accountId: 'late-receipt-account',
      amountMinor: 50n,
      type: 'expense',
      status: 'posted',
    };
    await repo.upsertCloudPage(userId, 'transaction', [tx]);
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      { ...tx, amountMinor: 60n },
      entry,
    );
    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: tx._id,
          revision: 1n,
          updatedAt: 10,
          clientMutationId: entry.clientMutationId,
          document: { ...tx, amountMinor: 60n, updatedAt: 10 },
        },
        {
          entityType: 'transaction',
          documentId: tx._id,
          revision: 2n,
          updatedAt: 20,
          document: { ...tx, amountMinor: 70n, updatedAt: 20 },
        },
      ],
      revisionCursor(2n),
    );
    await repo.markSynced(userId, entry.localId, 'transaction', tx._id, {
      serverId: tx._id,
      revision: '1',
      updatedAt: 10,
    });
    // The result of an older range fetch can arrive after the receipt clears the active row.
    await repo.upsertCloudPage(userId, 'transaction', [{ ...tx, updatedAt: 5 }]);
    const [current] = await repo.readLocal(userId, 'transaction');
    expect(current).toMatchObject({ amountMinor: 70n, updatedAt: 20 });
    expect(current).not.toHaveProperty('balanceBaseline');
    expect(await repo.getSyncRevision(userId)).toBe('2');
    expect(await repo.readConflicts(userId)).toEqual([]);
  });

  it('applies an optimistic category archive until each scheduled transaction change is pulled', async () => {
    const userId = 'user-category-archive-balance';
    const category = { _id: 'category-archive-cloud', clientId: 'category-archive-local' };
    const tx = {
      _id: 'category-archive-tx',
      categoryId: category._id,
      accountId: 'category-archive-account',
      amountMinor: 50n,
      type: 'expense',
      status: 'posted',
    };
    const entry = createOutboxEntry(
      'category.archive',
      { categoryId: category._id, deleteTransactions: true },
      'archive-category-with-transaction',
    );
    await repo.upsertCloudPage(userId, 'category', [category]);
    await repo.upsertCloudPage(userId, 'transaction', [tx]);
    await repairAccountSnapshots(userId, async () => ({
      latestRevision: 0n,
      page: [],
      related: [],
      isDone: true,
      continueCursor: '',
    }));
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'category',
      { ...category, id: category.clientId, archivedAt: 5 },
      entry,
      [{ entityType: 'transaction', record: { ...tx, deletedAt: 5 } }],
    );
    const projectedDelta = async () =>
      projectAccountBalanceDeltas(await repo.readLocal(userId, 'transaction')).get(tx.accountId);
    expect(await projectedDelta()).toBe(50n);

    await repo.markSynced(userId, entry.localId, 'category', category.clientId, {
      serverId: category._id,
      revision: '1',
      updatedAt: 10,
    });
    expect((await repo.getLocalSyncStatus(userId)).accountBalancesPending).toBe(true);
    await repo.pruneSyncedOutbox(userId, { maxRetained: 0 });
    await repo.applyCloudChanges(userId, [], revisionCursor(1n));
    await repo.upsertCloudPage(userId, 'transaction', [tx]);
    expect(await projectedDelta()).toBe(50n);

    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: tx._id,
          revision: 2n,
          updatedAt: 20,
          document: { ...tx, deletedAt: 10, trashedWith: `category:${category._id}` },
        },
      ],
      revisionCursor(2n),
    );
    const [archived] = await repo.readLocal(userId, 'transaction');
    expect(archived).toMatchObject({ deletedAt: 10, trashedWith: `category:${category._id}` });
    expect(archived).not.toHaveProperty('balanceBaseline');
    expect(await projectedDelta()).toBeUndefined();
  });

  it('restores a transaction when its failed optimistic category archive is discarded', async () => {
    const userId = 'user-category-archive-discard';
    const category = { _id: 'discard-archive-category' };
    const tx = {
      _id: 'discard-archive-transaction',
      accountId: 'discard-archive-account',
      categoryId: category._id,
      amountMinor: 80n,
      status: 'posted',
      type: 'expense',
    };
    const entry = createOutboxEntry(
      'category.archive',
      { categoryId: category._id, deleteTransactions: true },
      'discard-archive-mutation',
    );
    await repo.upsertCloudPage(userId, 'category', [category]);
    await repo.upsertCloudPage(userId, 'transaction', [tx]);
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'category',
      { ...category, archivedAt: 5 },
      entry,
      [{ entityType: 'transaction', record: { ...tx, deletedAt: 5 } }],
    );
    await updateOutboxStatus(userId, entry.localId, 'failed', 1);
    await repo.discardFailedEntry(userId, entry.localId);
    const [restored] = await repo.readLocal(userId, 'transaction');
    expect(restored).toMatchObject(tx);
    expect(restored).not.toHaveProperty('deletedAt');
    expect(restored).not.toHaveProperty('balanceBaseline');
  });

  it.each(['transaction.bulk.trash', 'trash.restore'])(
    'does not publish account balances before pulling an acknowledged %s revision',
    async (operation) => {
      const userId = `user-account-operation-ack-${operation}`;
      const entry = createOutboxEntry(operation, {}, `ack-${operation}`);
      const fetchPage = vi.fn(async () => ({
        latestRevision: 0n,
        page: [],
        related: [],
        isDone: true,
        continueCursor: '',
      }));
      expect(await repairAccountSnapshots(userId, fetchPage)).toBe(true);
      await enqueueOffline(entry, userId);
      await repo.markOperationSynced(userId, entry.localId, {
        serverId: userId,
        revision: '2',
        updatedAt: 20,
      });
      expect((await repo.getLocalSyncStatus(userId)).accountBalancesPending).toBe(true);
      expect(await repairAccountSnapshots(userId, fetchPage)).toBe(false);
      expect(fetchPage).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps a pending transaction when a stale range page arrives', async () => {
    const userId = 'user-range-pending-transaction';
    const cloud = {
      _id: 'range-transaction',
      clientId: 'local-range-transaction',
      accountId: 'visible',
      occurredAt: 10,
      amountMinor: 100n,
      status: 'posted',
    };
    await repo.upsertCloudPage(userId, 'transaction', [cloud]);
    const entry = createOutboxEntry('transaction.update', {}, 'range-pending-mutation');
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      { ...cloud, id: cloud.clientId, cloudId: cloud._id, accountId: 'excluded' },
      entry,
    );
    await repo.upsertCloudPage(userId, 'transaction', [cloud]);
    expect(await repo.readLocal(userId, 'transaction')).toMatchObject([
      { id: cloud.clientId, accountId: 'excluded' },
    ]);
  });

  it('retries a colliding generated record UUID without replacing the existing record', async () => {
    const userId = 'user-id-collision';
    const collisionId = '00000000-0000-4000-8000-000000000010';
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      { id: collisionId, name: 'Original', type: 'cash', currency: 'INR' },
      createOutboxEntry('account.create', { name: 'Original' }, 'existing-account-mutation'),
    );

    const selectedId = '00000000-0000-4000-8000-000000000020';
    vi.mocked(Crypto.randomUUID)
      .mockImplementationOnce(() => '00000000-0000-4000-8000-000000000011')
      .mockImplementationOnce(() => collisionId)
      .mockImplementationOnce(() => '90000000-0000-4000-8000-000000000012')
      .mockImplementationOnce(() => selectedId)
      .mockImplementationOnce(() => '90000000-0000-4000-8000-000000000013');

    const actualId = await commitLocalWrite(
      userId,
      'account',
      'account.create',
      { name: 'New account', type: 'cash', currency: 'INR' },
      { name: 'New account', type: 'cash', currency: 'INR' },
    );

    expect(actualId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(actualId).toBe(selectedId);
    expect(await repo.readLocal(userId, 'account')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: collisionId, name: 'Original' }),
        expect.objectContaining({ id: selectedId, clientId: selectedId, name: 'New account' }),
      ]),
    );
    const newEntry = (await repo.listOutbox(userId)).find(
      (entry) =>
        entry.operation === 'account.create' &&
        entry.clientMutationId !== 'existing-account-mutation',
    );
    expect(newEntry?.localId).not.toMatch(/^local-/);
    expect(newEntry?.clientMutationId).not.toBe(selectedId);
    expect(JSON.parse(newEntry?.payload ?? '{}')).toMatchObject({ clientId: selectedId });
  });

  it('uses a cloud record clientId as its local ID when no device mapping exists', async () => {
    const userId = 'user-client-id-read';
    const clientId = '00000000-0000-4000-8000-000000000030';
    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'account',
          documentId: 'cloud-account-client-id',
          revision: '1',
          updatedAt: 100,
          document: {
            _id: 'cloud-account-client-id',
            clientId,
            name: 'Synced account',
            type: 'cash',
            currency: 'INR',
          },
        },
      ],
      'cursor-1',
    );

    expect(await repo.readLocal(userId, 'account')).toMatchObject([
      { id: clientId, _id: 'cloud-account-client-id', cloudId: 'cloud-account-client-id' },
    ]);
    const pageUserId = 'user-client-id-page';
    await repo.upsertCloudPage(pageUserId, 'account', [
      {
        _id: 'cloud-account-page',
        clientId,
        name: 'Synced page account',
        type: 'cash',
        currency: 'INR',
      },
    ]);
    expect(await repo.readLocal(pageUserId, 'account')).toMatchObject([
      { id: clientId, _id: 'cloud-account-page', cloudId: 'cloud-account-page' },
    ]);
  });
  it('commits the optimistic transaction and durable outbox before cloud acknowledgement', async () => {
    const userId = 'user-1';
    const entry = createOutboxEntry(
      'transaction.create',
      { title: 'Lunch', amountMinor: 123n },
      'mutation-1',
    );
    let observed = 0;
    const unsubscribe = repo.subscribeLocalData(userId, () => observed++);
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'local-transaction-1',
        title: 'Lunch',
        accountId: 'account-1',
        occurredAt: 100,
        amountMinor: 123n,
        status: 'posted',
      },
      entry,
    );

    const pending = await repo.listOutbox(userId);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.status).toBe('pending');
    expect(await repo.readTransactionRange(userId, 0, 200)).toMatchObject([
      { id: 'local-transaction-1', amountMinor: 123n, title: 'Lunch' },
    ]);
    expect(observed).toBe(1);

    let acknowledge!: (value: { serverId: string; revision: string; updatedAt: number }) => void;
    let started!: () => void;
    const sending = new Promise<{ serverId: string; revision: string; updatedAt: number }>(
      (resolve) => {
        acknowledge = resolve;
      },
    );
    const dispatchStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const flush = syncOutbox(userId, pending, async () => {
      started();
      return sending;
    });
    await dispatchStarted;
    expect(await repo.readTransactionRange(userId, 0, 200)).toHaveLength(1);
    expect((await repo.listOutbox(userId))[0]?.status).toBe('syncing');
    acknowledge({ serverId: 'cloud-transaction-1', revision: '1', updatedAt: 101 });
    await flush;
    expect((await repo.listOutbox(userId))[0]?.status).toBe('synced');
    expect(await repo.getMappedCloudId(userId, 'transaction', 'local-transaction-1')).toBe(
      'cloud-transaction-1',
    );
    unsubscribe();
  });

  it('isolates queued work between authenticated user namespaces', async () => {
    await repo.applyLocalMutationAndEnqueue(
      'user-2',
      'transaction',
      {
        id: 'local-private',
        title: 'Private',
        accountId: 'account-2',
        occurredAt: 100,
        amountMinor: 900n,
        status: 'posted',
      },
      createOutboxEntry('transaction.create', { title: 'Private' }, 'mutation-user-2'),
    );
    expect(await repo.readTransactionRange('user-1', 0, 200)).toMatchObject([
      { id: 'local-transaction-1' },
    ]);
    expect(await repo.readTransactionRange('user-2', 0, 200)).toMatchObject([
      { id: 'local-private' },
    ]);
    expect(await repo.listOutbox('user-1')).toHaveLength(1);
    expect(await repo.listOutbox('user-2')).toHaveLength(1);
  });
  it('waits for parent ID mappings and rewrites dependent operation payloads', async () => {
    const userId = 'user-dependencies';
    const parent = createOutboxEntry('account.create', { name: 'Wallet' }, 'parent-mutation');
    const child = createOutboxEntry(
      'transaction.create',
      { title: 'Lunch', accountId: 'local-account', amountMinor: 50n },
      'child-mutation',
      { dependencies: ['account:local-account'] },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      {
        id: 'local-account',
        name: 'Wallet',
        type: 'cash',
        currency: 'INR',
        openingBalanceMinor: 0n,
        isIncludedInTotal: true,
      },
      parent,
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'local-child',
        title: 'Lunch',
        accountId: 'local-account',
        occurredAt: 10,
        amountMinor: 50n,
        status: 'posted',
      },
      child,
    );
    const sent: { operation: string; accountId?: string }[] = [];
    await syncOutbox(userId, await repo.listOutbox(userId), async (entry) => {
      const payload = JSON.parse(entry.payload) as { accountId?: string };
      sent.push({ operation: entry.operation, accountId: payload.accountId });
      return {
        serverId: entry.operation === 'account.create' ? 'cloud-account' : 'cloud-transaction',
        revision: String(sent.length),
        updatedAt: 20 + sent.length,
      };
    });
    expect(sent).toEqual([
      { operation: 'account.create', accountId: undefined },
      { operation: 'transaction.create', accountId: 'cloud-account' },
    ]);
    expect((await repo.listOutbox(userId)).every((entry) => entry.status === 'synced')).toBe(true);
  });

  it('reuses optimistic IDs when historical cloud pages return synced entities', async () => {
    const userId = 'user-range-mapping';
    const categoryEntry = createOutboxEntry(
      'category.create',
      { name: 'Travel' },
      'category-range',
      { entityType: 'category', recordId: 'local-category' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'category',
      {
        id: 'local-category',
        ownerId: userId,
        name: 'Travel',
        isSystem: false,
        sortOrder: 1,
      },
      categoryEntry,
    );
    await repo.markSynced(userId, categoryEntry.localId, 'category', 'local-category', {
      serverId: 'cloud-category',
      revision: '1',
      updatedAt: 2,
    });
    await repo.upsertCloudPage(userId, 'category', [
      { _id: 'cloud-category', ownerId: userId, name: 'Travel', isSystem: false, sortOrder: 1 },
    ]);

    const transactionEntry = createOutboxEntry(
      'transaction.create',
      { title: 'Train', categoryId: 'local-category' },
      'transaction-range',
      { entityType: 'transaction', recordId: 'local-transaction' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'local-transaction',
        accountId: 'cloud-account',
        categoryId: 'local-category',
        title: 'Train',
        amountMinor: 999n,
        occurredAt: 10,
        status: 'posted',
      },
      transactionEntry,
    );
    await repo.markSynced(userId, transactionEntry.localId, 'transaction', 'local-transaction', {
      serverId: 'cloud-transaction',
      revision: '2',
      updatedAt: 3,
    });
    await repo.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'cloud-transaction',
        ownerId: userId,
        accountId: 'cloud-account',
        categoryId: 'cloud-category',
        title: 'Train',
        amountMinor: 999n,
        occurredAt: 10,
        status: 'posted',
      },
    ]);

    expect(await repo.readLocal(userId, 'category')).toMatchObject([
      { id: 'local-category', cloudId: 'cloud-category', name: 'Travel' },
    ]);
    expect(await repo.readTransactionRange(userId, 0, 20)).toMatchObject([
      {
        id: 'local-transaction',
        cloudId: 'cloud-transaction',
        categoryId: 'local-category',
        title: 'Train',
      },
    ]);
  });

  it('retains conflicting versions and lets explicit resolution select a winner', async () => {
    const userId = 'user-conflict';
    const entry = createOutboxEntry(
      'transaction.create',
      { title: 'Local edit' },
      'conflict-mutation',
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'local-conflict-tx',
        title: 'Local edit',
        accountId: 'account-3',
        occurredAt: 100,
        amountMinor: 100n,
        status: 'posted',
      },
      entry,
    );
    await repo.markSynced(userId, entry.localId, 'transaction', 'local-conflict-tx', {
      serverId: 'cloud-conflict-tx',
      revision: '1',
      updatedAt: entry.createdAt,
    });
    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-conflict-tx',
          revision: 2n,
          updatedAt: entry.createdAt - 1,
          document: {
            _id: 'cloud-conflict-tx',
            title: 'Cloud edit',
            accountId: 'account-3',
            occurredAt: 100,
            amountMinor: 200n,
            status: 'posted',
          },
        },
      ],
      'cursor-2',
    );
    expect(await repo.readTransactionRange(userId, 0, 200)).toMatchObject([
      { id: 'local-conflict-tx', title: 'Local edit', amountMinor: 100n },
    ]);
    const conflicts = await repo.readConflicts(userId);
    expect(conflicts).toMatchObject([
      {
        recordId: 'local-conflict-tx',
        localRecord: { title: 'Local edit', amountMinor: 100n },
        cloudRecord: { title: 'Cloud edit', amountMinor: 200n },
        resolvedAt: null,
      },
    ]);
    expect((await repo.listOutbox(userId))[0]?.status).toBe('synced');
    await repo.resolveConflict(userId, conflicts[0]!.id, 'cloud');
    expect(await repo.readTransactionRange(userId, 0, 200)).toMatchObject([
      { id: 'local-conflict-tx', title: 'Cloud edit', amountMinor: 200n },
    ]);
    expect((await repo.readConflicts(userId))[0]?.resolvedAt).not.toBeNull();
  });

  it('caches historical ranges and never deletes them when the bootstrap window changes', async () => {
    const userId = 'user-history';
    await repo.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'cloud-old-tx',
        title: 'Old history',
        accountId: 'cloud-account',
        occurredAt: 1,
        amountMinor: 500n,
        status: 'posted',
      },
    ]);
    await repo.recordCoverage(userId, 'transactions', 0, 10);
    expect(await repo.isRangeCovered(userId, 'transactions', 2, 9)).toBe(true);
    expect(await repo.readTransactionRange(userId, 0, 10)).toMatchObject([
      { title: 'Old history', amountMinor: 500n },
    ]);
    await repo.setSyncWindow(userId, 7);
    expect(await repo.getSyncWindow(userId)).toBe(7);
    const backfill = (await repo.listOutbox(userId)).find(
      (entry) => entry.operation === 'sync.bootstrap',
    );
    expect(backfill?.status).toBe('pending');
    expect(
      backfill ? deserializeLocalValue<{ days: number }>(backfill.payload) : undefined,
    ).toEqual({ days: 7 });
    expect(await repo.readTransactionRange(userId, 0, 10)).toMatchObject([
      { title: 'Old history', amountMinor: 500n },
    ]);
  });

  it('backs off transient network failures but leaves server rejections for manual retry', async () => {
    const userId = 'user-retry-policy';
    const makePending = async (id: string) => {
      const entry = createOutboxEntry(
        'transaction.create',
        { title: id, amountMinor: 1n },
        `mutation-${id}`,
        { entityType: 'transaction', recordId: `local-${id}` },
      );
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'transaction',
        { id: `local-${id}`, title: id, occurredAt: 1, amountMinor: 1n },
        entry,
      );
      return entry;
    };
    const transient = await makePending('transient');
    await syncOutbox(userId, [transient], async () => {
      throw new Error('Network request failed');
    });
    const [transientState] = await repo.listOutbox(userId);
    expect(transientState?.status).toBe('pending');
    expect(transientState?.nextRetryAt).toBeGreaterThan(Date.now());

    const rejected = await makePending('rejected');
    await syncOutbox(userId, [rejected], async () => {
      throw Object.assign(new Error('INVALID_AMOUNT'), { data: { code: 'INVALID_AMOUNT' } });
    });
    const rejectedState = (await repo.listOutbox(userId)).find(
      (entry) => entry.localId === rejected.localId,
    );
    expect(rejectedState?.status).toBe('failed');
    expect(rejectedState?.nextRetryAt).toBeUndefined();
    await repo.retryFailedEntry(userId, rejected.localId);
    const manuallyRetried = (await repo.listOutbox(userId)).find(
      (entry) => entry.localId === rejected.localId,
    );
    expect(manuallyRetried?.status).toBe('pending');
    expect(manuallyRetried?.nextRetryAt).toBeUndefined();
    expect(manuallyRetried?.lastError).toBeUndefined();
    expect(
      (await repo.listOutbox(userId)).find((entry) => entry.localId === transient.localId)?.status,
    ).toBe('pending');
  });

  it('reconciles split rows received before the transaction ID mapping exists', async () => {
    const userId = 'user-split-mapping';
    const payer = {
      _id: 'cloud-payer',
      transactionId: 'cloud-expense',
      userId: 'alice',
      amountMinor: 100n,
    };
    const shares = [
      { _id: 'cloud-alice', transactionId: 'cloud-expense', userId: 'alice', amountMinor: 40n },
      { _id: 'cloud-bob', transactionId: 'cloud-expense', userId: 'bob', amountMinor: 60n },
    ];
    await repo.upsertCloudPage(userId, 'expensePayer', [payer]);
    await repo.upsertCloudPage(userId, 'expenseParticipant', shares);
    const entry = createOutboxEntry('group.addExpense', {}, 'split-map', {
      entityType: 'transaction',
      recordId: 'local-expense',
    });
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'local-expense',
        accountId: 'account',
        groupId: 'group',
        amountMinor: 100n,
        occurredAt: 1,
        status: 'posted',
      },
      entry,
    );
    await repo.markSynced(userId, entry.localId, 'transaction', 'local-expense', {
      serverId: 'cloud-expense',
      revision: '1',
      updatedAt: 2,
    });
    await repo.upsertCloudPage(userId, 'expensePayer', [payer]);
    await repo.upsertCloudPage(userId, 'expenseParticipant', shares);
    expect(await repo.readLocal(userId, 'expensePayer')).toMatchObject([
      { transactionId: 'local-expense', userId: 'alice', amountMinor: 100n },
    ]);
    expect(await repo.readLocal(userId, 'expenseParticipant')).toHaveLength(2);
    expect(await repo.readLocal(userId, 'expenseParticipant')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transactionId: 'local-expense',
          userId: 'alice',
          amountMinor: 40n,
        }),
        expect.objectContaining({
          transactionId: 'local-expense',
          userId: 'bob',
          amountMinor: 60n,
        }),
      ]),
    );
  });

  it('keeps cloud group references addressable by their stable local route ID', async () => {
    const userId = 'user-group-mapping';
    const groupWrite = createOutboxEntry('group.create', { name: 'Trip' }, 'mutation-group-map', {
      entityType: 'group',
      recordId: 'local-group-map',
    });
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'group',
      { id: 'local-group-map', name: 'Trip', currency: 'INR' },
      groupWrite,
    );
    await repo.markSynced(userId, groupWrite.localId, 'group', 'local-group-map', {
      serverId: 'cloud-group-map',
      revision: '1',
      updatedAt: 10,
    });
    await repo.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'cloud-expense-map',
        groupId: 'cloud-group-map',
        title: 'Dinner',
        amountMinor: 2500n,
        currency: 'INR',
        status: 'posted',
        occurredAt: 20,
      },
    ]);

    expect(await repo.readGroupRange(userId, 'local-group-map', 0, 30)).toMatchObject({
      transactions: [{ groupId: 'local-group-map', title: 'Dinner' }],
    });
  });

  it('queues group expense edits, deletes and payment undos with optimistic balances', async () => {
    const userId = 'user-expense-edit';
    const group = { _id: 'cloud-group', currency: 'USD' };
    await repo.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'cloud-dinner',
        groupId: 'cloud-group',
        accountId: 'cloud-account',
        ownerId: userId,
        title: 'Dinner',
        amountMinor: 100n,
        currency: 'USD',
        type: 'expense',
        status: 'posted',
        occurredAt: 1,
        version: 2,
      },
    ]);
    await repo.upsertCloudPage(userId, 'expensePayer', [
      { _id: 'payer-alice', transactionId: 'cloud-dinner', userId: 'alice', amountMinor: 100n },
    ]);
    await repo.upsertCloudPage(userId, 'expenseParticipant', [
      { _id: 'part-alice', transactionId: 'cloud-dinner', userId: 'alice', amountMinor: 50n },
      { _id: 'part-bob', transactionId: 'cloud-dinner', userId: 'bob', amountMinor: 50n },
    ]);
    await repo.upsertCloudPage(userId, 'settlement', [
      {
        _id: 'cloud-payment',
        groupId: 'cloud-group',
        fromUserId: 'bob',
        toUserId: 'alice',
        amountMinor: 50n,
        currency: 'USD',
        occurredAt: 2,
      },
    ]);
    const commit = (plan: QueuedWritePlan, clientMutationId: string) =>
      commitLocalWrite(userId, plan.entityType, plan.operation, plan.record, plan.payload, {
        recordId: plan.recordId,
        clientMutationId,
        deviceId: 'device-test',
        dependencies: plan.dependencies,
        relatedRecords: plan.relatedRecords,
        removedRecords: plan.removedRecords,
      });
    const balances = async () =>
      projectGroupBalances(
        group,
        await repo.readLocal(userId, 'transaction'),
        await repo.readLocal(userId, 'expensePayer'),
        await repo.readLocal(userId, 'expenseParticipant'),
        await repo.readLocal(userId, 'settlement'),
      ).balances;
    expect(await balances()).toEqual({ alice: 0n, bob: 0n });

    const [transaction] = await repo.readLocal(userId, 'transaction');
    await commit(
      planExpenseUpdate({
        transaction: transaction!,
        payerRows: await repo.readLocal(userId, 'expensePayer'),
        participantRows: await repo.readLocal(userId, 'expenseParticipant'),
        title: 'Dinner',
        amountMinor: 90n,
        currency: 'USD',
        occurredAt: 1,
        participants: [
          { userId: 'alice', amountMinor: 30n, method: 'equal' },
          { userId: 'carol', amountMinor: 30n, method: 'equal' },
          { userId: 'dave', amountMinor: 30n, method: 'equal' },
        ],
        payers: [{ userId: 'alice', amountMinor: 90n }],
      }),
      'edit-dinner',
    );
    expect(await balances()).toEqual({ alice: 10n, bob: 50n, carol: -30n, dave: -30n });
    const participants = await repo.readLocal(userId, 'expenseParticipant');
    expect(participants.map((row) => row.userId).sort()).toEqual(['alice', 'carol', 'dave']);
    const edit = (await repo.listOutbox(userId)).find(
      (entry) => entry.operation === 'group.updateExpense',
    );
    expect(edit?.operation).toBe('group.updateExpense');
    expect(deserializeLocalValue<Record<string, unknown>>(edit!.payload)).toMatchObject({
      transactionId: 'cloud-dinner',
      expectedVersion: 2,
    });

    const [edited] = await repo.readLocal(userId, 'transaction');
    expect(edited).toMatchObject({ version: 3 });
    await commit(planExpenseDelete(edited!, userId, 5), 'delete-dinner');
    expect(await balances()).toEqual({ alice: -50n, bob: 50n });
    const [payment] = await repo.readLocal(userId, 'settlement');
    await commit(planSettlementRemoval(payment!, userId), 'undo-payment');
    expect(await balances()).toEqual({});

    // A rejected edit is stored with a readable reason instead of the raw Convex error.
    const results = await syncOutbox(userId, await repo.listOutbox(userId), async () => {
      throw new Error(
        '[CONVEX M(groups/mutations:updateExpense)] Server Error Uncaught Error: INSUFFICIENT_PERMISSION',
      );
    });
    expect(results[0]?.status).toBe('failed');
    const failed = (await repo.listOutbox(userId)).find(
      (entry) => entry.operation === 'group.updateExpense',
    );
    expect(failed?.lastError).toBe('You no longer have permission to make this change.');
  });

  it('applies only bulk-read echoes from their batch and preserves other dirty notification edits', async () => {
    const userId = 'user-bulk-notification-read';
    const notifications = [
      {
        _id: 'cloud-notification-a',
        clientId: 'local-notification-a',
        recipientId: userId,
        type: 'social',
        title: 'A',
        body: 'A',
        createdAt: 10,
      },
      {
        _id: 'cloud-notification-b',
        clientId: 'local-notification-b',
        recipientId: userId,
        type: 'social',
        title: 'B',
        body: 'B',
        createdAt: 9,
      },
      {
        _id: 'cloud-notification-c',
        clientId: 'local-notification-c',
        recipientId: userId,
        type: 'social',
        title: 'C',
        body: 'C',
        createdAt: 8,
      },
    ];
    await repo.applyCloudChanges(
      userId,
      notifications.map((document, index) => ({
        entityType: 'notification' as const,
        documentId: document._id,
        revision: String(index + 1),
        updatedAt: index + 1,
        document,
      })),
      'notification-seed',
    );
    const localNotifications = await repo.readLocal<Record<string, unknown>>(
      userId,
      'notification',
    );
    const localNotificationA = localNotifications.find(
      (record) => record.id === 'local-notification-a',
    )!;
    const localNotificationB = localNotifications.find(
      (record) => record.id === 'local-notification-b',
    )!;
    const batch = createOutboxEntry(
      'notification.markAllRead',
      { before: 10 },
      'notification-read-batch',
      { entityType: 'notification', recordId: 'local-notification-a' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'notification',
      { ...localNotificationA, readAt: 50 },
      batch,
      [
        {
          entityType: 'notification',
          record: { ...localNotificationB, readAt: 50 },
        },
      ],
    );
    const unrelated = createOutboxEntry(
      'notification.remove',
      { notificationId: 'cloud-notification-b' },
      'notification-remove-b',
      { entityType: 'notification', recordId: 'local-notification-b' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'notification',
      {
        ...localNotificationB,
        id: 'local-notification-b',
        title: 'Locally edited title',
        readAt: 50,
        deletedAt: 60,
      },
      unrelated,
    );

    const echoes = notifications.slice(0, 2).map((document, index) => ({
      entityType: 'notification' as const,
      documentId: document._id,
      revision: String(index + 4),
      updatedAt: index + 4,
      clientMutationId: 'notification-read-batch',
      document: { ...document, readAt: 50 },
    }));
    await repo.applyCloudChanges(userId, echoes, 'notification-echo-1');
    await repo.applyCloudChanges(userId, echoes, 'notification-echo-2');
    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'notification',
          documentId: 'cloud-notification-a',
          revision: '6',
          updatedAt: 6,
          document: { ...notifications[0], readAt: undefined, title: 'Changed elsewhere' },
        },
      ],
      'notification-later-edit',
    );
    const local = await repo.readLocal<Record<string, unknown>>(userId, 'notification');
    expect(local.find((record) => record.id === 'local-notification-a')).toMatchObject({
      id: 'local-notification-a',
      cloudId: 'cloud-notification-a',
      title: 'Changed elsewhere',
    });
    expect(local.find((record) => record.id === 'local-notification-a')?.readAt).toBeUndefined();
    expect(local.find((record) => record.id === 'local-notification-b')).toMatchObject({
      id: 'local-notification-b',
      cloudId: 'cloud-notification-b',
      title: 'Locally edited title',
      deletedAt: 60,
    });
    const untouched = local.find((record) => record.id === 'local-notification-c');
    expect(untouched).toMatchObject({
      id: 'local-notification-c',
      cloudId: 'cloud-notification-c',
    });
    expect(untouched?.readAt).toBeUndefined();
    expect(await repo.readConflicts(userId)).toEqual([]);
  });

  it('resumes pulls by revision and flags cursors saved by older versions', () => {
    expect(pullStart(null)).toEqual({ kind: 'revision', afterRevision: 0n });
    expect(pullStart(revisionCursor(42n))).toEqual({ kind: 'revision', afterRevision: 42n });
    expect(pullStart(revisionCursor('7'))).toEqual({ kind: 'revision', afterRevision: 7n });
    // Convex cursors (including the past-the-end one a finished page returns) need a resnapshot.
    expect(pullStart('_end_cursor')).toEqual({ kind: 'legacy' });
    expect(pullStart('revision:abc')).toEqual({ kind: 'legacy' });
  });

  it('drops a default the server rejects for an archived record and forgets it locally', async () => {
    const userId = 'user-rejected-default';
    await repo.upsertCloudPage(userId, 'profile', [{ _id: userId, displayName: 'Owner' }]);
    const [profile] = await repo.readLocal(userId, 'profile');
    await commitLocalWrite(
      userId,
      'profile',
      'user.defaultAccount',
      { ...profile, defaultAccountId: 'archived-account' },
      { accountId: 'archived-account' },
      { recordId: userId },
    );
    await commitLocalWrite(
      userId,
      'profile',
      'user.defaultCategory',
      { ...(await repo.readLocal(userId, 'profile'))[0], defaultIncomeCategoryId: 'gone' },
      { transactionType: 'income', categoryId: 'gone' },
      { recordId: userId },
    );
    const results = await syncOutbox(userId, await repo.listOutbox(userId), async (entry) => {
      const code =
        entry.operation === 'user.defaultAccount' ? 'INVALID_ACCOUNT' : 'INVALID_CATEGORY';
      throw new Error(`[CONVEX M(users/mutations)] Server Error Uncaught Error: ${code}`);
    });
    expect(results.map((result) => result.status)).toEqual(['dropped', 'dropped']);
    expect((await repo.listOutbox(userId)).every((entry) => entry.status === 'synced')).toBe(true);
    expect((await repo.getLocalSyncStatus(userId)).failed).toBe(0);
    const [cleared] = await repo.readLocal(userId, 'profile');
    expect(cleared?.defaultAccountId).toBeUndefined();
    expect(cleared?.defaultIncomeCategoryId).toBeUndefined();
    expect(cleared?.displayName).toBe('Owner');
  });

  it('keeps a newer default and other failures when a queued default is rejected', async () => {
    const userId = 'user-rejected-default-newer';
    await repo.upsertCloudPage(userId, 'profile', [{ _id: userId, defaultAccountId: 'newer' }]);
    const entry = createOutboxEntry(
      'user.defaultAccount',
      { accountId: 'archived-account' },
      'default-account-rejected',
      { entityType: 'profile', recordId: userId },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'profile',
      { id: userId, _id: userId, defaultAccountId: 'newer' },
      entry,
    );
    await syncOutbox(userId, [entry], async () => {
      throw new Error('Uncaught Error: INVALID_ACCOUNT');
    });
    expect((await repo.readLocal(userId, 'profile'))[0]?.defaultAccountId).toBe('newer');
    expect((await repo.listOutbox(userId))[0]?.status).toBe('synced');

    // Only the matching code for a default operation is permanent.
    const other = { operation: 'user.defaultAccount', payload: '{"accountId":"a"}' };
    expect(rejectedDefault(other, new Error('Network request failed'))).toBeNull();
    expect(rejectedDefault(other, new Error('INVALID_CATEGORY'))).toBeNull();
    expect(
      rejectedDefault(
        { operation: 'transaction.create', payload: '{"accountId":"a"}' },
        new Error('INVALID_ACCOUNT'),
      ),
    ).toBeNull();
    expect(rejectedDefault(other, new Error('INVALID_ACCOUNT'))).toEqual({
      field: 'defaultAccountId',
      id: 'a',
    });
  });

  it('transitions transient failures to failed after MAX_TRANSIENT_RETRIES and materializes TRANSACTION_CHANGED conflicts', async () => {
    const userId = 'user-sync-recovery';
    let now = 3_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const cappedEntry = createOutboxEntry(
      'transaction.create',
      { title: 'Capped tx', amountMinor: 500n },
      'mut-mobile-capped',
      { entityType: 'transaction', recordId: 'local-capped' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      { id: 'local-capped', title: 'Capped tx', occurredAt: now, amountMinor: 500n },
      cappedEntry,
    );

    for (let attempt = 1; attempt <= MAX_TRANSIENT_RETRIES; attempt += 1) {
      const current = (await repo.listOutbox(userId)).find(
        (entry) => entry.localId === cappedEntry.localId,
      )!;
      await syncOutbox(userId, [current], async () => {
        throw new Error('503 Service Unavailable');
      });
      const after = (await repo.listOutbox(userId)).find(
        (entry) => entry.localId === cappedEntry.localId,
      )!;
      if (attempt < MAX_TRANSIENT_RETRIES) {
        expect(after.status).toBe('pending');
        now = (after.nextRetryAt ?? now) + 1;
      } else {
        expect(after.status).toBe('failed');
        expect(after.nextRetryAt).toBeUndefined();
      }
    }

    // TRANSACTION_CHANGED creates an unresolved conflict row matching status.conflicts
    await repo.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'cloud-mobile-conflict',
        title: 'Airport taxi',
        amountMinor: 4000n,
        occurredAt: 100,
        version: 1,
        updatedAt: 100,
      },
    ]);
    const conflictEntry = createOutboxEntry(
      'transaction.update',
      { id: 'cloud-mobile-conflict', amountMinor: 4850n, expectedVersion: 1 },
      'mut-mobile-conflict',
      { entityType: 'transaction', recordId: 'cloud-mobile-conflict' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'cloud-mobile-conflict',
        _id: 'cloud-mobile-conflict',
        title: 'Airport taxi',
        amountMinor: 4850n,
        occurredAt: 100,
        version: 1,
      },
      conflictEntry,
    );
    await syncOutbox(
      userId,
      [conflictEntry],
      async () => {
        throw Object.assign(new Error('TRANSACTION_CHANGED'), {
          data: { code: 'TRANSACTION_CHANGED' },
        });
      },
      {
        resolveConflictRecord: async () => ({
          _id: 'cloud-mobile-conflict',
          title: 'Airport taxi',
          amountMinor: 4500n,
          occurredAt: 100,
          version: 2,
          updatedAt: 200,
        }),
      },
    );

    const status = await repo.getLocalSyncStatus(userId);
    const unresolved = (await repo.readConflicts(userId)).filter((c) => c.resolvedAt === null);
    expect(status.conflicts).toBe(1);
    expect(unresolved).toHaveLength(1);
    expect(unresolved[0]).toMatchObject({
      entityType: 'transaction',
      recordId: 'cloud-mobile-conflict',
      localRecord: expect.objectContaining({ amountMinor: 4850n }),
      cloudRecord: expect.objectContaining({ amountMinor: 4500n, version: 2 }),
    });

    await repo.resolveConflict(userId, unresolved[0]!.id, 'local');
    const requeued = (await repo.listOutbox(userId)).find(
      (entry) => entry.localId === conflictEntry.localId,
    );
    expect(requeued?.status).toBe('pending');
    expect(
      requeued ? deserializeLocalValue<{ expectedVersion?: number }>(requeued.payload) : undefined,
    ).toMatchObject({ expectedVersion: 2 });
  });

  it('discards failed edits by restoring last cloud state and discards failed creates by deleting local record', async () => {
    const userId = 'user-mobile-discard';
    await repo.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'cloud-edit-1',
        title: 'Cloud original',
        amountMinor: 2500n,
        occurredAt: 50,
        updatedAt: 50,
      },
    ]);
    const editEntry = createOutboxEntry(
      'transaction.update',
      { id: 'cloud-edit-1', title: 'Bad local edit', amountMinor: 9900n },
      'mut-mobile-discard-edit',
      { entityType: 'transaction', recordId: 'cloud-edit-1' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'cloud-edit-1',
        _id: 'cloud-edit-1',
        title: 'Bad local edit',
        amountMinor: 9900n,
        occurredAt: 50,
      },
      editEntry,
    );
    await syncOutbox(userId, [editEntry], async () => {
      throw Object.assign(new Error('INVALID_ACCOUNT'), { data: { code: 'INVALID_ACCOUNT' } });
    });
    expect((await repo.getLocalSyncStatus(userId)).failed).toBe(1);

    await repo.discardFailedEntry(userId, editEntry.localId);
    expect((await repo.getLocalSyncStatus(userId)).failed).toBe(0);
    expect(await repo.getLocalRecord(userId, 'transaction', 'cloud-edit-1')).toMatchObject({
      title: 'Cloud original',
      amountMinor: 2500n,
    });

    const createEntry = createOutboxEntry(
      'transaction.create',
      { title: 'Local only tx', amountMinor: 1200n },
      'mut-mobile-discard-create',
      { entityType: 'transaction', recordId: 'local-only-discard' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      { id: 'local-only-discard', title: 'Local only tx', amountMinor: 1200n, occurredAt: 60 },
      createEntry,
    );
    await syncOutbox(userId, [createEntry], async () => {
      throw Object.assign(new Error('INVALID_AMOUNT'), { data: { code: 'INVALID_AMOUNT' } });
    });
    expect((await repo.getLocalSyncStatus(userId)).failed).toBe(1);

    await repo.discardFailedEntry(userId, createEntry.localId);
    expect((await repo.getLocalSyncStatus(userId)).failed).toBe(0);
    expect(await repo.getLocalRecord(userId, 'transaction', 'local-only-discard')).toBeNull();
  });

  it('creates sync indexes on fresh and version 5 upgraded databases without re-running v5 backfill', async () => {
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    const expectedIndexes = [
      'conflicts_user_entity_record_resolved',
      'groups_user_cloud',
      'outbox_user_entity_record_status',
      'transactions_user_cloud',
    ];
    const readSyncIndexes = () =>
      db
        .getAllSync<{ name: string }>(
          `SELECT name FROM sqlite_master
           WHERE type = 'index'
             AND name IN (
               'transactions_user_cloud',
               'groups_user_cloud',
               'outbox_user_entity_record_status',
               'conflicts_user_entity_record_resolved'
             )
           ORDER BY name`,
        )
        .map((row) => row.name);

    expect(db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(6);
    expect(readSyncIndexes()).toEqual(expectedIndexes);

    const upgradeUserId = 'user-v5-upgrade';
    try {
      db.execSync(`
        DROP INDEX IF EXISTS transactions_user_cloud;
        DROP INDEX IF EXISTS groups_user_cloud;
        DROP INDEX IF EXISTS outbox_user_entity_record_status;
        DROP INDEX IF EXISTS conflicts_user_entity_record_resolved;
      `);
      db.runSync(
        'INSERT INTO accounts (userId, id, cloudId, payload) VALUES (?, ?, ?, ?)',
        upgradeUserId,
        'local-v5-sentinel',
        'cloud-v5-sentinel',
        JSON.stringify({ id: 'local-v5-sentinel', cloudId: 'cloud-v5-sentinel', name: 'Local' }),
      );
      db.runSync(
        'INSERT INTO accounts (userId, id, cloudId, payload) VALUES (?, ?, ?, ?)',
        upgradeUserId,
        'cloud-v5-sentinel',
        'cloud-v5-sentinel',
        JSON.stringify({ id: 'cloud-v5-sentinel', cloudId: 'cloud-v5-sentinel', name: 'Remote' }),
      );
      db.execSync('PRAGMA user_version = 5');
      expect(readSyncIndexes()).toEqual([]);

      await initializeLocalDatabase();

      expect(db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(
        6,
      );
      expect(readSyncIndexes()).toEqual(expectedIndexes);
      expect(
        db.getFirstSync<{ localId: string }>(
          `SELECT localId FROM idMappings
           WHERE userId = ? AND entityType = 'account' AND cloudId = ?`,
          upgradeUserId,
          'cloud-v5-sentinel',
        ),
      ).toBeNull();
      expect(
        db.getFirstSync<{ count: number }>(
          'SELECT COUNT(*) AS count FROM accounts WHERE userId = ?',
          upgradeUserId,
        )?.count,
      ).toBe(2);
    } finally {
      db.runSync('DELETE FROM accounts WHERE userId = ?', upgradeUserId);
      db.runSync('DELETE FROM idMappings WHERE userId = ?', upgradeUserId);
      db.execSync('PRAGMA user_version = 6');
    }
  });

  it('uses indexed SEARCH query plans for sync lookups in upsertCloudPage and applyCloudChanges', async () => {
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    const explain = (sql: string, ...params: (string | number | null | Uint8Array | boolean)[]) =>
      db
        .getAllSync<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...params)
        .map((row) => row.detail)
        .join(' | ');

    const checks: {
      sql: string;
      params: (string | number | null | Uint8Array | boolean)[];
      expectedIndex: string;
    }[] = [
      {
        sql: 'SELECT id FROM transactions WHERE userId = ? AND cloudId = ? AND id <> ? LIMIT 1',
        params: ['u', 'c', 'c'],
        expectedIndex: 'transactions_user_cloud',
      },
      {
        sql: 'SELECT id FROM groups WHERE userId = ? AND cloudId = ? AND id <> ? LIMIT 1',
        params: ['u', 'c', 'c'],
        expectedIndex: 'groups_user_cloud',
      },
      {
        sql: `SELECT 1 FROM outbox WHERE userId = ? AND entityType = ? AND recordId = ?
              AND status IN ('pending', 'failed', 'syncing', 'conflict') LIMIT 1`,
        params: ['u', 'transaction', 'r'],
        expectedIndex: 'outbox_user_entity_record_status',
      },
      {
        sql: `SELECT 1 FROM conflicts WHERE userId = ? AND entityType = ?
              AND recordId = ? AND resolvedAt IS NULL LIMIT 1`,
        params: ['u', 'transaction', 'r'],
        expectedIndex: 'conflicts_user_entity_record_resolved',
      },
      {
        sql: 'SELECT id, payload FROM transactions WHERE userId = ? AND id = ? LIMIT 1',
        params: ['u', 'local-1'],
        expectedIndex: 'sqlite_autoindex_transactions_1',
      },
      {
        sql: 'SELECT id, payload FROM transactions WHERE userId = ? AND cloudId = ? LIMIT 1',
        params: ['u', 'cloud-1'],
        expectedIndex: 'transactions_user_cloud',
      },
      {
        sql: 'SELECT id, payload FROM groups WHERE userId = ? AND id = ? LIMIT 1',
        params: ['u', 'local-1'],
        expectedIndex: 'sqlite_autoindex_groups_1',
      },
      {
        sql: 'SELECT id, payload FROM groups WHERE userId = ? AND cloudId = ? LIMIT 1',
        params: ['u', 'cloud-1'],
        expectedIndex: 'groups_user_cloud',
      },
    ];

    for (const check of checks) {
      const plan = explain(check.sql, ...check.params);
      expect(plan).toContain('SEARCH');
      expect(plan).not.toContain('SCAN');
      expect(plan).toContain(check.expectedIndex);
    }
  });

  it('resolves applyCloudChanges rows via primary key when cloudId is null and via cloudId fallback when unmapped', async () => {
    const userId = 'user-split-or-lookup';
    await initializeLocalDatabase();
    const db = await getLocalDatabase();

    // Case 1: local row with cloudId IS NULL resolves via primary key (userId, id)
    db.runSync(
      `INSERT INTO transactions (userId, id, cloudId, accountId, categoryId, groupId, occurredAt, amountMinor, status, deletedAt, payload)
       VALUES (?, ?, NULL, ?, NULL, NULL, ?, ?, 'posted', NULL, ?)`,
      userId,
      'local-null-cloud',
      'acc-1',
      1000,
      '100',
      JSON.stringify({
        id: 'local-null-cloud',
        accountId: 'acc-1',
        occurredAt: 1000,
        amountMinor: '100',
        status: 'posted',
        note: 'local draft',
      }),
    );

    // Case 2: local row with unmapped localId (no idMappings row) resolves via cloudId fallback
    db.runSync(
      `INSERT INTO transactions (userId, id, cloudId, accountId, categoryId, groupId, occurredAt, amountMinor, status, deletedAt, payload)
       VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, 'posted', NULL, ?)`,
      userId,
      'local-unmapped-id',
      'cloud-unmapped-id',
      'acc-1',
      2000,
      '200',
      JSON.stringify({
        id: 'local-unmapped-id',
        _id: 'cloud-unmapped-id',
        cloudId: 'cloud-unmapped-id',
        accountId: 'acc-1',
        occurredAt: 2000,
        amountMinor: '200',
        status: 'posted',
        note: 'before cloud update',
      }),
    );
    db.runSync(
      `INSERT INTO recordVersions (userId, entityType, recordId, cloudUpdatedAt, clientUpdatedAt, revision)
       VALUES (?, 'transaction', ?, 10, 50, '1')`,
      userId,
      'cloud-unmapped-id',
    );

    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-assigned-id',
          revision: '2',
          updatedAt: 20,
          document: {
            _id: 'cloud-assigned-id',
            clientId: 'local-null-cloud',
            accountId: 'acc-1',
            occurredAt: 1000,
            amountMinor: 150n,
            status: 'posted',
            note: 'synced via pk',
          },
        },
        {
          entityType: 'transaction',
          documentId: 'cloud-unmapped-id',
          revision: '3',
          updatedAt: 30,
          document: {
            _id: 'cloud-unmapped-id',
            accountId: 'acc-1',
            occurredAt: 2000,
            amountMinor: 250n,
            status: 'posted',
            note: 'conflicting cloud update',
          },
        },
      ],
      'revision:3',
    );

    const rows = await repo.readLocal(userId, 'transaction');
    expect(rows.find((row) => row.id === 'local-null-cloud')).toMatchObject({
      id: 'local-null-cloud',
      cloudId: 'cloud-assigned-id',
      note: 'synced via pk',
    });
    // The unmapped row was found via cloudId fallback and recorded as a conflict because local clientUpdatedAt > cloudUpdatedAt.
    const conflicts = await repo.readConflicts(userId);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.recordId).toBe('cloud-unmapped-id');
    expect(conflicts[0]?.localRecord).toMatchObject({
      id: 'local-unmapped-id',
      note: 'before cloud update',
    });
  });

  it('benchmarks upsertCloudPage and applyCloudChanges with and without v6 sync indexes', async () => {
    const userId = 'user-sync-benchmark';
    await initializeLocalDatabase();
    const db = await getLocalDatabase();

    const existingCount = 1500;
    const pageCount = 150;
    db.withTransactionSync(() => {
      for (let i = 0; i < existingCount; i += 1) {
        const id = `bench-tx-${i}`;
        const cloudId = `bench-cloud-tx-${i}`;
        db.runSync(
          `INSERT INTO transactions (userId, id, cloudId, accountId, categoryId, groupId, occurredAt, amountMinor, status, deletedAt, payload)
           VALUES (?, ?, ?, 'acc-1', NULL, NULL, ?, '100', 'posted', NULL, ?)`,
          userId,
          id,
          cloudId,
          1700000000000 + i,
          JSON.stringify({
            id,
            _id: cloudId,
            cloudId,
            accountId: 'acc-1',
            occurredAt: 1700000000000 + i,
            amountMinor: '100',
            status: 'posted',
          }),
        );
        db.runSync(
          `INSERT INTO outbox (localId, userId, operation, payload, clientMutationId, entityType, recordId, createdAt, clientUpdatedAt, retryCount, status)
           VALUES (?, ?, 'transaction.update', '{}', ?, 'transaction', ?, ?, ?, 0, 'synced')`,
          `bench-ob-${i}`,
          userId,
          `bench-mut-${i}`,
          id,
          i,
          i,
        );
        db.runSync(
          `INSERT INTO conflicts (id, userId, entityType, recordId, localPayload, cloudPayload, localUpdatedAt, cloudUpdatedAt, createdAt, resolvedAt)
           VALUES (?, ?, 'transaction', ?, '{}', '{}', ?, ?, ?, ?)`,
          `bench-cf-${i}`,
          userId,
          id,
          i,
          i,
          i,
          i,
        );
      }
    });

    const pageRecords = Array.from({ length: pageCount }, (_, i) => ({
      _id: `bench-cloud-tx-${i * 10}`,
      cloudId: `bench-cloud-tx-${i * 10}`,
      accountId: 'acc-1',
      occurredAt: 1700000000000 + i * 10,
      amountMinor: 250n,
      status: 'posted',
    }));
    const changes = Array.from({ length: pageCount }, (_, i) => ({
      entityType: 'transaction' as const,
      documentId: `bench-cloud-tx-${i * 10 + 1}`,
      revision: String(i + 1),
      updatedAt: 1700000100000 + i,
      document: {
        _id: `bench-cloud-tx-${i * 10 + 1}`,
        cloudId: `bench-cloud-tx-${i * 10 + 1}`,
        accountId: 'acc-1',
        occurredAt: 1700000000000 + i * 10 + 1,
        amountMinor: 300n,
        status: 'posted',
      },
    }));

    try {
      // Measure without v6 indexes (pre-upgrade baseline)
      db.execSync(`
        DROP INDEX IF EXISTS transactions_user_cloud;
        DROP INDEX IF EXISTS groups_user_cloud;
        DROP INDEX IF EXISTS outbox_user_entity_record_status;
        DROP INDEX IF EXISTS conflicts_user_entity_record_resolved;
      `);
      const unindexedUpsertStart = performance.now();
      await repo.upsertCloudPage(userId, 'transaction', pageRecords);
      const unindexedUpsertMs = performance.now() - unindexedUpsertStart;

      const unindexedChangesStart = performance.now();
      await repo.applyCloudChanges(userId, changes, 'revision:150');
      const unindexedChangesMs = performance.now() - unindexedChangesStart;

      // Reset mappings created during the unindexed run so both runs exercise identical lookup paths
      db.runSync('DELETE FROM idMappings WHERE userId = ?', userId);

      // Upgrade to v6 indexes and measure again
      db.execSync('PRAGMA user_version = 5');
      await initializeLocalDatabase();

      const indexedUpsertStart = performance.now();
      await repo.upsertCloudPage(userId, 'transaction', pageRecords);
      const indexedUpsertMs = performance.now() - indexedUpsertStart;

      const indexedChangesStart = performance.now();
      await repo.applyCloudChanges(userId, changes, 'revision:300');
      const indexedChangesMs = performance.now() - indexedChangesStart;

      expect(unindexedUpsertMs).toBeGreaterThan(0);
      expect(unindexedChangesMs).toBeGreaterThan(0);
      expect(indexedUpsertMs).toBeLessThan(unindexedUpsertMs);
      expect(indexedChangesMs).toBeLessThan(unindexedChangesMs);
    } finally {
      db.execSync('PRAGMA user_version = 5');
      await initializeLocalDatabase();
    }
  });
  it('notifies only matching entity and syncStatus subscribers on single-entity local writes', async () => {
    const userId = 'user-mobile-scoped-notify';
    const reads: repo.LocalEntity[] = [];
    const entities: repo.LocalEntity[] = [
      'notification',
      'category',
      'transaction',
      'account',
      'budget',
      'goal',
      'recurringRule',
      'settings',
    ];
    let syncStatusCalls = 0;
    let wildcardCalls = 0;
    const pendingReads: Promise<unknown>[] = [];

    const unsubscribes = [
      ...entities.map((entity) =>
        repo.subscribeLocalData(userId, () => {
          reads.push(entity);
          pendingReads.push(repo.readLocal(userId, entity));
        }, [entity]),
      ),
      repo.subscribeLocalData(userId, () => {
        syncStatusCalls += 1;
      }, ['syncStatus']),
      repo.subscribeLocalData(userId, () => {
        wildcardCalls += 1;
      }),
    ];

    try {
      await repo.putLocalNotification(userId, 'due-1', {
        type: 'recurring',
        title: 'Rent due',
        createdAt: 1000,
      });
      await Promise.all(pendingReads);
      expect(reads).toEqual(['notification']);
      expect(syncStatusCalls).toBe(0);
      expect(wildcardCalls).toBe(1);

      reads.length = 0;
      pendingReads.length = 0;
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'category',
        { id: 'cat-scoped-1', name: 'Groceries' },
        createOutboxEntry('category.create', { name: 'Groceries' }, 'mobile-scoped-cat-1'),
      );
      await Promise.all(pendingReads);
      expect(reads).toEqual(['category']);
      expect(syncStatusCalls).toBe(1);
      expect(wildcardCalls).toBe(2);
    } finally {
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
  });

  it('includes relatedRecords and removedRecords scopes on applyLocalMutationAndEnqueue', async () => {
    const userId = 'user-mobile-scoped-related';
    const fired: repo.LocalChangeScope[] = [];
    const scopes: repo.LocalChangeScope[] = [
      'transaction',
      'expensePayer',
      'expenseParticipant',
      'account',
      'syncStatus',
    ];
    const unsubscribes = scopes.map((scope) =>
      repo.subscribeLocalData(userId, () => fired.push(scope), [scope]),
    );

    try {
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'transaction',
        {
          id: 'txn-mobile-split-1',
          accountId: 'acc-1',
          occurredAt: 100,
          amountMinor: 100n,
          status: 'posted',
        },
        createOutboxEntry(
          'group.updateExpense',
          { transactionId: 'txn-mobile-split-1' },
          'mobile-scoped-split-1',
        ),
        [
          {
            entityType: 'expensePayer',
            record: {
              transactionId: 'txn-mobile-split-1',
              memberId: 'alice',
              amountMinor: 100n,
            },
          },
        ],
        false,
        [
          {
            entityType: 'expenseParticipant',
            record: {
              transactionId: 'txn-mobile-split-1',
              memberId: 'bob',
              amountMinor: 50n,
            },
          },
        ],
      );
      expect(fired).toEqual(['transaction', 'expensePayer', 'expenseParticipant', 'syncStatus']);
    } finally {
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
  });

  it('invokes recurring notification subscribers only for settings and recurringRule writes', async () => {
    const userId = 'user-mobile-recurring-scope';
    let reconcileCalls = 0;
    const unsubscribe = repo.subscribeLocalData(userId, () => {
      reconcileCalls += 1;
    }, ['settings', 'recurringRule']);

    try {
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'transaction',
        {
          id: 'txn-no-reconcile',
          accountId: 'acc-1',
          occurredAt: 100,
          amountMinor: 50n,
          status: 'posted',
        },
        createOutboxEntry('transaction.create', { amountMinor: 50n }, 'no-reconcile-txn'),
      );
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'account',
        { id: 'acc-no-reconcile', name: 'Wallet' },
        createOutboxEntry('account.create', { name: 'Wallet' }, 'no-reconcile-acc'),
      );
      expect(reconcileCalls).toBe(0);

      await repo.applyLocalMutationAndEnqueue(
        userId,
        'settings',
        { id: 'cloud', notificationPreferences: { recurring: true } },
        createOutboxEntry(
          'settings.update',
          { notificationPreferences: { recurring: true } },
          'reconcile-settings',
        ),
      );
      expect(reconcileCalls).toBe(1);

      await repo.applyLocalMutationAndEnqueue(
        userId,
        'recurringRule',
        { id: 'rule-1', title: 'Rent' },
        createOutboxEntry('recurringRule.create', { title: 'Rent' }, 'reconcile-rule'),
      );
      expect(reconcileCalls).toBe(2);
    } finally {
      unsubscribe();
    }
  });

  it('benchmarks scoped vs unscoped fan-out across 17 home-tab-like subscribers', async () => {
    const userId = 'user-mobile-benchmark';
    const homeEntities: repo.LocalEntity[] = [
      'profile',
      'settings',
      'account',
      'accountMember',
      'category',
      'transaction',
      'group',
      'groupMember',
      'expensePayer',
      'expenseParticipant',
      'settlement',
      'budget',
      'goal',
      'recurringRule',
      'notification',
    ];
    for (const entityType of homeEntities) {
      await repo.upsertCloudPage(
        userId,
        entityType,
        Array.from({ length: 20 }, (_, index) => ({
          _id: `${entityType}-${index}`,
          id: `${entityType}-${index}`,
          accountId: 'account-0',
          memberId: `member-${index}`,
          groupId: 'group-0',
          transactionId: `transaction-${index}`,
          occurredAt: index + 1,
          createdAt: index + 1,
          amountMinor: 100n,
          status: 'posted',
        })),
      );
    }

    const runScenario = async (scoped: boolean) => {
      let readCount = 0;
      let pending: Promise<unknown>[] = [];
      const unsubscribes = [
        ...homeEntities.map((entity) =>
          repo.subscribeLocalData(
            userId,
            () => {
              readCount += 1;
              pending.push(repo.readLocal(userId, entity));
            },
            scoped ? [entity] : ['*'],
          ),
        ),
        repo.subscribeLocalData(
          userId,
          () => {
            readCount += 1;
            pending.push(repo.getLocalSyncStatus(userId));
          },
          scoped ? ['syncStatus'] : ['*'],
        ),
        repo.subscribeLocalData(
          userId,
          () => {
            readCount += 1;
            pending.push(repo.readLocal(userId, 'recurringRule'));
          },
          scoped ? ['settings', 'recurringRule'] : ['*'],
        ),
      ];
      try {
        const startedAt = performance.now();
        for (let index = 0; index < 10; index += 1) {
          pending = [];
          await repo.applyLocalMutationAndEnqueue(
            userId,
            'category',
            { id: `cat-bench-${index}`, name: `Category ${index}` },
            createOutboxEntry(
              'category.create',
              { name: `Category ${index}` },
              `mobile-bench-${scoped}-${index}`,
            ),
          );
          await Promise.all(pending);
        }
        return { readCount, durationMs: performance.now() - startedAt };
      } finally {
        for (const unsubscribe of unsubscribes) unsubscribe();
      }
    };

    const unscoped = await runScenario(false);
    const scoped = await runScenario(true);

    expect(unscoped.readCount).toBe(170);
    expect(scoped.readCount).toBe(20);
    expect(scoped.durationMs).toBeLessThan(unscoped.durationMs);
  });

  it('uses outbox_user_status_created in listActiveOutbox and skips synced rows', async () => {
    const userId = 'user-active-outbox-index';
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    db.withTransactionSync(() => {
      const insert = (localId: string, status: string, createdAt: number, owner = userId) => {
        db.runSync(
          `INSERT INTO outbox
             (localId, userId, operation, payload, clientMutationId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, '[]', ?)`,
          localId,
          owner,
          'transaction.create',
          '{}',
          `mut-${localId}`,
          createdAt,
          createdAt,
          status,
        );
      };
      insert('synced-old', 'synced', 10);
      insert('pending-b', 'pending', 200);
      insert('failed-a', 'failed', 100);
      insert('pending-a', 'pending', 200);
      insert('syncing-a', 'syncing', 150);
      insert('conflict-a', 'conflict', 50);
      insert('other-user-pending', 'pending', 1, 'other-user');
    });

    const plan = db.getAllSync<{ detail: string }>(
      `EXPLAIN QUERY PLAN
       SELECT * FROM outbox
       WHERE userId = ? AND status IN ('pending', 'syncing', 'failed', 'conflict')
       ORDER BY createdAt, localId`,
      userId,
    );
    expect(plan.some((row) => row.detail.includes('outbox_user_status_created'))).toBe(true);

    const active = await repo.listActiveOutbox(userId);
    expect(active.map((entry) => [entry.localId, entry.status])).toEqual([
      ['conflict-a', 'conflict'],
      ['failed-a', 'failed'],
      ['syncing-a', 'syncing'],
      ['pending-a', 'pending'],
      ['pending-b', 'pending'],
    ]);
  });

  it('syncs a 25-item reverse dependency chain with 5,000 synced rows in one pass with O(batch) scans', async () => {
    const userId = 'user-reverse-chain-5k';
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    db.withTransactionSync(() => {
      for (let i = 0; i < 5000; i += 1) {
        db.runSync(
          `INSERT INTO outbox
             (localId, userId, operation, payload, clientMutationId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, '[]', 'synced')`,
          `m-hist-${String(i).padStart(5, '0')}`,
          userId,
          'transaction.create',
          '{}',
          `m-hist-mut-${i}`,
          i + 1,
          i + 1,
        );
      }
      for (let idx = 24; idx >= 0; idx -= 1) {
        const recordId = `m-chain-rec-${idx}`;
        const localId = `m-chain-outbox-${String(24 - idx).padStart(2, '0')}`;
        const createdAt = 10000 + (24 - idx);
        db.runSync(
          `INSERT INTO accounts (userId, id, cloudId, payload) VALUES (?, ?, NULL, ?)`,
          userId,
          recordId,
          JSON.stringify({ id: recordId, name: `Account ${idx}` }),
        );
        db.runSync(
          `INSERT INTO outbox
             (localId, userId, operation, payload, clientMutationId, entityType, recordId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending')`,
          localId,
          userId,
          'account.create',
          JSON.stringify({
            name: `Account ${idx}`,
            parentId: idx > 0 ? `m-chain-rec-${idx - 1}` : undefined,
          }),
          `m-chain-mut-${idx}`,
          'account',
          recordId,
          createdAt,
          createdAt,
          JSON.stringify(idx > 0 ? [`account:m-chain-rec-${idx - 1}`] : []),
        );
      }
    });

    let syncOutboxScannedRows = 0;
    const origGetAllSync = db.getAllSync.bind(db);
    const origGetFirstSync = db.getFirstSync.bind(db);
    const getAllSpy = vi.spyOn(db, 'getAllSync').mockImplementation((source, ...params) => {
      const rows = origGetAllSync(source, ...params);
      if (
        /FROM\s+outbox/i.test(source) &&
        !/SELECT\s+localId,\s+payload,\s+dependencies/i.test(source)
      ) {
        syncOutboxScannedRows += rows.length;
      }
      return rows;
    });
    const getFirstSpy = vi.spyOn(db, 'getFirstSync').mockImplementation((source, ...params) => {
      const row = origGetFirstSync(source, ...params);
      if (/FROM\s+outbox/i.test(source)) {
        syncOutboxScannedRows += row ? 1 : 0;
      }
      return row;
    });

    const sentOrder: string[] = [];
    const rewrittenParents: (string | undefined)[] = [];
    try {
      const active = await repo.listActiveOutbox(userId);
      const results = await syncOutbox(userId, active, async (entry) => {
        sentOrder.push(entry.recordId!);
        const parsed = deserializeLocalValue<{ parentId?: string }>(entry.payload);
        rewrittenParents.push(parsed.parentId);
        return {
          serverId: `cloud-${entry.recordId}`,
          revision: String(sentOrder.length),
          updatedAt: 20000 + sentOrder.length,
        };
      });

      expect(results).toHaveLength(25);
      expect(results.every((item) => item.status === 'synced')).toBe(true);
      expect(sentOrder).toEqual(Array.from({ length: 25 }, (_, i) => `m-chain-rec-${i}`));
      expect(rewrittenParents[0]).toBeUndefined();
      expect(rewrittenParents[1]).toBe('cloud-m-chain-rec-0');
      expect(rewrittenParents[24]).toBe('cloud-m-chain-rec-23');
      expect(syncOutboxScannedRows).toBeLessThan(100);
    } finally {
      getAllSpy.mockRestore();
      getFirstSpy.mockRestore();
    }
  });

  it('prunes old synced outbox rows while preserving notification.markAllRead echo and clientMutationId dedup', async () => {
    const userId = 'user-prune-echo';
    const now = Date.now();
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    db.withTransactionSync(() => {
      for (let i = 0; i < 20; i += 1) {
        db.runSync(
          `INSERT INTO outbox
             (localId, userId, operation, payload, clientMutationId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, '[]', 'synced')`,
          `old-synced-${i}`,
          userId,
          'transaction.create',
          '{}',
          `old-mut-${i}`,
          now - 10 * 60 * 1000 + i,
          now - 10 * 60 * 1000 + i,
        );
      }
      // Recent bulk-read synced entry within retention window
      db.runSync(
        `INSERT INTO outbox
           (localId, userId, operation, payload, clientMutationId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, '[]', 'synced')`,
        'recent-bulk-read',
        userId,
        'notification.markAllRead',
        '{}',
        'bulk-read-mut-1',
        now - 1000,
        now - 1000,
      );
      // Separate pending notification write on notif-1 so bulkReadEcho keeps local state
      db.runSync(
        `INSERT INTO notifications (userId, id, createdAt, payload)
         VALUES (?, ?, ?, ?)`,
        userId,
        'notif-1',
        now,
        JSON.stringify({ id: 'notif-1', _id: 'notif-1', readAt: null, title: 'Local' }),
      );
      db.runSync(
        `INSERT INTO outbox
           (localId, userId, operation, payload, clientMutationId, entityType, recordId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', 'pending')`,
        'pending-notif-1',
        userId,
        'notification.markRead',
        '{}',
        'notif-mut-1',
        'notification',
        'notif-1',
        now - 500,
        now - 500,
      );
    });

    // Post-flush prune deletes old synced rows while keeping recent bulk-read row
    const deleted = await repo.pruneSyncedOutbox(userId, {
      olderThanMs: 5 * 60 * 1000,
      maxRetained: 10,
      now,
    });
    expect(deleted).toBe(20);

    // Recent bulk-read echo is still detected by applyCloudChanges
    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'notification',
          documentId: 'notif-1',
          revision: '10',
          updatedAt: now + 100,
          clientMutationId: 'bulk-read-mut-1',
          document: { _id: 'notif-1', readAt: now + 100, title: 'Echo' },
        },
      ],
      'rev:10',
    );
    const notif = await repo.getLocalRecord(userId, 'notification', 'notif-1');
    expect(notif?.title).toBe('Local');

    // Recent clientMutationId deduplication still prevents duplicate enqueue
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      { id: 'acc-dup', name: 'Duplicate' },
      createOutboxEntry('account.create', { name: 'Duplicate' }, 'bulk-read-mut-1'),
    );
    expect(await repo.getLocalRecord(userId, 'account', 'acc-dup')).toBeNull();
  });

  it('preserves durable receipts so replaying an acknowledged clientMutationId after pruning does not reapply the mutation', async () => {
    const userId = 'user-prune-receipts';
    const otherUserId = 'user-prune-receipts-other';
    const createdNow = Date.now();
    const pruneNow = createdNow + 10 * 60 * 1000;
    const expiredMutationId = 'stable-expired-mut-1';
    const excessMutationId = 'stable-excess-mut-1';
    const prunedBulkReadId = 'stable-pruned-bulk-read-1';

    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      { id: 'acc-original', name: 'Original Checking' },
      createOutboxEntry('account.create', { name: 'Original Checking' }, expiredMutationId, {
        entityType: 'account',
        recordId: 'acc-original',
      }),
    );
    const [firstEntry] = await repo.listOutbox(userId);
    await repo.markSynced(userId, firstEntry!.localId, 'account', 'acc-original', {
      serverId: 'cloud-acc-1',
      revision: '1',
      updatedAt: createdNow,
    });

    // Also seed a recent synced mutation that will be pruned by maxRetained,
    // plus an old synced notification.markAllRead mutation and a newer retained synced row.
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    db.withTransactionSync(() => {
      db.runSync(
        `INSERT INTO outbox
           (localId, userId, operation, payload, clientMutationId, entityType, recordId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', 'synced')`,
        'pruned-bulk-read-row',
        userId,
        'notification.markAllRead',
        '{}',
        prunedBulkReadId,
        'notification',
        'notif-all',
        createdNow,
        createdNow,
      );
      db.runSync(
        `INSERT INTO outbox
           (localId, userId, operation, payload, clientMutationId, entityType, recordId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', 'synced')`,
        'excess-synced-row',
        userId,
        'account.create',
        '{}',
        excessMutationId,
        'account',
        'acc-excess',
        pruneNow - 2000,
        pruneNow - 2000,
      );
      db.runSync(
        `INSERT INTO outbox
           (localId, userId, operation, payload, clientMutationId, entityType, recordId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', 'synced')`,
        'retained-newest-row',
        userId,
        'transaction.create',
        '{}',
        'retained-newest-mut',
        'transaction',
        'tx-newest',
        pruneNow - 1000,
        pruneNow - 1000,
      );
      db.runSync(
        `INSERT INTO notifications (userId, id, createdAt, payload)
         VALUES (?, ?, ?, ?)`,
        userId,
        'notif-pruned-echo',
        pruneNow,
        JSON.stringify({
          id: 'notif-pruned-echo',
          _id: 'notif-pruned-echo',
          readAt: null,
          title: 'Local Unread',
        }),
      );
      db.runSync(
        `INSERT INTO outbox
           (localId, userId, operation, payload, clientMutationId, entityType, recordId, createdAt, clientUpdatedAt, retryCount, dependencies, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', 'pending')`,
        'pending-notif-pruned-echo',
        userId,
        'notification.markRead',
        '{}',
        'notif-pruned-echo-mut',
        'notification',
        'notif-pruned-echo',
        pruneNow - 500,
        pruneNow - 500,
      );
    });

    const deleted = await repo.pruneSyncedOutbox(userId, {
      olderThanMs: 5 * 60 * 1000,
      maxRetained: 1,
      now: pruneNow,
    });
    expect(deleted).toBe(3);
    expect(
      (await repo.listOutbox(userId)).filter((e) => e.status === 'synced').map((e) => e.localId),
    ).toEqual(['retained-newest-row']);

    // Replaying an expired-and-pruned stable clientMutationId must NOT overwrite or enqueue
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      { id: 'acc-original', name: 'Replayed Overwrite' },
      createOutboxEntry('account.create', { name: 'Replayed Overwrite' }, expiredMutationId, {
        entityType: 'account',
        recordId: 'acc-original',
      }),
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      { id: 'acc-replay-new', name: 'Should Not Exist' },
      createOutboxEntry('account.create', { name: 'Should Not Exist' }, expiredMutationId, {
        entityType: 'account',
        recordId: 'acc-replay-new',
      }),
    );
    // Replaying an excess-pruned stable clientMutationId must also be ignored
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      { id: 'acc-excess-replay', name: 'Should Not Exist Either' },
      createOutboxEntry('account.create', { name: 'Should Not Exist Either' }, excessMutationId, {
        entityType: 'account',
        recordId: 'acc-excess-replay',
      }),
    );

    expect((await repo.getLocalRecord(userId, 'account', 'acc-original'))?.name).toBe(
      'Original Checking',
    );
    expect(await repo.getLocalRecord(userId, 'account', 'acc-replay-new')).toBeNull();
    expect(await repo.getLocalRecord(userId, 'account', 'acc-excess-replay')).toBeNull();
    expect(
      (await repo.listActiveOutbox(userId)).filter(
        (e) => e.clientMutationId === expiredMutationId || e.clientMutationId === excessMutationId,
      ),
    ).toHaveLength(0);

    // Delayed cloud echo for a pruned notification.markAllRead still preserves separately dirty local state
    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'notification',
          documentId: 'notif-pruned-echo',
          revision: '11',
          updatedAt: pruneNow + 100,
          clientMutationId: prunedBulkReadId,
          document: { _id: 'notif-pruned-echo', readAt: pruneNow + 100, title: 'Cloud Echo' },
        },
      ],
      'rev:11',
    );
    expect((await repo.getLocalRecord(userId, 'notification', 'notif-pruned-echo'))?.title).toBe(
      'Local Unread',
    );

    // Durable receipts remain strictly scoped per userId
    await repo.applyLocalMutationAndEnqueue(
      otherUserId,
      'account',
      { id: 'acc-other-user', name: 'Other User Account' },
      createOutboxEntry('account.create', { name: 'Other User Account' }, expiredMutationId, {
        entityType: 'account',
        recordId: 'acc-other-user',
      }),
    );
    expect((await repo.getLocalRecord(otherUserId, 'account', 'acc-other-user'))?.name).toBe(
      'Other User Account',
    );
  });

  it('emits syncStatus from recoverInterruptedSync only when syncing rows transition to pending', async () => {
    const userId = 'user-mobile-recover-guard';
    let notifications = 0;
    const unsubscribe = repo.subscribeLocalData(userId, () => {
      notifications += 1;
    }, ['syncStatus']);
    try {
      await repo.recoverInterruptedSync(userId);
      expect(notifications).toBe(0);

      await repo.applyLocalMutationAndEnqueue(
        userId,
        'account',
        { id: 'acc-recover-1', name: 'Checking' },
        createOutboxEntry('account.create', { name: 'Checking' }, 'mobile-recover-1', {
          entityType: 'account',
          recordId: 'acc-recover-1',
        }),
      );
      notifications = 0;
      await repo.recoverInterruptedSync(userId);
      expect(notifications).toBe(0);

      const [entry] = await repo.listOutbox(userId);
      const db = await getLocalDatabase();
      db.runSync(
        "UPDATE outbox SET status = 'syncing' WHERE userId = ? AND localId = ?",
        userId,
        entry!.localId,
      );
      notifications = 0;

      await repo.recoverInterruptedSync(userId);
      expect(notifications).toBe(1);
      expect((await repo.listOutbox(userId))[0]?.status).toBe('pending');
    } finally {
      unsubscribe();
    }
  });

  it('filters open conflicts in SQLite and skips decoding resolved payloads during a 25-mutation flush', async () => {
    const userId = 'user-mobile-open-conflicts-bench';
    const { createSyncStatusRefreshCoalescer } =
      await import('../../packages/ui/src/finance/syncRefreshCoalescer');

    // Seed 20 resolved conflicts in SQLite.
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    for (let index = 0; index < 20; index += 1) {
      db.runSync(
        `INSERT INTO conflicts (
          id, userId, entityType, recordId, localPayload, cloudPayload,
          localUpdatedAt, cloudUpdatedAt, createdAt, resolvedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        `resolved-conflict-${index}`,
        userId,
        'transaction',
        `tx-resolved-${index}`,
        JSON.stringify({ id: `tx-resolved-${index}`, title: `Local ${index}` }),
        JSON.stringify({ id: `tx-resolved-${index}`, title: `Cloud ${index}` }),
        100 + index,
        200 + index,
        300 + index,
        400 + index,
      );
    }
    // Seed 1 open conflict.
    db.runSync(
      `INSERT INTO conflicts (
        id, userId, entityType, recordId, localPayload, cloudPayload,
        localUpdatedAt, cloudUpdatedAt, createdAt, resolvedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      'open-conflict-1',
      userId,
      'transaction',
      'tx-open-1',
      JSON.stringify({ id: 'tx-open-1', title: 'Open local' }),
      JSON.stringify({ id: 'tx-open-1', title: 'Open cloud' }),
      500,
      600,
      700,
      null,
    );

    // Default readConflicts still returns all 21 conflicts (backward compatible).
    expect((await repo.readConflicts(userId)).length).toBe(21);

    // Seed 25 pending mutations.
    for (let index = 0; index < 25; index += 1) {
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'category',
        { id: `cat-flush-${index}`, name: `Category ${index}` },
        createOutboxEntry(
          'category.create',
          { name: `Category ${index}` },
          `mobile-flush-${index}`,
          {
            entityType: 'category',
            recordId: `cat-flush-${index}`,
          },
        ),
      );
    }

    const parseSpy = vi.spyOn(JSON, 'parse');
    let refreshCount = 0;
    let inFlight = 0;
    let maxInFlight = 0;
    let latestStatus: repo.LocalSyncStatus | null = null;
    let latestOpenConflicts: repo.LocalConflict[] = [];

    const refresh = async () => {
      refreshCount += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        const [nextStatus, _nextWindow, _entries, openConflicts] = await Promise.all([
          repo.getLocalSyncStatus(userId),
          repo.getSyncWindow(userId),
          repo.listOutbox(userId),
          repo.readConflicts(userId, { includeResolved: false }),
        ]);
        latestStatus = nextStatus;
        latestOpenConflicts = openConflicts;
      } finally {
        inFlight -= 1;
      }
    };

    const coalescer = createSyncStatusRefreshCoalescer(refresh);
    coalescer.runNow();
    const unsubscribe = repo.subscribeLocalData(userId, coalescer.schedule, ['syncStatus']);
    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      parseSpy.mockClear();
      refreshCount = 0;

      await syncOutbox(userId, await repo.listOutbox(userId), async (entry) => ({
        serverId: `cloud-${entry.recordId ?? entry.localId}`,
        revision: '1',
        updatedAt: Date.now(),
      }));
      await new Promise((resolve) => setTimeout(resolve, 120));

      // Verify coalescing (>80% reduction from 28 unthrottled refreshes) and single-flight execution.
      expect(refreshCount).toBeGreaterThanOrEqual(1);
      expect(refreshCount).toBeLessThanOrEqual(5);
      expect(maxInFlight).toBe(1);

      // Verify 0 resolved conflict payloads were decoded by JSON.parse.
      const resolvedDecodes = parseSpy.mock.calls.filter(
        ([text]) => typeof text === 'string' && text.includes('tx-resolved-'),
      );
      expect(resolvedDecodes).toHaveLength(0);

      // Verify exact final status and open conflict list.
      expect(latestStatus).toMatchObject({
        pending: 0,
        syncing: 0,
        failed: 0,
        conflicts: 0,
      });
      expect(latestOpenConflicts).toHaveLength(1);
      expect(latestOpenConflicts[0]?.recordId).toBe('tx-open-1');
    } finally {
      coalescer.dispose();
      unsubscribe();
    }
  });

  it('leaves synced outbox rows untouched on conflict and replays only unsynced rows when keeping local', async () => {
    const userId = 'user-mobile-synced-exclusion';
    const createEntry = createOutboxEntry(
      'transaction.create',
      { title: 'Initial', amountMinor: 1000n },
      'mobile-synced-create',
      { entityType: 'transaction', recordId: 'local-synced-tx' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'local-synced-tx',
        title: 'Initial',
        accountId: 'acc-1',
        occurredAt: 100,
        amountMinor: 1000n,
        status: 'posted',
      },
      createEntry,
    );
    await repo.markSynced(userId, createEntry.localId, 'transaction', 'local-synced-tx', {
      serverId: 'cloud-synced-tx',
      revision: '1',
      updatedAt: 100,
    });

    const editEntry = createOutboxEntry(
      'transaction.update',
      { id: 'cloud-synced-tx', title: 'Local update', amountMinor: 1500n },
      'mobile-pending-edit',
      { entityType: 'transaction', recordId: 'local-synced-tx' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'local-synced-tx',
        _id: 'cloud-synced-tx',
        cloudId: 'cloud-synced-tx',
        title: 'Local update',
        accountId: 'acc-1',
        occurredAt: 100,
        amountMinor: 1500n,
        status: 'posted',
      },
      editEntry,
    );

    await repo.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-synced-tx',
          revision: 2n,
          updatedAt: Date.now() + 60_000,
          document: {
            _id: 'cloud-synced-tx',
            title: 'Cloud update',
            accountId: 'acc-1',
            occurredAt: 100,
            amountMinor: 2000n,
            status: 'posted',
          },
        },
      ],
      'cursor-synced-exclusion',
    );

    const outboxAfterConflict = await repo.listOutbox(userId);
    expect(outboxAfterConflict.find((entry) => entry.localId === createEntry.localId)?.status).toBe(
      'synced',
    );
    expect(outboxAfterConflict.find((entry) => entry.localId === editEntry.localId)?.status).toBe(
      'conflict',
    );

    const [conflict] = (await repo.readConflicts(userId)).filter((c) => c.resolvedAt === null);
    expect(conflict).toBeDefined();
    await repo.resolveConflict(userId, conflict!.id, 'local');

    const replayed: string[] = [];
    await syncOutbox(userId, await repo.listOutbox(userId), async (entry) => {
      replayed.push(entry.clientMutationId);
      return { serverId: 'cloud-synced-tx', revision: '3', updatedAt: Date.now() + 120_000 };
    });
    expect(replayed).toEqual(['mobile-pending-edit']);
  });

  it('cascades discardFailedEntry across multi-level dependent child outbox rows and cleans up unmapped child records', async () => {
    const userId = 'user-mobile-cascade-discard';
    const parentEntry = createOutboxEntry(
      'account.create',
      { name: 'Offline Wallet' },
      'mobile-cascade-parent',
      { entityType: 'account', recordId: 'local-parent-acc' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      { id: 'local-parent-acc', name: 'Offline Wallet', balanceMinor: 0n },
      parentEntry,
    );

    const childEntry = createOutboxEntry(
      'transaction.create',
      { title: 'Child Expense', accountId: 'local-parent-acc', amountMinor: 450n },
      'mobile-cascade-child',
      {
        entityType: 'transaction',
        recordId: 'local-child-tx',
        dependencies: ['account:local-parent-acc'],
      },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'transaction',
      {
        id: 'local-child-tx',
        title: 'Child Expense',
        accountId: 'local-parent-acc',
        amountMinor: 450n,
        occurredAt: 100,
      },
      childEntry,
    );

    const grandchildEntry = createOutboxEntry(
      'goalContribution.create',
      { transactionId: 'local-child-tx', amountMinor: 450n },
      'mobile-cascade-grandchild',
      {
        entityType: 'goalContribution',
        recordId: 'local-grandchild-gc',
        dependencies: ['local-child-tx'],
      },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'goalContribution',
      {
        id: 'local-grandchild-gc',
        goalId: 'goal-1',
        transactionId: 'local-child-tx',
        amountMinor: 450n,
        occurredAt: 100,
      },
      grandchildEntry,
    );

    const unrelatedEntry = createOutboxEntry(
      'category.create',
      { name: 'Unrelated' },
      'mobile-cascade-unrelated',
      { entityType: 'category', recordId: 'local-unrelated-cat' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'category',
      { id: 'local-unrelated-cat', name: 'Unrelated' },
      unrelatedEntry,
    );

    await syncOutbox(userId, [parentEntry], async () => {
      throw Object.assign(new Error('INVALID_ACCOUNT'), { data: { code: 'INVALID_ACCOUNT' } });
    });
    expect((await repo.getLocalSyncStatus(userId)).failed).toBe(1);

    await repo.discardFailedEntry(userId, parentEntry.localId);

    const remainingOutbox = await repo.listOutbox(userId);
    expect(remainingOutbox.map((entry) => entry.clientMutationId)).toEqual([
      'mobile-cascade-unrelated',
    ]);
    expect(await repo.getLocalRecord(userId, 'account', 'local-parent-acc')).toBeNull();
    expect(await repo.getLocalRecord(userId, 'transaction', 'local-child-tx')).toBeNull();
    expect(await repo.getLocalRecord(userId, 'goalContribution', 'local-grandchild-gc')).toBeNull();
    expect(await repo.getLocalRecord(userId, 'category', 'local-unrelated-cat')).toMatchObject({
      name: 'Unrelated',
    });
  });

  it('syncOutbox syncs ready entries after 30 backed-off or dependency-blocked entries in one pass while preserving per-record FIFO', async () => {
    const userId = 'user-mobile-ready-first';
    const now = 5_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const db = await getLocalDatabase();

      // 15 backed-off entries, with a ready second edit on record 0 that must stay behind it
      for (let index = 0; index < 15; index += 1) {
        const entry = createOutboxEntry(
          'transaction.create',
          { title: `Backed off ${index}`, amountMinor: 100n },
          `mobile-backed-off-${index}`,
          { entityType: 'transaction', recordId: `mobile-bo-tx-${index}` },
        );
        await repo.applyLocalMutationAndEnqueue(
          userId,
          'transaction',
          {
            id: `mobile-bo-tx-${index}`,
            title: `Backed off ${index}`,
            amountMinor: 100n,
            occurredAt: 10 + index,
          },
          entry,
        );
        db.runSync(
          'UPDATE outbox SET nextRetryAt = ?, retryCount = 1 WHERE userId = ? AND localId = ?',
          now + 60_000,
          userId,
          entry.localId,
        );
      }

      const fifoFollower = createOutboxEntry(
        'transaction.update',
        { id: 'mobile-bo-tx-0', title: 'FIFO follower' },
        'mobile-fifo-follower',
        { entityType: 'transaction', recordId: 'mobile-bo-tx-0' },
      );
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'transaction',
        { id: 'mobile-bo-tx-0', title: 'FIFO follower', amountMinor: 150n, occurredAt: 10 },
        fifoFollower,
      );

      // 15 dependency-blocked entries
      for (let index = 0; index < 15; index += 1) {
        const entry = createOutboxEntry(
          'transaction.create',
          { title: `Dep blocked ${index}`, amountMinor: 200n },
          `mobile-dep-blocked-${index}`,
          {
            entityType: 'transaction',
            recordId: `mobile-dep-tx-${index}`,
            dependencies: ['account:missing-mobile-parent'],
          },
        );
        await repo.applyLocalMutationAndEnqueue(
          userId,
          'transaction',
          {
            id: `mobile-dep-tx-${index}`,
            title: `Dep blocked ${index}`,
            amountMinor: 200n,
            occurredAt: 100 + index,
          },
          entry,
        );
      }

      // Ready parent + dependent child positioned after the 30 blocked entries
      const readyParent = createOutboxEntry(
        'account.create',
        { name: 'Ready Mobile Account' },
        'mobile-ready-parent',
        { entityType: 'account', recordId: 'mobile-ready-acc' },
      );
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'account',
        { id: 'mobile-ready-acc', name: 'Ready Mobile Account', balanceMinor: 0n },
        readyParent,
      );

      const readyChild = createOutboxEntry(
        'transaction.create',
        { title: 'Ready Mobile Child', accountId: 'mobile-ready-acc', amountMinor: 750n },
        'mobile-ready-child',
        {
          entityType: 'transaction',
          recordId: 'mobile-ready-tx',
          dependencies: ['account:mobile-ready-acc'],
        },
      );
      await repo.applyLocalMutationAndEnqueue(
        userId,
        'transaction',
        {
          id: 'mobile-ready-tx',
          title: 'Ready Mobile Child',
          accountId: 'mobile-ready-acc',
          amountMinor: 750n,
          occurredAt: 200,
        },
        readyChild,
      );

      const sentMutations: string[] = [];
      let rev = 1;
      const results = await syncOutbox(userId, await repo.listOutbox(userId), async (entry) => {
        sentMutations.push(entry.clientMutationId);
        rev += 1;
        return { serverId: `srv-${entry.clientMutationId}`, revision: String(rev), updatedAt: now };
      });

      expect(sentMutations).toEqual(['mobile-ready-parent', 'mobile-ready-child']);
      expect(results).toHaveLength(2);
      expect(results.every((result) => result.status === 'synced')).toBe(true);
      expect(
        (await repo.listOutbox(userId)).find((entry) => entry.localId === fifoFollower.localId)
          ?.status,
      ).toBe('pending');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('commits 7-slice transaction pages and 9-slice group pages in one SQLite transaction and one persistLocalDatabase call', async () => {
    const userId = 'user-batched-pages-count';
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    const txSpy = vi.spyOn(db, 'withTransactionSync');
    const persistSpy = vi.spyOn(sqliteDb, 'persistLocalDatabase');
    try {
      const txPageApplied = await repo.upsertCloudPages(userId, [
        {
          entityType: 'transaction',
          records: [
            {
              _id: 'batch-tx-1',
              title: 'Coffee',
              amountMinor: 450n,
              occurredAt: 1000,
              updatedAt: 1000,
            },
          ],
        },
        {
          entityType: 'category',
          records: [{ _id: 'batch-cat-1', ownerId: userId, name: 'Drinks', updatedAt: 1000 }],
        },
        {
          entityType: 'group',
          records: [{ _id: 'batch-grp-1', name: 'Office', updatedAt: 1000 }],
        },
        {
          entityType: 'expensePayer',
          records: [{ transactionId: 'batch-tx-1', memberId: userId, amountMinor: 450n }],
        },
        {
          entityType: 'expenseParticipant',
          records: [{ transactionId: 'batch-tx-1', memberId: userId, shareMinor: 450n }],
        },
        {
          entityType: 'transactionTag',
          records: [{ transactionId: 'batch-tx-1', tag: 'coffee' }],
        },
        {
          entityType: 'receiptMetadata',
          records: [{ _id: 'batch-rec-1', transactionId: 'batch-tx-1', updatedAt: 1000 }],
        },
      ]);

      expect(txPageApplied).toBe(true);
      expect(txSpy).toHaveBeenCalledTimes(1);
      expect(persistSpy).toHaveBeenCalledTimes(1);

      expect((await repo.readLocal(userId, 'transaction')).map((r) => r._id)).toContain(
        'batch-tx-1',
      );
      expect((await repo.readLocal(userId, 'category')).map((r) => r._id)).toContain('batch-cat-1');
      expect((await repo.readLocal(userId, 'group')).map((r) => r._id)).toContain('batch-grp-1');
      expect(await repo.readLocal(userId, 'expensePayer')).toHaveLength(1);
      expect(await repo.readLocal(userId, 'expenseParticipant')).toHaveLength(1);
      expect(await repo.readLocal(userId, 'transactionTag')).toHaveLength(1);
      expect((await repo.readLocal(userId, 'receiptMetadata')).map((r) => r._id)).toContain(
        'batch-rec-1',
      );

      txSpy.mockClear();
      persistSpy.mockClear();

      const groupPageApplied = await repo.upsertCloudPages(userId, [
        {
          entityType: 'group',
          records: [{ _id: 'batch-grp-2', name: 'Trip', updatedAt: 2000 }],
        },
        {
          entityType: 'groupMember',
          records: [{ groupId: 'batch-grp-2', memberId: userId, role: 'owner' }],
        },
        {
          entityType: 'transaction',
          records: [
            {
              _id: 'batch-tx-2',
              groupId: 'batch-grp-2',
              title: 'Hotel',
              amountMinor: 12000n,
              occurredAt: 2000,
              updatedAt: 2000,
            },
          ],
        },
        {
          entityType: 'category',
          records: [{ _id: 'batch-cat-2', ownerId: userId, name: 'Travel', updatedAt: 2000 }],
        },
        {
          entityType: 'group',
          records: [{ _id: 'batch-grp-2', name: 'Trip Updated', updatedAt: 2001 }],
        },
        {
          entityType: 'expensePayer',
          records: [{ transactionId: 'batch-tx-2', memberId: userId, amountMinor: 12000n }],
        },
        {
          entityType: 'expenseParticipant',
          records: [{ transactionId: 'batch-tx-2', memberId: userId, shareMinor: 12000n }],
        },
        {
          entityType: 'transactionTag',
          records: [{ transactionId: 'batch-tx-2', tag: 'trip' }],
        },
        {
          entityType: 'receiptMetadata',
          records: [{ _id: 'batch-rec-2', transactionId: 'batch-tx-2', updatedAt: 2000 }],
        },
      ]);

      expect(groupPageApplied).toBe(true);
      expect(txSpy).toHaveBeenCalledTimes(1);
      expect(persistSpy).toHaveBeenCalledTimes(1);
      expect(
        (await repo.readLocal(userId, 'group')).find((r) => r._id === 'batch-grp-2')?.name,
      ).toBe('Trip Updated');
      expect(await repo.readLocal(userId, 'groupMember')).toHaveLength(1);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('treats empty batches and all-empty slices in upsertCloudPages as a no-op', async () => {
    const userId = 'user-batched-empty-noop';
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    const txSpy = vi.spyOn(db, 'withTransactionSync');
    const persistSpy = vi.spyOn(sqliteDb, 'persistLocalDatabase');
    const onAccount = vi.fn();
    const unsubscribe = repo.subscribeLocalData(userId, onAccount, ['account']);
    try {
      expect(await repo.upsertCloudPages(userId, [])).toBe(true);
      expect(
        await repo.upsertCloudPages(userId, [
          { entityType: 'account', records: [] },
          { entityType: 'transaction', records: [] },
        ]),
      ).toBe(true);
      expect(txSpy).not.toHaveBeenCalled();
      expect(persistSpy).not.toHaveBeenCalled();
      expect(onAccount).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      vi.restoreAllMocks();
    }
  });

  it('preserves outbox and conflict skip guards across slices in upsertCloudPages', async () => {
    const userId = 'user-batched-skip-guards';
    const outboxEntry = createOutboxEntry(
      'account.rename',
      { id: 'acc-pending', name: 'Local Pending Name' },
      'mut-acc-pending',
      { entityType: 'account', recordId: 'acc-pending' },
    );
    await repo.applyLocalMutationAndEnqueue(
      userId,
      'account',
      { id: 'acc-pending', name: 'Local Pending Name', balanceMinor: 500n, updatedAt: 100 },
      outboxEntry,
    );

    await repo.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'tx-conflict',
        title: 'Local Conflicted Title',
        amountMinor: 300n,
        occurredAt: 100,
        updatedAt: 100,
      },
    ]);
    const db = await getLocalDatabase();
    db.runSync(
      `INSERT INTO conflicts (id, userId, entityType, recordId, localPayload, cloudPayload, localUpdatedAt, cloudUpdatedAt, createdAt, resolvedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      'conflict-tx-1',
      userId,
      'transaction',
      'tx-conflict',
      '{}',
      '{}',
      100,
      200,
      200,
    );

    const applied = await repo.upsertCloudPages(userId, [
      {
        entityType: 'account',
        records: [
          { _id: 'acc-pending', name: 'Cloud Overwrite', balanceMinor: 999n, updatedAt: 200 },
          { _id: 'acc-clean', name: 'Clean Account', balanceMinor: 1000n, updatedAt: 200 },
        ],
      },
      {
        entityType: 'transaction',
        records: [
          {
            _id: 'tx-conflict',
            title: 'Cloud Conflicted Overwrite',
            amountMinor: 999n,
            occurredAt: 100,
            updatedAt: 200,
          },
          {
            _id: 'tx-clean',
            title: 'Clean Transaction',
            amountMinor: 250n,
            occurredAt: 200,
            updatedAt: 200,
          },
        ],
      },
      {
        entityType: 'category',
        records: [{ _id: 'cat-clean', ownerId: userId, name: 'Groceries', updatedAt: 200 }],
      },
    ]);

    expect(applied).toBe(false);
    const accounts = await repo.readLocal(userId, 'account');
    expect(accounts.find((a) => a.id === 'acc-pending')?.name).toBe('Local Pending Name');
    expect(accounts.find((a) => a.id === 'acc-clean')?.name).toBe('Clean Account');

    const transactions = await repo.readLocal(userId, 'transaction');
    expect(transactions.find((t) => t.id === 'tx-conflict')?.title).toBe('Local Conflicted Title');
    expect(transactions.find((t) => t.id === 'tx-clean')?.title).toBe('Clean Transaction');

    const categories = await repo.readLocal(userId, 'category');
    expect(categories.find((c) => c.id === 'cat-clean')?.name).toBe('Groceries');
  });

  it('notifies account subscribers once per batch containing non-empty accounts and batches refreshAccountSnapshots', async () => {
    const userId = 'user-batched-account-notify';
    await initializeLocalDatabase();
    const db = await getLocalDatabase();
    const onAccount = vi.fn();
    const onTransaction = vi.fn();
    const unsubAccount = repo.subscribeLocalData(userId, onAccount, ['account']);
    const unsubTransaction = repo.subscribeLocalData(userId, onTransaction, ['transaction']);
    const txSpy = vi.spyOn(db, 'withTransactionSync');
    const persistSpy = vi.spyOn(sqliteDb, 'persistLocalDatabase');
    try {
      await repo.upsertCloudPages(userId, [
        {
          entityType: 'transaction',
          records: [
            { _id: 'tx-no-acc', title: 'Only Tx', amountMinor: 100n, occurredAt: 1, updatedAt: 1 },
          ],
        },
        { entityType: 'account', records: [] },
      ]);
      expect(onAccount).not.toHaveBeenCalled();
      expect(onTransaction).not.toHaveBeenCalled();

      await repo.upsertCloudPages(userId, [
        {
          entityType: 'account',
          records: [{ _id: 'acc-n1', name: 'A1', balanceMinor: 10n, updatedAt: 1 }],
        },
        {
          entityType: 'account',
          records: [{ _id: 'acc-n2', name: 'A2', balanceMinor: 20n, updatedAt: 1 }],
        },
      ]);
      expect(onAccount).toHaveBeenCalledTimes(1);
      expect(onTransaction).not.toHaveBeenCalled();

      txSpy.mockClear();
      persistSpy.mockClear();
      onAccount.mockClear();

      const completed = await refreshAccountSnapshots(userId, async () => ({
        latestRevision: 0n,
        page: [{ _id: 'acc-snap-1', name: 'Snap', balanceMinor: 50n, updatedAt: 2 }],
        related: [{ accountId: 'acc-snap-1', memberId: userId, role: 'owner' }],
        isDone: true,
        continueCursor: '',
      }));

      expect(completed).toBe(true);
      expect(txSpy).toHaveBeenCalledTimes(1);
      expect(persistSpy).toHaveBeenCalledTimes(1);
      expect(onAccount).toHaveBeenCalledTimes(1);
      expect((await repo.readLocal(userId, 'accountMember')).length).toBeGreaterThanOrEqual(1);
    } finally {
      unsubAccount();
      unsubTransaction();
      vi.restoreAllMocks();
    }
  });
});
