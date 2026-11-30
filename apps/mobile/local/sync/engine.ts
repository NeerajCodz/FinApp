import type { OutboxEntry, ConflictReview } from '../outbox/queue';
import { markConflict, nextRetryDelay } from '../outbox/queue';
import {
  areDependenciesMapped,
  dropRejectedDefault,
  listOutbox,
  markOperationSynced,
  markSynced,
  type LocalEntity,
  type ProfileDefaultField,
  type SyncReceipt,
} from '../repository';
import { updateOutboxStatus } from '../outbox/storage';
import { outboxErrorText, syncErrorCode } from '@finapp/ui/finance/sync-errors';
import { deserializeLocalValue } from '../serialization';

/**
 * Bulk writes (one call for many records) settle as operations: their receipt's entity is not
 * the local record they were queued against, so it must never remap that record's id.
 */
const BULK_OPERATIONS = new Set(['notification.markAllRead']);

/**
 * A default account or category the server refuses because that record is archived or gone.
 * Retrying can never succeed, so the entry is dropped and the local default forgotten.
 */
export function rejectedDefault(
  entry: Pick<OutboxEntry, 'operation' | 'payload'>,
  error: unknown,
): { field: ProfileDefaultField; id: string } | null {
  const code = syncErrorCode(error);
  if (entry.operation !== 'user.defaultAccount' && entry.operation !== 'user.defaultCategory')
    return null;
  let payload: Record<string, unknown>;
  try {
    payload = deserializeLocalValue<Record<string, unknown>>(entry.payload);
  } catch {
    return null;
  }
  if (entry.operation === 'user.defaultAccount') {
    if (code !== 'INVALID_ACCOUNT' || typeof payload.accountId !== 'string') return null;
    return { field: 'defaultAccountId', id: payload.accountId };
  }
  if (code !== 'INVALID_CATEGORY' || typeof payload.categoryId !== 'string') return null;
  if (payload.transactionType === 'expense')
    return { field: 'defaultExpenseCategoryId', id: payload.categoryId };
  if (payload.transactionType === 'income')
    return { field: 'defaultIncomeCategoryId', id: payload.categoryId };
  return null;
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
): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  const candidates = entries.filter((entry) => entry.status === 'pending').slice(0, 25);
  const attempted = new Set<string>();
  const blockedRecords = new Set<string>();
  let madeProgress = true;
  while (madeProgress && results.length < 25) {
    madeProgress = false;
    for (const candidate of candidates) {
      if (attempted.has(candidate.localId)) continue;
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
        attempted.add(candidate.localId);
        continue;
      }
      if (!(await areDependenciesMapped(userId, current.dependencies ?? []))) continue;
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
        } else {
          await markOperationSynced(userId, current.localId, response);
        }
        results.push({ localId: current.localId, status: 'synced', serverId: response.serverId });
      } catch (error) {
        const rejected = rejectedDefault(current, error);
        if (rejected) {
          await dropRejectedDefault(userId, current.localId, rejected.field, rejected.id);
          results.push({ localId: current.localId, status: 'dropped' });
          if (results.length >= 25) break;
          continue;
        }
        // Convex wraps server errors, so match the code inside the message, not the whole text.
        const conflict =
          syncErrorCode(error) === 'TRANSACTION_CHANGED'
            ? markConflict('TRANSACTION_CHANGED')
            : undefined;
        const transient = !conflict && isTransientSyncFailure(error);
        const retryCount = current.retryCount + 1;
        const retryAfter = transient ? nextRetryDelay(retryCount) : undefined;
        // Known server codes become readable sentences instead of raw Convex errors.
        const safeError = outboxErrorText(error);
        await updateOutboxStatus(
          userId,
          current.localId,
          conflict ? 'conflict' : 'failed',
          retryCount,
          transient ? Date.now() + (retryAfter ?? nextRetryDelay(retryCount)) : null,
          safeError,
        );
        if (recordKey) blockedRecords.add(recordKey);
        results.push({
          localId: current.localId,
          status: conflict ? 'conflict' : 'failed',
          retryAfter,
          conflict,
        });
      }
      if (results.length >= 25) break;
    }
  }
  return results;
}
