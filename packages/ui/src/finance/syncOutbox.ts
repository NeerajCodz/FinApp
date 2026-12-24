import {
  outboxErrorText,
  rejectedDefault as rejectedDefaultFor,
  syncErrorCode,
  type ProfileDefaultField,
} from './syncErrors';

export type OfflineSyncEntity =
  | 'profile'
  | 'settings'
  | 'account'
  | 'accountMember'
  | 'category'
  | 'transaction'
  | 'transactionTag'
  | 'group'
  | 'groupMember'
  | 'groupInvite'
  | 'expensePayer'
  | 'expenseParticipant'
  | 'settlement'
  | 'budget'
  | 'goal'
  | 'goalContribution'
  | 'recurringRule'
  | 'notification'
  | 'receiptMetadata';

export type OfflineSyncRecord = Record<string, unknown> & { id?: string; _id?: string };

export type OutboxStatus = 'pending' | 'syncing' | 'failed' | 'synced' | 'conflict';

export type OutboxEntryBase<TPayload = unknown, TEntity extends string = string> = {
  localId: string;
  operation: string;
  payload: TPayload;
  clientMutationId: string;
  entityType?: TEntity;
  recordId?: string;
  nextRetryAt?: number;
  dependencies?: readonly string[];
  retryCount: number;
  lastError?: string;
  status: OutboxStatus;
};

export type SyncReceipt = {
  serverId: string;
  revision: string;
  updatedAt: number;
};

export type ConflictReview = {
  status: 'conflict';
  reason: string;
  action: 'Review changes';
};

export type OfflineSyncConflict<
  TRecord extends OfflineSyncRecord = OfflineSyncRecord,
  TEntity extends string = OfflineSyncEntity,
> = {
  id: string;
  entityType: TEntity;
  recordId: string;
  localRecord: TRecord;
  cloudRecord: TRecord;
  localUpdatedAt: number;
  cloudUpdatedAt: number;
  createdAt: number;
  resolvedAt?: number | null;
};

export type RecordOutboxConflictOptions<TRecord extends OfflineSyncRecord = OfflineSyncRecord> = {
  localRecord?: TRecord | null;
  cloudRecord?: TRecord | null;
  retryCount?: number;
  lastError?: string;
};

/**
 * Shared contract for platform offline repositories (SQLite on mobile, IndexedDB on web)
 * participating in outbox flushing, ID mapping, and conflict recording.
 */
export interface OfflineSyncRepositoryAdapter<
  TEntry extends OutboxEntryBase = OutboxEntryBase,
  TRecord extends OfflineSyncRecord = OfflineSyncRecord,
  TEntity extends string = OfflineSyncEntity,
> {
  listActiveOutbox(userId: string, statuses?: readonly OutboxStatus[]): Promise<readonly TEntry[]>;
  getOutboxEntry(userId: string, localId: string): Promise<TEntry | null>;
  getMappedLocalIds(userId: string): Promise<Set<string>>;
  updateOutboxStatus(
    userId: string,
    localId: string,
    status: OutboxStatus,
    retryCount: number,
    nextRetryAt?: number | null,
    lastError?: string | null,
  ): Promise<void>;
  markSynced(
    userId: string,
    localId: string,
    entityType: TEntity,
    recordId: string,
    receipt: SyncReceipt,
  ): Promise<void>;
  markOperationSynced(userId: string, localId: string, receipt: SyncReceipt): Promise<void>;
  dropRejectedDefault(
    userId: string,
    localId: string,
    field: ProfileDefaultField,
    rejectedId: string,
  ): Promise<void>;
  getLocalRecord(userId: string, entityType: TEntity, id: string): Promise<TRecord | null>;
  recordOutboxConflict(
    userId: string,
    entry: TEntry,
    options?: RecordOutboxConflictOptions<TRecord>,
  ): Promise<void>;
  getMappedCloudId(userId: string, entityType: TEntity, localId: string): Promise<string | null>;
  readConflicts(userId: string): Promise<readonly OfflineSyncConflict<TRecord, TEntity>[]>;
}

/**
 * Bulk writes (one call for many records) settle as operations: their receipt's entity is not
 * the local record they were queued against, so it must never remap that record's id.
 */
export const BULK_OPERATIONS = new Set(['notification.markAllRead']);

/** Maximum automatic retry attempts for transient network/server errors before marking failed. */
export const MAX_TRANSIENT_RETRIES = 6;

const retryDelays = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000] as const;

export function nextRetryDelay(retryCount: number): number {
  if (!Number.isFinite(retryCount)) return retryDelays[0];
  const index = Math.max(0, Math.ceil(retryCount) - 1);
  return retryDelays[Math.min(index, retryDelays.length - 1)] ?? retryDelays[0];
}

export function markConflict(reason: string): ConflictReview {
  return { status: 'conflict', reason, action: 'Review changes' };
}

export function isTransientSyncFailure(error: unknown): boolean {
  if (error && typeof error === 'object') {
    const details = error as { status?: unknown; data?: unknown };
    if (typeof details.status === 'number')
      return details.status === 408 || details.status === 429 || details.status >= 500;
    if (details.data !== undefined) return false;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /network|fetch|timeout|timed out|disconnect|offline|websocket|socket|connection|temporar|unavailable|econn|etimedout|\b(408|429|502|503|504)\b/i.test(
    message,
  );
}

/**
 * A default account or category the server refuses because that record is archived or gone.
 * Retrying can never succeed, so the entry is dropped and the local default forgotten.
 */
export function findRejectedDefault<TPayload>(
  entry: Pick<OutboxEntryBase<TPayload>, 'operation' | 'payload'>,
  error: unknown,
  decodePayload: (payload: TPayload) => Record<string, unknown>,
): { field: ProfileDefaultField; id: string } | null {
  if (entry.operation !== 'user.defaultAccount' && entry.operation !== 'user.defaultCategory')
    return null;
  let payload: Record<string, unknown>;
  try {
    payload = decodePayload(entry.payload);
  } catch {
    return null;
  }
  return rejectedDefaultFor({ operation: entry.operation, payload }, error);
}

export type SharedSyncResult = {
  localId: string;
  status: 'synced' | 'dropped' | 'failed' | 'conflict';
  serverId?: string;
  retryAfter?: number;
  conflict?: ConflictReview;
};

export type SyncOutboxRunOptions<
  TEntry extends OutboxEntryBase = OutboxEntryBase,
  TRecord extends OfflineSyncRecord = OfflineSyncRecord,
> = {
  entries?: readonly TEntry[];
  resolveConflictRecord?: (entry: TEntry) => Promise<TRecord | null>;
};

export type SyncOutboxAdapter<
  TEntry extends OutboxEntryBase = OutboxEntryBase,
  TRecord extends OfflineSyncRecord = OfflineSyncRecord,
  TEntity extends string = OfflineSyncEntity,
> = Pick<
  OfflineSyncRepositoryAdapter<TEntry, TRecord, TEntity>,
  | 'listActiveOutbox'
  | 'getOutboxEntry'
  | 'getMappedLocalIds'
  | 'updateOutboxStatus'
  | 'markSynced'
  | 'markOperationSynced'
  | 'dropRejectedDefault'
  | 'getLocalRecord'
  | 'recordOutboxConflict'
> & {
  decodePayload: (payload: TEntry['payload']) => Record<string, unknown>;
};

const OUTBOX_BATCH_LIMIT = 25;

function orderBatchCandidates<TEntry extends OutboxEntryBase>(
  candidates: readonly TEntry[],
): TEntry[] {
  const count = candidates.length;
  if (count <= 1) return [...candidates];
  const producers = new Map<string, number>();
  const lastByRecord = new Map<string, number>();
  const dependents = Array.from({ length: count }, () => new Set<number>());
  const inDegree = new Array<number>(count).fill(0);

  const addEdge = (from: number, to: number) => {
    if (from === to || dependents[from]!.has(to)) return;
    dependents[from]!.add(to);
    inDegree[to] = inDegree[to]! + 1;
  };

  for (let i = 0; i < count; i += 1) {
    const entry = candidates[i]!;
    if (entry.entityType && entry.recordId) {
      const typedKey = `${entry.entityType}:${entry.recordId}`;
      const previous = lastByRecord.get(typedKey);
      if (previous !== undefined) addEdge(previous, i);
      lastByRecord.set(typedKey, i);
      if (!BULK_OPERATIONS.has(entry.operation)) {
        if (!producers.has(typedKey)) producers.set(typedKey, i);
        if (!producers.has(entry.recordId)) producers.set(entry.recordId, i);
      }
    }
  }

  for (let i = 0; i < count; i += 1) {
    for (const dependency of candidates[i]!.dependencies ?? []) {
      const producer = producers.get(dependency);
      if (producer !== undefined) addEdge(producer, i);
    }
  }

  const ordered: TEntry[] = [];
  const emitted = new Array<boolean>(count).fill(false);
  while (ordered.length < count) {
    let nextIndex = -1;
    for (let i = 0; i < count; i += 1) {
      if (!emitted[i] && inDegree[i] === 0) {
        nextIndex = i;
        break;
      }
    }
    if (nextIndex === -1) break;
    emitted[nextIndex] = true;
    ordered.push(candidates[nextIndex]!);
    for (const dependent of dependents[nextIndex]!) {
      inDegree[dependent] = inDegree[dependent]! - 1;
    }
  }

  if (ordered.length < count) {
    for (let i = 0; i < count; i += 1) {
      if (!emitted[i]) ordered.push(candidates[i]!);
    }
  }
  return ordered;
}

function areDependenciesSatisfied(
  mappedIds: ReadonlySet<string>,
  dependencies: readonly string[],
): boolean {
  return dependencies.every((dependency) => mappedIds.has(dependency));
}

export function createSyncOutbox<
  TEntry extends OutboxEntryBase = OutboxEntryBase,
  TRecord extends OfflineSyncRecord = OfflineSyncRecord,
  TEntity extends string = OfflineSyncEntity,
>(adapter: SyncOutboxAdapter<TEntry, TRecord, TEntity>) {
  async function syncOutbox(
    userId: string,
    send: (entry: TEntry) => Promise<SyncReceipt>,
    options: SyncOutboxRunOptions<TEntry, TRecord> = {},
  ): Promise<SharedSyncResult[]> {
    const sourceEntries = options.entries ?? (await adapter.listActiveOutbox(userId, ['pending']));
    const candidates = orderBatchCandidates(
      sourceEntries.filter((entry) => entry.status === 'pending'),
    );
    const mappedIds = await adapter.getMappedLocalIds(userId);
    const results: SharedSyncResult[] = [];
    const attempted = new Set<string>();
    const blockedRecords = new Set<string>();
    let madeProgress = true;

    while (madeProgress && results.length < OUTBOX_BATCH_LIMIT) {
      madeProgress = false;
      const iterationBlockedRecords = new Set(blockedRecords);
      const now = Date.now();
      for (const candidate of candidates) {
        if (attempted.has(candidate.localId)) continue;
        const recordKey =
          candidate.entityType && candidate.recordId
            ? `${candidate.entityType}:${candidate.recordId}`
            : null;
        if (recordKey && iterationBlockedRecords.has(recordKey)) {
          if (blockedRecords.has(recordKey)) attempted.add(candidate.localId);
          continue;
        }
        if (candidate.nextRetryAt !== undefined && candidate.nextRetryAt > now) {
          attempted.add(candidate.localId);
          if (recordKey) {
            blockedRecords.add(recordKey);
            iterationBlockedRecords.add(recordKey);
          }
          continue;
        }
        if (!areDependenciesSatisfied(mappedIds, candidate.dependencies ?? [])) {
          if (recordKey) iterationBlockedRecords.add(recordKey);
          continue;
        }
        const current = await adapter.getOutboxEntry(userId, candidate.localId);
        if (!current || current.status !== 'pending') {
          attempted.add(candidate.localId);
          continue;
        }
        if (current.nextRetryAt !== undefined && current.nextRetryAt > Date.now()) {
          attempted.add(current.localId);
          if (recordKey) {
            blockedRecords.add(recordKey);
            iterationBlockedRecords.add(recordKey);
          }
          continue;
        }
        if (!areDependenciesSatisfied(mappedIds, current.dependencies ?? [])) {
          if (recordKey) iterationBlockedRecords.add(recordKey);
          continue;
        }

        attempted.add(current.localId);
        madeProgress = true;
        await adapter.updateOutboxStatus(userId, current.localId, 'syncing', current.retryCount);
        try {
          const receipt = await send(current);
          if (current.entityType && current.recordId && !BULK_OPERATIONS.has(current.operation)) {
            await adapter.markSynced(
              userId,
              current.localId,
              current.entityType as TEntity,
              current.recordId,
              receipt,
            );
            mappedIds.add(current.recordId);
            mappedIds.add(`${current.entityType}:${current.recordId}`);
          } else {
            await adapter.markOperationSynced(userId, current.localId, receipt);
          }
          results.push({
            localId: current.localId,
            status: 'synced',
            serverId: receipt.serverId,
          });
        } catch (error) {
          // A default naming an archived or deleted record can never sync: drop it, not retry.
          const rejected = findRejectedDefault(current, error, adapter.decodePayload);
          if (rejected) {
            await adapter.dropRejectedDefault(userId, current.localId, rejected.field, rejected.id);
            results.push({ localId: current.localId, status: 'dropped' });
            if (results.length >= OUTBOX_BATCH_LIMIT) break;
            continue;
          }
          // Convex wraps server errors, so match the code inside the message, not the whole text.
          const conflict =
            syncErrorCode(error) === 'TRANSACTION_CHANGED'
              ? markConflict('TRANSACTION_CHANGED')
              : undefined;
          const retryCount = current.retryCount + 1;
          // Known server codes become readable sentences instead of raw Convex errors.
          const safeError = outboxErrorText(error);
          if (conflict) {
            const localRecord =
              current.entityType && current.recordId
                ? await adapter.getLocalRecord(
                    userId,
                    current.entityType as TEntity,
                    current.recordId,
                  )
                : null;
            const cloudRecord = options.resolveConflictRecord
              ? await options.resolveConflictRecord(current).catch(() => null)
              : null;
            await adapter.recordOutboxConflict(userId, current, {
              localRecord,
              cloudRecord,
              retryCount,
              lastError: safeError,
            });
            if (recordKey) {
              blockedRecords.add(recordKey);
              iterationBlockedRecords.add(recordKey);
            }
            results.push({
              localId: current.localId,
              status: 'conflict',
              conflict,
            });
          } else {
            const transient = isTransientSyncFailure(error);
            const shouldRetry = transient && retryCount < MAX_TRANSIENT_RETRIES;
            const retryAfter = shouldRetry ? nextRetryDelay(retryCount) : undefined;
            await adapter.updateOutboxStatus(
              userId,
              current.localId,
              shouldRetry ? 'pending' : 'failed',
              retryCount,
              retryAfter === undefined ? null : Date.now() + retryAfter,
              safeError,
            );
            if (recordKey) {
              blockedRecords.add(recordKey);
              iterationBlockedRecords.add(recordKey);
            }
            results.push({
              localId: current.localId,
              status: 'failed',
              retryAfter,
            });
          }
        }
        if (results.length >= OUTBOX_BATCH_LIMIT) break;
      }
    }
    return results;
  }

  return { syncOutbox };
}
