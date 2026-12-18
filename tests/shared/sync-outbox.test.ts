import { describe, expect, it, vi } from 'vitest';
import {
  BULK_OPERATIONS,
  createSyncOutbox,
  findRejectedDefault,
  isTransientSyncFailure,
  markConflict,
  MAX_TRANSIENT_RETRIES,
  nextRetryDelay,
  type OfflineSyncEntity,
  type OfflineSyncRecord,
  type OutboxEntryBase,
  type SyncOutboxAdapter,
  type SyncReceipt,
} from '../../packages/ui/src/finance/syncOutbox';

type TestEntry = OutboxEntryBase<Record<string, unknown>, OfflineSyncEntity>;

function makeEntry(
  overrides: Partial<TestEntry> & { localId: string; operation: string },
): TestEntry {
  return {
    payload: {},
    clientMutationId: `mut-${overrides.localId}`,
    dependencies: [],
    retryCount: 0,
    status: 'pending',
    ...overrides,
  };
}

function createHarness(initialEntries: TestEntry[], mappedDeps = new Set<string>()) {
  const entries = new Map<string, TestEntry>(
    initialEntries.map((entry) => [entry.localId, { ...entry }]),
  );
  const synced: Array<{
    localId: string;
    entityType: OfflineSyncEntity;
    recordId: string;
    receipt: SyncReceipt;
  }> = [];
  const operationSynced: Array<{ localId: string; receipt: SyncReceipt }> = [];
  const droppedDefaults: Array<{ localId: string; field: string; rejectedId: string }> = [];
  const conflicts: Array<{ entry: TestEntry; options?: unknown }> = [];
  const localRecords = new Map<string, OfflineSyncRecord>();

  const adapter: SyncOutboxAdapter<TestEntry, OfflineSyncRecord, OfflineSyncEntity> = {
    decodePayload: (payload) => payload,
    listActiveOutbox: vi.fn(async (_userId, statuses) =>
      [...entries.values()].filter((entry) =>
        statuses ? statuses.includes(entry.status) : entry.status !== 'synced',
      ),
    ),
    getOutboxEntry: vi.fn(async (_userId, localId) => entries.get(localId) ?? null),
    getMappedLocalIds: vi.fn(async () => new Set(mappedDeps)),
    updateOutboxStatus: vi.fn(
      async (_userId, localId, status, retryCount, nextRetryAt, lastError) => {
        const existing = entries.get(localId);
        if (!existing) return;
        entries.set(localId, {
          ...existing,
          status,
          retryCount,
          nextRetryAt: nextRetryAt ?? undefined,
          lastError: lastError ?? undefined,
        });
      },
    ),
    markSynced: vi.fn(async (_userId, localId, entityType, recordId, receipt) => {
      const existing = entries.get(localId);
      if (existing) entries.set(localId, { ...existing, status: 'synced' });
      mappedDeps.add(recordId);
      mappedDeps.add(`${entityType}:${recordId}`);
      synced.push({ localId, entityType, recordId, receipt });
    }),
    markOperationSynced: vi.fn(async (_userId, localId, receipt) => {
      const existing = entries.get(localId);
      if (existing) entries.set(localId, { ...existing, status: 'synced' });
      operationSynced.push({ localId, receipt });
    }),
    dropRejectedDefault: vi.fn(async (_userId, localId, field, rejectedId) => {
      const existing = entries.get(localId);
      if (existing) entries.set(localId, { ...existing, status: 'synced' });
      droppedDefaults.push({ localId, field, rejectedId });
    }),
    getLocalRecord: vi.fn(
      async (_userId, entityType, id) => localRecords.get(`${entityType}:${id}`) ?? null,
    ),
    recordOutboxConflict: vi.fn(async (_userId, entry, options) => {
      const existing = entries.get(entry.localId);
      if (existing) entries.set(entry.localId, { ...existing, status: 'conflict' });
      conflicts.push({ entry, options });
    }),
  };

  return {
    adapter,
    entries,
    synced,
    operationSynced,
    droppedDefaults,
    conflicts,
    localRecords,
    engine: createSyncOutbox(adapter),
  };
}

describe('shared syncOutbox engine', () => {
  it('classifies transient vs permanent sync failures accurately', () => {
    expect(isTransientSyncFailure({ status: 408 })).toBe(true);
    expect(isTransientSyncFailure({ status: 429 })).toBe(true);
    expect(isTransientSyncFailure({ status: 503 })).toBe(true);
    expect(isTransientSyncFailure({ status: 400 })).toBe(false);
    expect(isTransientSyncFailure({ data: { code: 'INVALID_ACCOUNT' } })).toBe(false);
    expect(isTransientSyncFailure(new Error('Network request failed'))).toBe(true);
    expect(isTransientSyncFailure(new Error('ETIMEDOUT while connecting'))).toBe(true);
    expect(isTransientSyncFailure(new Error('HTTP 502 Bad Gateway'))).toBe(true);
    expect(isTransientSyncFailure(new Error('INVALID_SPLIT'))).toBe(false);
  });

  it('computes exponential retry backoff delays and clamps at max', () => {
    expect(nextRetryDelay(Number.NaN)).toBe(1_000);
    expect(nextRetryDelay(0)).toBe(1_000);
    expect(nextRetryDelay(1)).toBe(1_000);
    expect(nextRetryDelay(2)).toBe(2_000);
    expect(nextRetryDelay(3)).toBe(4_000);
    expect(nextRetryDelay(4)).toBe(8_000);
    expect(nextRetryDelay(5)).toBe(15_000);
    expect(nextRetryDelay(6)).toBe(30_000);
    expect(nextRetryDelay(99)).toBe(30_000);
  });

  it('flushes entries in dependency order and settles bulk operations without remapping', async () => {
    const child = makeEntry({
      localId: 'child-1',
      operation: 'transaction.create',
      entityType: 'transaction',
      recordId: 'txn-local-1',
      dependencies: ['account:acct-local-1'],
    });
    const parent = makeEntry({
      localId: 'parent-1',
      operation: 'account.create',
      entityType: 'account',
      recordId: 'acct-local-1',
    });
    const bulk = makeEntry({
      localId: 'bulk-1',
      operation: 'notification.markAllRead',
      entityType: 'notification',
      recordId: 'notif-1',
    });
    expect(BULK_OPERATIONS.has('notification.markAllRead')).toBe(true);

    const { engine, synced, operationSynced } = createHarness([child, parent, bulk]);
    const sentOrder: string[] = [];
    const results = await engine.syncOutbox('user-1', async (entry) => {
      sentOrder.push(entry.localId);
      return { serverId: `cloud-${entry.localId}`, revision: '10', updatedAt: 1000 };
    });

    expect(sentOrder).toEqual(['parent-1', 'child-1', 'bulk-1']);
    expect(results).toEqual([
      { localId: 'parent-1', status: 'synced', serverId: 'cloud-parent-1' },
      { localId: 'child-1', status: 'synced', serverId: 'cloud-child-1' },
      { localId: 'bulk-1', status: 'synced', serverId: 'cloud-bulk-1' },
    ]);
    expect(synced.map((item) => item.localId)).toEqual(['parent-1', 'child-1']);
    expect(operationSynced.map((item) => item.localId)).toEqual(['bulk-1']);
  });

  it('caps each flush batch at 25 pending entries', async () => {
    const entries = Array.from({ length: 30 }, (_, index) =>
      makeEntry({
        localId: `entry-${index}`,
        operation: 'account.create',
        entityType: 'account',
        recordId: `acct-${index}`,
      }),
    );
    const { engine } = createHarness(entries);
    const results = await engine.syncOutbox('user-1', async (entry) => ({
      serverId: `cloud-${entry.localId}`,
      revision: '1',
      updatedAt: 100,
    }));

    expect(results).toHaveLength(25);
  });

  it('drops rejected default account/category entries without retrying', async () => {
    const entry = makeEntry({
      localId: 'default-1',
      operation: 'user.defaultAccount',
      entityType: 'profile',
      recordId: 'user-1',
      payload: { accountId: 'acct-archived' },
    });
    expect(
      findRejectedDefault(
        { operation: 'user.defaultAccount', payload: 'not-json' },
        new Error('INVALID_ACCOUNT'),
        (raw) => JSON.parse(raw) as Record<string, unknown>,
      ),
    ).toBeNull();

    const { engine, droppedDefaults } = createHarness([entry]);
    const results = await engine.syncOutbox('user-1', async () => {
      throw new Error('Uncaught Error: INVALID_ACCOUNT');
    });

    expect(results).toEqual([{ localId: 'default-1', status: 'dropped' }]);
    expect(droppedDefaults).toEqual([
      { localId: 'default-1', field: 'defaultAccountId', rejectedId: 'acct-archived' },
    ]);
  });

  it('records TRANSACTION_CHANGED conflicts and blocks subsequent edits for the same record', async () => {
    const first = makeEntry({
      localId: 'edit-1',
      operation: 'group.updateExpense',
      entityType: 'transaction',
      recordId: 'txn-1',
    });
    const second = makeEntry({
      localId: 'edit-2',
      operation: 'group.updateExpense',
      entityType: 'transaction',
      recordId: 'txn-1',
    });
    const { engine, conflicts, localRecords } = createHarness([first, second]);
    localRecords.set('transaction:txn-1', { id: 'txn-1', note: 'local edit' });

    const send = vi.fn(async () => {
      throw new Error(
        '[CONVEX M(groups/mutations:updateExpense)] Uncaught Error: TRANSACTION_CHANGED',
      );
    });
    const results = await engine.syncOutbox('user-1', send, {
      resolveConflictRecord: async () => ({ id: 'txn-1', note: 'cloud edit' }),
    });

    expect(send).toHaveBeenCalledTimes(1);
    expect(results).toEqual([
      {
        localId: 'edit-1',
        status: 'conflict',
        conflict: markConflict('TRANSACTION_CHANGED'),
      },
    ]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.options).toMatchObject({
      localRecord: { id: 'txn-1', note: 'local edit' },
      cloudRecord: { id: 'txn-1', note: 'cloud edit' },
      retryCount: 1,
    });
  });

  it('retries transient errors up to MAX_TRANSIENT_RETRIES and blocks later writes to the same record', async () => {
    const transientEntry = makeEntry({
      localId: 'retry-1',
      operation: 'account.rename',
      entityType: 'account',
      recordId: 'acct-1',
      retryCount: 0,
    });
    const blockedEntry = makeEntry({
      localId: 'retry-2',
      operation: 'account.setIcon',
      entityType: 'account',
      recordId: 'acct-1',
    });
    const exhaustedEntry = makeEntry({
      localId: 'exhausted-1',
      operation: 'account.rename',
      entityType: 'account',
      recordId: 'acct-2',
      retryCount: MAX_TRANSIENT_RETRIES - 1,
    });
    const deferredEntry = makeEntry({
      localId: 'deferred-1',
      operation: 'account.rename',
      entityType: 'account',
      recordId: 'acct-3',
      nextRetryAt: Date.now() + 60_000,
    });

    const { engine, entries } = createHarness([
      transientEntry,
      blockedEntry,
      exhaustedEntry,
      deferredEntry,
    ]);
    const send = vi.fn(async () => {
      throw new Error('Network disconnected');
    });
    const results = await engine.syncOutbox('user-1', send);

    expect(send).toHaveBeenCalledTimes(2);
    expect(results).toEqual([
      { localId: 'retry-1', status: 'failed', retryAfter: 1_000 },
      { localId: 'exhausted-1', status: 'failed', retryAfter: undefined },
    ]);
    expect(entries.get('retry-1')?.status).toBe('pending');
    expect(entries.get('retry-1')?.retryCount).toBe(1);
    expect(entries.get('exhausted-1')?.status).toBe('failed');
    expect(entries.get('exhausted-1')?.retryCount).toBe(MAX_TRANSIENT_RETRIES);
    expect(entries.get('deferred-1')?.status).toBe('pending');
  });

  it('schedules ready entries behind more than 25 deferred entries while blocking same-record writes', async () => {
    const future = Date.now() + 60_000;
    const deferredEntries = Array.from({ length: 26 }, (_, index) =>
      makeEntry({
        localId: `deferred-${index}`,
        operation: 'account.rename',
        entityType: 'account',
        recordId: `acct-deferred-${index}`,
        nextRetryAt: future,
      }),
    );
    const blockedSameRecord = makeEntry({
      localId: 'blocked-same-record',
      operation: 'account.setIcon',
      entityType: 'account',
      recordId: 'acct-deferred-0',
    });
    const readyEntry = makeEntry({
      localId: 'ready-after-26',
      operation: 'account.create',
      entityType: 'account',
      recordId: 'acct-ready',
    });

    const { engine } = createHarness([...deferredEntries, blockedSameRecord, readyEntry]);
    const sent: string[] = [];
    const results = await engine.syncOutbox('user-1', async (entry) => {
      sent.push(entry.localId);
      return { serverId: `cloud-${entry.localId}`, revision: '1', updatedAt: 100 };
    });

    expect(sent).toEqual(['ready-after-26']);
    expect(results).toEqual([
      { localId: 'ready-after-26', status: 'synced', serverId: 'cloud-ready-after-26' },
    ]);
  });
});
