'use client';

import React from 'react';
import { api } from '@convex/_generated/api';
import type { GroupSettlementRangeResult, GroupTransactionRangeResult } from '@convex/sync/types';
import { useConvex, useConvexAuth, useConvexConnectionState, useQuery } from 'convex/react';
import type { ConvexReactClient } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import type {
  LocalConflict,
  LocalEntity,
  LocalRecord,
  LocalSyncStatus,
  LocalSyncWindow,
  OutboxEntry,
  SyncReceipt,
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
  markAccountSnapshotRefreshed,
  needsAccountSnapshotRefresh,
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
  'accounts',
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

type BrowserSyncContextValue = {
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
  return {
    preserveLocalWrites: entityType === 'account',
    skipLocalWrites: entityType === 'transaction',
  };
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

async function sendMutation(
  convex: ConvexReactClient,
  userId: string,
  entry: OutboxEntry,
): Promise<void> {
  const payload = entry.payload;
  const mapId = async (entity: LocalEntity, id: unknown): Promise<string> => {
    const value = String(id ?? '');
    return (await getMappedCloudId(userId, entity, value)) ?? value;
  };
  switch (entry.operation) {
    case 'account.create':
      await convex.mutation(api.accounts.mutations.create, payload as never);
      return;
    case 'account.rename':
      await convex.mutation(api.accounts.mutations.rename, {
        ...payload,
        accountId: await mapId('account', payload.accountId),
      } as never);
      return;
    case 'account.updateDetails':
      await convex.mutation(api.accounts.mutations.updateDetails, {
        ...payload,
        accountId: await mapId('account', payload.accountId),
      } as never);
      return;
    case 'account.setIcon':
      await convex.mutation(api.accounts.mutations.setIcon, {
        ...payload,
        accountId: await mapId('account', payload.accountId),
      } as never);
      return;
    case 'account.setColor':
      await convex.mutation(api.accounts.mutations.setColor, {
        ...payload,
        accountId: await mapId('account', payload.accountId),
      } as never);
      return;
    case 'account.archive':
      await convex.mutation(api.accounts.mutations.archive, {
        ...payload,
        accountId: await mapId('account', payload.accountId),
      } as never);
      return;
    case 'category.create':
      await convex.mutation(api.categories.mutations.create, {
        ...payload,
        ...(typeof payload.parentId === 'string'
          ? { parentId: await mapId('category', payload.parentId) }
          : {}),
      } as never);
      return;
    case 'category.rename':
      await convex.mutation(api.categories.mutations.rename, {
        ...payload,
        categoryId: await mapId('category', payload.categoryId),
      } as never);
      return;
    case 'category.setIcon':
      await convex.mutation(api.categories.mutations.setIcon, {
        ...payload,
        categoryId: await mapId('category', payload.categoryId),
      } as never);
      return;
    case 'category.setPreferences':
      await convex.mutation(api.categories.mutations.setPreferences, {
        ...payload,
        categoryId: await mapId('category', payload.categoryId),
      } as never);
      return;
    case 'category.setLimit':
      await convex.mutation(api.categories.mutations.setLimit, {
        ...payload,
        categoryId: await mapId('category', payload.categoryId),
      } as never);
      return;
    case 'category.archive':
      await convex.mutation(api.categories.mutations.archive, {
        ...payload,
        categoryId: await mapId('category', payload.categoryId),
      } as never);
      return;
    // Budgets became category limits: budget changes queued by an older version are dropped.
    case 'budget.create':
    case 'budget.update':
    case 'budget.archive':
      return;
    case 'transaction.create': {
      const categoryId = typeof payload.categoryId === 'string' ? payload.categoryId : null;
      const transferAccountId =
        typeof payload.transferAccountId === 'string' ? payload.transferAccountId : null;
      await convex.mutation(api.transactions.mutations.create, {
        ...payload,
        accountId: await mapId('account', payload.accountId),
        ...(categoryId ? { categoryId: await mapId('category', categoryId) } : {}),
        ...(transferAccountId
          ? { transferAccountId: await mapId('account', transferAccountId) }
          : {}),
      } as never);
      return;
    }
    case 'transaction.update': {
      const categoryId = typeof payload.categoryId === 'string' ? payload.categoryId : null;
      const transferAccountId =
        typeof payload.transferAccountId === 'string' ? payload.transferAccountId : null;
      await convex.mutation(api.transactions.mutations.update, {
        ...payload,
        transactionId: await mapId('transaction', payload.transactionId),
        accountId: await mapId('account', payload.accountId),
        ...(categoryId ? { categoryId: await mapId('category', categoryId) } : {}),
        ...(transferAccountId
          ? { transferAccountId: await mapId('account', transferAccountId) }
          : {}),
      } as never);
      return;
    }
    case 'transaction.delete':
      await convex.mutation(api.transactions.mutations.softDelete, {
        ...payload,
        transactionId: await mapId('transaction', String(payload.transactionId)),
      } as never);
      return;
    case 'group.create':
      await convex.mutation(api.groups.mutations.create, payload as never);
      return;
    case 'group.update':
      await convex.mutation(api.groups.mutations.updateSettings, {
        ...payload,
        groupId: await mapId('group', payload.groupId),
      } as never);
      return;
    case 'group.setMemberRole':
      await convex.mutation(api.groups.mutations.setMemberRole, {
        ...payload,
        groupId: await mapId('group', payload.groupId),
      } as never);
      return;
    case 'group.addExpense': {
      const { accountId: rawAccountId, ...rest } = payload;
      await convex.mutation(api.groups.mutations.addExpense, {
        ...rest,
        groupId: await mapId('group', payload.groupId),
        ...(typeof rawAccountId === 'string' && rawAccountId
          ? { accountId: await mapId('account', rawAccountId) }
          : {}),
        ...(typeof payload.categoryId === 'string'
          ? { categoryId: await mapId('category', payload.categoryId) }
          : {}),
      } as never);
      return;
    }
    case 'settlement.create':
      await convex.mutation(api.settlements.mutations.create, {
        ...payload,
        groupId: await mapId('group', payload.groupId),
        accountId: await mapId('account', payload.accountId),
      } as never);
      return;
    case 'group.updateExpense': {
      const { accountId: rawAccountId, ...rest } = payload;
      await convex.mutation(api.groups.mutations.updateExpense, {
        ...rest,
        transactionId: await mapId('transaction', payload.transactionId),
        ...(typeof rawAccountId === 'string' && rawAccountId
          ? { accountId: await mapId('account', rawAccountId) }
          : {}),
        ...(typeof payload.categoryId === 'string'
          ? { categoryId: await mapId('category', payload.categoryId) }
          : {}),
      } as never);
      return;
    }
    case 'group.deleteExpense':
      await convex.mutation(api.groups.mutations.deleteExpense, {
        ...payload,
        transactionId: await mapId('transaction', payload.transactionId),
      } as never);
      return;
    case 'settlement.remove':
      await convex.mutation(api.settlements.mutations.remove, {
        ...payload,
        settlementId: await mapId('settlement', payload.settlementId),
      } as never);
      return;
    case 'goal.create':
      await convex.mutation(api.goals.mutations.create, {
        ...payload,
        ...(typeof payload.accountId === 'string'
          ? { accountId: await mapId('account', payload.accountId) }
          : {}),
      } as never);
      return;
    case 'goal.contribute':
      await convex.mutation(api.goals.mutations.contribute, {
        ...payload,
        goalId: await mapId('goal', payload.goalId),
      } as never);
      return;
    case 'goal.setIcon':
      await convex.mutation(api.goals.mutations.setIcon, {
        ...payload,
        goalId: await mapId('goal', payload.goalId),
      } as never);
      return;
    case 'goal.update':
      await convex.mutation(api.goals.mutations.update, {
        ...payload,
        goalId: await mapId('goal', payload.goalId),
        ...(typeof payload.accountId === 'string'
          ? { accountId: await mapId('account', payload.accountId) }
          : {}),
      } as never);
      return;
    case 'goal.archive':
      await convex.mutation(api.goals.mutations.archive, {
        ...payload,
        goalId: await mapId('goal', payload.goalId),
      } as never);
      return;
    case 'recurring.create':
      await convex.mutation(api.recurring.mutations.create, {
        ...payload,
        accountId: await mapId('account', payload.accountId),
      } as never);
      return;
    case 'recurring.setEnabled':
      await convex.mutation(api.recurring.mutations.setEnabled, {
        ...payload,
        ruleId: await mapId('recurringRule', payload.ruleId),
      } as never);
      return;
    case 'recurring.delete':
      await convex.mutation(api.recurring.mutations.remove, {
        ...payload,
        ruleId: await mapId('recurringRule', payload.ruleId),
      } as never);
      return;
    case 'notification.preferences':
      await convex.mutation(api.notifications.mutations.setPreferences, payload as never);
      return;
    case 'notification.markRead':
      await convex.mutation(api.notifications.mutations.markRead, {
        ...payload,
        notificationId: await mapId('notification', payload.notificationId),
      } as never);
      return;
    case 'notification.markAllRead':
      await convex.mutation(api.notifications.mutations.markAllRead, payload as never);
      return;
    case 'notification.markUnread':
      await convex.mutation(api.notifications.mutations.markUnread, {
        ...payload,
        notificationId: await mapId('notification', payload.notificationId),
      } as never);
      return;
    case 'notification.remove':
      await convex.mutation(api.notifications.mutations.remove, {
        ...payload,
        notificationId: await mapId('notification', payload.notificationId),
      } as never);
      return;
    case 'user.update':
      await convex.mutation(api.users.mutations.update, payload as never);
      return;
    case 'user.defaultAccount':
      await convex.mutation(api.users.mutations.setDefaultAccount, {
        ...payload,
        accountId: payload.accountId === null ? null : await mapId('account', payload.accountId),
      } as never);
      return;
    case 'user.defaultCategory':
      await convex.mutation(api.users.mutations.setDefaultCategory, {
        ...payload,
        categoryId:
          payload.categoryId === null ? null : await mapId('category', payload.categoryId),
      } as never);
      return;
    default:
      throw new Error(`UNSUPPORTED_SYNC_OPERATION:${entry.operation}`);
  }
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
  const scopedFailedEntries = statusUserId === userId ? failedEntries : [];
  const scopedConflicts = statusUserId === userId ? conflicts : [];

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
    async (targetUserId: string) => {
      let cursor: string | null = null;
      let complete = true;
      while (true) {
        const page: SectionBootstrapPage = await convex.query(api.sync.queries.bootstrapSection, {
          section: 'accounts',
          paginationOpts: { numItems: 100, cursor },
        });
        if (page.section !== 'accounts') throw new Error('INVALID_ACCOUNT_SNAPSHOT');
        if (!(await upsert(targetUserId, 'account', page.page as LocalRecord[]))) complete = false;
        await upsert(targetUserId, 'accountMember', page.related as LocalRecord[]);
        if (page.isDone) break;
        if (!page.continueCursor || page.continueCursor === cursor)
          throw new Error('INVALID_SYNC_CURSOR');
        cursor = page.continueCursor;
      }
      return complete;
    },
    [convex],
  );

  const pullChanges = React.useCallback(
    async (targetUserId: string) => {
      const start = pullStart(await getSyncCursor(targetUserId));
      // flush() re-reads the snapshot before pulling when an older version left a cursor behind.
      if (start.kind === 'legacy') throw new Error('SYNC_SNAPSHOT_REQUIRED');
      let afterRevision = start.afterRevision;
      let accountSnapshotsStale = false;
      try {
        while (true) {
          // Resume by revision: a finished page's continueCursor never sees later changes.
          const page: ChangesPage = await convex.query(api.sync.queries.changes, {
            afterRevision,
            paginationOpts: { numItems: 100, cursor: null },
          });
          accountSnapshotsStale ||= page.page.some(
            (change) => change.entityType === 'transactions',
          );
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
        if (accountSnapshotsStale) await readAccountSnapshot(targetUserId);
        lastPullFailed.current = false;
      } catch (error) {
        lastPullFailed.current = true;
        throw error;
      }
    },
    [convex, readAccountSnapshot],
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
            if (page.section === 'accounts') {
              await upsert(targetUserId, 'account', page.page as LocalRecord[]);
              await upsert(targetUserId, 'accountMember', page.related as LocalRecord[]);
            } else if (page.section === 'groupMemberships') {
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
      await applyCloudChanges(targetUserId, [], revisionCursor(head.latestRevision), {
        pullCompleted: false,
      });
    },
    [convex, readSnapshot],
  );

  const runOutboxEntry = React.useCallback(
    async (targetUserId: string, entry: OutboxEntry): Promise<SyncReceipt> => {
      if (entry.operation.startsWith('budget.')) {
        // Budgets became category limits: an older version's queued budget change is dropped.
        return legacyBudgetReceipt(targetUserId, entry.recordId ?? '');
      }
      await sendMutation(convex, targetUserId, entry);
      const receipt = await convex.query(api.sync.queries.mutationReceipt, {
        clientMutationId: entry.clientMutationId,
      });
      if (!receipt?.serverId || !receipt.revision || receipt.updatedAt === null)
        throw new Error('SYNC_RECEIPT_REQUIRED');
      return {
        serverId: String(receipt.serverId),
        revision: String(receipt.revision),
        updatedAt: receipt.updatedAt,
      };
    },
    [convex],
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
        else await resnapshotLegacyCursor(userId);
        if (await needsAccountSnapshotRefresh(userId)) {
          if (await readAccountSnapshot(userId)) await markAccountSnapshotRefreshed(userId);
        }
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
          resolveConflictRecord: async (entry) => {
            if (!entry.entityType || !entry.recordId) return null;
            try {
              await pullChanges(userId);
            } catch {
              /* Fall back to local snapshot if pulling latest cloud record fails. */
            }
            const openConflicts = await readConflicts(userId);
            const matched = openConflicts.find(
              (conflict) =>
                conflict.entityType === entry.entityType && conflict.recordId === entry.recordId,
            );
            if (matched) return matched.cloudRecord;
            return getLocalRecord(userId, entry.entityType, entry.recordId);
          },
        });
        await pullChanges(userId);
        await pruneSyncedOutbox(userId);
      } catch (error) {
        if (!signingOut.current) {
          console.warn('[sync] flush failed', error);
          setSyncError(describeSyncError(error, describeSyncError('SYNC_FAILED')));
        }
      } finally {
        const shouldRefetchWindow = syncWindowChangeDuringFlush.current;
        syncWindowChangeDuringFlush.current = false;
        running.current = false;
        setIsSyncing(false);
        if (shouldRefetchWindow && validatedOnline && !signingOut.current)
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
            setStatus(summarizeLocalSyncStatus(entries, cursorState.lastSyncedAt));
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
        if (!complete || needsRefresh) {
          void flush();
          return;
        }
        if (!remoteRevision) return;
        const { revision } = await getSyncState(userId);
        if (active && BigInt(remoteRevision) > BigInt(revision)) void flush();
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
    if (!userId) return;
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
