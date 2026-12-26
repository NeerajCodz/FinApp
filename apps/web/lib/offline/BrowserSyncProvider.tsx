'use client';

import React from 'react';
import { api } from '@convex/_generated/api';
import type { GroupSettlementRangeResult, GroupTransactionRangeResult } from '@convex/sync/types';
import { useConvex, useConvexAuth, useConvexConnectionState, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import type {
  LocalConflict,
  LocalEntity,
  LocalRecord,
  LocalSyncStatus,
  LocalSyncWindow,
  OutboxEntry,
} from './repository';
import {
  applyCloudChanges,
  clearRangeCoverage,
  discardFailedEntry,
  getMappedCloudId,
  getLocalRecord,
  getSyncCursor,
  getSyncState,
  getSyncWindow,
  hasPendingSyncWindowBackfill,
  isGroupRangeCovered,
  isRangeCovered,
  needsAccountSnapshotRefresh,
  publishAccountSnapshot,
  requestAccountSnapshotRefresh,
  markSyncWindowBackfillCompleted,
  setSyncWindow as persistSyncWindow,
  hasCompletedBootstrap,
  listActiveOutbox,
  markBootstrapCompleted,
  pruneSyncedOutbox,
  readConflicts,
  readLocal,
  recoverInterruptedSync,
  resolveConflict as resolveLocalConflict,
  retryFailed,
  retryFailedEntry,
  subscribeLocalData,
  summarizeLocalSyncStatus,
  upsertCloudPage,
  upsertCloudPages,
  recordGroupRangeCoverage,
  recordRangeCoverage,
} from './repository';
import { syncOutbox } from './sync';
import { pullStart, revisionCursor } from '@finapp/ui/finance/sync-cursor';
import {
  DEFAULT_SYNC_CONCURRENCY,
  SYNC_ABORTED_ERROR,
  groupSyncConcurrency,
  runWithConcurrency,
} from '@finapp/ui/finance/sync-concurrency';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import {
  createConflictRecordResolver,
  createOutboxEntryRunner,
} from '@finapp/ui/finance/sync-dispatcher';
import { createSyncStatusRefreshCoalescer } from '@finapp/ui/finance/sync-refresh-coalescer';
import { legacyBudgetReceipt } from './legacyBudgetReceipt';
import {
  deleteGroupExpense,
  removeSettlement,
  updateGroupExpense,
  type GroupExpenseUpdateRequest,
  type GroupWriteResult,
} from './groupExpenseActions';

type ChangesPage = FunctionReturnType<typeof api.sync.queries.changes>;
type SectionBootstrapPage = FunctionReturnType<typeof api.sync.queries.bootstrapSection>;
type TransactionBootstrapPage = FunctionReturnType<typeof api.sync.queries.bootstrapTransactions>;
type TransactionRangePage = FunctionReturnType<typeof api.sync.queries.transactionRange>;

const localUserKey = 'finapp.web.validated-user.v1';
const cloudEntity: Record<string, LocalEntity> = {
  users: 'profile',
  userSettings: 'settings',
  accounts: 'account',
  accountMembers: 'accountMember',
  categories: 'category',
  transactions: 'transaction',
  transactionTags: 'transactionTag',
  groups: 'group',
  groupMembers: 'groupMember',
  groupInvites: 'groupInvite',
  expensePayers: 'expensePayer',
  expenseParticipants: 'expenseParticipant',
  settlements: 'settlement',
  budgets: 'budget',
  goals: 'goal',
  goalContributions: 'goalContribution',
  recurringRules: 'recurringRule',
  notifications: 'notification',
  receipts: 'receiptMetadata',
};
const bootstrapSections = [
  'categories',
  'goals',
  'goalContributions',
  'recurringRules',
  'notifications',
  'groupMemberships',
] as const;
const emptyStatus: LocalSyncStatus = {
  pending: 0,
  syncing: 0,
  failed: 0,
  conflicts: 0,
  lastSyncedAt: null,
  accountBalancesPending: false,
};

function syncWindowRange(days: LocalSyncWindow, now = Date.now()) {
  const endAt = now + 1;
  return {
    startAt: days === 'all' ? 0 : endAt - days * 86_400_000,
    endAt,
  };
}

export type RangeFetchOptions = {
  force?: boolean;
};

export type BrowserSyncContextValue = {
  userId: string | null;
  identityReady: boolean;
  isConnected: boolean;
  isSyncing: boolean;
  syncError: string | null;
  status: LocalSyncStatus;
  failedEntries: OutboxEntry[];
  conflicts: LocalConflict[];
  syncWindow: LocalSyncWindow;
  setSyncWindow: (days: LocalSyncWindow) => Promise<void>;
  retryNow: () => Promise<void>;
  retryEntry: (localId: string) => Promise<void>;
  discardEntry: (localId: string) => Promise<void>;
  resolveConflict: (conflictId: string, winner: 'local' | 'cloud') => Promise<void>;
  stopSyncBeforeSignOut: () => Promise<void>;
  resumeSyncAfterSignOutFailure: () => void;
  fetchTransactionRange: (
    startAt: number,
    endAt: number,
    options?: RangeFetchOptions,
  ) => Promise<void>;
  fetchGroupRange: (
    groupId: string,
    startAt: number,
    endAt: number,
    options?: RangeFetchOptions,
  ) => Promise<void>;
  read: <T extends LocalRecord = LocalRecord>(entityType: LocalEntity) => Promise<T[]>;
  /** Edits a group expense: direct when online, otherwise optimistic and queued. */
  updateGroupExpense: (request: GroupExpenseUpdateRequest) => Promise<GroupWriteResult>;
  /** Soft-deletes a group expense: direct when online, otherwise optimistic and queued. */
  deleteGroupExpense: (transaction: LocalRecord) => Promise<GroupWriteResult>;
  /** Undoes a recorded payment (record or any id); optimistic and queued, works offline. */
  removeSettlement: (settlement: string | LocalRecord) => Promise<GroupWriteResult>;
};
const BrowserSyncContext = React.createContext<BrowserSyncContextValue | null>(null);

function upsertOptionsFor(entityType: LocalEntity) {
  return entityType === 'transaction' ? { skipLocalWrites: true } : undefined;
}

async function upsert(
  userId: string,
  entityType: LocalEntity,
  records: readonly LocalRecord[] | undefined,
): Promise<boolean> {
  if (!records?.length) return true;
  return upsertCloudPage(userId, entityType, records, upsertOptionsFor(entityType));
}

async function upsertBatch(
  userId: string,
  slices: readonly (readonly [LocalEntity, readonly LocalRecord[] | undefined])[],
): Promise<boolean> {
  return upsertCloudPages(
    userId,
    slices.flatMap(([entityType, records]) =>
      records?.length ? [{ entityType, records, options: upsertOptionsFor(entityType) }] : [],
    ),
  );
}

async function persistTransactionPage(
  userId: string,
  page: {
    page: readonly LocalRecord[];
    related: {
      accounts: readonly LocalRecord[];
      categories: readonly LocalRecord[];
      groups: readonly LocalRecord[];
      payers: readonly LocalRecord[];
      participants: readonly LocalRecord[];
      tags: readonly LocalRecord[];
      receipts: readonly LocalRecord[];
    };
  },
): Promise<void> {
  // Related accounts are public projections, not complete owned account snapshots.
  await upsertBatch(userId, [
    ['transaction', page.page],
    ['category', page.related.categories.filter((record) => record.ownerId === userId)],
    ['group', page.related.groups],
    ['expensePayer', page.related.payers],
    ['expenseParticipant', page.related.participants],
    ['transactionTag', page.related.tags],
    ['receiptMetadata', page.related.receipts],
  ]);
}

export function BrowserSyncProvider({ children }: { children: React.ReactNode }) {
  const convex = useConvex();
  const auth = useConvexAuth();
  const connection = useConvexConnectionState();
  const currentProfile = useQuery(api.users.queries.current, auth.isAuthenticated ? {} : 'skip');
  const [storedUserId, setStoredUserId] = React.useState<string | null>(null);
  const [localIdentityReady, setLocalIdentityReady] = React.useState(false);
  const [online, setOnline] = React.useState(false);
  const [status, setStatus] = React.useState(emptyStatus);
  const [failedEntries, setFailedEntries] = React.useState<OutboxEntry[]>([]);
  const [conflicts, setConflicts] = React.useState<LocalConflict[]>([]);
  const [statusUserId, setStatusUserId] = React.useState<string | null>(null);
  const [syncWindow, setSyncWindowState] = React.useState<LocalSyncWindow>(30);
  const [isSyncing, setIsSyncing] = React.useState(false);
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const [nextRetryAt, setNextRetryAt] = React.useState<number | null>(null);
  const running = React.useRef(false);
  const signingOut = React.useRef(false);
  const activeSync = React.useRef<Promise<void> | null>(null);
  const syncWindowChangeDuringFlush = React.useRef(false);
  const remoteChangeDuringFlush = React.useRef(false);
  const lastPullFailed = React.useRef(false);
  const rangeFetches = React.useRef(new Map<string, Promise<void>>());
  const isConnected = online && connection.isWebSocketConnected;
  const authenticatedUserId = typeof currentProfile?._id === 'string' ? currentProfile._id : null;
  const userId =
    authenticatedUserId ?? (auth.isAuthenticated && !isConnected ? storedUserId : null);
  const identityReady =
    localIdentityReady &&
    !auth.isLoading &&
    (!auth.isAuthenticated || !isConnected || currentProfile !== undefined);
  const validatedOnline = Boolean(auth.isAuthenticated && isConnected && authenticatedUserId);
  const reactiveChanges = useQuery(
    api.sync.queries.changes,
    auth.isAuthenticated && isConnected
      ? { paginationOpts: { numItems: 1, cursor: null } }
      : 'skip',
  );
  const remoteRevision = reactiveChanges?.latestRevision.toString();
  const scopedStatus = statusUserId === userId ? status : emptyStatus;
  const scopedFailedEntries = React.useMemo(
    () => (statusUserId === userId ? failedEntries : []),
    [failedEntries, statusUserId, userId],
  );
  const scopedConflicts = React.useMemo(
    () => (statusUserId === userId ? conflicts : []),
    [conflicts, statusUserId, userId],
  );

  React.useEffect(() => {
    setOnline(navigator.onLine);
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  React.useEffect(() => {
    if (!validatedOnline) return;
    const heartbeat = () => {
      if (document.visibilityState === 'visible') {
        void convex.mutation(api.presence.mutations.heartbeat, {}).catch(() => undefined);
      }
    };
    heartbeat();
    const interval = window.setInterval(heartbeat, 45_000);
    document.addEventListener('visibilitychange', heartbeat);
    window.addEventListener('focus', heartbeat);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', heartbeat);
      window.removeEventListener('focus', heartbeat);
    };
  }, [convex, validatedOnline]);

  React.useEffect(() => {
    try {
      setStoredUserId(window.localStorage.getItem(localUserKey));
    } catch (error) {
      console.warn('[sync] localStorage read failed', error);
      setStoredUserId(null);
      setSyncError(describeSyncError(error, describeSyncError('LOCAL_STORAGE_FAILED')));
    } finally {
      setLocalIdentityReady(true);
    }
  }, []);
  React.useEffect(() => {
    if (!auth.isAuthenticated) signingOut.current = false;
  }, [auth.isAuthenticated]);

  React.useEffect(() => {
    if (!validatedOnline || !authenticatedUserId) return;
    window.localStorage.setItem(localUserKey, authenticatedUserId);
    setStoredUserId(authenticatedUserId);
  }, [authenticatedUserId, validatedOnline]);

  React.useEffect(() => {
    if (!isConnected || auth.isLoading || auth.isAuthenticated) return;
    window.localStorage.removeItem(localUserKey);
    setStoredUserId(null);
  }, [auth.isAuthenticated, auth.isLoading, isConnected]);

  const readAccountSnapshot = React.useCallback(
    async (targetUserId: string, revision: bigint) => {
      let cursor: string | null = null;
      const accounts: LocalRecord[] = [];
      const members: LocalRecord[] = [];
      while (true) {
        if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
        const page: SectionBootstrapPage = await convex.query(api.sync.queries.bootstrapSection, {
          section: 'accounts',
          paginationOpts: { numItems: 100, cursor },
        });
        if (page.section !== 'accounts') throw new Error('INVALID_ACCOUNT_SNAPSHOT');
        // An older backend may not yet return the watermark. Never publish an unverified snapshot.
        if (!('latestRevision' in page) || page.latestRevision !== revision) return;
        accounts.push(...(page.page as LocalRecord[]));
        members.push(...(page.related as LocalRecord[]));
        if (page.isDone) break;
        if (!page.continueCursor || page.continueCursor === cursor)
          throw new Error('INVALID_SYNC_CURSOR');
        cursor = page.continueCursor;
      }
      if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
      await publishAccountSnapshot(targetUserId, revision, accounts, members);
    },
    [convex],
  );

  const pullChanges = React.useCallback(
    async (targetUserId: string) => {
      const start = pullStart(await getSyncCursor(targetUserId));
      // flush() re-reads the snapshot before pulling when an older version left a cursor behind.
      if (start.kind === 'legacy') throw new Error('SYNC_SNAPSHOT_REQUIRED');
      let afterRevision = start.afterRevision;
      try {
        while (true) {
          if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
          // Resume by revision: a finished page's continueCursor never sees later changes.
          const page: ChangesPage = await convex.query(api.sync.queries.changes, {
            afterRevision,
            paginationOpts: { numItems: 100, cursor: null },
          });
          const changes = page.page.map((change) => {
            const entityType = cloudEntity[change.entityType];
            if (!entityType) throw new Error(`UNSUPPORTED_SYNC_ENTITY:${change.entityType}`);
            return {
              entityType,
              documentId: String(change.documentId),
              revision: change.revision.toString(),
              updatedAt: change.updatedAt,
              deletedAt: change.deletedAt,
              document: change.document as LocalRecord | undefined,
              clientMutationId: change.clientMutationId,
            };
          });
          const pulledThrough = page.page[page.page.length - 1]?.revision ?? afterRevision;
          const pulledRevision = page.isDone
            ? page.latestRevision > pulledThrough
              ? page.latestRevision
              : pulledThrough
            : undefined;
          await applyCloudChanges(targetUserId, changes, revisionCursor(pulledThrough), {
            pullCompleted: page.isDone,
            pulledRevision,
          });
          if (page.isDone) break;
          if (pulledThrough <= afterRevision) throw new Error('INVALID_SYNC_CURSOR');
          afterRevision = pulledThrough;
        }
        lastPullFailed.current = false;
      } catch (error) {
        lastPullFailed.current = true;
        throw error;
      }
    },
    [convex],
  );

  const fetchTransactionRange = React.useCallback(
    (startAt: number, endAt: number, options?: RangeFetchOptions): Promise<void> => {
      if (signingOut.current || !userId)
        return Promise.reject(new Error('ONLINE_RANGE_SYNC_REQUIRED'));
      if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt >= endAt)
        return Promise.reject(new Error('INVALID_DATE_RANGE'));
      const force = Boolean(options?.force);
      const key = `${userId}:${startAt}:${endAt}${force ? ':force' : ''}`;
      const existing = rangeFetches.current.get(key);
      if (existing) return existing;

      const request = (async () => {
        const startedAt = Date.now();
        const coverageOptions = {
          allowLiveTail: validatedOnline && !lastPullFailed.current,
          expectedRevision: remoteRevision,
        };
        if (
          !force &&
          (await isRangeCovered(userId, 'transactions', startAt, endAt, coverageOptions))
        )
          return;
        if (!validatedOnline) throw new Error('ONLINE_RANGE_SYNC_REQUIRED');
        const isLiveTail = endAt >= startedAt;
        const queryEndAt = isLiveTail ? Math.max(endAt, Number.MAX_SAFE_INTEGER) : endAt;
        let cursor: string | null = null;
        while (true) {
          if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
          const page: TransactionRangePage = await convex.query(api.sync.queries.transactionRange, {
            startAt,
            endAt: queryEndAt,
            paginationOpts: { numItems: 100, cursor },
          });
          await persistTransactionPage(userId, page);
          if (page.isDone) break;
          if (!page.continueCursor || page.continueCursor === cursor)
            throw new Error('INVALID_SYNC_CURSOR');
          cursor = page.continueCursor;
        }
        await recordRangeCoverage(userId, 'transactions', startAt, queryEndAt, {
          liveTail: isLiveTail ? true : undefined,
          verifiedAt: startedAt,
        });
      })();
      rangeFetches.current.set(key, request);
      const removeRequest = () => {
        if (rangeFetches.current.get(key) === request) rangeFetches.current.delete(key);
      };
      void request.then(removeRequest, removeRequest);
      return request;
    },
    [convex, remoteRevision, userId, validatedOnline],
  );
  const fetchGroupRange = React.useCallback(
    (
      groupId: string,
      startAt: number,
      endAt: number,
      options?: RangeFetchOptions,
    ): Promise<void> => {
      if (signingOut.current || !userId)
        return Promise.reject(new Error('ONLINE_RANGE_SYNC_REQUIRED'));
      if (!groupId || !Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt >= endAt)
        return Promise.reject(new Error('INVALID_DATE_RANGE'));
      const force = Boolean(options?.force);
      const key = `group:${userId}:${groupId}:${startAt}:${endAt}${force ? ':force' : ''}`;
      const existing = rangeFetches.current.get(key);
      if (existing) return existing;

      const request = (async () => {
        const startedAt = Date.now();
        const mappedGroupId = await getMappedCloudId(userId, 'group', groupId);
        const localGroup = await getLocalRecord(userId, 'group', groupId);
        const cloudGroupId =
          mappedGroupId ??
          (typeof localGroup?.cloudId === 'string' ? localGroup.cloudId : localGroup?._id) ??
          groupId;
        const coverageOptions = {
          allowLiveTail: validatedOnline && !lastPullFailed.current,
          expectedRevision: remoteRevision,
        };
        if (!force) {
          if (await isGroupRangeCovered(userId, groupId, startAt, endAt, coverageOptions)) return;
          if (
            cloudGroupId !== groupId &&
            (await isGroupRangeCovered(userId, cloudGroupId, startAt, endAt, coverageOptions))
          )
            return;
        }
        if (!validatedOnline) throw new Error('ONLINE_RANGE_SYNC_REQUIRED');
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cloudGroupId))
          throw new Error('SYNC_PARENT_PENDING');
        const persistTransactionPage = async (page: GroupTransactionRangeResult) => {
          // Related accounts are public projections, not complete account records.
          await upsertBatch(userId, [
            ['group', page.group ? [page.group as LocalRecord] : []],
            ['groupMember', page.groupMembers as LocalRecord[]],
            ['transaction', page.transactions.page as LocalRecord[]],
            [
              'category',
              (page.related.categories as LocalRecord[]).filter(
                (record) => record.ownerId === userId,
              ),
            ],
            ['expensePayer', page.related.payers as LocalRecord[]],
            ['expenseParticipant', page.related.participants as LocalRecord[]],
            ['transactionTag', page.related.tags as LocalRecord[]],
            ['receiptMetadata', page.related.receipts as LocalRecord[]],
          ]);
        };

        const isLiveTail = endAt >= startedAt;
        const queryEndAt = isLiveTail ? Math.max(endAt, Number.MAX_SAFE_INTEGER) : endAt;
        const fetchTransactions = async () => {
          let cursor: string | null = null;
          while (true) {
            if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
            const page: GroupTransactionRangeResult = await convex.query(
              api.sync.queries.groupTransactionRange,
              {
                groupId: cloudGroupId as never,
                startAt,
                endAt: queryEndAt,
                paginationOpts: { numItems: 100, cursor },
              },
            );
            await persistTransactionPage(page);
            if (page.transactions.isDone) break;
            if (!page.transactions.continueCursor || page.transactions.continueCursor === cursor)
              throw new Error('INVALID_SYNC_CURSOR');
            cursor = page.transactions.continueCursor;
          }
        };
        const fetchSettlements = async () => {
          let cursor: string | null = null;
          while (true) {
            if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
            const page: GroupSettlementRangeResult = await convex.query(
              api.sync.queries.groupSettlementRange,
              {
                groupId: cloudGroupId as never,
                startAt,
                endAt: queryEndAt,
                paginationOpts: { numItems: 100, cursor },
              },
            );
            await upsert(userId, 'settlement', page.settlements.page as LocalRecord[]);
            if (page.settlements.isDone) break;
            if (!page.settlements.continueCursor || page.settlements.continueCursor === cursor)
              throw new Error('INVALID_SYNC_CURSOR');
            cursor = page.settlements.continueCursor;
          }
        };
        await runWithConcurrency(
          [fetchTransactions, fetchSettlements],
          2,
          () => signingOut.current,
        );
        await Promise.all(
          [groupId, ...(cloudGroupId === groupId ? [] : [cloudGroupId])].map((coveredGroupId) =>
            recordGroupRangeCoverage(userId, coveredGroupId, startAt, queryEndAt, {
              liveTail: isLiveTail ? true : undefined,
              verifiedAt: startedAt,
            }),
          ),
        );
      })();
      rangeFetches.current.set(key, request);
      const removeRequest = () => {
        if (rangeFetches.current.get(key) === request) rangeFetches.current.delete(key);
      };
      void request.then(removeRequest, removeRequest);
      return request;
    },
    [convex, remoteRevision, userId, validatedOnline],
  );

  const fetchGroupHistoryRange = React.useCallback(
    async (
      targetUserId: string,
      startAt: number,
      endAt: number,
      concurrency: number = groupSyncConcurrency(DEFAULT_SYNC_CONCURRENCY),
      shouldStop?: () => boolean,
      options?: RangeFetchOptions,
    ) => {
      const groups = await readLocal<LocalRecord>(targetUserId, 'group');
      const tasks: (() => Promise<void>)[] = [];
      for (const group of groups) {
        const groupId = String(group.id ?? group._id ?? group.cloudId ?? '');
        const cloudId = String(group.cloudId ?? group._id ?? '');
        if (groupId && cloudId) {
          tasks.push(() =>
            fetchGroupRange(groupId, startAt, Math.max(endAt, Date.now() + 1), options),
          );
        }
      }
      await runWithConcurrency(
        tasks,
        concurrency,
        () => signingOut.current || Boolean(shouldStop?.()),
      );
    },
    [fetchGroupRange],
  );
  /** Reads the profile, every bootstrap section and the sync window's transactions. */
  const readSnapshot = React.useCallback(
    async (targetUserId: string, syncWindow: LocalSyncWindow, options?: RangeFetchOptions) => {
      const startedAt = Date.now();
      const { startAt, endAt } = syncWindowRange(syncWindow, startedAt);
      const tasks: (() => Promise<void>)[] = [
        async () => {
          if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
          const identity = await convex.query(api.sync.queries.bootstrapIdentity, {});
          await upsert(targetUserId, 'profile', [identity.profile as LocalRecord]);
          if (identity.settings)
            await upsert(targetUserId, 'settings', [identity.settings as LocalRecord]);
        },
        async () => {
          let cursor: string | null = null;
          while (true) {
            if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
            const page: TransactionBootstrapPage = await convex.query(
              api.sync.queries.bootstrapTransactions,
              {
                windowDays: syncWindow === 'all' ? -1 : syncWindow,
                paginationOpts: { numItems: 100, cursor },
              },
            );
            await persistTransactionPage(targetUserId, page);
            if (page.isDone) break;
            if (!page.continueCursor || page.continueCursor === cursor)
              throw new Error('INVALID_SYNC_CURSOR');
            cursor = page.continueCursor;
          }
        },
        ...bootstrapSections.map((section) => async () => {
          let cursor: string | null = null;
          while (true) {
            if (signingOut.current) throw new Error(SYNC_ABORTED_ERROR);
            const page: SectionBootstrapPage = await convex.query(
              api.sync.queries.bootstrapSection,
              {
                section,
                paginationOpts: { numItems: 100, cursor },
              },
            );
            if (page.section === 'groupMemberships') {
              await upsertBatch(targetUserId, [
                ['group', page.related.groups as LocalRecord[]],
                ['groupMember', page.related.members as LocalRecord[]],
                ['groupInvite', page.related.invites as LocalRecord[]],
                ['transaction', page.related.expenses as LocalRecord[]],
                ['settlement', page.related.settlements as LocalRecord[]],
              ]);
            } else {
              const entityType =
                section === 'categories'
                  ? 'category'
                  : section === 'goals'
                    ? 'goal'
                    : section === 'goalContributions'
                      ? 'goalContribution'
                      : section === 'recurringRules'
                        ? 'recurringRule'
                        : 'notification';
              await upsert(targetUserId, entityType, page.page as LocalRecord[]);
            }
            if (page.isDone) break;
            if (!page.continueCursor || page.continueCursor === cursor)
              throw new Error('INVALID_SYNC_CURSOR');
            cursor = page.continueCursor;
          }
        }),
      ];
      await runWithConcurrency(tasks, DEFAULT_SYNC_CONCURRENCY, () => signingOut.current);
      await recordRangeCoverage(targetUserId, 'transactions', startAt, endAt, {
        liveTail: true,
        verifiedAt: startedAt,
      });
      await fetchGroupHistoryRange(targetUserId, startAt, endAt, undefined, undefined, options);
    },
    [convex, fetchGroupHistoryRange],
  );
  const bootstrap = React.useCallback(
    async (targetUserId: string) => {
      const syncWindow = await getSyncWindow(targetUserId);
      await readSnapshot(targetUserId, syncWindow);
      await markBootstrapCompleted(targetUserId);
      await markSyncWindowBackfillCompleted(targetUserId, syncWindow);
    },
    [readSnapshot],
  );
  /**
   * An older version stored a Convex cursor that stopped seeing new changes, so records changed
   * elsewhere since then (an account archived on another device, say) are stale here. Re-read
   * the snapshot once, then pull by revision from the point read before it.
   */
  const resnapshotLegacyCursor = React.useCallback(
    async (targetUserId: string) => {
      if (pullStart(await getSyncCursor(targetUserId)).kind !== 'legacy') return;
      const head: ChangesPage = await convex.query(api.sync.queries.changes, {
        paginationOpts: { numItems: 1, cursor: null },
      });
      await clearRangeCoverage(targetUserId);
      const syncWindow = await getSyncWindow(targetUserId);
      await readSnapshot(targetUserId, syncWindow, { force: true });
      await markSyncWindowBackfillCompleted(targetUserId, syncWindow);
      await requestAccountSnapshotRefresh(targetUserId);
      await applyCloudChanges(targetUserId, [], revisionCursor(head.latestRevision), {
        pullCompleted: false,
      });
    },
    [convex, readSnapshot],
  );

  const runOutboxEntry = React.useMemo(
    () =>
      createOutboxEntryRunner<OutboxEntry, LocalEntity>({
        decodePayload: (payload) => payload,
        getMappedCloudId,
        mutate: (mutation, args) => convex.mutation(mutation as never, args as never),
        queryReceipt: (clientMutationId) =>
          convex.query(api.sync.queries.mutationReceipt, { clientMutationId }),
        beforeMutation: async (targetUserId, entry) => {
          if (entry.operation.startsWith('budget.')) {
            // Budgets became category limits: an older version's queued budget change is dropped.
            return legacyBudgetReceipt(targetUserId, entry.recordId ?? '');
          }
          return null;
        },
      }),
    [convex],
  );

  const resolveConflictRecord = React.useMemo(
    () =>
      createConflictRecordResolver<OutboxEntry, LocalRecord, LocalEntity>({
        pullChanges,
        readConflicts,
        getLocalRecord,
      }),
    [pullChanges],
  );

  const flush = React.useCallback(async () => {
    if (signingOut.current || !userId || !validatedOnline) return;
    if (running.current) return activeSync.current ?? undefined;
    running.current = true;
    setIsSyncing(true);
    setSyncError(null);
    const task = (async () => {
      try {
        await recoverInterruptedSync(userId);
        if (!(await hasCompletedBootstrap(userId))) await bootstrap(userId);
        await resnapshotLegacyCursor(userId);
        if (await hasPendingSyncWindowBackfill(userId)) {
          const days = await getSyncWindow(userId);
          const { startAt, endAt } = syncWindowRange(days);
          let backfillFailed = false;
          const results = await Promise.allSettled([
            fetchTransactionRange(startAt, endAt).catch((error: unknown) => {
              backfillFailed = true;
              throw error;
            }),
            fetchGroupHistoryRange(
              userId,
              startAt,
              endAt,
              groupSyncConcurrency(DEFAULT_SYNC_CONCURRENCY - 1),
              () => backfillFailed,
            ).catch((error: unknown) => {
              backfillFailed = true;
              throw error;
            }),
          ]);
          const rejected = results.find(
            (result): result is PromiseRejectedResult => result.status === 'rejected',
          );
          if (rejected) throw rejected.reason;
          await markSyncWindowBackfillCompleted(userId, days);
        }
        await pullChanges(userId);
        await syncOutbox(userId, (entry) => runOutboxEntry(userId, entry), {
          resolveConflictRecord: (entry) => resolveConflictRecord(userId, entry),
        });
        await pullChanges(userId);
        await pruneSyncedOutbox(userId);
        const { accountSnapshotRevision } = await getSyncState(userId);
        if (accountSnapshotRevision !== null) {
          await readAccountSnapshot(userId, accountSnapshotRevision);
        }
      } catch (error) {
        if (!signingOut.current) {
          console.warn('[sync] flush failed', error);
          setSyncError(describeSyncError(error, describeSyncError('SYNC_FAILED')));
        }
      } finally {
        const shouldSyncAgain =
          syncWindowChangeDuringFlush.current || remoteChangeDuringFlush.current;
        syncWindowChangeDuringFlush.current = false;
        remoteChangeDuringFlush.current = false;
        running.current = false;
        setIsSyncing(false);
        if (shouldSyncAgain && validatedOnline && !signingOut.current)
          queueMicrotask(() => void flush());
      }
    })();
    activeSync.current = task;
    try {
      await task;
    } finally {
      if (activeSync.current === task) activeSync.current = null;
    }
  }, [
    bootstrap,
    fetchGroupHistoryRange,
    fetchTransactionRange,
    pullChanges,
    readAccountSnapshot,
    resnapshotLegacyCursor,
    resolveConflictRecord,
    runOutboxEntry,
    userId,
    validatedOnline,
  ]);
  const stopSyncBeforeSignOut = React.useCallback(async () => {
    signingOut.current = true;
    await activeSync.current;
    await Promise.allSettled([...rangeFetches.current.values()]);
  }, []);
  const resumeSyncAfterSignOutFailure = React.useCallback(() => {
    signingOut.current = false;
    void flush();
  }, [flush]);

  React.useEffect(() => {
    if (!userId || !validatedOnline || scopedStatus.pending === 0) return;
    let active = true;
    void hasCompletedBootstrap(userId)
      .then((complete) => {
        if (active && complete) void flush();
      })
      .catch((error: unknown) => {
        console.warn('[sync] bootstrap check failed', error);
        if (active)
          setSyncError(describeSyncError(error, describeSyncError('LOCAL_STORAGE_FAILED')));
      });
    return () => {
      active = false;
    };
  }, [flush, scopedStatus.pending, userId, validatedOnline]);

  React.useEffect(() => {
    if (!userId) {
      setStatus(emptyStatus);
      setFailedEntries([]);
      setConflicts([]);
      setNextRetryAt(null);
      setSyncWindowState(30);
      setStatusUserId(null);
      return;
    }
    let active = true;
    const refresh = () =>
      Promise.all([
        getSyncState(userId),
        getSyncWindow(userId),
        listActiveOutbox(userId),
        readConflicts(userId),
      ])
        .then(([cursorState, nextWindow, entries, nextConflicts]) => {
          if (active) {
            setStatus(
              summarizeLocalSyncStatus(
                entries,
                cursorState.lastSyncedAt,
                cursorState.accountBalancesPending,
              ),
            );
            setFailedEntries(entries.filter((entry) => entry.status === 'failed'));
            setConflicts(nextConflicts);
            const retryTimes = entries
              .filter((entry) => entry.status === 'pending' && entry.nextRetryAt !== undefined)
              .map((entry) => entry.nextRetryAt as number);
            setNextRetryAt(retryTimes.length > 0 ? Math.min(...retryTimes) : null);
            setStatusUserId(userId);
            setSyncWindowState(nextWindow);
          }
        })
        .catch((error: unknown) => {
          console.warn('[sync] local status refresh failed', error);
          if (active)
            setSyncError(describeSyncError(error, describeSyncError('LOCAL_STORAGE_FAILED')));
        });
    const coalescer = createSyncStatusRefreshCoalescer(refresh);
    coalescer.runNow();
    const unsubscribe = subscribeLocalData(userId, coalescer.schedule, ['syncStatus']);
    return () => {
      active = false;
      coalescer.dispose();
      unsubscribe();
    };
  }, [userId]);

  React.useEffect(() => {
    if (!userId || !validatedOnline || nextRetryAt === null) return;
    const delay = Math.max(0, nextRetryAt - Date.now());
    const timer = setTimeout(() => {
      void flush();
    }, delay);
    return () => clearTimeout(timer);
  }, [flush, nextRetryAt, userId, validatedOnline]);
  React.useEffect(() => {
    if (!userId || !validatedOnline) return;
    let active = true;
    void hasCompletedBootstrap(userId)
      .then(async (complete) => {
        const needsRefresh = complete && (await needsAccountSnapshotRefresh(userId));
        if (!active) return;
        const start = pullStart(await getSyncCursor(userId));
        if (!active) return;
        const newRevision =
          remoteRevision !== undefined &&
          (start.kind === 'legacy' || BigInt(remoteRevision) > start.afterRevision);
        if (running.current) {
          remoteChangeDuringFlush.current ||= newRevision;
        } else if (!complete || needsRefresh || newRevision) {
          void flush();
        }
      })
      .catch((error: unknown) => {
        console.warn('[sync] revision check failed', error);
        if (active)
          setSyncError(describeSyncError(error, describeSyncError('LOCAL_STORAGE_FAILED')));
      });
    return () => {
      active = false;
    };
  }, [flush, remoteRevision, userId, validatedOnline]);

  const retryNow = React.useCallback(async () => {
    if (!userId || signingOut.current) return;
    await activeSync.current;
    if (signingOut.current) return;
    await requestAccountSnapshotRefresh(userId);
    await retryFailed(userId);
    await flush();
  }, [flush, userId]);
  const retryEntry = React.useCallback(
    async (localId: string) => {
      if (!userId) return;
      await retryFailedEntry(userId, localId);
      await flush();
    },
    [flush, userId],
  );
  const discardEntry = React.useCallback(
    async (localId: string) => {
      if (!userId || signingOut.current || running.current) return;
      await discardFailedEntry(userId, localId);
      if (validatedOnline) await flush();
    },
    [flush, userId, validatedOnline],
  );
  const resolveConflict = React.useCallback(
    async (conflictId: string, winner: 'local' | 'cloud') => {
      if (!userId || signingOut.current || running.current) return;
      await resolveLocalConflict(userId, conflictId, winner);
      if (validatedOnline) await flush();
    },
    [flush, userId, validatedOnline],
  );
  const updateSyncWindow = React.useCallback(
    async (days: LocalSyncWindow) => {
      if (!userId) throw new Error('AUTH_REQUIRED');
      await persistSyncWindow(userId, days);
      setSyncWindowState(days);
      if (validatedOnline) {
        if (running.current) syncWindowChangeDuringFlush.current = true;
        else await flush();
      }
    },
    [flush, userId, validatedOnline],
  );

  const groupWrites = React.useMemo(() => {
    const context = () => {
      if (!userId) throw new Error('AUTH_REQUIRED');
      return {
        convex,
        userId,
        online: validatedOnline,
        refresh: () => void flush(),
      };
    };
    return {
      updateGroupExpense: (request: GroupExpenseUpdateRequest) =>
        updateGroupExpense(context(), request),
      deleteGroupExpense: (transaction: LocalRecord) => deleteGroupExpense(context(), transaction),
      removeSettlement: (settlement: string | LocalRecord) =>
        removeSettlement(context(), settlement),
    };
  }, [convex, flush, userId, validatedOnline]);

  const value = React.useMemo<BrowserSyncContextValue>(
    () => ({
      ...groupWrites,
      userId,
      identityReady,
      isConnected,
      isSyncing,
      syncError: statusUserId === userId ? syncError : null,
      status: scopedStatus,
      failedEntries: scopedFailedEntries,
      conflicts: scopedConflicts,
      syncWindow,
      setSyncWindow: updateSyncWindow,
      retryNow,
      retryEntry,
      discardEntry,
      resolveConflict,
      stopSyncBeforeSignOut,
      resumeSyncAfterSignOutFailure,
      fetchTransactionRange,
      fetchGroupRange,
      read: <T extends LocalRecord = LocalRecord>(entityType: LocalEntity) =>
        userId ? readLocal<T>(userId, entityType) : Promise.resolve([]),
    }),
    [
      groupWrites,
      identityReady,
      fetchGroupRange,
      fetchTransactionRange,
      isConnected,
      isSyncing,
      discardEntry,
      retryEntry,
      resolveConflict,
      retryNow,
      resumeSyncAfterSignOutFailure,
      stopSyncBeforeSignOut,
      scopedConflicts,
      scopedFailedEntries,
      scopedStatus,
      statusUserId,
      syncError,
      syncWindow,
      updateSyncWindow,
      userId,
    ],
  );

  return <BrowserSyncContext.Provider value={value}>{children}</BrowserSyncContext.Provider>;
}

export function useBrowserSync(): BrowserSyncContextValue {
  const context = React.useContext(BrowserSyncContext);
  if (!context) throw new Error('BROWSER_SYNC_PROVIDER_REQUIRED');
  return context;
}
