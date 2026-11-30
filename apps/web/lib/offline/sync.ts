import {
  areDependenciesMapped,
  dropRejectedDefault,
  listOutbox,
  markOperationSynced,
  markSynced,
  nextRetryDelay,
  updateOutboxStatus,
  type LocalEntity,
  type OutboxEntry,
  type SyncReceipt,
} from './repository';
import { outboxErrorText, rejectedDefault, syncErrorCode } from '@finapp/ui/finance/sync-errors';

/**
 * Bulk writes (one call for many records) settle as operations: their receipt's entity is not
 * the local record they were queued against, so it must never remap that record's id.
 */
const BULK_OPERATIONS = new Set(['notification.markAllRead']);

export type SyncResult = {
  localId: string;
  status: 'synced' | 'dropped' | 'failed' | 'conflict';
  retryAfter?: number;
};

function isTransientFailure(error: unknown): boolean {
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

export async function syncOutbox(
  userId: string,
  send: (entry: OutboxEntry) => Promise<SyncReceipt>,
): Promise<SyncResult[]> {
  const candidates = (await listOutbox(userId))
    .filter((entry) => entry.status === 'pending')
    .slice(0, 25);
  const results: SyncResult[] = [];
  const attempted = new Set<string>();
  const blockedRecords = new Set<string>();
  let madeProgress = true;

  while (madeProgress && results.length < 25) {
    madeProgress = false;
    for (const candidate of candidates) {
      const recordKey =
        candidate.entityType && candidate.recordId
          ? `${candidate.entityType}:${candidate.recordId}`
          : null;
      if (recordKey && blockedRecords.has(recordKey)) {
        attempted.add(candidate.localId);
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
        attempted.add(current.localId);
        continue;
      }
      if (!(await areDependenciesMapped(userId, current.dependencies))) continue;

      attempted.add(current.localId);
      madeProgress = true;
      await updateOutboxStatus(userId, current.localId, 'syncing', current.retryCount);
      try {
        const receipt = await send(current);
        if (current.entityType && current.recordId && !BULK_OPERATIONS.has(current.operation))
          await markSynced(
            userId,
            current.localId,
            current.entityType as LocalEntity,
            current.recordId,
            receipt,
          );
        else await markOperationSynced(userId, current.localId, receipt);
        results.push({ localId: current.localId, status: 'synced' });
      } catch (error) {
        // A default naming an archived or deleted record can never sync: drop it, not retry.
        const rejected = rejectedDefault(current, error);
        if (rejected) {
          await dropRejectedDefault(userId, current.localId, rejected.field, rejected.id);
          results.push({ localId: current.localId, status: 'dropped' });
          if (results.length >= 25) break;
          continue;
        }
        // Convex wraps server errors, so match the code inside the message, not the whole text.
        const isConflict = syncErrorCode(error) === 'TRANSACTION_CHANGED';
        const retryCount = current.retryCount + 1;
        const retryAfter =
          !isConflict && isTransientFailure(error) ? nextRetryDelay(retryCount) : undefined;
        // Known server codes become readable sentences instead of raw Convex errors.
        const safeError = outboxErrorText(error);
        await updateOutboxStatus(
          userId,
          current.localId,
          isConflict ? 'conflict' : 'failed',
          retryCount,
          retryAfter === undefined ? null : Date.now() + retryAfter,
          safeError,
        );
        if (recordKey) blockedRecords.add(recordKey);
        results.push({
          localId: current.localId,
          status: isConflict ? 'conflict' : 'failed',
          retryAfter,
        });
      }
      if (results.length >= 25) break;
    }
  }
  return results;
}
