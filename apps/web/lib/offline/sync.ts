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
  updateOutboxStatus,
  type LocalEntity,
  type LocalRecord,
  type OutboxEntry,
  type SyncReceipt,
} from './repository';
import {
  createSyncOutbox,
  MAX_TRANSIENT_RETRIES,
  type OfflineSyncRepositoryAdapter,
} from '@finapp/ui/finance/sync-outbox';

export { MAX_TRANSIENT_RETRIES };

export type SyncResult = {
  localId: string;
  status: 'synced' | 'dropped' | 'failed' | 'conflict';
  retryAfter?: number;
};

export type SyncOutboxOptions = {
  resolveConflictRecord?: (entry: OutboxEntry) => Promise<LocalRecord | null>;
};

const webSyncRepository: OfflineSyncRepositoryAdapter<OutboxEntry, LocalRecord, LocalEntity> = {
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
  ...webSyncRepository,
  decodePayload: (payload) => payload,
});

export async function syncOutbox(
  userId: string,
  send: (entry: OutboxEntry) => Promise<SyncReceipt>,
  options: SyncOutboxOptions = {},
): Promise<SyncResult[]> {
  const results = await outboxEngine.syncOutbox(userId, send, options);
  return results.map((result) =>
    result.status === 'failed'
      ? { localId: result.localId, status: 'failed', retryAfter: result.retryAfter }
      : { localId: result.localId, status: result.status },
  );
}
