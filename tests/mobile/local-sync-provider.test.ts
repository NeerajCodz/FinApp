import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { revisionCursor } from '@finapp/ui/finance/sync-cursor';

const { useConvex, useConvexAuth, useConvexConnectionState, useQuery, repoMocks } = vi.hoisted(
  () => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    const groupsByUser = new Map<string, Record<string, unknown>[]>();
    const bootstrapDone = new Map<string, boolean>();
    const syncCursor = new Map<string, string | null>();
    const syncWindow = new Map<string, number | 'all'>();
    const coverageCalls: { userId: string; scope: string; startAt: number; endAt: number }[] = [];
    const applyChangesCalls: { userId: string; cursor: string }[] = [];
    const markBootstrapCalls: string[] = [];
    const pendingSnapshots = new Set<string>();
    const publishedSnapshots: {
      userId: string;
      revision: bigint;
      pages: readonly { page: readonly unknown[]; related: readonly unknown[] }[];
    }[] = [];
    const upsertBatches: {
      userId: string;
      pages: readonly { entityType: string; records: readonly Record<string, unknown>[] }[];
    }[] = [];

    return {
      useConvex: vi.fn(),
      useConvexAuth: vi.fn(),
      useConvexConnectionState: vi.fn(),
      useQuery: vi.fn(),
      repoMocks: {
        groupsByUser,
        bootstrapDone,
        syncCursor,
        syncWindow,
        coverageCalls,
        applyChangesCalls,
        markBootstrapCalls,
        pendingSnapshots,
        publishedSnapshots,
        upsertBatches,
        reset() {
          groupsByUser.clear();
          bootstrapDone.clear();
          syncCursor.clear();
          syncWindow.clear();
          coverageCalls.length = 0;
          applyChangesCalls.length = 0;
          markBootstrapCalls.length = 0;
          pendingSnapshots.clear();
          publishedSnapshots.length = 0;
          upsertBatches.length = 0;
        },
      },
    };
  },
);

vi.mock('convex/react', () => ({
  useConvex,
  useConvexAuth,
  useConvexConnectionState,
  useQuery,
}));

vi.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
  Platform: { OS: 'ios' },
}));

vi.mock('expo-router', () => ({
  router: { push: vi.fn() },
}));

vi.mock('@/local/runtime', () => ({
  isExpoGo: () => true,
}));

vi.mock('@/lib/push', () => ({
  appPathForNotificationUrl: vi.fn(() => null),
}));

vi.mock('@/local/identity', () => ({
  clearValidatedLocalUserId: vi.fn(async () => {}),
  readValidatedLocalUserId: vi.fn(async () => null),
  saveValidatedLocalUserId: vi.fn(async () => {}),
}));

vi.mock('@/local/notification-events', () => ({
  clearDeviceReminders: vi.fn(async () => {}),
  markNotificationAsRead: vi.fn(async () => {}),
  reconcileRecurringNotifications: vi.fn(async () => {}),
}));

vi.mock('@/local/sync/engine', () => ({
  syncOutbox: vi.fn(
    async (
      _userId: string,
      entries: readonly { operation: string; payload: string }[],
      runEntry: (entry: { operation: string; payload: string }) => Promise<unknown>,
    ) => {
      for (const entry of entries) {
        await runEntry(entry);
      }
    },
  ),
}));

vi.mock('@/local/groupExpenseActions', () => ({
  deleteGroupExpense: vi.fn(),
  removeSettlement: vi.fn(),
  updateGroupExpense: vi.fn(),
}));

vi.mock('@/local/repository', () => ({
  applyCloudChanges: vi.fn(async (userId: string, _changes: unknown[], cursor: string) => {
    repoMocks.syncCursor.set(userId, cursor);
    repoMocks.applyChangesCalls.push({ userId, cursor });
  }),
  discardFailedEntry: vi.fn(async () => {}),
  getLocalRecord: vi.fn(async () => null),
  getLocalSyncStatus: vi.fn(async (userId: string) => ({
    pending: 0,
    syncing: 0,
    failed: 0,
    conflicts: 0,
    lastSyncedAt: null,
    accountBalancesPending: repoMocks.pendingSnapshots.has(userId),
  })),
  getAccountSnapshotTarget: vi.fn(async (userId: string) => ({
    revision: BigInt(repoMocks.syncCursor.get(userId)?.split(':')[1] ?? '0'),
    invalidation: null,
  })),
  publishAccountSnapshots: vi.fn(
    async (
      userId: string,
      target: { revision: bigint },
      pages: readonly { page: readonly unknown[]; related: readonly unknown[] }[],
    ) => {
      repoMocks.pendingSnapshots.delete(userId);
      repoMocks.publishedSnapshots.push({ userId, revision: target.revision, pages });
      return true;
    },
  ),
  getMappedCloudId: vi.fn(async () => null),
  getSyncCursor: vi.fn(async (userId: string) => repoMocks.syncCursor.get(userId) ?? null),
  getSyncRevision: vi.fn(async () => '0'),
  getSyncWindow: vi.fn(async (userId: string) => repoMocks.syncWindow.get(userId) ?? 30),
  hasCompletedAccountSnapshotRepair: vi.fn(
    async (userId: string) => !repoMocks.pendingSnapshots.has(userId),
  ),
  hasCompletedBootstrap: vi.fn(
    async (userId: string) => repoMocks.bootstrapDone.get(userId) ?? false,
  ),
  listActiveOutbox: vi.fn(async () => []),
  listOutbox: vi.fn(async () => []),
  markBootstrapCompleted: vi.fn(async (userId: string) => {
    repoMocks.bootstrapDone.set(userId, true);
    repoMocks.markBootstrapCalls.push(userId);
  }),
  pruneSyncedOutbox: vi.fn(async () => 0),
  putLocalNotification: vi.fn(async () => {}),
  readConflicts: vi.fn(async () => []),
  readLocal: vi.fn(async (userId: string, entity: string) => {
    if (entity === 'group') return repoMocks.groupsByUser.get(userId) ?? [];
    return [];
  }),
  recordCoverage: vi.fn(async (userId: string, scope: string, startAt: number, endAt: number) => {
    repoMocks.coverageCalls.push({ userId, scope, startAt, endAt });
  }),
  recoverInterruptedSync: vi.fn(async () => {}),
  requestAccountSnapshotRepair: vi.fn(async (userId: string) => {
    repoMocks.pendingSnapshots.add(userId);
  }),
  resolveConflict: vi.fn(async () => {}),
  retryFailed: vi.fn(async () => {}),
  retryFailedEntry: vi.fn(async () => {}),
  setSyncWindow: vi.fn(async (userId: string, days: number | 'all') => {
    repoMocks.syncWindow.set(userId, days);
  }),
  subscribeLocalData: vi.fn(() => () => {}),
  upsertCloudPages: vi.fn(
    async (
      userId: string,
      pages: readonly { entityType: string; records: readonly Record<string, unknown>[] }[],
    ) => {
      repoMocks.upsertBatches.push({ userId, pages });
      for (const { entityType, records } of pages) {
        if (entityType === 'group' && records.length > 0) {
          const existing = repoMocks.groupsByUser.get(userId) ?? [];
          const byId = new Map(existing.map((item) => [String(item._id ?? item.id), item]));
          for (const record of records) {
            byId.set(String(record._id ?? record.id), record);
          }
          repoMocks.groupsByUser.set(userId, [...byId.values()]);
        }
      }
      return true;
    },
  ),
  upsertCloudPage: vi.fn(
    async (userId: string, entity: string, records: Record<string, unknown>[]) => {
      if (entity === 'group') {
        const existing = repoMocks.groupsByUser.get(userId) ?? [];
        const byId = new Map(existing.map((item) => [String(item._id ?? item.id), item]));
        for (const record of records) {
          byId.set(String(record._id ?? record.id), record);
        }
        repoMocks.groupsByUser.set(userId, [...byId.values()]);
      }
    },
  ),
}));

import { LocalSyncProvider, useLocalSync } from '../../apps/mobile/providers/LocalSyncProvider';

const emptyRelated = {
  accounts: [],
  categories: [],
  groups: [],
  payers: [],
  participants: [],
  tags: [],
  receipts: [],
};

function renderMobileSync(
  userId: string,
  queryHandler: (name: string, args: Record<string, unknown>) => Promise<unknown> | unknown,
) {
  useConvex.mockReturnValue({
    query: vi.fn((reference: never, args: Record<string, unknown>) =>
      Promise.resolve(queryHandler(getFunctionName(reference), args)),
    ),
    mutation: vi.fn(),
  });
  useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
  useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
  useQuery.mockReset();
  useQuery.mockReturnValueOnce({ _id: userId }).mockReturnValueOnce(undefined);

  let sync:
    | {
        retryNow: () => Promise<void>;
        setSyncWindow: (days: 30 | 90 | 'all') => Promise<void>;
      }
    | undefined;
  function CaptureSync() {
    sync = useLocalSync();
    return null;
  }
  renderToStaticMarkup(
    React.createElement(LocalSyncProvider, null, React.createElement(CaptureSync)),
  );
  return sync!;
}

describe('LocalSyncProvider bounded parallel sync', () => {
  beforeEach(() => {
    repoMocks.reset();
  });

  it('overlaps snapshot, personal transactions, and parallel group ranges for 10 groups in <= 10 waves', async () => {
    const userId = 'mobile-user-1';
    const groups = Array.from({ length: 10 }, (_, index) => ({
      _id: `m-group-${index + 1}`,
      name: `Group ${index + 1}`,
      updatedAt: 1,
    }));
    const transactionPages = 5;

    let inFlight = 0;
    let peakInFlight = 0;
    let bootstrapPeak = 0;
    let groupPeak = 0;
    let waves = 0;
    const pendingResolvers: (() => void)[] = [];
    let waveTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleWaveFlush = () => {
      if (waveTimer !== null) return;
      waveTimer = setTimeout(() => {
        waveTimer = null;
        waves += 1;
        const batch = pendingResolvers.splice(0, pendingResolvers.length);
        for (const release of batch) release();
      }, 15);
    };

    const sync = renderMobileSync(userId, async (name, args) => {
      if (name === 'sync/queries:changes') {
        return { page: [], isDone: true, continueCursor: '', latestRevision: 0n };
      }
      if (name === 'sync/queries:bootstrapSection' && args.section === 'accounts') {
        return { page: [], related: [], isDone: true, continueCursor: '', latestRevision: 0n };
      }
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      if (
        name === 'sync/queries:bootstrapIdentity' ||
        name === 'sync/queries:bootstrapSection' ||
        name === 'sync/queries:bootstrapTransactions'
      ) {
        bootstrapPeak = Math.max(bootstrapPeak, inFlight);
      } else if (
        name === 'sync/queries:groupTransactionRange' ||
        name === 'sync/queries:groupSettlementRange'
      ) {
        groupPeak = Math.max(groupPeak, inFlight);
      }

      await new Promise<void>((resolve) => {
        pendingResolvers.push(resolve);
        scheduleWaveFlush();
      });
      inFlight -= 1;

      switch (name) {
        case 'sync/queries:bootstrapIdentity':
          return { profile: { _id: userId }, settings: null };
        case 'sync/queries:bootstrapSection':
          return {
            section: args.section,
            page: [],
            related:
              args.section === 'groupMemberships'
                ? { groups, members: [], invites: [], expenses: [], settlements: [] }
                : [],
            isDone: true,
            continueCursor: '',
          };
        case 'sync/queries:bootstrapTransactions': {
          const cursor = (args.paginationOpts as { cursor: string | null }).cursor;
          const pageIndex = cursor ? Number(cursor.replace('p', '')) : 1;
          const isDone = pageIndex >= transactionPages;
          return {
            page: [{ _id: `m-tx-${pageIndex}`, updatedAt: pageIndex }],
            related: emptyRelated,
            isDone,
            continueCursor: isDone ? '' : `p${pageIndex + 1}`,
          };
        }
        case 'sync/queries:groupTransactionRange':
          return {
            group: null,
            groupMembers: [],
            transactions: { page: [], isDone: true, continueCursor: '' },
            related: emptyRelated,
          };
        case 'sync/queries:groupSettlementRange':
          return {
            group: null,
            groupMembers: [],
            settlements: { page: [], isDone: true, continueCursor: '' },
          };
        default:
          throw new Error(`UNEXPECTED_QUERY:${name}`);
      }
    });

    await sync.retryNow();

    expect(repoMocks.markBootstrapCalls).toEqual([userId]);
    expect(peakInFlight).toBeLessThanOrEqual(6);
    // Regression guard: must not revert to sequential peak concurrency 1 on mobile.
    expect(bootstrapPeak).toBeGreaterThan(1);
    expect(groupPeak).toBeGreaterThan(1);
    expect(waves).toBeLessThanOrEqual(10);
    expect(repoMocks.coverageCalls.map((call) => call.scope)).toContain('transactions');
    for (const group of groups) {
      expect(repoMocks.coverageCalls.map((call) => call.scope)).toContain(`group:${group._id}`);
    }
  });

  it('records group coverage only after both groupTransactionRange and groupSettlementRange succeed', async () => {
    const userId = 'mobile-user-coverage';
    const groups = [{ _id: 'g-ok', name: 'OK', updatedAt: 1 }];
    let settlementFinished = false;
    let txFinished = false;

    const sync = renderMobileSync(userId, async (name, args) => {
      if (name === 'sync/queries:changes') {
        return { page: [], isDone: true, continueCursor: '', latestRevision: 0n };
      }
      if (name === 'sync/queries:bootstrapIdentity') {
        return { profile: { _id: userId }, settings: null };
      }
      if (name === 'sync/queries:bootstrapSection') {
        return {
          section: args.section,
          page: [],
          related:
            args.section === 'groupMemberships'
              ? { groups, members: [], invites: [], expenses: [], settlements: [] }
              : [],
          isDone: true,
          continueCursor: '',
        };
      }
      if (name === 'sync/queries:bootstrapTransactions') {
        return { page: [], related: emptyRelated, isDone: true, continueCursor: '' };
      }
      if (name === 'sync/queries:groupTransactionRange') {
        await new Promise((resolve) => setTimeout(resolve, 10));
        txFinished = true;
        return {
          group: null,
          groupMembers: [],
          transactions: { page: [], isDone: true, continueCursor: '' },
          related: emptyRelated,
        };
      }
      if (name === 'sync/queries:groupSettlementRange') {
        await new Promise((resolve) => setTimeout(resolve, 20));
        settlementFinished = true;
        throw new Error('SETTLEMENT_FETCH_FAILED');
      }
      throw new Error(`UNEXPECTED_QUERY:${name}`);
    });

    await sync.retryNow();

    expect(txFinished).toBe(true);
    expect(settlementFinished).toBe(true);
    expect(repoMocks.coverageCalls.map((call) => call.scope)).not.toContain('group:g-ok');
    expect(repoMocks.markBootstrapCalls).toEqual([]);
  });

  it('recovers a legacy cursor left by an interrupted bootstrap and refreshes account snapshots', async () => {
    const userId = 'mobile-user-legacy';
    repoMocks.syncCursor.set(userId, '_legacy_cursor');

    const groups = Array.from({ length: 4 }, (_, index) => ({
      _id: `legacy-group-${index + 1}`,
      name: `Legacy ${index + 1}`,
      updatedAt: 1,
    }));

    let inFlight = 0;
    let peakInFlight = 0;

    const sync = renderMobileSync(userId, async (name, args) => {
      if (name === 'sync/queries:changes') {
        return { page: [], isDone: true, continueCursor: '', latestRevision: 9n };
      }
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight -= 1;

      if (name === 'sync/queries:bootstrapIdentity') {
        return { profile: { _id: userId }, settings: null };
      }
      if (name === 'sync/queries:bootstrapSection') {
        return {
          section: args.section,
          page: args.section === 'accounts' ? [{ _id: 'legacy-account' }] : [],
          ...(args.section === 'accounts' ? { latestRevision: 9n } : {}),
          related:
            args.section === 'groupMemberships'
              ? { groups, members: [], invites: [], expenses: [], settlements: [] }
              : [],
          isDone: true,
          continueCursor: '',
        };
      }
      if (name === 'sync/queries:bootstrapTransactions') {
        return { page: [], related: emptyRelated, isDone: true, continueCursor: '' };
      }
      if (name === 'sync/queries:groupTransactionRange') {
        return {
          group: null,
          groupMembers: [],
          transactions: { page: [], isDone: true, continueCursor: '' },
          related: emptyRelated,
        };
      }
      if (name === 'sync/queries:groupSettlementRange') {
        return {
          group: null,
          groupMembers: [],
          settlements: { page: [], isDone: true, continueCursor: '' },
        };
      }
      throw new Error(`UNEXPECTED_QUERY:${name}`);
    });

    await sync.retryNow();

    expect(peakInFlight).toBeGreaterThan(1);
    expect(peakInFlight).toBeLessThanOrEqual(6);
    expect(repoMocks.applyChangesCalls[0]).toEqual({ userId, cursor: revisionCursor(9n) });
    expect(repoMocks.bootstrapDone.get(userId)).toBe(true);
    expect(repoMocks.publishedSnapshots).toMatchObject([
      { userId, revision: 9n, pages: [{ page: [{ _id: 'legacy-account' }] }] },
    ]);
  });

  it('runs personal transactions and group ranges concurrently during bootstrapRange (sync-window change)', async () => {
    const userId = 'mobile-user-window-backfill';
    repoMocks.bootstrapDone.set(userId, true);
    repoMocks.syncCursor.set(userId, revisionCursor(5n));
    repoMocks.groupsByUser.set(
      userId,
      Array.from({ length: 4 }, (_, index) => ({
        _id: `win-group-${index + 1}`,
        name: `Group ${index + 1}`,
        updatedAt: 1,
      })),
    );
    const { listActiveOutbox } = await import('@/local/repository');
    vi.mocked(listActiveOutbox).mockResolvedValueOnce([
      {
        localId: 'outbox-sync-window',
        operation: 'sync.bootstrap',
        payload: JSON.stringify({ days: 90 }),
        status: 'pending',
        clientMutationId: 'mut-window',
        attempts: 0,
        createdAt: 1,
      } as never,
    ]);

    let inFlight = 0;
    let peakInFlight = 0;
    let personalInFlight = false;
    let groupInFlight = 0;
    let sawPersonalOverlapWithGroup = false;

    const sync = renderMobileSync(userId, async (name, args) => {
      if (name === 'sync/queries:changes') {
        return { page: [], isDone: true, continueCursor: '', latestRevision: 0n };
      }
      if (name === 'sync/queries:bootstrapSection' && args.section === 'accounts') {
        return {
          section: 'accounts',
          latestRevision: 0n,
          page: [],
          related: [],
          isDone: true,
          continueCursor: '',
        };
      }
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      if (name === 'sync/queries:bootstrapTransactions') {
        personalInFlight = true;
        if (groupInFlight > 0) sawPersonalOverlapWithGroup = true;
      } else if (
        name === 'sync/queries:groupTransactionRange' ||
        name === 'sync/queries:groupSettlementRange'
      ) {
        groupInFlight += 1;
        if (personalInFlight) sawPersonalOverlapWithGroup = true;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
      inFlight -= 1;
      if (name === 'sync/queries:bootstrapTransactions') personalInFlight = false;
      else if (
        name === 'sync/queries:groupTransactionRange' ||
        name === 'sync/queries:groupSettlementRange'
      ) {
        groupInFlight -= 1;
      }

      if (name === 'sync/queries:bootstrapTransactions') {
        return { page: [], related: emptyRelated, isDone: true, continueCursor: '' };
      }
      if (name === 'sync/queries:groupTransactionRange') {
        return {
          group: null,
          groupMembers: [],
          transactions: { page: [], isDone: true, continueCursor: '' },
          related: emptyRelated,
        };
      }
      if (name === 'sync/queries:groupSettlementRange') {
        return {
          group: null,
          groupMembers: [],
          settlements: { page: [], isDone: true, continueCursor: '' },
        };
      }
      throw new Error(`UNEXPECTED_QUERY:${name}`);
    });

    await sync.retryNow();

    expect(sawPersonalOverlapWithGroup).toBe(true);
    expect(peakInFlight).toBeGreaterThan(1);
    expect(peakInFlight).toBeLessThanOrEqual(6);
    expect(repoMocks.coverageCalls.map((call) => call.scope)).toContain('transactions');
    expect(repoMocks.coverageCalls.map((call) => call.scope)).toContain('group:win-group-4');
  });

  it('manually repairs a current cursor even with no new changes, discarding any mixed-revision pages', async () => {
    const userId = 'mobile-manual-account-snapshot';
    repoMocks.bootstrapDone.set(userId, true);
    repoMocks.syncCursor.set(userId, revisionCursor(5n));
    const fetchedCursors: (string | null)[] = [];
    let lastPageRevision = 6n;
    const sync = renderMobileSync(userId, (name, args) => {
      if (name === 'sync/queries:changes') {
        expect(args.afterRevision).toBe(5n);
        return { page: [], isDone: true, continueCursor: '', latestRevision: 5n };
      }
      if (name === 'sync/queries:bootstrapSection' && args.section === 'accounts') {
        const { cursor } = args.paginationOpts as { cursor: string | null };
        fetchedCursors.push(cursor);
        return {
          latestRevision: cursor ? lastPageRevision : 5n,
          page: [{ _id: cursor ? 'second-account' : 'first-account' }],
          related: [],
          isDone: cursor !== null,
          continueCursor: cursor === null ? 'next' : '',
        };
      }
      throw new Error(`UNEXPECTED_QUERY:${name}`);
    });

    await sync.retryNow();
    expect(repoMocks.pendingSnapshots.has(userId)).toBe(true);
    expect(repoMocks.publishedSnapshots).toEqual([]);

    lastPageRevision = 5n;
    await sync.retryNow();
    expect(fetchedCursors).toEqual([null, 'next', null, 'next']);
    expect(repoMocks.pendingSnapshots.has(userId)).toBe(false);
    expect(repoMocks.publishedSnapshots).toMatchObject([
      {
        userId,
        revision: 5n,
        pages: [{ page: [{ _id: 'first-account' }] }, { page: [{ _id: 'second-account' }] }],
      },
    ]);
  });

  it('batches multi-entity bootstrap, transaction, and group range pages into one upsertCloudPages call per page', async () => {
    const userId = 'mobile-user-batch-verify';
    const { upsertCloudPage } = await import('@/local/repository');
    vi.mocked(upsertCloudPage).mockClear();

    const groupRecord = { _id: 'batch-group-1', name: 'Batch Group', updatedAt: 10 };
    const fullRelated = {
      accounts: [{ _id: 'proj-acc', ownerId: userId, name: 'Projected' }],
      categories: [{ _id: 'cat-1', ownerId: userId, name: 'Food', updatedAt: 10 }],
      groups: [groupRecord],
      payers: [{ transactionId: 'tx-1', memberId: userId, amountMinor: 500n }],
      participants: [{ transactionId: 'tx-1', memberId: userId, shareMinor: 500n }],
      tags: [{ transactionId: 'tx-1', tag: 'lunch' }],
      receipts: [{ _id: 'rec-1', transactionId: 'tx-1', updatedAt: 10 }],
    };

    const sync = renderMobileSync(userId, async (name, args) => {
      if (name === 'sync/queries:bootstrapIdentity') {
        return {
          profile: { _id: userId, displayName: 'Batch User' },
          settings: { _id: 'settings-1', userId, theme: 'light' },
        };
      }
      if (name === 'sync/queries:bootstrapSection') {
        if (args.section === 'accounts') {
          return {
            section: 'accounts',
            latestRevision: 0n,
            page: [{ _id: 'acc-1', ownerId: userId, name: 'Checking', updatedAt: 10 }],
            related: [{ accountId: 'acc-1', memberId: userId, role: 'owner' }],
            isDone: true,
            continueCursor: '',
          };
        }
        if (args.section === 'groupMemberships') {
          return {
            section: 'groupMemberships',
            page: [],
            related: {
              groups: [groupRecord],
              members: [{ groupId: 'batch-group-1', memberId: userId, role: 'owner' }],
              invites: [{ _id: 'inv-1', groupId: 'batch-group-1', updatedAt: 10 }],
              expenses: [{ _id: 'g-tx-1', groupId: 'batch-group-1', updatedAt: 10 }],
              settlements: [{ _id: 'set-1', groupId: 'batch-group-1', updatedAt: 10 }],
            },
            isDone: true,
            continueCursor: '',
          };
        }
        return {
          section: args.section,
          page: [],
          related: [],
          isDone: true,
          continueCursor: '',
        };
      }
      if (name === 'sync/queries:bootstrapTransactions') {
        return {
          page: [{ _id: 'tx-1', title: 'Lunch', amountMinor: 500n, occurredAt: 10, updatedAt: 10 }],
          related: fullRelated,
          isDone: true,
          continueCursor: '',
        };
      }
      if (name === 'sync/queries:groupTransactionRange') {
        return {
          group: groupRecord,
          groupMembers: [{ groupId: 'batch-group-1', memberId: userId, role: 'owner' }],
          transactions: {
            page: [
              {
                _id: 'g-tx-2',
                groupId: 'batch-group-1',
                title: 'Dinner',
                amountMinor: 1000n,
                occurredAt: 20,
                updatedAt: 20,
              },
            ],
            isDone: true,
            continueCursor: '',
          },
          related: fullRelated,
        };
      }
      if (name === 'sync/queries:groupSettlementRange') {
        return {
          group: groupRecord,
          groupMembers: [{ groupId: 'batch-group-1', memberId: userId, role: 'owner' }],
          settlements: {
            page: [{ _id: 'set-2', groupId: 'batch-group-1', amountMinor: 500n, updatedAt: 20 }],
            isDone: true,
            continueCursor: '',
          },
        };
      }
      if (name === 'sync/queries:changes') {
        return { page: [], isDone: true, continueCursor: '', latestRevision: 0n };
      }
      throw new Error(`UNEXPECTED_QUERY:${name}`);
    });

    await sync.retryNow();

    expect(upsertCloudPage).not.toHaveBeenCalled();

    const batchSlices = repoMocks.upsertBatches.map((call) =>
      call.pages.filter((page) => page.records.length > 0).map((page) => page.entityType),
    );
    expect(batchSlices).toContainEqual(['profile', 'settings']);
    expect(repoMocks.publishedSnapshots).toMatchObject([
      {
        userId,
        pages: [
          {
            page: [{ _id: 'acc-1' }],
            related: [{ accountId: 'acc-1', memberId: userId }],
          },
        ],
      },
    ]);
    expect(batchSlices).toContainEqual([
      'group',
      'groupMember',
      'groupInvite',
      'transaction',
      'settlement',
    ]);
    expect(batchSlices).toContainEqual([
      'transaction',
      'category',
      'group',
      'expensePayer',
      'expenseParticipant',
      'transactionTag',
      'receiptMetadata',
    ]);
    expect(batchSlices).toContainEqual([
      'group',
      'groupMember',
      'transaction',
      'category',
      'group',
      'expensePayer',
      'expenseParticipant',
      'transactionTag',
      'receiptMetadata',
    ]);
    expect(batchSlices).toContainEqual(['group', 'groupMember', 'settlement']);
  });
});
