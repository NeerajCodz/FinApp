import type { OutboxEntry, ConflictReview } from '../outbox/queue';
import {
  dropRejectedDefault,
  getLocalRecord,
  getMappedCloudId,
  getMappedLocalIds,
  getOutboxEntry,
  listActiveOutbox,
  markOperationSynced,
  markSynced,
  readConflicts,
  recordOutboxConflict,
  type LocalEntity,
  type LocalRecord,
  type ProfileDefaultField,
  type SyncReceipt,
} from '../repository';
import { updateOutboxStatus } from '../outbox/storage';
import {
  createSyncOutbox,
  findRejectedDefault,
  MAX_TRANSIENT_RETRIES,
  type OfflineSyncRepositoryAdapter,
} from '@finapp/ui/finance/sync-outbox';
import { deserializeLocalValue } from '../serialization';

export { MAX_TRANSIENT_RETRIES };

export type SyncOutboxOptions = {
  resolveConflictRecord?: (entry: OutboxEntry) => Promise<LocalRecord | null>;
};

function decodePayload(value: string): Record<string, unknown> {
  return deserializeLocalValue<Record<string, unknown>>(value);
}

/**
 * A default account or category the server refuses because that record is archived or gone.
 * Retrying can never succeed, so the entry is dropped and the local default forgotten.
 */
export function rejectedDefault(
  entry: Pick<OutboxEntry, 'operation' | 'payload'>,
  error: unknown,
): { field: ProfileDefaultField; id: string } | null {
  return findRejectedDefault(entry, error, decodePayload);
}

export type SyncResult = {
  localId: string;
  status: 'synced' | 'dropped' | 'failed' | 'conflict';
  serverId?: string;
  retryAfter?: number;
  conflict?: ConflictReview;
};
const mobileSyncRepository: OfflineSyncRepositoryAdapter<OutboxEntry, LocalRecord, LocalEntity> = {
  listActiveOutbox: (...args) => listActiveOutbox(...args),
  getOutboxEntry: (...args) => getOutboxEntry(...args),
  getMappedLocalIds: (...args) => getMappedLocalIds(...args),
  updateOutboxStatus: (...args) => updateOutboxStatus(...args),
  markSynced: (...args) => markSynced(...args),
  markOperationSynced: (...args) => markOperationSynced(...args),
  dropRejectedDefault: (...args) => dropRejectedDefault(...args),
  getLocalRecord: (...args) => getLocalRecord(...args),
  recordOutboxConflict: (...args) => recordOutboxConflict(...args),
  getMappedCloudId: (...args) => getMappedCloudId(...args),
  readConflicts: (...args) => readConflicts(...args),
};

const outboxEngine = createSyncOutbox({
  ...mobileSyncRepository,
  decodePayload,
});

export async function syncOutbox(
  userId: string,
  entries: readonly OutboxEntry[],
  send: (entry: OutboxEntry) => Promise<SyncReceipt>,
  options: SyncOutboxOptions = {},
): Promise<SyncResult[]> {
  return outboxEngine.syncOutbox(userId, send, {
    entries,
    resolveConflictRecord: options.resolveConflictRecord,
  });
}
