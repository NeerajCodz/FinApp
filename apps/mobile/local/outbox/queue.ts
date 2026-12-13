import * as Crypto from 'expo-crypto';
import { markConflict, nextRetryDelay, type ConflictReview } from '@finapp/ui/finance/sync-outbox';
import { serializeLocalValue } from '../serialization';
export type { ConflictReview };
export { markConflict, nextRetryDelay };
export type OutboxStatus = 'pending' | 'syncing' | 'failed' | 'synced' | 'conflict';
export type OutboxEntry = {
  localId: string;
  operation: string;
  payload: string;
  clientMutationId: string;
  entityType?: string;
  recordId?: string;
  nextRetryAt?: number;
  createdAt: number;
  clientUpdatedAt?: number;
  baseUpdatedAt?: number;
  deviceId?: string;
  dependencies?: readonly string[];
  retryCount: number;
  lastError?: string;
  status: OutboxStatus;
};

export function serializePayload(value: unknown): string {
  return serializeLocalValue(value);
}

export function createOutboxEntry(
  operation: string,
  payload: unknown,
  clientMutationId: string,
  options: Pick<
    OutboxEntry,
    'entityType' | 'recordId' | 'clientUpdatedAt' | 'baseUpdatedAt' | 'deviceId' | 'dependencies'
  > = {},
): OutboxEntry {
  const createdAt = Date.now();
  return {
    localId: Crypto.randomUUID(),
    entityType: options.entityType,
    recordId: options.recordId,
    operation,
    payload: serializePayload(payload),
    clientMutationId,
    createdAt,
    clientUpdatedAt: options.clientUpdatedAt ?? createdAt,
    baseUpdatedAt: options.baseUpdatedAt,
    deviceId: options.deviceId,
    dependencies: options.dependencies,
    retryCount: 0,
    status: 'pending',
  };
}
