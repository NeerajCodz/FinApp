import type { ProfileDefaultField } from '@finapp/ui/finance/sync-errors';
import { openWebDatabase, requestResultFor, transactionComplete } from './database';

export type LocalEntity =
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

const LOCAL_ENTITIES: readonly LocalEntity[] = [
  'profile',
  'settings',
  'account',
  'accountMember',
  'category',
  'transaction',
  'transactionTag',
  'group',
  'groupMember',
  'groupInvite',
  'expensePayer',
  'expenseParticipant',
  'settlement',
  'budget',
  'goal',
  'goalContribution',
  'recurringRule',
  'notification',
  'receiptMetadata',
];

export const ACTIVE_OUTBOX_STATUSES = ['pending', 'syncing', 'failed', 'conflict'] as const;
export const SYNCED_OUTBOX_RETENTION_MS = 5 * 60 * 1000;
export const SYNCED_OUTBOX_MAX_RETAINED = 100;

export type PruneSyncedOutboxOptions = {
  olderThanMs?: number;
  maxRetained?: number;
  now?: number;
};

export type LocalChangeScope = LocalEntity | 'syncStatus' | 'rangeCoverage' | '*';
export type CloudPageBatchItem = {
  entityType: LocalEntity;
  records: readonly LocalRecord[];
  options?: { preserveLocalWrites?: boolean; skipLocalWrites?: boolean };
};

export type LocalRecord = Record<string, unknown> & { id?: string; _id?: string };
export type OutboxStatus = 'pending' | 'syncing' | 'failed' | 'synced' | 'conflict';
export type OutboxEntry = {
  userId: string;
  localId: string;
  operation: string;
  payload: Record<string, unknown>;
  clientMutationId: string;
  entityType?: LocalEntity;
  recordId?: string;
  relatedTransactionIds?: readonly string[];
  createdAt: number;
  clientUpdatedAt?: number;
  baseUpdatedAt?: number;
  deviceId?: string;
  dependencies: readonly string[];
  retryCount: number;
  nextRetryAt?: number;
  lastError?: string;
  status: OutboxStatus;
};
export type SyncReceipt = { serverId: string; revision: string; updatedAt: number };
export type CloudChange = {
  entityType: LocalEntity;
  documentId: string;
  revision: bigint | string;
  updatedAt: number;
  deletedAt?: number;
  document?: LocalRecord;
  clientMutationId?: string;
};
export type LocalSyncWindow = 7 | 30 | 90 | 180 | 365 | 'all';
const syncWindows: readonly LocalSyncWindow[] = [7, 30, 90, 180, 365, 'all'];
export type LocalSyncStatus = {
  pending: number;
  syncing: number;
  failed: number;
  conflicts: number;
  lastSyncedAt: number | null;
  accountBalancesPending: boolean;
};
type RecordRow = {
  key: string;
  userId: string;
  entityType: LocalEntity;
  id: string;
  cloudId?: string;
  updatedAt: number;
  clientUpdatedAt?: number;
  cloudUpdatedAt?: number;
  revision?: string;
  lastCloudRecord?: LocalRecord;
  ackClientMutationId?: string;
  relatedMutationId?: string;
  relatedArchiveCategoryId?: string;
  relatedArchiveDeletedAt?: number;
  cloudDeleted?: boolean;
  record: LocalRecord;
};
type MappingRow = {
  key: string;
  userId: string;
  entityType: LocalEntity;
  localId: string;
  cloudId: string;
};
type SyncState = {
  userId: string;
  cursor: string | null;
  revision: string;
  lastSyncedAt: number | null;
  /** Timestamp of the most recent completed incremental pull (never advanced by mutation receipts). */
  lastPulledAt?: number | null;
  /** Revision of the most recent completed incremental pull (never advanced by mutation receipts). */
  lastPulledRevision?: string | null;
  /** Verified pull watermark timestamp per coverage scope (e.g. 'transactions', 'group:<id>'). */
  scopePullWatermarks?: Record<string, number>;
  bootstrapComplete: boolean;
  syncWindow?: LocalSyncWindow;
  pendingSyncWindowBackfill?: boolean;
  accountSnapshotVersion?: number;
  accountBalancesDirty?: boolean;
};
type ConflictRow = {
  conflictId: string;
  userId: string;
  entityType: LocalEntity;
  recordId: string;
  local: LocalRecord;
  cloud: LocalRecord;
  localUpdatedAt: number;
  cloudUpdatedAt: number;
  cloudDeleted?: boolean;
  createdAt: number;
  resolvedAt: number | null;
};
type RangeCoverageRow = {
  key: string;
  userId: string;
  scope: string;
  startAt: number;
  endAt: number;
  completedAt: number;
  liveTail?: boolean;
  /** Upper timestamp bound verified when this coverage row was fetched. */
  verifiedThrough?: number;
};

export type RangeCoverageOptions = {
  liveTail?: boolean;
  verifiedAt?: number;
};

export type RangeCoverageCheckOptions = {
  /**
   * When true, allows live-tail coverage rows to cover requests extending past the verified
   * per-scope pull watermark while live sync is active and caught up, bounded by each row's
   * verified downloaded upper horizon (`row.endAt`). Defaults to false so offline and direct
   * callers distinguish incomplete results beyond the verified watermark.
   */
  allowLiveTail?: boolean;
  /**
   * Latest known remote revision from the reactive sync subscription. If this exceeds the last
   * verified pull revision, live-tail coverage is disabled so delayed pulls do not skip fetches.
   */
  expectedRevision?: string;
};

export type ApplyCloudChangesOptions = {
  /** Whether this batch completes a full pull to the current server head (default: true). */
  pullCompleted?: boolean;
  /** Timestamp captured when the pull completed (defaults to Date.now()). */
  pulledAt?: number;
  /** Highest server revision verified by this completed pull (e.g. page.latestRevision). */
  pulledRevision?: bigint | string;
};

type ScopedListener = {
  listener: () => void;
  scopes: ReadonlySet<LocalChangeScope>;
};
type CrossTabMessage = {
  userId: string;
  scopes: readonly LocalChangeScope[];
};

const subscribers = new Map<string, Set<ScopedListener>>();
const retryDelays = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000] as const;
const ACCOUNT_SNAPSHOT_VERSION = 4;
const ACCOUNT_BALANCE_KEYS: Readonly<Record<string, true>> = {
  balanceMinor: true,
  balanceStatus: true,
  balanceVersion: true,
  balanceReconcileGeneration: true,
};

function accountBalancesPending(state: SyncState | undefined): boolean {
  return (
    (state?.accountSnapshotVersion ?? 0) < ACCOUNT_SNAPSHOT_VERSION ||
    state?.accountBalancesDirty === true
  );
}

function initialSyncState(userId: string): SyncState {
  return { userId, cursor: null, revision: '0', lastSyncedAt: null, bootstrapComplete: false };
}

function projectAccountBalance(record: LocalRecord, cloud: LocalRecord): LocalRecord {
  const projected = { ...record };
  for (const key of Object.keys(ACCOUNT_BALANCE_KEYS)) {
    delete projected[key];
    if (cloud[key] !== undefined) projected[key] = cloud[key];
  }
  if (
    cloud.balanceStatus === 'ready' &&
    typeof cloud.balanceMinor === 'bigint' &&
    typeof cloud.openingBalanceMinor === 'bigint' &&
    typeof record.openingBalanceMinor === 'bigint'
  ) {
    projected.balanceMinor =
      cloud.balanceMinor + record.openingBalanceMinor - cloud.openingBalanceMinor;
  }
  return projected;
}

function cloudBaseline(row: RecordRow | undefined): LocalRecord | undefined {
  if (!row || row.cloudDeleted) return undefined;
  return (
    row.lastCloudRecord ??
    (row.clientUpdatedAt === undefined &&
    (row.cloudId !== undefined || row.cloudUpdatedAt !== undefined)
      ? row.record
      : undefined)
  );
}

function withRelatedArchive(row: RecordRow): LocalRecord {
  return row.relatedArchiveDeletedAt === undefined
    ? row.record
    : { ...row.record, deletedAt: row.relatedArchiveDeletedAt };
}

function withoutRelatedArchive(row: RecordRow): RecordRow {
  return {
    ...row,
    lastCloudRecord: row.clientUpdatedAt === undefined ? undefined : row.lastCloudRecord,
    relatedMutationId: undefined,
    relatedArchiveCategoryId: undefined,
    relatedArchiveDeletedAt: undefined,
  };
}

function rollbackRelatedArchive(
  records: IDBObjectStore,
  entry: OutboxEntry,
  scopes: Set<LocalChangeScope>,
): void {
  for (const id of entry.relatedTransactionIds ?? []) {
    const request = records.get(recordKey(entry.userId, 'transaction', id));
    request.onsuccess = () => {
      const row = request.result as RecordRow | undefined;
      if (!row || row.relatedMutationId !== entry.clientMutationId) return;
      scopes.add('transaction');
      records.put(withoutRelatedArchive(row));
    };
  }
}

function projectLocalRecord(row: RecordRow, balancesPending: boolean): LocalRecord {
  if (
    row.entityType === 'transaction' &&
    (row.clientUpdatedAt !== undefined || row.relatedMutationId !== undefined)
  ) {
    return { ...withRelatedArchive(row), balanceBaseline: row.lastCloudRecord ?? null };
  }
  if (
    row.entityType === 'account' &&
    (balancesPending || row.cloudDeleted) &&
    (row.cloudId !== undefined || row.cloudUpdatedAt !== undefined) &&
    row.record.balanceStatus !== 'pending_migration'
  ) {
    return { ...row.record, balanceStatus: 'pending_sync' };
  }
  return row.record;
}

function requireUser(userId: string): void {
  if (!userId) throw new Error('AUTH_REQUIRED');
}

function assertDateRange(startAt: number, endAt: number): void {
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt >= endAt)
    throw new Error('INVALID_DATE_RANGE');
}

const IGNORED_COMPARISON_KEYS = new Set([
  '_id',
  '_creationTime',
  'id',
  'clientId',
  'cloudId',
  'updatedAt',
  'clientUpdatedAt',
]);

function sameFinancialContent(
  left: LocalRecord,
  right: LocalRecord,
  ignoreAccountBalance = false,
): boolean {
  const normalize = (value: unknown): unknown => {
    if (typeof value === 'bigint') return { $bigint: value.toString() };
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          .filter(
            ([key, item]) =>
              item !== undefined &&
              !IGNORED_COMPARISON_KEYS.has(key) &&
              !(ignoreAccountBalance && Object.hasOwn(ACCOUNT_BALANCE_KEYS, key)),
          )
          .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
          .map(([key, item]) => [key, normalize(item)]),
      );
    }
    return value;
  };
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

function recordKey(userId: string, entityType: LocalEntity, id: string): string {
  return `${userId}\u0000${entityType}\u0000${id}`;
}

function mappingKey(userId: string, entityType: LocalEntity, localId: string): string {
  return `${userId}\u0000${entityType}\u0000${localId}`;
}
function relatedRecordId(entityType: LocalEntity, record: LocalRecord): string {
  const id = record.id ?? record._id;
  if (typeof id === 'string' && id) return id;
  const keyFields: Partial<Record<LocalEntity, readonly string[]>> = {
    accountMember: ['accountId', 'memberId'],
    groupMember: ['groupId', 'memberId'],
    expensePayer: ['transactionId', 'memberId'],
    expenseParticipant: ['transactionId', 'memberId'],
    transactionTag: ['transactionId', 'tag'],
  };
  const fields = keyFields[entityType];
  if (fields?.every((field) => record[field] != null))
    return fields.map((field) => String(record[field])).join(':');
  throw new Error('LOCAL_RECORD_ID_REQUIRED');
}
function removeOptimisticSplit(
  rows: IDBObjectStore,
  mappings: IDBObjectStore,
  userId: string,
  entityType: LocalEntity,
  record: LocalRecord,
): void {
  if (entityType !== 'expensePayer' && entityType !== 'expenseParticipant') return;
  if (typeof record.transactionId !== 'string' || typeof record.userId !== 'string') return;
  const transactionId = record.transactionId;
  const memberId = record.userId;
  const mapping = mappings
    .index('by-user-entity-cloud')
    .get([userId, 'transaction', transactionId]);
  mapping.onsuccess = () => {
    const localTransactionId = (mapping.result as MappingRow | undefined)?.localId ?? transactionId;
    const key = recordKey(userId, entityType, `${localTransactionId}:${memberId}`);
    const optimistic = rows.get(key);
    optimistic.onsuccess = () => {
      const row = optimistic.result as RecordRow | undefined;
      if (row && !row.cloudId) rows.delete(key);
    };
  };
}

let crossTabChannel: BroadcastChannel | undefined;

function matchesScopes(
  subscribed: ReadonlySet<LocalChangeScope>,
  changed: ReadonlySet<LocalChangeScope>,
): boolean {
  if (subscribed.size === 0 || changed.size === 0) return false;
  if (subscribed.has('*') || changed.has('*')) return true;
  for (const scope of changed) {
    if (subscribed.has(scope)) return true;
  }
  return false;
}

function broadcastLocalChange(userId: string, changed: ReadonlySet<LocalChangeScope>): void {
  if (changed.size === 0) return;
  for (const subscriber of [...(subscribers.get(userId) ?? [])]) {
    if (matchesScopes(subscriber.scopes, changed)) subscriber.listener();
  }
}

function notify(userId: string, scopes: Iterable<LocalChangeScope>): void {
  const changed = new Set(scopes);
  if (changed.size === 0) return;
  broadcastLocalChange(userId, changed);
  crossTabChannel?.postMessage({
    userId,
    scopes: [...changed],
  } satisfies CrossTabMessage);
}

function markOutboxConflict(
  outbox: IDBObjectStore,
  userId: string,
  entityType: LocalEntity,
  recordId: string,
): void {
  for (const status of ['pending', 'failed', 'syncing'] as const) {
    const request = outbox.index('by-user-status').getAll(IDBKeyRange.only([userId, status]));
    request.onsuccess = () => {
      for (const entry of request.result as OutboxEntry[]) {
        if (entry.entityType === entityType && entry.recordId === recordId)
          outbox.put({
            ...entry,
            status: 'conflict',
            nextRetryAt: undefined,
            lastError: 'A cloud edit conflicts with this local version.',
          });
      }
    };
  }
}

export function subscribeLocalData(
  userId: string,
  listener: () => void,
  scopes: readonly LocalChangeScope[] = ['*'],
): () => void {
  requireUser(userId);
  if (typeof BroadcastChannel !== 'undefined' && !crossTabChannel) {
    crossTabChannel = new BroadcastChannel('finapp-web-local');
    crossTabChannel.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data === 'string') {
        broadcastLocalChange(event.data, new Set<LocalChangeScope>(['*']));
        return;
      }
      if (
        event.data &&
        typeof event.data === 'object' &&
        'userId' in event.data &&
        typeof event.data.userId === 'string' &&
        'scopes' in event.data &&
        Array.isArray(event.data.scopes)
      ) {
        const messageScopes = event.data.scopes.filter(
          (scope): scope is LocalChangeScope => typeof scope === 'string',
        );
        if (messageScopes.length > 0) {
          broadcastLocalChange(event.data.userId, new Set(messageScopes));
        }
      }
    };
  }
  const entry: ScopedListener = { listener, scopes: new Set(scopes) };
  const listeners = subscribers.get(userId) ?? new Set<ScopedListener>();
  listeners.add(entry);
  subscribers.set(userId, listeners);
  return () => {
    listeners.delete(entry);
    if (listeners.size === 0) subscribers.delete(userId);
  };
}

export async function readLocal<T extends LocalRecord = LocalRecord>(
  userId: string,
  entityType: LocalEntity,
): Promise<T[]> {
  requireUser(userId);
  const db = await openWebDatabase();
  const accounts = entityType === 'account';
  const transaction = db.transaction(accounts ? ['records', 'syncState'] : 'records', 'readonly');
  const done = transactionComplete(transaction);
  const [rows, state] = await Promise.all([
    requestResultFor(
      transaction
        .objectStore('records')
        .index('by-user-entity')
        .getAll(IDBKeyRange.only([userId, entityType])),
    ) as Promise<RecordRow[]>,
    accounts
      ? (requestResultFor(transaction.objectStore('syncState').get(userId)) as Promise<
          SyncState | undefined
        >)
      : undefined,
  ]);
  await done;
  const pending = accounts && accountBalancesPending(state);
  return rows
    .sort((left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id))
    .map((row) => projectLocalRecord(row, pending) as T);
}

export async function getLocalRecord<T extends LocalRecord = LocalRecord>(
  userId: string,
  entityType: LocalEntity,
  id: string,
): Promise<T | null> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('records', 'readonly');
  const done = transactionComplete(transaction);
  const row = (await requestResultFor(
    transaction.objectStore('records').get(recordKey(userId, entityType, id)),
  )) as RecordRow | undefined;
  await done;
  return row ? (withRelatedArchive(row) as T) : null;
}

export async function commitLocalWrite(
  userId: string,
  entityType: LocalEntity,
  operation: string,
  record: LocalRecord,
  payload: Record<string, unknown>,
  options: {
    recordId?: string;
    clientMutationId?: string;
    dependencies?: readonly string[];
    baseUpdatedAt?: number;
    deviceId?: string;
    relatedRecords?: readonly { entityType: LocalEntity; record: LocalRecord }[];
    /** Records an optimistic edit drops, e.g. split rows for people no longer on an expense. */
    removedRecords?: readonly { entityType: LocalEntity; record: LocalRecord }[];
  } = {},
): Promise<string> {
  requireUser(userId);
  const clientMutationId = options.clientMutationId ?? crypto.randomUUID();
  const isCreate =
    operation.endsWith('.create') ||
    operation === 'group.addExpense' ||
    operation === 'goal.contribute' ||
    operation === 'recurring.recordOccurrence';
  const sourceId = options.recordId ?? (typeof record.id === 'string' ? record.id : undefined);
  const requestedId = isCreate
    ? sourceId
    : (options.recordId ?? String(record.id ?? record._id ?? crypto.randomUUID()));
  const db = await openWebDatabase();
  const transaction = db.transaction(['records', 'outbox'], 'readwrite');
  const done = transactionComplete(transaction);
  const records = transaction.objectStore('records');
  const outbox = transaction.objectStore('outbox');
  let finalId =
    typeof requestedId === 'string' &&
    (!isCreate ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedId))
      ? requestedId
      : crypto.randomUUID();
  let outboxId = crypto.randomUUID();
  const checkId = () => {
    const existing = records.get(recordKey(userId, entityType, finalId));
    existing.onsuccess = () => {
      if (isCreate && existing.result) {
        finalId = crypto.randomUUID();
        checkId();
        return;
      }
      const checkOutboxId = () => {
        const existingOutbox = outbox.get(outboxId);
        existingOutbox.onsuccess = () => {
          if (existingOutbox.result) {
            outboxId = crypto.randomUUID();
            checkOutboxId();
            return;
          }
          const now = Date.now();
          // The sync engine sends same-record edits in creation order, including within one tick.
          const lastQueued = outbox
            .index('by-user-created')
            .openKeyCursor(
              IDBKeyRange.bound([userId, now, ''], [userId, Number.MAX_SAFE_INTEGER, '\uffff']),
              'prev',
            );
          for (const removed of options.removedRecords ?? [])
            records.delete(
              recordKey(
                userId,
                removed.entityType,
                relatedRecordId(removed.entityType, removed.record),
              ),
            );
          const localRecord: LocalRecord = {
            ...(rewriteForeignIds(record, sourceId ?? finalId, finalId) as LocalRecord),
            id: finalId,
            ...(isCreate ? { clientId: finalId } : {}),
            updatedAt: now,
            clientUpdatedAt: now,
          };
          if (entityType === 'transaction') delete localRecord.balanceBaseline;
          if (entityType === 'account' && localRecord.balanceStatus === 'pending_sync')
            delete localRecord.balanceStatus;
          const relatedTransactionIds: string[] = [];
          for (const related of options.relatedRecords ?? []) {
            const rewrittenRelatedRecord = rewriteForeignIds(
              related.record,
              sourceId ?? finalId,
              finalId,
            ) as LocalRecord;
            const relatedId = relatedRecordId(related.entityType, rewrittenRelatedRecord);
            const relatedRecord: LocalRecord = {
              ...rewrittenRelatedRecord,
              id: relatedId,
              updatedAt: now,
              clientUpdatedAt: now,
            };
            const relatedKey = recordKey(userId, related.entityType, relatedId);
            const row: RecordRow = {
              key: relatedKey,
              userId,
              entityType: related.entityType,
              id: relatedId,
              cloudId:
                typeof related.record.cloudId === 'string' ? related.record.cloudId : undefined,
              updatedAt: now,
              clientUpdatedAt: now,
              record: relatedRecord,
            };
            if (
              operation === 'category.archive' &&
              related.entityType === 'transaction' &&
              typeof relatedRecord.deletedAt === 'number'
            ) {
              const deletedAt = relatedRecord.deletedAt;
              relatedTransactionIds.push(relatedId);
              const request = records.get(relatedKey);
              request.onsuccess = () => {
                const previous = request.result as RecordRow | undefined;
                if (!previous) return;
                records.put({
                  ...previous,
                  lastCloudRecord: cloudBaseline(previous),
                  relatedMutationId: clientMutationId,
                  relatedArchiveCategoryId: String(payload.categoryId ?? finalId),
                  relatedArchiveDeletedAt: deletedAt,
                } satisfies RecordRow);
              };
            } else records.put(row);
          }
          const existingRow = existing.result as RecordRow | undefined;
          records.put({
            key: recordKey(userId, entityType, finalId),
            userId,
            entityType,
            id: finalId,
            cloudId: typeof record.cloudId === 'string' ? record.cloudId : existingRow?.cloudId,
            updatedAt: now,
            clientUpdatedAt: now,
            cloudUpdatedAt: existingRow?.cloudUpdatedAt,
            revision: existingRow?.revision,
            lastCloudRecord: cloudBaseline(existingRow),
            ackClientMutationId: existingRow?.ackClientMutationId,
            relatedMutationId: existingRow?.relatedMutationId,
            relatedArchiveCategoryId: existingRow?.relatedArchiveCategoryId,
            relatedArchiveDeletedAt: existingRow?.relatedArchiveDeletedAt,
            cloudDeleted: existingRow?.cloudDeleted,
            record: localRecord,
          } satisfies RecordRow);
          lastQueued.onsuccess = () => {
            const lastKey = lastQueued.result?.key as [string, number, string] | undefined;
            outbox.add({
              userId,
              localId: outboxId,
              operation,
              payload: {
                ...(rewriteForeignIds(payload, sourceId ?? finalId, finalId) as Record<
                  string,
                  unknown
                >),
                ...(isCreate ? { clientId: finalId } : {}),
                clientMutationId,
              },
              clientMutationId,
              entityType,
              recordId: finalId,
              ...(relatedTransactionIds.length ? { relatedTransactionIds } : {}),
              createdAt: lastKey ? lastKey[1] + 1 : now,
              clientUpdatedAt: now,
              baseUpdatedAt: options.baseUpdatedAt,
              deviceId: options.deviceId,
              dependencies: options.dependencies ?? [],
              retryCount: 0,
              status: 'pending',
            } satisfies OutboxEntry);
          };
        };
      };
      checkOutboxId();
    };
  };
  checkId();
  await done;
  notify(userId, [
    entityType,
    ...(options.relatedRecords ?? []).map((related) => related.entityType),
    ...(options.removedRecords ?? []).map((removed) => removed.entityType),
    'syncStatus',
  ]);
  return finalId;
}

export async function upsertCloudPages(
  userId: string,
  pages: readonly CloudPageBatchItem[],
): Promise<boolean> {
  requireUser(userId);
  const nonEmpty = pages.filter((page) => page.records.length > 0);
  if (nonEmpty.length === 0) return true;
  const db = await openWebDatabase();
  const transaction = db.transaction(['records', 'idMappings', 'conflicts', 'outbox'], 'readwrite');
  const done = transactionComplete(transaction);
  const rows = transaction.objectStore('records');
  const mappings = transaction.objectStore('idMappings');
  const conflicts = transaction.objectStore('conflicts');
  const outbox = transaction.objectStore('outbox');
  let skipped = false;
  let conflictRecorded = false;
  const changedScopes = new Set<LocalChangeScope>();
  for (const { entityType, records: incoming, options } of nonEmpty) {
    changedScopes.add(entityType);
    for (const raw of incoming) {
      const cloudId = String(raw._id ?? raw.id ?? '');
      if (!cloudId) throw new Error(`SYNC_RECORD_ID_REQUIRED:${entityType}`);
      const updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now();
      const mappingRequest = mappings
        .index('by-user-entity-cloud')
        .get([userId, entityType, cloudId]);
      mappingRequest.onsuccess = () => {
        const localId =
          (mappingRequest.result as MappingRow | undefined)?.localId ??
          (typeof raw.clientId === 'string' && raw.clientId ? raw.clientId : cloudId);
        const key = recordKey(userId, entityType, localId);
        const record = { ...raw, id: localId, _id: cloudId, cloudId };
        mappings.put({
          key: mappingKey(userId, entityType, localId),
          userId,
          entityType,
          localId,
          cloudId,
        } satisfies MappingRow);
        removeOptimisticSplit(rows, mappings, userId, entityType, raw);
        const existingRequest = rows.get(key);
        existingRequest.onsuccess = () => {
          const existing = existingRequest.result as RecordRow | undefined;
          if (
            options?.skipLocalWrites &&
            existing?.cloudUpdatedAt !== undefined &&
            existing.cloudUpdatedAt > updatedAt
          ) {
            skipped = true;
            return;
          }
          if (existing && (existing.clientUpdatedAt !== undefined || existing.relatedMutationId)) {
            if (options?.skipLocalWrites) {
              skipped = true;
              return;
            }
            if (!sameFinancialContent(existing.record, record)) {
              skipped = true;
              conflictRecorded = true;
              conflicts.put({
                conflictId: `${entityType}:${localId}:${updatedAt}`,
                userId,
                entityType,
                recordId: localId,
                local: existing.record,
                cloud: record,
                localUpdatedAt: existing.clientUpdatedAt ?? existing.updatedAt,
                cloudUpdatedAt: updatedAt,
                createdAt: Date.now(),
                resolvedAt: null,
              } satisfies ConflictRow);
              markOutboxConflict(outbox, userId, entityType, localId);
              return;
            }
            if (options?.preserveLocalWrites) {
              skipped = true;
              return;
            }
          }
          rows.put({
            key,
            userId,
            entityType,
            id: localId,
            cloudId,
            updatedAt,
            cloudUpdatedAt: updatedAt,
            record,
          } satisfies RecordRow);
        };
      };
    }
  }
  await done;
  if (conflictRecorded) changedScopes.add('syncStatus');
  notify(userId, changedScopes);
  return !skipped;
}

export async function upsertCloudPage(
  userId: string,
  entityType: LocalEntity,
  incoming: readonly LocalRecord[],
  options?: { preserveLocalWrites?: boolean; skipLocalWrites?: boolean },
): Promise<boolean> {
  return upsertCloudPages(userId, [{ entityType, records: incoming, options }]);
}

function compareOutboxOrder(left: OutboxEntry, right: OutboxEntry): number {
  if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt;
  if (left.localId < right.localId) return -1;
  if (left.localId > right.localId) return 1;
  return 0;
}

export async function listOutbox(userId: string): Promise<OutboxEntry[]> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('outbox', 'readonly');
  const done = transactionComplete(transaction);
  const entries = (await requestResultFor(
    transaction
      .objectStore('outbox')
      .index('by-user-created')
      .getAll(IDBKeyRange.bound([userId, 0, ''], [userId, Number.MAX_SAFE_INTEGER, '\uffff'])),
  )) as OutboxEntry[];
  await done;
  return entries;
}

export async function listActiveOutbox(
  userId: string,
  statuses: readonly OutboxStatus[] = ACTIVE_OUTBOX_STATUSES,
): Promise<OutboxEntry[]> {
  requireUser(userId);
  if (statuses.length === 0) return [];
  const db = await openWebDatabase();
  const transaction = db.transaction('outbox', 'readonly');
  const done = transactionComplete(transaction);
  const index = transaction.objectStore('outbox').index('by-user-status');
  const groups = await Promise.all(
    statuses.map(
      (status) =>
        requestResultFor(index.getAll(IDBKeyRange.only([userId, status]))) as Promise<
          OutboxEntry[]
        >,
    ),
  );
  await done;
  return groups.flat().sort(compareOutboxOrder);
}

export async function getOutboxEntry(userId: string, localId: string): Promise<OutboxEntry | null> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('outbox', 'readonly');
  const done = transactionComplete(transaction);
  const entry = (await requestResultFor(transaction.objectStore('outbox').get(localId))) as
    OutboxEntry | undefined;
  await done;
  return entry?.userId === userId ? entry : null;
}

export async function pruneSyncedOutbox(
  userId: string,
  options: PruneSyncedOutboxOptions = {},
): Promise<number> {
  requireUser(userId);
  const olderThanMs = Math.max(0, options.olderThanMs ?? SYNCED_OUTBOX_RETENTION_MS);
  const maxRetained = Math.max(0, Math.floor(options.maxRetained ?? SYNCED_OUTBOX_MAX_RETAINED));
  const now = options.now ?? Date.now();
  const cutoff = now - olderThanMs;
  const db = await openWebDatabase();
  const transaction = db.transaction('outbox', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('outbox');
  let deleted = 0;
  const request = store.index('by-user-status').getAll(IDBKeyRange.only([userId, 'synced']));
  request.onsuccess = () => {
    const entries = request.result as OutboxEntry[];
    if (entries.length === 0) return;
    const retained: OutboxEntry[] = [];
    for (const entry of entries) {
      if (entry.createdAt < cutoff) {
        store.delete(entry.localId);
        deleted += 1;
      } else {
        retained.push(entry);
      }
    }
    if (retained.length > maxRetained) {
      retained.sort(compareOutboxOrder);
      const excess = retained.length - maxRetained;
      for (let i = 0; i < excess; i += 1) {
        store.delete(retained[i]!.localId);
        deleted += 1;
      }
    }
  };
  await done;
  return deleted;
}

export async function updateOutboxStatus(
  userId: string,
  localId: string,
  status: OutboxStatus,
  retryCount: number,
  nextRetryAt: number | null = null,
  lastError: string | null = null,
): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('outbox', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('outbox');
  const request = store.get(localId);
  request.onsuccess = () => {
    const entry = request.result as OutboxEntry | undefined;
    if (!entry || entry.userId !== userId || entry.status === 'synced') return;
    if (entry.status === 'conflict' && status !== 'conflict') return;
    store.put({
      ...entry,
      status,
      retryCount,
      nextRetryAt: nextRetryAt ?? undefined,
      lastError: lastError ?? undefined,
    });
  };
  await done;
  notify(userId, ['syncStatus']);
}

export async function getMappedCloudId(
  userId: string,
  entityType: LocalEntity,
  localId: string,
): Promise<string | null> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('idMappings', 'readonly');
  const done = transactionComplete(transaction);
  const mapping = (await requestResultFor(
    transaction.objectStore('idMappings').get(mappingKey(userId, entityType, localId)),
  )) as MappingRow | undefined;
  await done;
  return mapping?.cloudId ?? null;
}

export async function getMappedLocalIds(userId: string): Promise<Set<string>> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('idMappings', 'readonly');
  const done = transactionComplete(transaction);
  const rows = (await requestResultFor(
    transaction
      .objectStore('idMappings')
      .index('by-user-entity-local')
      .getAll(IDBKeyRange.bound([userId, '', ''], [userId, '\uffff', '\uffff'])),
  )) as MappingRow[];
  await done;
  return new Set(rows.flatMap((row) => [row.localId, `${row.entityType}:${row.localId}`]));
}

export async function areDependenciesMapped(
  userId: string,
  dependencies: readonly string[],
): Promise<boolean> {
  requireUser(userId);
  if (dependencies.length === 0) return true;
  const db = await openWebDatabase();
  const transaction = db.transaction('idMappings', 'readonly');
  const done = transactionComplete(transaction);
  const index = transaction.objectStore('idMappings').index('by-user-entity-local');
  const checks = await Promise.all(
    dependencies.map(async (dependency) => {
      const separator = dependency.indexOf(':');
      if (separator >= 1) {
        const entityType = dependency.slice(0, separator);
        const localId = dependency.slice(separator + 1);
        const key = await requestResultFor(index.getKey([userId, entityType, localId]));
        return key !== undefined;
      }
      const keys = await Promise.all(
        LOCAL_ENTITIES.map((entityType) =>
          requestResultFor(index.getKey([userId, entityType, dependency])),
        ),
      );
      return keys.some((key) => key !== undefined);
    }),
  );
  await done;
  return checks.every(Boolean);
}

function rewriteForeignIds(value: unknown, localId: string, cloudId: string): unknown {
  if (Array.isArray(value)) return value.map((item) => rewriteForeignIds(item, localId, cloudId));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        /id$/i.test(key) && item === localId ? cloudId : rewriteForeignIds(item, localId, cloudId),
      ]),
    );
  }
  return value;
}

function loadActiveEntries(outbox: IDBObjectStore, userId: string): Promise<OutboxEntry[]> {
  const index = outbox.index('by-user-status');
  return Promise.all(
    ACTIVE_OUTBOX_STATUSES.map(
      (status) =>
        requestResultFor(index.getAll(IDBKeyRange.only([userId, status]))) as Promise<
          OutboxEntry[]
        >,
    ),
  ).then((entries) => entries.flat());
}

function hasPendingRecordWrite(
  entries: readonly OutboxEntry[],
  entityType: LocalEntity,
  recordId: string,
): boolean {
  return entries.some(
    (entry) =>
      entry.status !== 'synced' && entry.entityType === entityType && entry.recordId === recordId,
  );
}

function settleOutboxEntry(
  outbox: IDBObjectStore,
  entries: OutboxEntry[],
  settled: OutboxEntry,
  mapping?: MappingRow,
): void {
  const index = entries.findIndex((entry) => entry.localId === settled.localId);
  const synced: OutboxEntry = {
    ...settled,
    status: 'synced',
    lastError: undefined,
    nextRetryAt: undefined,
  };
  outbox.put(synced);
  if (index !== -1) entries[index] = synced;
  if (!mapping) return;

  const typedKey = `${mapping.entityType}:${mapping.localId}`;
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    if (entry.status === 'synced' || entry.status === 'conflict') continue;
    const dependencies = entry.dependencies.filter(
      (dependency) => dependency !== mapping.localId && dependency !== typedKey,
    );
    if (dependencies.length === entry.dependencies.length) continue;
    const next = {
      ...entry,
      payload: rewriteForeignIds(entry.payload, mapping.localId, mapping.cloudId) as Record<
        string,
        unknown
      >,
      dependencies,
    };
    entries[index] = next;
    outbox.put(next);
  }
}

function affectsAccountBalances(entry: OutboxEntry): boolean {
  return (
    entry.entityType === 'account' ||
    entry.entityType === 'transaction' ||
    entry.operation.startsWith('account.') ||
    entry.operation.startsWith('transaction.') ||
    (entry.operation === 'category.archive' && entry.payload.deleteTransactions === true) ||
    (entry.operation === 'trash.restore' &&
      (entry.payload.kind === 'account' ||
        entry.payload.kind === 'transaction' ||
        entry.payload.kind === 'category'))
  );
}

function recordReceipt(
  store: IDBObjectStore,
  state: SyncState,
  receipt: SyncReceipt,
  affectsBalances: boolean,
): boolean {
  const revision = BigInt(receipt.revision);
  const localRevision = BigInt(state.revision);
  const invalidatesBalances =
    affectsBalances && (state.cursor === null || revision > parseRevisionCursor(state.cursor));
  store.put({
    ...state,
    revision: revision > localRevision ? receipt.revision : state.revision,
    lastSyncedAt: Math.max(state.lastSyncedAt ?? 0, receipt.updatedAt),
    accountBalancesDirty: state.accountBalancesDirty || invalidatesBalances,
  });
  return invalidatesBalances;
}

export async function markSynced(
  userId: string,
  localId: string,
  entityType: LocalEntity,
  recordId: string,
  receipt: SyncReceipt,
): Promise<void> {
  requireUser(userId);
  if (!receipt.serverId || !receipt.revision || !Number.isFinite(receipt.updatedAt))
    throw new Error('SYNC_RECEIPT_REQUIRED');
  const db = await openWebDatabase();
  const transaction = db.transaction(['records', 'outbox', 'idMappings', 'syncState'], 'readwrite');
  const done = transactionComplete(transaction);
  const outbox = transaction.objectStore('outbox');
  const states = transaction.objectStore('syncState');
  const records = transaction.objectStore('records');
  const key = recordKey(userId, entityType, recordId);
  const [entry, entries, state, row] = await Promise.all([
    requestResultFor(outbox.get(localId)) as Promise<OutboxEntry | undefined>,
    loadActiveEntries(outbox, userId),
    requestResultFor(states.get(userId)) as Promise<SyncState | undefined>,
    requestResultFor(records.get(key)) as Promise<RecordRow | undefined>,
  ]);
  if (!entry || entry.userId !== userId || entry.status === 'synced') {
    await done;
    return;
  }
  const mapping: MappingRow = {
    key: mappingKey(userId, entityType, recordId),
    userId,
    entityType,
    localId: recordId,
    cloudId: receipt.serverId,
  };
  transaction.objectStore('idMappings').put(mapping);
  settleOutboxEntry(outbox, entries, entry, mapping);

  if (row && BigInt(receipt.revision) >= BigInt(row.revision ?? '0')) {
    const pending = hasPendingRecordWrite(entries, entityType, recordId);
    const record: LocalRecord = {
      ...row.record,
      id: recordId,
      _id: receipt.serverId,
      cloudId: receipt.serverId,
    };
    if (!pending) {
      record.updatedAt = receipt.updatedAt;
      delete record.clientUpdatedAt;
    }
    records.put({
      ...row,
      cloudId: receipt.serverId,
      updatedAt: pending ? row.updatedAt : receipt.updatedAt,
      cloudUpdatedAt: receipt.updatedAt,
      clientUpdatedAt: pending ? row.clientUpdatedAt : undefined,
      lastCloudRecord: pending || row.relatedMutationId ? row.lastCloudRecord : undefined,
      ackClientMutationId: entry.clientMutationId,
      revision: receipt.revision,
      record,
    } satisfies RecordRow);
  }
  const invalidated = recordReceipt(
    states,
    state ?? initialSyncState(userId),
    receipt,
    affectsAccountBalances(entry),
  );
  await done;
  notify(userId, invalidated ? [entityType, 'account', 'syncStatus'] : [entityType, 'syncStatus']);
}

export async function markOperationSynced(
  userId: string,
  localId: string,
  receipt: SyncReceipt,
): Promise<void> {
  requireUser(userId);
  if (!receipt.revision || !Number.isFinite(receipt.updatedAt))
    throw new Error('SYNC_RECEIPT_REQUIRED');
  const db = await openWebDatabase();
  const transaction = db.transaction(['outbox', 'syncState'], 'readwrite');
  const done = transactionComplete(transaction);
  const outbox = transaction.objectStore('outbox');
  const states = transaction.objectStore('syncState');
  const [entry, state] = await Promise.all([
    requestResultFor(outbox.get(localId)) as Promise<OutboxEntry | undefined>,
    requestResultFor(states.get(userId)) as Promise<SyncState | undefined>,
  ]);
  if (!entry || entry.userId !== userId || entry.status === 'synced') {
    await done;
    return;
  }
  settleOutboxEntry(outbox, [], entry);
  const invalidated = recordReceipt(
    states,
    state ?? initialSyncState(userId),
    receipt,
    affectsAccountBalances(entry),
  );
  await done;
  notify(userId, invalidated ? ['account', 'syncStatus'] : ['syncStatus']);
}

/**
 * Settles a queued default the server will never accept (its account or category is archived
 * or gone): the entry is dropped instead of waiting for a manual retry, and the local profile
 * forgets that default unless a newer choice already replaced it. The rejected id may be the
 * cloud id of a record the profile still names by its local id, so both are matched.
 */
export async function dropRejectedDefault(
  userId: string,
  localId: string,
  field: ProfileDefaultField,
  rejectedId: string,
): Promise<void> {
  requireUser(userId);
  const target: LocalEntity = field === 'defaultAccountId' ? 'account' : 'category';
  const db = await openWebDatabase();
  const transaction = db.transaction(['records', 'outbox', 'idMappings'], 'readwrite');
  const done = transactionComplete(transaction);
  const records = transaction.objectStore('records');
  const outbox = transaction.objectStore('outbox');
  const mappings = transaction.objectStore('idMappings');
  let mutatedEntity: LocalEntity | undefined;
  const entryRequest = outbox.get(localId);
  entryRequest.onsuccess = () => {
    const entry = entryRequest.result as OutboxEntry | undefined;
    if (entry?.userId !== userId) return;
    outbox.put({ ...entry, status: 'synced', lastError: undefined, nextRetryAt: undefined });
    if (!entry.entityType || !entry.recordId) return;
    const { entityType, recordId } = entry;
    // Requests in one transaction complete in order, so these results are ready for the row.
    const byCloud = mappings.index('by-user-entity-cloud').get([userId, target, rejectedId]);
    const byLocal = mappings.get(mappingKey(userId, target, rejectedId));
    const queuedRequests = ACTIVE_OUTBOX_STATUSES.map((status) =>
      outbox.index('by-user-status').getAll(IDBKeyRange.only([userId, status])),
    );
    const rowRequest = records.get(recordKey(userId, entityType, recordId));
    rowRequest.onsuccess = () => {
      const row = rowRequest.result as RecordRow | undefined;
      if (!row) return;
      const rejected = new Set([
        rejectedId,
        ...[byCloud.result as MappingRow | undefined, byLocal.result as MappingRow | undefined]
          .filter((mapping) => mapping !== undefined)
          .flatMap((mapping) => [mapping.localId, mapping.cloudId]),
      ]);
      const record: LocalRecord = { ...row.record };
      let changed = false;
      if (typeof record[field] === 'string' && rejected.has(record[field])) {
        delete record[field];
        changed = true;
      }
      const stillQueued = queuedRequests.some((queuedRequest) =>
        ((queuedRequest.result as OutboxEntry[] | undefined) ?? []).some(
          (other) => other.entityType === entityType && other.recordId === recordId,
        ),
      );
      // With nothing else queued for the profile, cloud changes apply to it again directly.
      if (!stillQueued && row.clientUpdatedAt !== undefined) {
        delete record.clientUpdatedAt;
        changed = true;
      }
      if (changed) {
        mutatedEntity = entityType;
        records.put({
          ...row,
          clientUpdatedAt: stillQueued ? row.clientUpdatedAt : undefined,
          record,
        } satisfies RecordRow);
      }
    };
  };
  await done;
  notify(userId, mutatedEntity ? [mutatedEntity, 'syncStatus'] : ['syncStatus']);
}

function parseRevisionCursor(cursor: string): bigint {
  if (!cursor.startsWith('revision:')) return 0n;
  const value = cursor.slice('revision:'.length);
  return /^\d+$/.test(value) ? BigInt(value) : 0n;
}

function accountSnapshotTarget(state: SyncState | undefined): bigint | null {
  if (!state?.cursor || !accountBalancesPending(state)) return null;
  const applied = parseRevisionCursor(state.cursor);
  return state.cursor === `revision:${applied}` &&
    state.lastPulledRevision === applied.toString() &&
    BigInt(state.revision) <= applied
    ? applied
    : null;
}

async function putCloudConflict(
  conflicts: IDBObjectStore,
  existing: RecordRow,
  local: LocalRecord,
  cloud: LocalRecord,
  updatedAt: number,
  revision: bigint,
  cloudDeleted?: boolean,
): Promise<void> {
  const entries = (await requestResultFor(
    conflicts.index('by-user').getAll(IDBKeyRange.only(existing.userId)),
  )) as ConflictRow[];
  const open = entries.find(
    (entry) =>
      entry.resolvedAt === null &&
      entry.entityType === existing.entityType &&
      entry.recordId === existing.id,
  );
  conflicts.put({
    conflictId: open?.conflictId ?? `${existing.entityType}:${existing.id}:${revision}`,
    userId: existing.userId,
    entityType: existing.entityType,
    recordId: existing.id,
    local,
    cloud,
    localUpdatedAt: existing.clientUpdatedAt ?? existing.updatedAt,
    cloudUpdatedAt: updatedAt,
    cloudDeleted,
    createdAt: open?.createdAt ?? Date.now(),
    resolvedAt: null,
  } satisfies ConflictRow);
}

function isPullCaughtUp(state: SyncState | undefined, expectedRevision?: string): boolean {
  if (!state?.bootstrapComplete || state.lastPulledAt == null) return false;
  const pulledRevision = BigInt(state.lastPulledRevision ?? '0');
  const localRevision = BigInt(state.revision ?? '0');
  const remoteRevision = expectedRevision ? BigInt(expectedRevision) : 0n;
  if (pulledRevision < localRevision || pulledRevision < remoteRevision) return false;
  return state.lastSyncedAt == null || state.lastPulledAt >= state.lastSyncedAt;
}

export async function applyCloudChanges(
  userId: string,
  changes: readonly CloudChange[],
  cursor: string,
  options: ApplyCloudChangesOptions = {},
): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction(
    ['records', 'idMappings', 'conflicts', 'syncState', 'outbox', 'rangeCoverage'],
    'readwrite',
  );
  const done = transactionComplete(transaction);
  const records = transaction.objectStore('records');
  const mappings = transaction.objectStore('idMappings');
  const conflicts = transaction.objectStore('conflicts');
  const outbox = transaction.objectStore('outbox');
  const stateStore = transaction.objectStore('syncState');
  const pullCompleted = options.pullCompleted !== false;
  const pulledAt = options.pulledAt ?? Date.now();
  const [current, coverageRows] = await Promise.all([
    requestResultFor(stateStore.get(userId)) as Promise<SyncState | undefined>,
    pullCompleted
      ? (requestResultFor(
          transaction
            .objectStore('rangeCoverage')
            .index('by-user-scope')
            .getAll(IDBKeyRange.bound([userId, ''], [userId, '\uffff'])),
        ) as Promise<RangeCoverageRow[]>)
      : [],
  ]);
  const state = current ?? initialSyncState(userId);
  const applied = parseRevisionCursor(state.cursor ?? '');
  let through = parseRevisionCursor(cursor);
  let newest = BigInt(state.revision);
  let invalidatedBalances = false;
  let activeEntries: OutboxEntry[] | undefined;
  const scopes = new Set<LocalChangeScope>(['syncStatus']);
  for (const change of changes) {
    const revision = BigInt(change.revision);
    if (revision <= applied) continue;
    if (revision > newest) newest = revision;
    const { entityType, documentId: cloudId, document, updatedAt } = change;
    const isAccount = entityType === 'account';
    const isBalanceEntity = isAccount || entityType === 'transaction';
    invalidatedBalances ||= isBalanceEntity;
    scopes.add(entityType);
    const deleted = change.deletedAt !== undefined;
    if (!document && !deleted) continue; // Includes balance-only reconciliation notifications.
    const mapping = (await requestResultFor(
      mappings.index('by-user-entity-cloud').get([userId, entityType, cloudId]),
    )) as MappingRow | undefined;
    const id =
      mapping?.localId ??
      (typeof document?.clientId === 'string' && document.clientId ? document.clientId : cloudId);
    const key = recordKey(userId, entityType, id);
    const existing = (await requestResultFor(records.get(key))) as RecordRow | undefined;
    if (existing?.revision !== undefined && BigInt(existing.revision) > revision) continue;
    const cloudRecord = { ...document, id, _id: cloudId, cloudId };
    const nextMapping: MappingRow = mapping ?? {
      key: mappingKey(userId, entityType, id),
      userId,
      entityType,
      localId: id,
      cloudId,
    };
    if (!mapping && !deleted) mappings.put(nextMapping);
    if (document && !deleted)
      removeOptimisticSplit(records, mappings, userId, entityType, document);

    if (
      existing &&
      (existing.clientUpdatedAt !== undefined || existing.relatedMutationId !== undefined) &&
      (isBalanceEntity || !deleted)
    ) {
      activeEntries ??= await loadActiveEntries(outbox, userId);
      const matched = change.clientMutationId
        ? activeEntries.find(
            (entry) =>
              entry.status !== 'synced' &&
              (isBalanceEntity || entry.operation === 'category.archive') &&
              entry.entityType === entityType &&
              entry.recordId === id &&
              entry.clientMutationId === change.clientMutationId,
          )
        : undefined;
      let relatedEcho =
        change.clientMutationId !== undefined &&
        change.clientMutationId === existing.relatedMutationId;
      if (!relatedEcho && existing.relatedArchiveCategoryId && document?.deletedAt !== undefined) {
        const categoryId = existing.relatedArchiveCategoryId;
        const categoryMapping = (await requestResultFor(
          mappings.index('by-user-entity-local').get([userId, 'category', categoryId]),
        )) as MappingRow | undefined;
        // Scheduled category-archive pages may not carry the original mutation id.
        relatedEcho = document.trashedWith === `category:${categoryMapping?.cloudId ?? categoryId}`;
      }
      const ownEcho =
        matched !== undefined ||
        relatedEcho ||
        (change.clientMutationId !== undefined &&
          change.clientMutationId === existing.ackClientMutationId);
      if (matched) settleOutboxEntry(outbox, activeEntries, matched, nextMapping);

      const relatedWritePending = existing.relatedMutationId !== undefined && !relatedEcho;
      const directWritePending = hasPendingRecordWrite(activeEntries, entityType, id);
      const keepLocalRecord =
        existing.clientUpdatedAt !== undefined && (!ownEcho || directWritePending);
      if (keepLocalRecord || relatedWritePending) {
        const conflictsWithLocal =
          deleted ||
          (!sameFinancialContent(existing.record, cloudRecord, isAccount) &&
            (!isBalanceEntity ||
              !existing.lastCloudRecord ||
              !sameFinancialContent(existing.lastCloudRecord, cloudRecord, isAccount)));
        if (keepLocalRecord && !ownEcho && conflictsWithLocal) {
          await putCloudConflict(
            conflicts,
            existing,
            existing.record,
            cloudRecord,
            updatedAt,
            revision,
            deleted,
          );
          for (let index = 0; index < activeEntries.length; index++) {
            const entry = activeEntries[index]!;
            if (
              entry.status === 'synced' ||
              entry.status === 'conflict' ||
              entry.entityType !== entityType ||
              entry.recordId !== id
            )
              continue;
            const conflicted: OutboxEntry = {
              ...entry,
              status: 'conflict',
              nextRetryAt: undefined,
              lastError: 'A cloud edit conflicts with this local version.',
            };
            activeEntries[index] = conflicted;
            outbox.put(conflicted);
          }
        }
        if (isBalanceEntity) {
          if (deleted && !keepLocalRecord) {
            records.delete(key);
            continue;
          }
          const optimisticRecord =
            relatedEcho && document?.deletedAt !== undefined
              ? {
                  ...existing.record,
                  deletedAt: document.deletedAt,
                  trashedWith: document.trashedWith,
                }
              : existing.record;
          records.put({
            ...existing,
            cloudId,
            updatedAt: keepLocalRecord ? existing.updatedAt : updatedAt,
            clientUpdatedAt: keepLocalRecord ? existing.clientUpdatedAt : undefined,
            cloudUpdatedAt: updatedAt,
            lastCloudRecord: deleted ? undefined : cloudRecord,
            cloudDeleted: deleted,
            revision: revision.toString(),
            ackClientMutationId: undefined,
            relatedMutationId: relatedWritePending ? existing.relatedMutationId : undefined,
            relatedArchiveCategoryId: relatedWritePending
              ? existing.relatedArchiveCategoryId
              : undefined,
            relatedArchiveDeletedAt: relatedWritePending
              ? existing.relatedArchiveDeletedAt
              : undefined,
            record: keepLocalRecord ? optimisticRecord : cloudRecord,
          } satisfies RecordRow);
          continue;
        }
        if (conflictsWithLocal) continue;
      }
    }

    if (deleted) records.delete(key);
    else {
      // Incremental account rows contain raw fields. Keep the last resolved projection until
      // the authoritative snapshot is installed; in particular don't relabel pending_migration.
      const record =
        isAccount && existing ? projectAccountBalance(cloudRecord, existing.record) : cloudRecord;
      records.put({
        key,
        userId,
        entityType,
        id,
        cloudId,
        updatedAt,
        cloudUpdatedAt: updatedAt,
        revision: revision.toString(),
        record,
      } satisfies RecordRow);
    }
  }

  if (options.pulledRevision !== undefined && BigInt(options.pulledRevision) > through)
    through = BigInt(options.pulledRevision);
  if (through > newest) newest = through;
  const isRevisionCursor = cursor === `revision:${parseRevisionCursor(cursor)}`;
  const nextCursor =
    isRevisionCursor && through >= applied
      ? `revision:${through}`
      : !isRevisionCursor && (state.cursor === null || state.cursor !== `revision:${applied}`)
        ? cursor
        : state.cursor;
  const nextState: SyncState = {
    ...state,
    cursor: nextCursor,
    revision: newest.toString(),
    lastSyncedAt: Math.max(state.lastSyncedAt ?? 0, pulledAt),
    accountBalancesDirty: state.accountBalancesDirty || invalidatedBalances,
  };
  // An older overlapping tab must not move the cursor backwards or mark a newer partial pull done.
  if (pullCompleted && through >= applied) {
    const nextWatermarks = { ...state.scopePullWatermarks };
    for (const row of coverageRows) {
      if (row.liveTail === true)
        nextWatermarks[row.scope] = Math.max(nextWatermarks[row.scope] ?? 0, pulledAt);
    }
    nextState.lastPulledAt = pulledAt;
    nextState.lastPulledRevision = through.toString();
    nextState.scopePullWatermarks = nextWatermarks;
  }
  stateStore.put(nextState);
  await done;
  if (invalidatedBalances) scopes.add('account');
  notify(userId, scopes);
}

export async function recordRangeCoverage(
  userId: string,
  scope: string,
  startAt: number,
  endAt: number,
  options: RangeCoverageOptions = {},
): Promise<void> {
  requireUser(userId);
  if (!scope) throw new Error('RANGE_SCOPE_REQUIRED');
  assertDateRange(startAt, endAt);
  const db = await openWebDatabase();
  const transaction = db.transaction(['rangeCoverage', 'syncState'], 'readwrite');
  const done = transactionComplete(transaction);
  const completedAt = Date.now();
  const verifiedAt = options.verifiedAt ?? completedAt;
  const stateStore = transaction.objectStore('syncState');
  const state = (await requestResultFor(stateStore.get(userId))) as SyncState | undefined;
  const liveTail = options.liveTail !== undefined ? options.liveTail : endAt >= verifiedAt;
  const verifiedThrough = liveTail ? Math.min(endAt, verifiedAt + 1) : endAt;
  transaction.objectStore('rangeCoverage').put({
    key: `${userId}\u0000${scope}\u0000${startAt}\u0000${endAt}`,
    userId,
    scope,
    startAt,
    endAt,
    completedAt,
    liveTail,
    verifiedThrough,
  } satisfies RangeCoverageRow);
  if (liveTail && state && isPullCaughtUp(state)) {
    stateStore.put({
      ...state,
      scopePullWatermarks: {
        ...(state.scopePullWatermarks ?? {}),
        [scope]: Math.max(state.scopePullWatermarks?.[scope] ?? 0, verifiedAt),
      },
    });
  }
  await done;
  notify(userId, ['rangeCoverage']);
}

export async function isRangeCovered(
  userId: string,
  scope: string,
  startAt: number,
  endAt: number,
  options: RangeCoverageCheckOptions = {},
): Promise<boolean> {
  requireUser(userId);
  if (!scope) throw new Error('RANGE_SCOPE_REQUIRED');
  assertDateRange(startAt, endAt);
  const db = await openWebDatabase();
  const transaction = db.transaction(['rangeCoverage', 'syncState'], 'readonly');
  const done = transactionComplete(transaction);
  const [rows, state] = (await Promise.all([
    requestResultFor(
      transaction
        .objectStore('rangeCoverage')
        .index('by-user-scope')
        .getAll(IDBKeyRange.only([userId, scope])),
    ),
    requestResultFor(transaction.objectStore('syncState').get(userId)),
  ])) as [RangeCoverageRow[], SyncState | undefined];
  await done;
  const scopeWatermark = state?.scopePullWatermarks?.[scope] ?? null;
  const hasVerifiedPull = scopeWatermark != null && isPullCaughtUp(state, options.expectedRevision);
  const allowLiveTail = Boolean(options.allowLiveTail) && hasVerifiedPull;
  return rows.some((row) => {
    if (row.startAt > startAt) return false;
    if (row.liveTail === true) {
      if (allowLiveTail) return row.endAt >= endAt;
      const verifiedEndAt = Math.min(
        row.endAt,
        Math.max(
          row.verifiedThrough ?? Math.min(row.endAt, row.completedAt + 1),
          scopeWatermark != null ? scopeWatermark + 1 : 0,
        ),
      );
      return verifiedEndAt >= endAt;
    }
    return row.endAt >= endAt;
  });
}

export async function clearRangeCoverage(userId: string): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction(['rangeCoverage', 'syncState'], 'readwrite');
  const done = transactionComplete(transaction);
  const rangeCoverage = transaction.objectStore('rangeCoverage');
  const coverageCursor = rangeCoverage
    .index('by-user-scope')
    .openCursor(IDBKeyRange.bound([userId, ''], [userId, '\uffff']));
  coverageCursor.onsuccess = () => {
    const cursor = coverageCursor.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
  const stateStore = transaction.objectStore('syncState');
  const stateRequest = stateStore.get(userId);
  stateRequest.onsuccess = () => {
    const state = stateRequest.result as SyncState | undefined;
    if (state?.scopePullWatermarks !== undefined) {
      stateStore.put({
        ...state,
        scopePullWatermarks: undefined,
      });
    }
  };
  await done;
  notify(userId, ['rangeCoverage']);
}

export async function recordGroupRangeCoverage(
  userId: string,
  groupId: string,
  startAt: number,
  endAt: number,
  options?: RangeCoverageOptions,
): Promise<void> {
  if (!groupId) throw new Error('GROUP_ID_REQUIRED');
  return recordRangeCoverage(userId, `group:${groupId}`, startAt, endAt, options);
}

export async function isGroupRangeCovered(
  userId: string,
  groupId: string,
  startAt: number,
  endAt: number,
  options?: RangeCoverageCheckOptions,
): Promise<boolean> {
  if (!groupId) throw new Error('GROUP_ID_REQUIRED');
  return isRangeCovered(userId, `group:${groupId}`, startAt, endAt, options);
}
export async function clearLocalData(userId: string): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction(
    ['records', 'outbox', 'idMappings', 'syncState', 'conflicts', 'rangeCoverage'],
    'readwrite',
  );
  const done = transactionComplete(transaction);
  const records = transaction.objectStore('records');
  const recordCursor = records
    .index('by-user-entity')
    .openCursor(IDBKeyRange.bound([userId, ''], [userId, '\uffff']));
  recordCursor.onsuccess = () => {
    const cursor = recordCursor.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
  const outbox = transaction.objectStore('outbox');
  const outboxCursor = outbox
    .index('by-user-created')
    .openCursor(IDBKeyRange.bound([userId, 0, ''], [userId, Number.MAX_SAFE_INTEGER, '\uffff']));
  outboxCursor.onsuccess = () => {
    const cursor = outboxCursor.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
  const mappings = transaction.objectStore('idMappings');
  const mappingCursor = mappings
    .index('by-user-entity-local')
    .openCursor(IDBKeyRange.bound([userId, '', ''], [userId, '\uffff', '\uffff']));
  mappingCursor.onsuccess = () => {
    const cursor = mappingCursor.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
  const conflicts = transaction.objectStore('conflicts');
  const conflictCursor = conflicts.index('by-user').openCursor(IDBKeyRange.only(userId));
  conflictCursor.onsuccess = () => {
    const cursor = conflictCursor.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
  const rangeCoverage = transaction.objectStore('rangeCoverage');
  const coverageCursor = rangeCoverage
    .index('by-user-scope')
    .openCursor(IDBKeyRange.bound([userId, ''], [userId, '\uffff']));
  coverageCursor.onsuccess = () => {
    const cursor = coverageCursor.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
  transaction.objectStore('syncState').delete(userId);
  await done;
  notify(userId, ['*']);
}

export type LocalConflict = {
  id: string;
  entityType: LocalEntity;
  recordId: string;
  localRecord: LocalRecord;
  cloudRecord: LocalRecord;
  localUpdatedAt: number;
  cloudUpdatedAt: number;
  createdAt: number;
};

export async function readConflicts(userId: string): Promise<LocalConflict[]> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('conflicts', 'readonly');
  const done = transactionComplete(transaction);
  const rows = (await requestResultFor(
    transaction.objectStore('conflicts').index('by-user').getAll(IDBKeyRange.only(userId)),
  )) as ConflictRow[];
  await done;
  return rows
    .filter((row) => row.resolvedAt === null)
    .sort((left, right) => right.createdAt - left.createdAt)
    .map((row) => ({
      id: row.conflictId,
      entityType: row.entityType,
      recordId: row.recordId,
      localRecord: row.local,
      cloudRecord: row.cloud,
      localUpdatedAt: row.localUpdatedAt,
      cloudUpdatedAt: row.cloudUpdatedAt,
      createdAt: row.createdAt,
    }));
}

export async function resolveConflict(
  userId: string,
  conflictId: string,
  winner: 'local' | 'cloud',
): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction(['conflicts', 'records', 'outbox'], 'readwrite');
  const done = transactionComplete(transaction);
  const conflicts = transaction.objectStore('conflicts');
  let abortMessage: string | undefined;
  const scopes = new Set<LocalChangeScope>(['syncStatus']);
  const conflictRequest = conflicts.get(conflictId);
  conflictRequest.onsuccess = () => {
    const conflict = conflictRequest.result as ConflictRow | undefined;
    if (!conflict || conflict.userId !== userId) {
      abortMessage = 'CONFLICT_NOT_FOUND';
      transaction.abort();
      return;
    }
    if (conflict.resolvedAt !== null) {
      abortMessage = 'CONFLICT_ALREADY_RESOLVED';
      transaction.abort();
      return;
    }
    scopes.add(conflict.entityType);
    const now = Date.now();
    const records = transaction.objectStore('records');
    const key = recordKey(userId, conflict.entityType, conflict.recordId);
    const rowRequest = records.get(key);
    rowRequest.onsuccess = () => {
      const row = rowRequest.result as RecordRow | undefined;
      const deleted = row?.cloudDeleted ?? conflict.cloudDeleted;
      const latestCloud =
        (row?.cloudUpdatedAt ?? 0) >= conflict.cloudUpdatedAt ? row?.lastCloudRecord : undefined;
      const cloud = latestCloud ?? conflict.cloud;
      const cloudUpdatedAt = latestCloud
        ? (row?.cloudUpdatedAt ?? conflict.cloudUpdatedAt)
        : conflict.cloudUpdatedAt;
      if (winner === 'cloud' && deleted) {
        records.delete(key);
        return;
      }
      const selected = winner === 'local' ? (row?.record ?? conflict.local) : cloud;
      let record: LocalRecord = { ...selected, id: conflict.recordId };
      if (winner === 'local') {
        record.updatedAt = now;
        record.clientUpdatedAt = now;
      } else {
        if (conflict.entityType === 'account' && row && cloud.balanceStatus === undefined)
          record = projectAccountBalance(record, row.record);
        delete record.clientUpdatedAt;
        record.updatedAt = cloudUpdatedAt;
      }
      records.put({
        ...row,
        key,
        userId,
        entityType: conflict.entityType,
        id: conflict.recordId,
        cloudId: String(cloud.cloudId ?? cloud._id ?? ''),
        updatedAt: winner === 'local' ? now : cloudUpdatedAt,
        cloudUpdatedAt,
        clientUpdatedAt: winner === 'local' ? now : undefined,
        lastCloudRecord:
          !deleted && (winner === 'local' || row?.relatedMutationId) ? cloud : undefined,
        record,
      } satisfies RecordRow);
    };
    conflicts.put({ ...conflict, resolvedAt: now });

    const outbox = transaction.objectStore('outbox');
    const request = outbox.index('by-user-status').getAll(IDBKeyRange.only([userId, 'conflict']));
    request.onsuccess = () => {
      const cloudVersion =
        typeof conflict.cloud.version === 'number' ? conflict.cloud.version : undefined;
      for (const entry of request.result as OutboxEntry[]) {
        if (entry.entityType !== conflict.entityType || entry.recordId !== conflict.recordId)
          continue;
        if (winner === 'cloud') rollbackRelatedArchive(records, entry, scopes);
        const nextPayload =
          winner === 'local' &&
          cloudVersion !== undefined &&
          typeof entry.payload.expectedVersion === 'number'
            ? { ...entry.payload, expectedVersion: cloudVersion }
            : entry.payload;
        outbox.put({
          ...entry,
          payload: nextPayload,
          status: winner === 'local' ? 'pending' : 'synced',
          nextRetryAt: undefined,
          lastError: undefined,
        });
      }
    };
  };
  try {
    await done;
  } catch (error) {
    if (abortMessage) throw new Error(abortMessage, { cause: error });
    throw error;
  }
  notify(userId, scopes);
}

export async function getSyncCursor(userId: string): Promise<string | null> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readonly');
  const done = transactionComplete(transaction);
  const state = (await requestResultFor(transaction.objectStore('syncState').get(userId))) as
    SyncState | undefined;
  await done;
  return state?.cursor ?? null;
}
export async function getSyncWindow(userId: string): Promise<LocalSyncWindow> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readonly');
  const done = transactionComplete(transaction);
  const state = (await requestResultFor(transaction.objectStore('syncState').get(userId))) as
    SyncState | undefined;
  await done;
  const value = state?.syncWindow;
  return value !== undefined && syncWindows.includes(value) ? value : 30;
}

export async function setSyncWindow(userId: string, days: LocalSyncWindow): Promise<void> {
  requireUser(userId);
  if (!syncWindows.includes(days)) throw new Error('INVALID_SYNC_WINDOW');
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('syncState');
  const request = store.get(userId);
  request.onsuccess = () => {
    const state = request.result as SyncState | undefined;
    store.put({
      ...state,
      userId,
      cursor: state?.cursor ?? null,
      revision: state?.revision ?? '0',
      lastSyncedAt: state?.lastSyncedAt ?? null,
      bootstrapComplete: state?.bootstrapComplete ?? false,
      syncWindow: days,
      pendingSyncWindowBackfill:
        state?.pendingSyncWindowBackfill || (state?.syncWindow ?? 30) !== days,
    });
  };
  await done;
  notify(userId, ['syncStatus']);
}

export async function hasPendingSyncWindowBackfill(userId: string): Promise<boolean> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readonly');
  const done = transactionComplete(transaction);
  const state = (await requestResultFor(transaction.objectStore('syncState').get(userId))) as
    SyncState | undefined;
  await done;
  return state?.pendingSyncWindowBackfill ?? false;
}

export async function markSyncWindowBackfillCompleted(
  userId: string,
  expectedWindow: LocalSyncWindow,
): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('syncState');
  const request = store.get(userId);
  request.onsuccess = () => {
    const state = request.result as SyncState | undefined;
    if (state && (state.syncWindow ?? 30) === expectedWindow)
      store.put({ ...state, pendingSyncWindowBackfill: false });
  };
  await done;
  notify(userId, ['syncStatus']);
}

export async function needsAccountSnapshotRefresh(userId: string): Promise<boolean> {
  return (await getSyncState(userId)).accountBalancesPending;
}

export async function requestAccountSnapshotRefresh(userId: string): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('syncState');
  const state = (await requestResultFor(store.get(userId))) as SyncState | undefined;
  const changed = state !== undefined && !accountBalancesPending(state);
  if (changed) store.put({ ...state, accountBalancesDirty: true });
  await done;
  if (changed) notify(userId, ['account', 'syncStatus']);
}

/** Publish a complete, revision-consistent owned-account snapshot, never a partial page. */
export async function publishAccountSnapshot(
  userId: string,
  revision: bigint,
  accounts: readonly LocalRecord[],
  members: readonly LocalRecord[] = [],
): Promise<boolean> {
  requireUser(userId);
  for (const documents of [accounts, members]) {
    if (documents.some((raw) => !(raw._id ?? raw.id)))
      throw new Error('SYNC_ACCOUNT_SNAPSHOT_RECORD_ID_REQUIRED');
  }
  const db = await openWebDatabase();
  const transaction = db.transaction(
    ['syncState', 'records', 'idMappings', 'outbox', 'conflicts'],
    'readwrite',
  );
  const done = transactionComplete(transaction);
  const states = transaction.objectStore('syncState');
  const state = (await requestResultFor(states.get(userId))) as SyncState | undefined;
  if (!state || accountSnapshotTarget(state) !== revision) {
    await done;
    return false;
  }
  const rows = transaction.objectStore('records');
  const mappings = transaction.objectStore('idMappings');
  const conflicts = transaction.objectStore('conflicts');
  const outbox = transaction.objectStore('outbox');
  const existingAccounts = (await requestResultFor(
    rows.index('by-user-entity').getAll(IDBKeyRange.only([userId, 'account'])),
  )) as RecordRow[];
  const accountRows = new Map(existingAccounts.map((row) => [row.id, row]));
  const ownedAccountIds = new Set<string>();
  for (const row of existingAccounts) {
    if (row.cloudId && row.record.ownerId === userId) ownedAccountIds.add(row.cloudId);
  }
  const snapshotIds = new Set<string>();
  const snapshotMemberIds = new Set<string>();

  for (const [entityType, documents] of [
    ['account', accounts],
    ['accountMember', members],
  ] as const) {
    for (const raw of documents) {
      const cloudId = String(raw._id ?? raw.id ?? '');
      const mapping = (await requestResultFor(
        mappings.index('by-user-entity-cloud').get([userId, entityType, cloudId]),
      )) as MappingRow | undefined;
      const id =
        mapping?.localId ??
        (typeof raw.clientId === 'string' && raw.clientId ? raw.clientId : cloudId);
      const key = recordKey(userId, entityType, id);
      const record = { ...raw, id, _id: cloudId, cloudId };
      const updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now();
      if (!mapping) {
        mappings.put({
          key: mappingKey(userId, entityType, id),
          userId,
          entityType,
          localId: id,
          cloudId,
        } satisfies MappingRow);
      }
      if (entityType === 'account') {
        ownedAccountIds.add(cloudId);
        snapshotIds.add(id);
        const existing = accountRows.get(id);
        if (existing?.clientUpdatedAt !== undefined) {
          const projected = projectAccountBalance(existing.record, record);
          if (
            !sameFinancialContent(existing.record, record, true) &&
            (!existing.lastCloudRecord ||
              !sameFinancialContent(existing.lastCloudRecord, record, true))
          ) {
            await putCloudConflict(conflicts, existing, projected, record, updatedAt, revision);
            markOutboxConflict(outbox, userId, entityType, id);
          }
          rows.put({
            ...existing,
            cloudId,
            cloudUpdatedAt: updatedAt,
            lastCloudRecord: record,
            cloudDeleted: false,
            record: projected,
          } satisfies RecordRow);
          continue;
        }
      } else {
        snapshotMemberIds.add(id);
      }
      rows.put({
        key,
        userId,
        entityType,
        id,
        cloudId,
        updatedAt,
        cloudUpdatedAt: updatedAt,
        record,
      } satisfies RecordRow);
    }
  }
  for (const row of existingAccounts) {
    if (!row.cloudId || snapshotIds.has(row.id)) continue;
    if (row.clientUpdatedAt === undefined) rows.delete(row.key);
    else if (!row.cloudDeleted) {
      const cloud = { id: row.id, cloudId: row.cloudId };
      await putCloudConflict(
        conflicts,
        row,
        row.record,
        cloud,
        row.cloudUpdatedAt ?? row.updatedAt,
        revision,
        true,
      );
      markOutboxConflict(outbox, userId, 'account', row.id);
      rows.put({ ...row, cloudDeleted: true, lastCloudRecord: undefined });
    }
  }
  let removedMembers = false;
  if (ownedAccountIds.size) {
    const existingMembers = (await requestResultFor(
      rows.index('by-user-entity').getAll(IDBKeyRange.only([userId, 'accountMember'])),
    )) as RecordRow[];
    for (const row of existingMembers) {
      const { accountId } = row.record;
      if (
        row.clientUpdatedAt === undefined &&
        typeof accountId === 'string' &&
        ownedAccountIds.has(accountId) &&
        !snapshotMemberIds.has(row.id)
      ) {
        rows.delete(row.key);
        removedMembers = true;
      }
    }
  }
  states.put({
    ...state,
    accountSnapshotVersion: ACCOUNT_SNAPSHOT_VERSION,
    accountBalancesDirty: false,
  });
  await done;
  notify(
    userId,
    members.length || removedMembers
      ? ['account', 'accountMember', 'syncStatus']
      : ['account', 'syncStatus'],
  );
  return true;
}

export async function hasCompletedBootstrap(userId: string): Promise<boolean> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readonly');
  const done = transactionComplete(transaction);
  const state = (await requestResultFor(transaction.objectStore('syncState').get(userId))) as
    SyncState | undefined;
  await done;
  return state?.bootstrapComplete ?? false;
}

export async function markBootstrapCompleted(userId: string): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('syncState');
  const request = store.get(userId);
  request.onsuccess = () => {
    const state = request.result as SyncState | undefined;
    store.put({
      ...state,
      userId,
      cursor: state?.cursor ?? null,
      revision: state?.revision ?? '0',
      lastSyncedAt: state?.lastSyncedAt ?? null,
      bootstrapComplete: true,
    });
  };
  await done;
  notify(userId, ['syncStatus']);
}

export function summarizeLocalSyncStatus(
  entries: readonly OutboxEntry[],
  lastSyncedAt: number | null,
  balancesPending: boolean,
): LocalSyncStatus {
  let pending = 0;
  let syncing = 0;
  let failed = 0;
  let conflicts = 0;
  for (const entry of entries) {
    if (entry.status === 'pending') pending += 1;
    else if (entry.status === 'syncing') syncing += 1;
    else if (entry.status === 'failed') failed += 1;
    else if (entry.status === 'conflict') conflicts += 1;
  }
  return {
    pending,
    syncing,
    failed,
    conflicts,
    lastSyncedAt,
    accountBalancesPending: balancesPending,
  };
}

export async function getLocalSyncStatus(userId: string): Promise<LocalSyncStatus> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction(['outbox', 'syncState'], 'readonly');
  const done = transactionComplete(transaction);
  const index = transaction.objectStore('outbox').index('by-user-status');
  const [pending, syncing, failed, conflicts, state] = await Promise.all([
    requestResultFor(index.count(IDBKeyRange.only([userId, 'pending']))),
    requestResultFor(index.count(IDBKeyRange.only([userId, 'syncing']))),
    requestResultFor(index.count(IDBKeyRange.only([userId, 'failed']))),
    requestResultFor(index.count(IDBKeyRange.only([userId, 'conflict']))),
    requestResultFor(transaction.objectStore('syncState').get(userId)) as Promise<
      SyncState | undefined
    >,
  ]);
  await done;
  return {
    pending,
    syncing,
    failed,
    conflicts,
    lastSyncedAt: state?.lastSyncedAt ?? null,
    accountBalancesPending: accountBalancesPending(state),
  };
}

export async function getSyncState(userId: string): Promise<{
  revision: string;
  lastSyncedAt: number | null;
  accountBalancesPending: boolean;
  accountSnapshotRevision: bigint | null;
}> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('syncState', 'readonly');
  const done = transactionComplete(transaction);
  const state = (await requestResultFor(transaction.objectStore('syncState').get(userId))) as
    SyncState | undefined;
  await done;
  return {
    revision: state?.revision ?? '0',
    lastSyncedAt: state?.lastSyncedAt ?? null,
    accountBalancesPending: accountBalancesPending(state),
    accountSnapshotRevision: accountSnapshotTarget(state),
  };
}

export async function retryFailed(userId: string): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('outbox', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('outbox');
  const request = store.index('by-user-status').getAll(IDBKeyRange.only([userId, 'failed']));
  request.onsuccess = () => {
    for (const entry of request.result as OutboxEntry[])
      store.put({ ...entry, status: 'pending', nextRetryAt: undefined, lastError: undefined });
  };
  await done;
  notify(userId, ['syncStatus']);
}

export async function retryFailedEntry(userId: string, localId: string): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('outbox', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('outbox');
  const request = store.get(localId);
  request.onsuccess = () => {
    const entry = request.result as OutboxEntry | undefined;
    if (entry?.userId === userId && entry.status === 'failed') {
      store.put({ ...entry, status: 'pending', nextRetryAt: undefined, lastError: undefined });
    }
  };
  await done;
  notify(userId, ['syncStatus']);
}

export async function recoverInterruptedSync(userId: string): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction('outbox', 'readwrite');
  const done = transactionComplete(transaction);
  const store = transaction.objectStore('outbox');
  const request = store.index('by-user-status').getAll(IDBKeyRange.only([userId, 'syncing']));
  let recovered = 0;
  request.onsuccess = () => {
    const entries = request.result as OutboxEntry[];
    recovered = entries.length;
    for (const entry of entries) {
      store.put({ ...entry, status: 'pending', nextRetryAt: undefined });
    }
  };
  await done;
  if (recovered > 0) notify(userId, ['syncStatus']);
}

export async function recordOutboxConflict(
  userId: string,
  entry: OutboxEntry,
  options: {
    localRecord?: LocalRecord | null;
    cloudRecord?: LocalRecord | null;
    retryCount?: number;
    lastError?: string;
  } = {},
): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction(['conflicts', 'records', 'outbox'], 'readwrite');
  const done = transactionComplete(transaction);
  const conflictsStore = transaction.objectStore('conflicts');
  const recordsStore = transaction.objectStore('records');
  const outboxStore = transaction.objectStore('outbox');

  const existingEntry = (await requestResultFor(outboxStore.get(entry.localId))) as
    OutboxEntry | undefined;
  if (!existingEntry || existingEntry.userId !== userId || existingEntry.status === 'synced') {
    await done;
    return;
  }
  outboxStore.put({
    ...existingEntry,
    status: 'conflict',
    retryCount: options.retryCount ?? existingEntry.retryCount,
    nextRetryAt: undefined,
    lastError: options.lastError ?? existingEntry.lastError,
  });

  if (entry.entityType && entry.recordId) {
    const { entityType, recordId } = entry;
    const key = recordKey(userId, entityType, recordId);
    const existingConflictsRequest = conflictsStore
      .index('by-user')
      .getAll(IDBKeyRange.only(userId));
    const rowRequest = recordsStore.get(key);
    rowRequest.onsuccess = () => {
      const row = rowRequest.result as RecordRow | undefined;
      const existingConflicts =
        (existingConflictsRequest.result as ConflictRow[] | undefined) ?? [];
      const openConflict = existingConflicts.find(
        (conflict) =>
          conflict.resolvedAt === null &&
          conflict.entityType === entityType &&
          conflict.recordId === recordId,
      );
      const now = Date.now();
      const localSnapshot: LocalRecord = options.localRecord ??
        row?.record ?? { ...entry.payload, id: recordId };
      const cloudSnapshot: LocalRecord = options.cloudRecord ??
        openConflict?.cloud ??
        row?.lastCloudRecord ??
        row?.record ?? { id: recordId };
      const localUpdatedAt =
        entry.clientUpdatedAt ??
        (typeof localSnapshot.updatedAt === 'number' ? localSnapshot.updatedAt : now);
      const cloudUpdatedAt =
        typeof cloudSnapshot.updatedAt === 'number'
          ? cloudSnapshot.updatedAt
          : (row?.cloudUpdatedAt ?? now);

      if (openConflict) {
        conflictsStore.put({
          ...openConflict,
          local: openConflict.local,
          cloud: options.cloudRecord ?? openConflict.cloud,
          cloudUpdatedAt: options.cloudRecord ? cloudUpdatedAt : openConflict.cloudUpdatedAt,
        } satisfies ConflictRow);
      } else {
        conflictsStore.put({
          conflictId: `${entityType}:${recordId}:outbox:${entry.localId}`,
          userId,
          entityType,
          recordId,
          local: localSnapshot,
          cloud: cloudSnapshot,
          localUpdatedAt,
          cloudUpdatedAt,
          createdAt: now,
          resolvedAt: null,
        } satisfies ConflictRow);
      }
    };
  }

  await done;
  notify(userId, ['syncStatus']);
}

export async function discardFailedEntry(
  userId: string,
  localId: string,
  cloudRecord?: LocalRecord | null,
): Promise<void> {
  requireUser(userId);
  const db = await openWebDatabase();
  const transaction = db.transaction(['outbox', 'records'], 'readwrite');
  const done = transactionComplete(transaction);
  const outboxStore = transaction.objectStore('outbox');
  const recordsStore = transaction.objectStore('records');
  const mutatedScopes = new Set<LocalChangeScope>(['syncStatus']);

  const activeRequests = ACTIVE_OUTBOX_STATUSES.map((status) =>
    outboxStore.index('by-user-status').getAll(IDBKeyRange.only([userId, status])),
  );
  let loaded = 0;
  const onActiveLoaded = () => {
    loaded += 1;
    if (loaded < activeRequests.length) return;
    const activeEntries = activeRequests.flatMap(
      (request) => (request.result as OutboxEntry[] | undefined) ?? [],
    );
    const root = activeEntries.find((entry) => entry.localId === localId);
    if (!root || root.status !== 'failed') return;

    const discardedIds = new Set<string>([root.localId]);
    const discardedKeys = new Set<string>();
    if (root.entityType && root.recordId) {
      discardedKeys.add(root.recordId);
      discardedKeys.add(`${root.entityType}:${root.recordId}`);
    }

    let changed = true;
    while (changed) {
      changed = false;
      for (const entry of activeEntries) {
        if (discardedIds.has(entry.localId)) continue;
        if (entry.dependencies.some((dependency) => discardedKeys.has(dependency))) {
          discardedIds.add(entry.localId);
          changed = true;
          if (entry.entityType && entry.recordId) {
            discardedKeys.add(entry.recordId);
            discardedKeys.add(`${entry.entityType}:${entry.recordId}`);
          }
        }
      }
    }

    for (const id of discardedIds) {
      outboxStore.delete(id);
    }

    const remainingActive = activeEntries.filter((entry) => !discardedIds.has(entry.localId));

    type RollbackRecord = {
      entityType: LocalEntity;
      recordId: string;
      discardWrite?: boolean;
      isRoot?: boolean;
      archiveMutations?: Set<string>;
    };
    const affectedRecords = new Map<string, RollbackRecord>();
    const target = (entityType: LocalEntity, recordId: string): RollbackRecord => {
      const key = `${entityType}:${recordId}`;
      const existing = affectedRecords.get(key);
      if (existing) return existing;
      const next = { entityType, recordId };
      affectedRecords.set(key, next);
      return next;
    };
    for (const entry of activeEntries) {
      if (!discardedIds.has(entry.localId) || !entry.entityType || !entry.recordId) continue;
      const direct = target(entry.entityType, entry.recordId);
      direct.discardWrite = true;
      direct.isRoot ||= entry.localId === root.localId;
      for (const id of entry.relatedTransactionIds ?? []) {
        const related = target('transaction', id);
        (related.archiveMutations ??= new Set()).add(entry.clientMutationId);
      }
    }

    for (const {
      entityType,
      recordId,
      discardWrite,
      isRoot,
      archiveMutations,
    } of affectedRecords.values()) {
      const rollbackWrite =
        discardWrite && !hasPendingRecordWrite(remainingActive, entityType, recordId);
      if (!rollbackWrite && !archiveMutations) continue;

      const key = recordKey(userId, entityType, recordId);
      const rowRequest = recordsStore.get(key);
      rowRequest.onsuccess = () => {
        const previous = rowRequest.result as RecordRow | undefined;
        if (!previous) return;
        const rollbackArchive =
          previous.relatedMutationId && archiveMutations?.has(previous.relatedMutationId);
        const row = rollbackArchive ? withoutRelatedArchive(previous) : previous;
        if (!rollbackWrite) {
          if (rollbackArchive) {
            mutatedScopes.add(entityType);
            recordsStore.put(row);
          }
          return;
        }

        const restored = (isRoot ? cloudRecord : undefined) ?? row.lastCloudRecord;
        if (restored) {
          const cleanRecord: LocalRecord = { ...restored, id: recordId };
          delete cleanRecord.clientUpdatedAt;
          const restoredUpdatedAt =
            typeof cleanRecord.updatedAt === 'number'
              ? cleanRecord.updatedAt
              : (row.cloudUpdatedAt ?? Date.now());
          mutatedScopes.add(entityType);
          recordsStore.put({
            ...row,
            updatedAt: restoredUpdatedAt,
            cloudUpdatedAt: row.cloudUpdatedAt ?? restoredUpdatedAt,
            clientUpdatedAt: undefined,
            lastCloudRecord: row.relatedMutationId ? restored : undefined,
            cloudDeleted: false,
            record: cleanRecord,
          } satisfies RecordRow);
          return;
        }

        if (row.cloudDeleted || (!row.cloudId && row.cloudUpdatedAt === undefined)) {
          mutatedScopes.add(entityType);
          recordsStore.delete(key);
          return;
        }

        const cleanRecord: LocalRecord = { ...row.record };
        delete cleanRecord.clientUpdatedAt;
        mutatedScopes.add(entityType);
        recordsStore.put({
          ...row,
          clientUpdatedAt: undefined,
          lastCloudRecord: undefined,
          record: cleanRecord,
        } satisfies RecordRow);
      };
    }
  };
  for (const request of activeRequests) {
    request.onsuccess = onActiveLoaded;
  }

  await done;
  notify(userId, mutatedScopes);
}

export function nextRetryDelay(retryCount: number): number {
  const index = Number.isFinite(retryCount) ? Math.max(0, Math.ceil(retryCount) - 1) : 0;
  return retryDelays[Math.min(index, retryDelays.length - 1)] ?? retryDelays[0];
}
