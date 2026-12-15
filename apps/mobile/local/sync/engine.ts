import type { OutboxEntry, ConflictReview } from '../outbox/queue';
import { markConflict, nextRetryDelay } from '../outbox/queue';
import {
  dropRejectedDefault,
  getLocalRecord,
  getMappedLocalIds,
  listOutbox,
  markOperationSynced,
  markSynced,
  recordOutboxConflict,
  type LocalEntity,
  type LocalRecord,
  type ProfileDefaultField,
  type SyncReceipt,
} from '../repository';
import { updateOutboxStatus } from '../outbox/storage';
import {
  outboxErrorText,
  rejectedDefault as rejectedDefaultFor,
  syncErrorCode,
} from '@finapp/ui/finance/sync-errors';
import { deserializeLocalValue } from '../serialization';

/**
 * Bulk writes (one call for many records) settle as operations: their receipt's entity is not
 * the local record they were queued against, so it must never remap that record's id.
 */
const BULK_OPERATIONS = new Set(['notification.markAllRead']);

/** Maximum automatic retry attempts for transient network/server errors before marking failed. */
export const MAX_TRANSIENT_RETRIES = 6;

const OUTBOX_BATCH_SIZE = 25;

export type SyncOutboxOptions = {
  resolveConflictRecord?: (entry: OutboxEntry) => Promise<LocalRecord | null>;
};

/**
 * A default account or category the server refuses because that record is archived or gone.
 * Retrying can never succeed, so the entry is dropped and the local default forgotten.
 */
export function rejectedDefault(
  entry: Pick<OutboxEntry, 'operation' | 'payload'>,
  error: unknown,
): { field: ProfileDefaultField; id: string } | null {
  if (entry.operation !== 'user.defaultAccount' && entry.operation !== 'user.defaultCategory')
    return null;
  let payload: Record<string, unknown>;
  try {
    payload = deserializeLocalValue<Record<string, unknown>>(entry.payload);
  } catch {
    return null;
  }
  return rejectedDefaultFor({ operation: entry.operation, payload }, error);
}

function isTransientSyncFailure(error: unknown): boolean {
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

function areDependenciesSatisfied(
  mappedIds: ReadonlySet<string>,
  dependencies: readonly string[],
): boolean {
  return dependencies.every((dependency) => mappedIds.has(dependency));
}

export type SyncResult = {
  localId: string;
  status: 'synced' | 'dropped' | 'failed' | 'conflict';
  serverId?: string;
  retryAfter?: number;
  conflict?: ConflictReview;
};
export async function syncOutbox(
  userId: string,
  entries: readonly OutboxEntry[],
  send: (entry: OutboxEntry) => Promise<SyncReceipt>,
  options: SyncOutboxOptions = {},
): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  const candidates = entries.filter((entry) => entry.status === 'pending');
  const mappedIds = await getMappedLocalIds(userId);
  const attempted = new Set<string>();
  const blockedRecords = new Set<string>();
  let madeProgress = true;
  while (madeProgress && results.length < OUTBOX_BATCH_SIZE) {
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
      const current = (await listOutbox(userId)).find(
        (entry) => entry.localId === candidate.localId,
      );
      if (!current || current.status !== 'pending') {
        attempted.add(candidate.localId);
        continue;
      }
      if (current.nextRetryAt !== undefined && current.nextRetryAt > Date.now()) {
        attempted.add(candidate.localId);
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
      attempted.add(candidate.localId);
      madeProgress = true;
      await updateOutboxStatus(userId, current.localId, 'syncing', current.retryCount);
      try {
        const response = await send(current);
        if (current.entityType && current.recordId && !BULK_OPERATIONS.has(current.operation)) {
          await markSynced(
            userId,
            current.localId,
            current.entityType as LocalEntity,
            current.recordId,
            response,
          );
          mappedIds.add(current.recordId);
          mappedIds.add(`${current.entityType}:${current.recordId}`);
        } else {
          await markOperationSynced(userId, current.localId, response);
        }
        results.push({ localId: current.localId, status: 'synced', serverId: response.serverId });
      } catch (error) {
        const rejected = rejectedDefault(current, error);
        if (rejected) {
          await dropRejectedDefault(userId, current.localId, rejected.field, rejected.id);
          results.push({ localId: current.localId, status: 'dropped' });
          if (results.length >= OUTBOX_BATCH_SIZE) break;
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
              ? await getLocalRecord(userId, current.entityType as LocalEntity, current.recordId)
              : null;
          const cloudRecord = options.resolveConflictRecord
            ? await options.resolveConflictRecord(current).catch(() => null)
            : null;
          await recordOutboxConflict(userId, current, {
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
          await updateOutboxStatus(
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
      if (results.length >= OUTBOX_BATCH_SIZE) break;
    }
  }
  return results;
}
