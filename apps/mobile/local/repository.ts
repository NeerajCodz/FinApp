import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getLocalDatabase, initializeLocalDatabase, persistLocalDatabase } from './sqlite/database';
import type { OutboxEntry } from './outbox/queue';
import { deserializeLocalValue, serializeLocalValue } from './serialization';
import { pullStart } from './sync/pull';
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
export type LocalChangeScope = LocalEntity | 'syncStatus' | 'rangeCoverage' | '*';
export type LocalRecord = Record<string, unknown> & { id?: string; _id?: string };
export type CloudPageBatchItem = {
  entityType: LocalEntity;
  records: readonly LocalRecord[];
};
export type CloudChange = {
  entityType: LocalEntity;
  documentId: string;
  revision: bigint | string;
  updatedAt: number;
  deletedAt?: number;
  clientMutationId?: string;
  document?: LocalRecord;
};

type BasicTable = 'accounts' | 'categories' | 'groups' | 'budgets' | 'goals' | 'recurringRules';
type ScopedListener = {
  listener: () => void;
  scopes: ReadonlySet<LocalChangeScope>;
};
const listeners = new Map<string, Set<ScopedListener>>();
const cloudToLocalIds = new Map<string, Map<string, string>>();

function requireUser(userId: string): void {
  if (!userId) throw new Error('AUTH_REQUIRED');
}
function entityId(record: LocalRecord, type: LocalEntity): string {
  const id = record.id ?? record._id;
  if (typeof id === 'string' && id) return id;
  const keyFields: Partial<Record<LocalEntity, string[]>> = {
    accountMember: ['accountId', 'memberId'],
    groupMember: ['groupId', 'memberId'],
    expensePayer: ['transactionId', 'memberId'],
    expenseParticipant: ['transactionId', 'memberId'],
    transactionTag: ['transactionId', 'tag'],
  };
  const fields = keyFields[type];
  if (fields?.every((field) => record[field] != null)) {
    return fields.map((field) => String(record[field])).join(':');
  }
  throw new Error('LOCAL_RECORD_ID_REQUIRED');
}
const accountBalanceFields = [
  'balanceMinor',
  'balanceStatus',
  'balanceVersion',
  'balanceReconcileGeneration',
] as const;

function mergeAccountBalance(
  account: LocalRecord,
  snapshot: LocalRecord,
  adjustOpeningBalance = false,
): LocalRecord {
  const merged = { ...account };
  for (const field of accountBalanceFields) {
    if (snapshot[field] === undefined) delete merged[field];
    else merged[field] = snapshot[field];
  }
  if (
    adjustOpeningBalance &&
    typeof snapshot.balanceMinor === 'bigint' &&
    typeof snapshot.openingBalanceMinor === 'bigint' &&
    typeof account.openingBalanceMinor === 'bigint'
  ) {
    merged.balanceMinor =
      snapshot.balanceMinor + account.openingBalanceMinor - snapshot.openingBalanceMinor;
  }
  return merged;
}

function sameFinancialContent(
  left: LocalRecord,
  right: LocalRecord,
  omitAccountBalance = false,
): boolean {
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          .filter(
            ([key]) =>
              !['_id', '_creationTime', 'id', 'cloudId', 'updatedAt', 'clientUpdatedAt'].includes(
                key,
              ) && !(omitAccountBalance && accountBalanceFields.some((field) => field === key)),
          )
          .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
          .map(([key, item]) => [key, normalize(item)]),
      );
    }
    return value;
  };
  return encode(normalize(left)) === encode(normalize(right));
}
function encode(value: unknown): string {
  return serializeLocalValue(value);
}
function decode<T>(value: string): T {
  return deserializeLocalValue<T>(value);
}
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
function notify(userId: string, scopes: Iterable<LocalChangeScope>): void {
  const changed = new Set(scopes);
  if (changed.size === 0) return;
  for (const subscriber of [...(listeners.get(userId) ?? [])]) {
    if (matchesScopes(subscriber.scopes, changed)) subscriber.listener();
  }
}
export function subscribeLocalData(
  userId: string,
  listener: () => void,
  scopes: readonly LocalChangeScope[] = ['*'],
): () => void {
  requireUser(userId);
  const entry: ScopedListener = { listener, scopes: new Set(scopes) };
  const set = listeners.get(userId) ?? new Set<ScopedListener>();
  set.add(entry);
  listeners.set(userId, set);
  return () => {
    set.delete(entry);
    if (set.size === 0) listeners.delete(userId);
  };
}

function putBasic(
  db: SQLiteDatabase,
  table: BasicTable,
  userId: string,
  type: LocalEntity,
  record: LocalRecord,
): void {
  const id = entityId(record, type);
  const cloudId = typeof record.cloudId === 'string' ? record.cloudId : (record._id ?? null);
  db.runSync(
    `INSERT INTO ${table} (userId, id, cloudId, payload) VALUES (?, ?, ?, ?)
     ON CONFLICT(userId, id) DO UPDATE SET cloudId = excluded.cloudId, payload = excluded.payload`,
    userId,
    id,
    cloudId,
    encode(record),
  );
}
function mapCloudForeignIds(db: SQLiteDatabase, userId: string, value: unknown): unknown {
  let localByCloudId = cloudToLocalIds.get(userId);
  if (!localByCloudId) {
    const mappings = db.getAllSync<{ localId: string; cloudId: string }>(
      'SELECT localId, cloudId FROM idMappings WHERE userId = ?',
      userId,
    );
    localByCloudId = new Map(mappings.map(({ localId, cloudId }) => [cloudId, localId]));
    cloudToLocalIds.set(userId, localByCloudId);
  }
  const normalize = (current: unknown): unknown => {
    if (Array.isArray(current)) return current.map(normalize);
    if (!current || typeof current !== 'object') return current;
    return Object.fromEntries(
      Object.entries(current).map(([key, item]) => [
        key,
        key !== 'id' &&
        key !== '_id' &&
        key !== 'cloudId' &&
        /id$/i.test(key) &&
        typeof item === 'string'
          ? (localByCloudId.get(item) ?? item)
          : normalize(item),
      ]),
    );
  };
  return normalize(value);
}
function putRecord(
  db: SQLiteDatabase,
  userId: string,
  type: LocalEntity,
  record: LocalRecord,
): void {
  if (type === 'transaction' && 'balanceBaseline' in record) {
    record = { ...record };
    delete record.balanceBaseline;
  }
  const sourceTransactionId = record.transactionId;
  record = mapCloudForeignIds(db, userId, record) as LocalRecord;
  if (
    (type === 'expensePayer' || type === 'expenseParticipant') &&
    typeof sourceTransactionId === 'string' &&
    typeof record.transactionId === 'string' &&
    sourceTransactionId !== record.transactionId
  ) {
    const memberId = record.memberId ?? record.userId;
    if (typeof memberId === 'string') {
      const table = type === 'expensePayer' ? 'expensePayers' : 'expenseParticipants';
      db.runSync(
        `DELETE FROM ${table} WHERE userId = ? AND transactionId = ? AND memberId = ?`,
        userId,
        sourceTransactionId,
        memberId,
      );
    }
  }
  const id = entityId(record, type);
  const payload = encode(record);
  const cloudId = typeof record.cloudId === 'string' ? record.cloudId : (record._id ?? null);
  if (cloudId) {
    db.runSync(
      'INSERT OR REPLACE INTO idMappings (userId, entityType, localId, cloudId) VALUES (?, ?, ?, ?)',
      userId,
      type,
      id,
      cloudId,
    );
    cloudToLocalIds.get(userId)?.set(String(cloudId), id);
  }
  if (type === 'profile') {
    db.runSync(
      `INSERT INTO appProfile (userId, cloudId, payload, updatedAt) VALUES (?, ?, ?, ?)
       ON CONFLICT(userId) DO UPDATE SET cloudId = excluded.cloudId, payload = excluded.payload, updatedAt = excluded.updatedAt`,
      userId,
      cloudId,
      payload,
      Number(record.updatedAt ?? Date.now()),
    );
    return;
  }
  if (type === 'settings') {
    db.runSync(
      `INSERT INTO appSettings (userId, key, payload, updatedAt) VALUES (?, ?, ?, ?)
       ON CONFLICT(userId, key) DO UPDATE SET payload = excluded.payload, updatedAt = excluded.updatedAt`,
      userId,
      'cloud',
      payload,
      Number(record.updatedAt ?? Date.now()),
    );
    return;
  }
  const basicTables: Partial<Record<LocalEntity, BasicTable>> = {
    account: 'accounts',
    category: 'categories',
    group: 'groups',
    budget: 'budgets',
    goal: 'goals',
    recurringRule: 'recurringRules',
  };
  const basicTable = basicTables[type];
  if (basicTable) {
    putBasic(db, basicTable, userId, type, record);
    return;
  }
  if (type === 'transaction') {
    db.runSync(
      `INSERT INTO transactions
       (userId, id, cloudId, accountId, categoryId, groupId, occurredAt, amountMinor, status, deletedAt, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(userId, id) DO UPDATE SET cloudId = excluded.cloudId, accountId = excluded.accountId,
         categoryId = excluded.categoryId, groupId = excluded.groupId, occurredAt = excluded.occurredAt,
         amountMinor = excluded.amountMinor, status = excluded.status, deletedAt = excluded.deletedAt, payload = excluded.payload`,
      userId,
      id,
      cloudId,
      String(record.accountId ?? ''),
      record.categoryId == null ? null : String(record.categoryId),
      record.groupId == null ? null : String(record.groupId),
      Number(record.occurredAt ?? 0),
      String(record.amountMinor ?? '0'),
      String(record.status ?? 'posted'),
      record.deletedAt == null ? null : Number(record.deletedAt),
      payload,
    );
    return;
  }
  const flatTables: Partial<Record<LocalEntity, string>> = {
    accountMember: 'accountMembers',
    groupMember: 'groupMembers',
    groupInvite: 'groupInvites',
    expensePayer: 'expensePayers',
    expenseParticipant: 'expenseParticipants',
    settlement: 'settlements',
    goalContribution: 'goalContributions',
    notification: 'notifications',
    receiptMetadata: 'receiptMetadata',
  };
  if (type === 'transactionTag') {
    db.runSync(
      'INSERT OR IGNORE INTO transactionTags (userId, transactionId, tag) VALUES (?, ?, ?)',
      userId,
      String(record.transactionId),
      String(record.tag),
    );
    return;
  }
  const table = flatTables[type];
  if (!table) throw new Error('UNSUPPORTED_LOCAL_ENTITY');
  const fieldSets: Partial<Record<LocalEntity, readonly string[]>> = {
    accountMember: ['accountId', 'memberId'],
    groupMember: ['groupId', 'memberId'],
    groupInvite: ['id', 'groupId'],
    expensePayer: ['transactionId', 'memberId'],
    expenseParticipant: ['transactionId', 'memberId'],
    settlement: ['id', 'groupId', 'occurredAt', 'amountMinor'],
    goalContribution: ['id', 'goalId', 'occurredAt', 'amountMinor'],
    notification: ['id', 'createdAt'],
    receiptMetadata: ['id', 'transactionId'],
  };
  const fields = fieldSets[type] ?? [];
  const hasSeparateAmount = type === 'expensePayer' || type === 'expenseParticipant';
  const columns = ['userId', ...fields, ...(hasSeparateAmount ? ['amountMinor'] : []), 'payload'];
  const values = [
    userId,
    ...fields.map((field) => {
      const value = field === 'memberId' ? (record.memberId ?? record.userId) : record[field];
      return value == null ? null : String(value);
    }),
    ...(hasSeparateAmount ? [String(record.amountMinor ?? '0')] : []),
    payload,
  ];
  const conflictColumns = columns
    .slice(2)
    .map((column) => `${column} = excluded.${column}`)
    .join(', ');
  db.runSync(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
     ON CONFLICT DO UPDATE SET ${conflictColumns}`,
    ...values,
  );
}

const idKeyTables: Partial<Record<LocalEntity, string>> = {
  account: 'accounts',
  category: 'categories',
  transaction: 'transactions',
  group: 'groups',
  groupInvite: 'groupInvites',
  settlement: 'settlements',
  budget: 'budgets',
  goal: 'goals',
  goalContribution: 'goalContributions',
  recurringRule: 'recurringRules',
  notification: 'notifications',
  receiptMetadata: 'receiptMetadata',
};

function lastCloudKey(entityType: LocalEntity, recordId: string): string {
  return `lastCloudRecord:${entityType}:${recordId}`;
}

const ACKNOWLEDGED_MUTATION_PREFIX = 'acknowledgedMutation:';

function acknowledgedMutationKey(clientMutationId: string): string {
  return `${ACKNOWLEDGED_MUTATION_PREFIX}${clientMutationId}`;
}

function readMetadata(db: SQLiteDatabase, userId: string, key: string): string | null {
  return (
    db.getFirstSync<{ value: string }>(
      'SELECT value FROM localMetadata WHERE userId = ? AND key = ?',
      userId,
      key,
    )?.value ?? null
  );
}

function writeMetadata(db: SQLiteDatabase, userId: string, key: string, value: string): void {
  db.runSync(
    `INSERT INTO localMetadata (userId, key, value) VALUES (?, ?, ?)
     ON CONFLICT(userId, key) DO UPDATE SET value = excluded.value`,
    userId,
    key,
    value,
  );
}

function deleteMetadata(db: SQLiteDatabase, userId: string, key: string): void {
  db.runSync('DELETE FROM localMetadata WHERE userId = ? AND key = ?', userId, key);
}

const ACCOUNT_SNAPSHOT_VERSION = '4';
const ACCOUNT_SNAPSHOT_INVALIDATION = 'accountSnapshotInvalidation';
const CATEGORY_ARCHIVE_TRANSACTION_PREFIX = 'categoryArchiveTransaction:';

function categoryArchiveTransactionKey(id: string): string {
  return `${CATEGORY_ARCHIVE_TRANSACTION_PREFIX}${id}`;
}

type CategoryArchiveTransaction = { localId: string; categoryId: string; deletedAt: number };

function accountBalancesPending(db: SQLiteDatabase, userId: string): boolean {
  return (
    readMetadata(db, userId, 'accountSnapshotVersion') !== ACCOUNT_SNAPSHOT_VERSION ||
    readMetadata(db, userId, ACCOUNT_SNAPSHOT_INVALIDATION) !== null
  );
}

function invalidateAccountBalances(db: SQLiteDatabase, userId: string, revision: bigint): void {
  const prior = readMetadata(db, userId, ACCOUNT_SNAPSHOT_INVALIDATION);
  const required = prior ? BigInt(prior.split(':', 1)[0]!) : 0n;
  // The token changes even if the revision does not (e.g. a manual repair during a fetch).
  writeMetadata(
    db,
    userId,
    ACCOUNT_SNAPSHOT_INVALIDATION,
    `${revision > required ? revision : required}:${Crypto.randomUUID()}`,
  );
}

function appliedRevision(db: SQLiteDatabase, userId: string): bigint | null {
  const cursor = db.getFirstSync<{ cursor: string | null }>(
    'SELECT cursor FROM syncState WHERE userId = ?',
    userId,
  )?.cursor;
  const start = pullStart(cursor ?? null);
  return start.kind === 'revision' ? start.afterRevision : null;
}

type AccountSnapshotTarget = { revision: bigint; invalidation: string | null };

function transactionBalanceRows<T extends LocalRecord>(
  db: SQLiteDatabase,
  userId: string,
  conditions = '',
  args: readonly number[] = [],
): T[] {
  const rows = db.getAllSync<{ payload: string; baseline: string | null }>(
    `SELECT tx.payload, CASE WHEN archive.key IS NOT NULL OR EXISTS (
       SELECT 1 FROM outbox WHERE userId = tx.userId AND entityType = 'transaction'
         AND recordId = tx.id AND status IN ('pending', 'failed', 'syncing', 'conflict')
     ) THEN COALESCE(baseline.value, 'null') END AS baseline
     FROM transactions AS tx
     LEFT JOIN localMetadata AS baseline
       ON baseline.userId = tx.userId AND baseline.key = 'lastCloudRecord:transaction:' || tx.id
     LEFT JOIN localMetadata AS archive
       ON archive.userId = tx.userId AND archive.key = '${CATEGORY_ARCHIVE_TRANSACTION_PREFIX}' || tx.id
     WHERE tx.userId = ? ${conditions}`,
    userId,
    ...args,
  );
  return rows.map(({ payload, baseline }) => {
    const record = decode<T>(payload);
    if (baseline !== null) {
      const cloud = decode<LocalRecord | null>(baseline);
      (record as LocalRecord).balanceBaseline =
        cloud === null ? null : mapCloudForeignIds(db, userId, cloud);
    }
    return record;
  });
}

function readRecordPayload(
  db: SQLiteDatabase,
  userId: string,
  type: LocalEntity,
  id: string,
): string | null {
  if (type === 'profile') {
    return (
      db.getFirstSync<{ payload: string }>(
        'SELECT payload FROM appProfile WHERE userId = ?',
        userId,
      )?.payload ?? null
    );
  }
  if (type === 'settings') {
    return (
      db.getFirstSync<{ payload: string }>(
        "SELECT payload FROM appSettings WHERE userId = ? AND key = 'cloud'",
        userId,
      )?.payload ?? null
    );
  }
  const table = idKeyTables[type];
  if (!table) return null;
  return (
    db.getFirstSync<{ payload: string }>(
      `SELECT payload FROM ${table} WHERE userId = ? AND id = ?`,
      userId,
      id,
    )?.payload ?? null
  );
}

function deleteRecordById(db: SQLiteDatabase, userId: string, type: LocalEntity, id: string): void {
  if (type === 'profile') {
    db.runSync('DELETE FROM appProfile WHERE userId = ?', userId);
    return;
  }
  if (type === 'settings') {
    db.runSync("DELETE FROM appSettings WHERE userId = ? AND key = 'cloud'", userId);
    return;
  }
  const table = idKeyTables[type];
  if (!table) return;
  db.runSync(`DELETE FROM ${table} WHERE userId = ? AND id = ?`, userId, id);
}

const SQLITE_IN_CHUNK_SIZE = 500;

function resolveEntityAliases(
  db: SQLiteDatabase,
  userId: string,
  entityType: LocalEntity,
  id: string,
): string[] {
  const aliases = new Set<string>([id]);
  const byLocal = db.getFirstSync<{ cloudId: string }>(
    'SELECT cloudId FROM idMappings WHERE userId = ? AND entityType = ? AND localId = ?',
    userId,
    entityType,
    id,
  );
  if (byLocal?.cloudId) aliases.add(byLocal.cloudId);
  const byCloud = db.getFirstSync<{ localId: string }>(
    'SELECT localId FROM idMappings WHERE userId = ? AND entityType = ? AND cloudId = ?',
    userId,
    entityType,
    id,
  );
  if (byCloud?.localId) aliases.add(byCloud.localId);
  return [...aliases];
}

function readGroupTransactionAliases(
  db: SQLiteDatabase,
  userId: string,
  groupId: string,
): string[] {
  const groupIds = resolveEntityAliases(db, userId, 'group', groupId);
  const placeholders = groupIds.map(() => '?').join(', ');
  const rows = db.getAllSync<{ id: string; cloudId: string | null }>(
    `SELECT id, cloudId FROM transactions WHERE userId = ? AND groupId IN (${placeholders})`,
    userId,
    ...groupIds,
  );
  const transactionIds = new Set<string>();
  for (const row of rows) {
    if (row.id) transactionIds.add(row.id);
    if (row.cloudId) transactionIds.add(row.cloudId);
  }
  return [...transactionIds];
}

function readSplitRowsByGroup<T extends LocalRecord>(
  db: SQLiteDatabase,
  table: 'expensePayers' | 'expenseParticipants',
  userId: string,
  groupId: string,
): T[] {
  const transactionIds = readGroupTransactionAliases(db, userId, groupId);
  if (transactionIds.length === 0) return [];
  const results: T[] = [];
  for (let offset = 0; offset < transactionIds.length; offset += SQLITE_IN_CHUNK_SIZE) {
    const chunk = transactionIds.slice(offset, offset + SQLITE_IN_CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    const rows = db.getAllSync<{ payload: string }>(
      `SELECT payload FROM ${table} WHERE userId = ? AND transactionId IN (${placeholders})`,
      userId,
      ...chunk,
    );
    for (const row of rows) results.push(decode<T>(row.payload));
  }
  return results;
}

export async function getLocalRecord<T extends LocalRecord = LocalRecord>(
  userId: string,
  type: LocalEntity,
  id: string,
): Promise<T | null> {
  requireUser(userId);
  if (!id) return null;
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  let payload = readRecordPayload(db, userId, type, id);
  if (!payload && idKeyTables[type]) {
    const mapped = db.getFirstSync<{ localId: string }>(
      'SELECT localId FROM idMappings WHERE userId = ? AND entityType = ? AND cloudId = ?',
      userId,
      type,
      id,
    );
    if (mapped?.localId && mapped.localId !== id) {
      payload = readRecordPayload(db, userId, type, mapped.localId);
    }
  }
  return payload ? decode<T>(payload) : null;
}

export async function readTransactionTags<T extends LocalRecord = LocalRecord>(
  userId: string,
  transactionId: string,
): Promise<T[]> {
  requireUser(userId);
  if (!transactionId) return [];
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const transactionIds = resolveEntityAliases(db, userId, 'transaction', transactionId);
  const placeholders = transactionIds.map(() => '?').join(', ');
  const tags = db.getAllSync<{ transactionId: string; tag: string }>(
    `SELECT transactionId, tag FROM transactionTags WHERE userId = ? AND transactionId IN (${placeholders})`,
    userId,
    ...transactionIds,
  );
  return tags.map((tag) => ({ ...tag, id: `${tag.transactionId}:${tag.tag}` }) as unknown as T);
}

export async function readCategoryTransactions<T extends LocalRecord = LocalRecord>(
  userId: string,
  categoryId: string,
  options?: { limit?: number },
): Promise<T[]> {
  requireUser(userId);
  if (!categoryId) return [];
  const limit = options?.limit;
  if (limit !== undefined && (!Number.isInteger(limit) || limit <= 0)) {
    throw new Error('INVALID_QUERY_LIMIT');
  }
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const categoryIds = resolveEntityAliases(db, userId, 'category', categoryId);
  const sql =
    limit !== undefined
      ? 'SELECT payload FROM transactions WHERE userId = ? AND categoryId = ? ORDER BY occurredAt DESC LIMIT ?'
      : 'SELECT payload FROM transactions WHERE userId = ? AND categoryId = ? ORDER BY occurredAt DESC';
  const results: T[] = [];
  for (const candidateId of categoryIds) {
    const params = limit !== undefined ? [userId, candidateId, limit] : [userId, candidateId];
    const rows = db.getAllSync<{ payload: string }>(sql, ...params);
    for (const row of rows) results.push(decode<T>(row.payload));
  }
  if (categoryIds.length > 1) {
    results.sort((left, right) => Number(right.occurredAt ?? 0) - Number(left.occurredAt ?? 0));
    if (limit !== undefined && results.length > limit) return results.slice(0, limit);
  }
  return results;
}

export async function readRecentGroupTransactions<T extends LocalRecord = LocalRecord>(
  userId: string,
  groupId: string,
  limit: number,
  options?: { status?: string; excludeDeleted?: boolean },
): Promise<T[]> {
  requireUser(userId);
  if (!groupId) return [];
  if (!Number.isInteger(limit) || limit <= 0) throw new Error('INVALID_QUERY_LIMIT');
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const groupIds = resolveEntityAliases(db, userId, 'group', groupId);
  const conditions = ['userId = ?', 'groupId = ?'];
  const extraParams: (string | number)[] = [];
  if (options?.status !== undefined) {
    conditions.push('status = ?');
    extraParams.push(options.status);
  }
  if (options?.excludeDeleted) {
    conditions.push('deletedAt IS NULL');
  }
  const sql = `SELECT payload FROM transactions WHERE ${conditions.join(' AND ')} ORDER BY occurredAt DESC LIMIT ?`;
  const results: T[] = [];
  for (const candidateId of groupIds) {
    const rows = db.getAllSync<{ payload: string }>(
      sql,
      userId,
      candidateId,
      ...extraParams,
      limit,
    );
    for (const row of rows) results.push(decode<T>(row.payload));
  }
  if (groupIds.length > 1) {
    results.sort((left, right) => Number(right.occurredAt ?? 0) - Number(left.occurredAt ?? 0));
    if (results.length > limit) return results.slice(0, limit);
  }
  return results;
}

export async function readGroupTransactions<T extends LocalRecord = LocalRecord>(
  userId: string,
  groupId: string,
): Promise<T[]> {
  requireUser(userId);
  if (!groupId) return [];
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const groupIds = resolveEntityAliases(db, userId, 'group', groupId);
  const results: T[] = [];
  for (const candidateId of groupIds) {
    const rows = db.getAllSync<{ payload: string }>(
      'SELECT payload FROM transactions WHERE userId = ? AND groupId = ? ORDER BY occurredAt',
      userId,
      candidateId,
    );
    for (const row of rows) results.push(decode<T>(row.payload));
  }
  if (groupIds.length > 1) {
    results.sort((left, right) => Number(left.occurredAt ?? 0) - Number(right.occurredAt ?? 0));
  }
  return results;
}

export async function readGroupMembers<T extends LocalRecord = LocalRecord>(
  userId: string,
  groupId: string,
): Promise<T[]> {
  requireUser(userId);
  if (!groupId) return [];
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const groupIds = resolveEntityAliases(db, userId, 'group', groupId);
  const placeholders = groupIds.map(() => '?').join(', ');
  const rows = db.getAllSync<{ payload: string }>(
    `SELECT payload FROM groupMembers WHERE userId = ? AND groupId IN (${placeholders})`,
    userId,
    ...groupIds,
  );
  return rows.map((row) => decode<T>(row.payload));
}

export async function readGroupExpensePayers<T extends LocalRecord = LocalRecord>(
  userId: string,
  groupId: string,
): Promise<T[]> {
  requireUser(userId);
  if (!groupId) return [];
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return readSplitRowsByGroup<T>(db, 'expensePayers', userId, groupId);
}

export async function readGroupExpenseParticipants<T extends LocalRecord = LocalRecord>(
  userId: string,
  groupId: string,
): Promise<T[]> {
  requireUser(userId);
  if (!groupId) return [];
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return readSplitRowsByGroup<T>(db, 'expenseParticipants', userId, groupId);
}

export async function readGroupSettlements<T extends LocalRecord = LocalRecord>(
  userId: string,
  groupId: string,
): Promise<T[]> {
  requireUser(userId);
  if (!groupId) return [];
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const groupIds = resolveEntityAliases(db, userId, 'group', groupId);
  const results: T[] = [];
  for (const candidateId of groupIds) {
    const rows = db.getAllSync<{ payload: string }>(
      'SELECT payload FROM settlements WHERE userId = ? AND groupId = ? ORDER BY occurredAt',
      userId,
      candidateId,
    );
    for (const row of rows) results.push(decode<T>(row.payload));
  }
  if (groupIds.length > 1) {
    results.sort((left, right) => Number(left.occurredAt ?? 0) - Number(right.occurredAt ?? 0));
  }
  return results;
}

export async function readLocal<T extends LocalRecord>(
  userId: string,
  type: LocalEntity,
): Promise<T[]> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  if (type === 'profile') {
    const profile = db.getFirstSync<{ payload: string }>(
      'SELECT payload FROM appProfile WHERE userId = ?',
      userId,
    );
    return profile ? [decode<T>(profile.payload)] : [];
  }
  if (type === 'transactionTag') {
    const tags = db.getAllSync<{ transactionId: string; tag: string }>(
      'SELECT transactionId, tag FROM transactionTags WHERE userId = ?',
      userId,
    );
    return tags.map((tag) => ({ ...tag, id: `${tag.transactionId}:${tag.tag}` }) as unknown as T);
  }
  const tableByType: Partial<Record<LocalEntity, string>> = {
    account: 'accounts',
    category: 'categories',
    transaction: 'transactions',
    group: 'groups',
    accountMember: 'accountMembers',
    groupMember: 'groupMembers',
    groupInvite: 'groupInvites',
    expensePayer: 'expensePayers',
    expenseParticipant: 'expenseParticipants',
    settlement: 'settlements',
    budget: 'budgets',
    goal: 'goals',
    goalContribution: 'goalContributions',
    settings: 'appSettings',
    recurringRule: 'recurringRules',
    notification: 'notifications',
    receiptMetadata: 'receiptMetadata',
  };

  if (type === 'transaction') return transactionBalanceRows<T>(db, userId);

  const table = tableByType[type];
  if (!table) throw new Error('UNSUPPORTED_LOCAL_ENTITY');
  const pending = type === 'account' && accountBalancesPending(db, userId);
  const rows = db.getAllSync<{ payload?: string }>(
    `SELECT payload FROM ${table} WHERE userId = ?`,
    userId,
  );
  return rows.flatMap(({ payload }) => {
    if (!payload) return [];
    const record = decode<T>(payload);
    if (
      pending &&
      (typeof record.cloudId === 'string' || typeof record._id === 'string') &&
      record.balanceStatus !== 'pending_migration'
    )
      (record as LocalRecord).balanceStatus = 'pending_sync';
    return [record];
  });
}

export async function readTransactionRange<T extends LocalRecord>(
  userId: string,
  startAt: number,
  endAt: number,
): Promise<T[]> {
  requireUser(userId);
  assertRange(startAt, endAt);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return transactionBalanceRows<T>(
    db,
    userId,
    'AND tx.occurredAt >= ? AND tx.occurredAt < ? ORDER BY tx.occurredAt',
    [startAt, endAt],
  );
}

export async function readGroupRange<T extends LocalRecord>(
  userId: string,
  groupId: string,
  startAt: number,
  endAt: number,
): Promise<{ transactions: T[]; settlements: T[] }> {
  requireUser(userId);
  assertRange(startAt, endAt);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const mapped = db.getFirstSync<{ cloudId: string }>(
    'SELECT cloudId FROM idMappings WHERE userId = ? AND entityType = ? AND localId = ?',
    userId,
    'group',
    groupId,
  );
  const groupIds =
    mapped?.cloudId && mapped.cloudId !== groupId ? [groupId, mapped.cloudId] : [groupId];
  const placeholders = groupIds.map(() => '?').join(', ');
  const transactions = db.getAllSync<{ payload: string }>(
    `SELECT payload FROM transactions WHERE userId = ? AND groupId IN (${placeholders}) AND occurredAt >= ? AND occurredAt < ? ORDER BY occurredAt`,
    userId,
    ...groupIds,
    startAt,
    endAt,
  );
  const settlements = db.getAllSync<{ payload: string }>(
    `SELECT payload FROM settlements WHERE userId = ? AND groupId IN (${placeholders}) AND occurredAt >= ? AND occurredAt < ? ORDER BY occurredAt`,
    userId,
    ...groupIds,
    startAt,
    endAt,
  );
  return {
    transactions: transactions.map((row) => decode<T>(row.payload)),
    settlements: settlements.map((row) => decode<T>(row.payload)),
  };
}
function assertRange(startAt: number, endAt: number): void {
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt >= endAt)
    throw new Error('INVALID_DATE_RANGE');
}

/**
 * Removes a split row (payer or participant) that an optimistic edit dropped. Rows are keyed by
 * transaction and member, so the stored transaction id is mapped to its local id first.
 */
function removeSplitRow(
  db: SQLiteDatabase,
  userId: string,
  type: LocalEntity,
  record: LocalRecord,
): void {
  if (type !== 'expensePayer' && type !== 'expenseParticipant')
    throw new Error('UNSUPPORTED_LOCAL_ENTITY');
  const mapped = mapCloudForeignIds(db, userId, record) as LocalRecord;
  const memberId = record.memberId ?? record.userId;
  if (typeof memberId !== 'string') return;
  const table = type === 'expensePayer' ? 'expensePayers' : 'expenseParticipants';
  for (const transactionId of new Set([record.transactionId, mapped.transactionId]))
    if (typeof transactionId === 'string')
      db.runSync(
        `DELETE FROM ${table} WHERE userId = ? AND transactionId = ? AND memberId = ?`,
        userId,
        transactionId,
        memberId,
      );
}

function rememberCloudBaseline(
  db: SQLiteDatabase,
  userId: string,
  type: LocalEntity,
  id: string,
  payload: string,
): void {
  const record = decode<LocalRecord>(payload);
  const version = db.getFirstSync<{ cloudUpdatedAt: number | null; clientUpdatedAt: number }>(
    'SELECT cloudUpdatedAt, clientUpdatedAt FROM recordVersions WHERE userId = ? AND entityType = ? AND recordId = ?',
    userId,
    type,
    id,
  );
  const hasCloudOrigin =
    typeof record.cloudId === 'string' ||
    typeof record._id === 'string' ||
    version?.cloudUpdatedAt != null;
  if ((version?.clientUpdatedAt ?? 0) === 0 && hasCloudOrigin) {
    db.runSync(
      'INSERT OR IGNORE INTO localMetadata (userId, key, value) VALUES (?, ?, ?)',
      userId,
      lastCloudKey(type, id),
      payload,
    );
  }
}

export async function applyLocalMutationAndEnqueue(
  userId: string,
  type: LocalEntity,
  record: LocalRecord,
  entry: OutboxEntry,
  relatedRecords: readonly { entityType: LocalEntity; record: LocalRecord }[] = [],
  rejectExistingRecordId = false,
  removedRecords: readonly { entityType: LocalEntity; record: LocalRecord }[] = [],
): Promise<void> {
  requireUser(userId);
  if (!entry.clientMutationId) throw new Error('CLIENT_MUTATION_ID_REQUIRED');
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  db.withTransactionSync(() => {
    const prior =
      db.getFirstSync<{ localId: string }>(
        'SELECT localId FROM outbox WHERE userId = ? AND clientMutationId = ?',
        userId,
        entry.clientMutationId,
      ) ??
      db.getFirstSync<{ value: string }>(
        'SELECT value FROM localMetadata WHERE userId = ? AND key = ?',
        userId,
        acknowledgedMutationKey(entry.clientMutationId),
      );
    if (prior) return;
    if (
      db.getFirstSync<{ localId: string }>(
        'SELECT localId FROM outbox WHERE localId = ?',
        entry.localId,
      )
    )
      throw new Error('LOCAL_OUTBOX_ID_COLLISION');
    if (rejectExistingRecordId) {
      const table: Partial<Record<LocalEntity, string>> = {
        account: 'accounts',
        category: 'categories',
        transaction: 'transactions',
        group: 'groups',
        budget: 'budgets',
        goal: 'goals',
        recurringRule: 'recurringRules',
        settlement: 'settlements',
        goalContribution: 'goalContributions',
      };
      const recordTable = table[type];
      if (
        recordTable &&
        db.getFirstSync(
          `SELECT 1 FROM ${recordTable} WHERE userId = ? AND id = ? LIMIT 1`,
          userId,
          entityId(record, type),
        )
      ) {
        throw new Error('LOCAL_RECORD_ID_COLLISION');
      }
    }
    const id = entityId(record, type);
    const existingPayload = readRecordPayload(db, userId, type, id);
    if (type === 'account' && record.balanceStatus === 'pending_sync') {
      record = { ...record };
      const existing = existingPayload ? decode<LocalRecord>(existingPayload) : null;
      if (existing?.balanceStatus !== undefined) record.balanceStatus = existing.balanceStatus;
      else delete record.balanceStatus;
    }
    if (existingPayload) rememberCloudBaseline(db, userId, type, id, existingPayload);
    for (const removed of removedRecords)
      removeSplitRow(db, userId, removed.entityType, removed.record);
    for (const related of relatedRecords) {
      if (
        entry.operation === 'category.archive' &&
        related.entityType === 'transaction' &&
        typeof related.record.deletedAt === 'number'
      ) {
        const transactionId = entityId(related.record, 'transaction');
        const previous = readRecordPayload(db, userId, 'transaction', transactionId);
        if (previous) rememberCloudBaseline(db, userId, 'transaction', transactionId, previous);
        writeMetadata(
          db,
          userId,
          categoryArchiveTransactionKey(transactionId),
          encode({
            localId: entry.localId,
            categoryId: id,
            deletedAt: related.record.deletedAt,
          } satisfies CategoryArchiveTransaction),
        );
      }
      putRecord(db, userId, related.entityType, related.record);
    }
    putRecord(db, userId, type, record);
    db.runSync(
      `INSERT INTO outbox (localId, userId, operation, payload, clientMutationId, entityType, recordId,
        createdAt, clientUpdatedAt, baseUpdatedAt, deviceId, dependencies, retryCount, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      entry.localId,
      userId,
      entry.operation,
      entry.payload,
      entry.clientMutationId,
      type,
      id,
      entry.createdAt,
      entry.clientUpdatedAt ?? entry.createdAt,
      entry.baseUpdatedAt ?? null,
      entry.deviceId ?? null,
      JSON.stringify(entry.dependencies ?? []),
      entry.retryCount,
      entry.status,
    );
    db.runSync(
      `INSERT INTO recordVersions (userId, entityType, recordId, clientUpdatedAt)
       VALUES (?, ?, ?, ?) ON CONFLICT(userId, entityType, recordId)
       DO UPDATE SET clientUpdatedAt = excluded.clientUpdatedAt`,
      userId,
      type,
      id,
      entry.createdAt,
    );
  });
  // A retry may need to make a prior in-memory write durable and publish its status.
  await persistLocalDatabase();
  notify(userId, [
    type,
    ...relatedRecords.map((related) => related.entityType),
    ...removedRecords.map((removed) => removed.entityType),
    'syncStatus',
  ]);
}

function hasActiveWrite(
  db: SQLiteDatabase,
  userId: string,
  type: LocalEntity,
  id: string,
  excluding?: string,
): boolean {
  return Boolean(
    db.getFirstSync(
      `SELECT 1 FROM outbox WHERE userId = ? AND entityType = ? AND recordId = ?
       AND status IN ('pending', 'failed', 'syncing', 'conflict')
       ${excluding === undefined ? '' : 'AND localId <> ?'} LIMIT 1`,
      userId,
      type,
      id,
      ...(excluding === undefined ? [] : [excluding]),
    ),
  );
}

function hasOpenConflict(
  db: SQLiteDatabase,
  userId: string,
  type: LocalEntity,
  id: string,
): boolean {
  return Boolean(
    db.getFirstSync(
      `SELECT 1 FROM conflicts WHERE userId = ? AND entityType = ?
       AND recordId = ? AND resolvedAt IS NULL LIMIT 1`,
      userId,
      type,
      id,
    ),
  );
}

function undoCategoryArchiveTransactions(
  db: SQLiteDatabase,
  userId: string,
  localId: string,
): boolean {
  const rows = db.getAllSync<{ key: string; value: string }>(
    `SELECT key, value FROM localMetadata WHERE userId = ?
     AND key GLOB '${CATEGORY_ARCHIVE_TRANSACTION_PREFIX}*' AND json_extract(value, '$.localId') = ?`,
    userId,
    localId,
  );
  for (const { key, value } of rows) {
    const id = key.slice(CATEGORY_ARCHIVE_TRANSACTION_PREFIX.length);
    deleteMetadata(db, userId, key);
    const cloudKey = lastCloudKey('transaction', id);
    const baseline = readMetadata(db, userId, cloudKey);
    const current = readRecordPayload(db, userId, 'transaction', id);
    if (hasActiveWrite(db, userId, 'transaction', id)) {
      if (current) {
        const transaction = decode<LocalRecord>(current);
        if (transaction.deletedAt === decode<CategoryArchiveTransaction>(value).deletedAt) {
          delete transaction.deletedAt;
          putRecord(db, userId, 'transaction', transaction);
        }
      }
    } else {
      const cloudRecord = baseline ? decode<LocalRecord | null>(baseline) : null;
      if (cloudRecord) putRecord(db, userId, 'transaction', cloudRecord);
      else deleteRecordById(db, userId, 'transaction', id);
      deleteMetadata(db, userId, cloudKey);
    }
  }
  return rows.length > 0;
}

const mappedEntityTables: Partial<Record<LocalEntity, string>> = {
  account: 'accounts',
  category: 'categories',
  group: 'groups',
  budget: 'budgets',
  goal: 'goals',
  recurringRule: 'recurringRules',
  transaction: 'transactions',
};
const cloudIdTables: Partial<Record<LocalEntity, string>> = {
  account: 'accounts',
  category: 'categories',
  group: 'groups',
  transaction: 'transactions',
};

function putCloudPageRecord(
  db: SQLiteDatabase,
  userId: string,
  type: LocalEntity,
  record: LocalRecord,
  accountSnapshot = false,
): boolean {
  const cloudId = String(record.cloudId ?? record._id ?? '');
  const table = cloudIdTables[type];
  const mappedRecord =
    cloudId && table
      ? db.getFirstSync<{ id: string }>(
          `SELECT id FROM ${table} WHERE userId = ? AND cloudId = ? AND id <> ? LIMIT 1`,
          userId,
          cloudId,
          cloudId,
        )
      : null;
  const mappedId =
    mappedRecord?.id ??
    (cloudId
      ? db.getFirstSync<{ localId: string }>(
          'SELECT localId FROM idMappings WHERE userId = ? AND entityType = ? AND cloudId = ?',
          userId,
          type,
          cloudId,
        )?.localId
      : undefined);
  const localId = mappedId ?? String(record.clientId ?? record._id ?? cloudId);
  const cloudRecord: LocalRecord = {
    ...record,
    id: localId,
    ...(cloudId ? { _id: cloudId, cloudId } : {}),
  };
  if (
    (type === 'account' || type === 'transaction') &&
    (hasActiveWrite(db, userId, type, localId) ||
      hasOpenConflict(db, userId, type, localId) ||
      (type === 'transaction' &&
        readMetadata(db, userId, categoryArchiveTransactionKey(localId)) !== null))
  ) {
    if (!accountSnapshot) return false;
    const local = readRecordPayload(db, userId, type, localId);
    if (!local) return false;
    writeMetadata(db, userId, lastCloudKey(type, localId), encode(cloudRecord));
    putRecord(
      db,
      userId,
      type,
      mergeAccountBalance(
        { ...decode<LocalRecord>(local), id: localId, _id: cloudId, cloudId },
        cloudRecord,
        true,
      ),
    );
    return true;
  }
  if (type === 'transaction' && typeof cloudRecord.updatedAt === 'number') {
    // A range request may have started before an outbox receipt cleared its pending write.
    const current = db.getFirstSync<{ updatedAt: number | null }>(
      "SELECT json_extract(payload, '$.updatedAt') AS updatedAt FROM transactions WHERE userId = ? AND id = ?",
      userId,
      localId,
    );
    if (typeof current?.updatedAt === 'number' && current.updatedAt > cloudRecord.updatedAt)
      return false;
  }
  const entityTable = mappedEntityTables[type];
  if (mappedId && entityTable) {
    const recordId = entityId(record, type);
    if (recordId !== mappedId) {
      db.runSync(`DELETE FROM ${entityTable} WHERE userId = ? AND id = ?`, userId, recordId);
    }
  }
  putRecord(db, userId, type, cloudRecord);
  return true;
}

export async function upsertCloudPages(
  userId: string,
  pages: readonly CloudPageBatchItem[],
): Promise<boolean> {
  requireUser(userId);
  const nonEmpty = pages.filter((page) => page.records.length > 0);
  if (nonEmpty.length === 0) return true;
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  let skipped = false;
  let hasAccounts = false;
  db.withTransactionSync(() => {
    for (const { entityType: type, records } of nonEmpty) {
      if (type === 'account') hasAccounts = true;
      for (const record of records)
        if (!putCloudPageRecord(db, userId, type, record)) skipped = true;
    }
  });
  await persistLocalDatabase();
  if (hasAccounts) notify(userId, ['account']);
  return !skipped;
}

export async function upsertCloudPage(
  userId: string,
  type: LocalEntity,
  records: readonly LocalRecord[],
): Promise<void> {
  await upsertCloudPages(userId, [{ entityType: type, records }]);
}

export async function getAccountSnapshotTarget(
  userId: string,
): Promise<AccountSnapshotTarget | null> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const revision = appliedRevision(db, userId);
  const invalidation = readMetadata(db, userId, ACCOUNT_SNAPSHOT_INVALIDATION);
  if (revision === null || (invalidation && revision < BigInt(invalidation.split(':', 1)[0]!)))
    return null;
  return { revision, invalidation };
}

export async function publishAccountSnapshots(
  userId: string,
  target: AccountSnapshotTarget,
  pages: readonly { page: readonly LocalRecord[]; related: readonly LocalRecord[] }[],
): Promise<boolean> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  let published = false;
  const skippedAccount = Symbol();
  try {
    db.withTransactionSync(() => {
      if (
        appliedRevision(db, userId) !== target.revision ||
        readMetadata(db, userId, ACCOUNT_SNAPSHOT_INVALIDATION) !== target.invalidation
      )
        return;
      for (const { page, related } of pages) {
        for (const account of page)
          if (!putCloudPageRecord(db, userId, 'account', account, true)) throw skippedAccount;
        for (const member of related) putCloudPageRecord(db, userId, 'accountMember', member);
      }
      writeMetadata(db, userId, 'accountSnapshotVersion', ACCOUNT_SNAPSHOT_VERSION);
      deleteMetadata(db, userId, ACCOUNT_SNAPSHOT_INVALIDATION);
      published = true;
    });
  } catch (error) {
    cloudToLocalIds.delete(userId);
    if (error !== skippedAccount) throw error;
  }
  if (!published) return false;
  try {
    await persistLocalDatabase();
  } catch (error) {
    // Expo Go commits to memory before persisting. Leave that cache untrusted if persisting fails.
    db.withTransactionSync(() => invalidateAccountBalances(db, userId, target.revision));
    notify(userId, ['account', 'syncStatus']);
    throw error;
  }
  notify(userId, ['account', 'accountMember', 'syncStatus']);
  return true;
}

function affectsAccountBalances(
  type: string | null,
  operation?: string,
  payload?: string,
): boolean {
  return (
    type === 'account' ||
    type === 'transaction' ||
    operation?.startsWith('transaction.') === true ||
    operation?.startsWith('account.') === true ||
    operation === 'recurring.recordOccurrence' ||
    operation === 'group.addExpense' ||
    operation === 'group.updateExpense' ||
    operation === 'group.deleteExpense' ||
    operation === 'trash.restore' ||
    (operation === 'category.archive' &&
      (payload === undefined || decode<LocalRecord>(payload).deleteTransactions === true))
  );
}

export async function applyCloudChanges(
  userId: string,
  changes: readonly CloudChange[],
  cursor: string,
): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const scopes = new Set<LocalChangeScope>(['syncStatus']);
  db.withTransactionSync(() => {
    const applied = appliedRevision(db, userId);
    const next = pullStart(cursor);
    if (applied !== null && next.kind === 'revision' && next.afterRevision < applied) return;
    let balanceRevision = 0n;
    let newest = next.kind === 'revision' ? next.afterRevision : 0n;
    for (const change of changes) {
      const revision = BigInt(change.revision);
      if (applied !== null && revision <= applied) continue;
      if (revision > newest) newest = revision;
      const { entityType: type, clientMutationId } = change;
      scopes.add(type);
      const balanceEntity = type === 'account' || type === 'transaction';
      if (balanceEntity && revision > balanceRevision) balanceRevision = revision;
      // A balance reconciliation signal carries only a revision, not a metadata edit.
      if (!change.document && change.deletedAt === undefined) continue;
      const echoedEntry =
        balanceEntity && clientMutationId
          ? db.getFirstSync<{
              localId: string;
              entityType: string | null;
              recordId: string | null;
              operation: string;
            }>(
              'SELECT localId, entityType, recordId, operation FROM outbox WHERE userId = ? AND clientMutationId = ?',
              userId,
              clientMutationId,
            )
          : null;
      const echoRecordId =
        echoedEntry?.entityType === type && !echoedEntry.operation.startsWith('transaction.bulk.')
          ? echoedEntry.recordId
          : undefined;
      const directBalanceEcho =
        balanceEntity &&
        Boolean(
          echoRecordId ||
          (echoedEntry && affectsAccountBalances(echoedEntry.entityType, echoedEntry.operation)) ||
          (clientMutationId &&
            !echoedEntry &&
            affectsAccountBalances(
              null,
              readMetadata(db, userId, acknowledgedMutationKey(clientMutationId)) ?? undefined,
            )),
        );
      const mapped = db.getFirstSync<{ localId: string }>(
        'SELECT localId FROM idMappings WHERE userId = ? AND entityType = ? AND cloudId = ?',
        userId,
        change.entityType,
        change.documentId,
      );
      const localId =
        mapped?.localId ??
        echoRecordId ??
        String(change.document?.clientId ?? change.document?._id ?? change.documentId);
      const localTable: Partial<Record<LocalEntity, string>> = {
        profile: 'appProfile',
        settings: 'appSettings',
        accountMember: 'accountMembers',
        groupMember: 'groupMembers',
        expensePayer: 'expensePayers',
        expenseParticipant: 'expenseParticipants',
        transactionTag: 'transactionTags',
        account: 'accounts',
        category: 'categories',
        transaction: 'transactions',
        group: 'groups',
        budget: 'budgets',
        goal: 'goals',
        recurringRule: 'recurringRules',
        settlement: 'settlements',
        goalContribution: 'goalContributions',
        notification: 'notifications',
        groupInvite: 'groupInvites',
        receiptMetadata: 'receiptMetadata',
      };
      const table = localTable[change.entityType];
      const hasCloudId = [
        'accounts',
        'categories',
        'transactions',
        'groups',
        'budgets',
        'goals',
        'recurringRules',
      ].includes(table ?? '');
      const row =
        table === 'appProfile'
          ? db.getFirstSync<{ id: string; payload: string }>(
              'SELECT userId AS id, payload FROM appProfile WHERE userId = ?',
              userId,
            )
          : table === 'appSettings'
            ? db.getFirstSync<{ id: string; payload: string }>(
                "SELECT key AS id, payload FROM appSettings WHERE userId = ? AND key = 'cloud'",
                userId,
              )
            : table &&
                ![
                  'accountMembers',
                  'groupMembers',
                  'expensePayers',
                  'expenseParticipants',
                  'transactionTags',
                ].includes(table)
              ? (db.getFirstSync<{ id: string; payload: string }>(
                  `SELECT id, payload FROM ${table} WHERE userId = ? AND id = ? LIMIT 1`,
                  userId,
                  localId,
                ) ??
                (hasCloudId
                  ? db.getFirstSync<{ id: string; payload: string }>(
                      `SELECT id, payload FROM ${table} WHERE userId = ? AND cloudId = ? LIMIT 1`,
                      userId,
                      change.documentId,
                    )
                  : null))
              : null;
      const localVersion = db.getFirstSync<{
        clientUpdatedAt: number;
        cloudUpdatedAt: number | null;
      }>(
        'SELECT clientUpdatedAt, cloudUpdatedAt FROM recordVersions WHERE userId = ? AND entityType = ? AND recordId = ?',
        userId,
        change.entityType,
        localId,
      );
      const cloudRecord = change.document && {
        ...change.document,
        id: localId,
        _id: change.documentId,
        cloudId: change.documentId,
      };
      const archiveKey = type === 'transaction' ? categoryArchiveTransactionKey(localId) : null;
      const archive = archiveKey ? readMetadata(db, userId, archiveKey) : null;
      const pendingBalanceWrite = balanceEntity && hasActiveWrite(db, userId, type, localId);
      const keepBalanceMetadata =
        balanceEntity &&
        (hasOpenConflict(db, userId, type, localId) ||
          (pendingBalanceWrite &&
            (localVersion?.clientUpdatedAt ?? 0) > 0 &&
            (!echoRecordId || hasActiveWrite(db, userId, type, localId, echoedEntry?.localId))));
      const cloudKey = lastCloudKey(type, localId);
      const priorCloud =
        balanceEntity && (pendingBalanceWrite || keepBalanceMetadata || archive)
          ? readMetadata(db, userId, cloudKey)
          : null;
      const previous = priorCloud ? decode<LocalRecord | null>(priorCloud) : null;
      let relatedArchivePending = false;
      let relatedArchiveEcho = false;
      if (archiveKey && archive) {
        const { categoryId } = decode<CategoryArchiveTransaction>(archive);
        const incoming = mapCloudForeignIds(db, userId, cloudRecord) as LocalRecord | undefined;
        const trashedWith = incoming?.trashedWith;
        if (typeof trashedWith === 'string' && trashedWith.startsWith('category:')) {
          const archivedCategoryId = trashedWith.slice('category:'.length);
          const localCategoryId =
            cloudToLocalIds.get(userId)?.get(archivedCategoryId) ?? archivedCategoryId;
          relatedArchiveEcho = incoming?.deletedAt !== undefined && localCategoryId === categoryId;
        }
        // Scheduled category pages omit the mutation ID. A removal or a move out of the
        // category also makes the side write unnecessary, without implying it was our echo.
        relatedArchivePending =
          change.deletedAt === undefined &&
          incoming?.deletedAt === undefined &&
          incoming?.categoryId === categoryId;
        if (!relatedArchivePending) deleteMetadata(db, userId, archiveKey);
      }
      const ownBalanceEcho = directBalanceEcho || relatedArchiveEcho;
      if (balanceEntity && (pendingBalanceWrite || keepBalanceMetadata || relatedArchivePending)) {
        writeMetadata(
          db,
          userId,
          cloudKey,
          encode(change.deletedAt === undefined ? cloudRecord : null),
        );
      } else if (archive) {
        deleteMetadata(db, userId, cloudKey);
      }
      const bulkReadEcho =
        change.entityType === 'notification' && change.clientMutationId
          ? (db.getFirstSync<{ localId: string }>(
              `SELECT localId FROM outbox
               WHERE userId = ? AND clientMutationId = ? AND operation = 'notification.markAllRead'
               LIMIT 1`,
              userId,
              change.clientMutationId,
            ) ??
            db.getFirstSync<{ value: string }>(
              `SELECT value FROM localMetadata
               WHERE userId = ? AND key = ? AND value = 'notification.markAllRead'
               LIMIT 1`,
              userId,
              acknowledgedMutationKey(change.clientMutationId),
            ))
          : null;
      const separatelyDirty =
        bulkReadEcho &&
        db.getFirstSync<{ localId: string }>(
          `SELECT localId FROM outbox
           WHERE userId = ? AND entityType = 'notification' AND recordId = ?
             AND operation <> 'notification.markAllRead'
             AND status IN ('pending', 'failed', 'syncing', 'conflict')
           LIMIT 1`,
          userId,
          localId,
        );
      if (bulkReadEcho && separatelyDirty && row) {
        db.runSync(
          `UPDATE recordVersions SET cloudUpdatedAt = MAX(COALESCE(cloudUpdatedAt, 0), ?), revision = ?
           WHERE userId = ? AND entityType = 'notification' AND recordId = ?`,
          change.updatedAt,
          String(change.revision),
          userId,
          localId,
        );
        continue;
      }
      if (change.deletedAt !== undefined) {
        db.runSync(
          `INSERT INTO tombstones (userId, entityType, recordId, revision, deletedAt) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(userId, entityType, recordId) DO UPDATE SET revision = excluded.revision, deletedAt = excluded.deletedAt`,
          userId,
          change.entityType,
          localId,
          String(change.revision),
          change.deletedAt,
        );
        if (table === 'appProfile') db.runSync('DELETE FROM appProfile WHERE userId = ?', userId);
        else if (table === 'appSettings')
          db.runSync("DELETE FROM appSettings WHERE userId = ? AND key = 'cloud'", userId);
        else if (
          table &&
          row &&
          !keepBalanceMetadata &&
          ![
            'accountMembers',
            'groupMembers',
            'expensePayers',
            'expenseParticipants',
            'transactionTags',
          ].includes(table)
        )
          db.runSync(`DELETE FROM ${table} WHERE userId = ? AND id = ?`, userId, row.id);
      } else if (change.document) {
        if (
          !bulkReadEcho &&
          !ownBalanceEcho &&
          row &&
          localVersion &&
          (localVersion.clientUpdatedAt > 0 ||
            (localVersion.cloudUpdatedAt ?? 0) > change.updatedAt)
        ) {
          const cloudPayload = encode(change.document);
          const localRecord = decode<LocalRecord>(row.payload);
          const knownCloud = previous
            ? (mapCloudForeignIds(db, userId, previous) as LocalRecord)
            : localRecord;
          const incoming = mapCloudForeignIds(db, userId, change.document) as LocalRecord;
          if (
            !sameFinancialContent(knownCloud, incoming, type === 'account') &&
            !sameFinancialContent(localRecord, incoming, type === 'account')
          ) {
            const conflictId = `${change.entityType}:${localId}:${change.revision}`;
            db.runSync(
              `INSERT OR IGNORE INTO conflicts
               (id, userId, entityType, recordId, localPayload, cloudPayload, localUpdatedAt, cloudUpdatedAt, createdAt)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              conflictId,
              userId,
              change.entityType,
              localId,
              row.payload,
              cloudPayload,
              localVersion.clientUpdatedAt,
              change.updatedAt,
              Date.now(),
            );
            db.runSync(
              `UPDATE outbox SET status = 'conflict', lastError = ?, nextRetryAt = NULL
               WHERE userId = ? AND entityType = ? AND recordId = ? AND status IN ('pending', 'failed', 'syncing')`,
              'A cloud edit conflicts with this local version.',
              userId,
              change.entityType,
              localId,
            );
            if (
              localVersion.clientUpdatedAt > change.updatedAt ||
              (localVersion.cloudUpdatedAt ?? 0) > change.updatedAt
            ) {
              db.runSync(
                `UPDATE recordVersions SET cloudUpdatedAt = MAX(COALESCE(cloudUpdatedAt, 0), ?), revision = ?
                 WHERE userId = ? AND entityType = ? AND recordId = ?`,
                change.updatedAt,
                String(change.revision),
                userId,
                change.entityType,
                localId,
              );
              continue;
            }
          }
        }
        if (!keepBalanceMetadata && cloudRecord) {
          const existing =
            row && (type === 'account' || relatedArchivePending)
              ? decode<LocalRecord>(row.payload)
              : null;
          const replacement =
            type === 'account' && existing
              ? mergeAccountBalance(cloudRecord, existing)
              : relatedArchivePending && existing
                ? { ...cloudRecord, deletedAt: existing.deletedAt }
                : cloudRecord;
          putRecord(db, userId, type, replacement);
        }
        db.runSync(
          'DELETE FROM tombstones WHERE userId = ? AND entityType = ? AND recordId = ?',
          userId,
          change.entityType,
          localId,
        );
      }
      db.runSync(
        `INSERT INTO recordVersions (userId, entityType, recordId, cloudUpdatedAt, clientUpdatedAt, revision)
         VALUES (?, ?, ?, ?, 0, ?) ON CONFLICT(userId, entityType, recordId)
         DO UPDATE SET cloudUpdatedAt = excluded.cloudUpdatedAt,
           clientUpdatedAt = CASE WHEN ? = 1 THEN 0 ELSE recordVersions.clientUpdatedAt END,
           revision = excluded.revision`,
        userId,
        change.entityType,
        localId,
        change.updatedAt,
        String(change.revision),
        bulkReadEcho || (ownBalanceEcho && !keepBalanceMetadata) ? 1 : 0,
      );
    }
    if (balanceRevision > 0n) {
      invalidateAccountBalances(db, userId, balanceRevision);
      scopes.add('account');
    }
    const current = readSyncRevision(db, userId);
    const revision = newest > current ? newest : current;
    db.runSync(
      `INSERT INTO syncState (userId, cursor, revision, lastSyncedAt) VALUES (?, ?, ?, ?)
       ON CONFLICT(userId) DO UPDATE SET cursor = excluded.cursor, revision = excluded.revision, lastSyncedAt = excluded.lastSyncedAt`,
      userId,
      cursor,
      revision.toString(),
      Date.now(),
    );
  });
  try {
    await persistLocalDatabase();
  } finally {
    notify(userId, scopes);
  }
}

export async function getMappedLocalIds(userId: string): Promise<Set<string>> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const rows = db.getAllSync<{ entityType: string; localId: string }>(
    'SELECT entityType, localId FROM idMappings WHERE userId = ?',
    userId,
  );
  return new Set(rows.flatMap((row) => [row.localId, `${row.entityType}:${row.localId}`]));
}

export async function areDependenciesMapped(
  userId: string,
  dependencies: readonly string[],
): Promise<boolean> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return dependencies.every((dependency) => {
    const separator = dependency.indexOf(':');
    if (separator < 1) {
      return Boolean(
        db.getFirstSync(
          'SELECT 1 FROM idMappings WHERE userId = ? AND localId = ? LIMIT 1',
          userId,
          dependency,
        ),
      );
    }
    const entityType = dependency.slice(0, separator);
    const localId = dependency.slice(separator + 1);
    return Boolean(
      db.getFirstSync(
        'SELECT 1 FROM idMappings WHERE userId = ? AND entityType = ? AND localId = ?',
        userId,
        entityType,
        localId,
      ),
    );
  });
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

export async function recordCoverage(
  userId: string,
  scope: string,
  startAt: number,
  endAt: number,
): Promise<void> {
  requireUser(userId);
  assertRange(startAt, endAt);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  db.runSync(
    `INSERT INTO syncCoverage (userId, scope, startAt, endAt, completedAt) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(userId, scope, startAt, endAt) DO UPDATE SET completedAt = excluded.completedAt`,
    userId,
    scope,
    startAt,
    endAt,
    Date.now(),
  );
  await persistLocalDatabase();
  notify(userId, ['rangeCoverage']);
}

export async function isRangeCovered(
  userId: string,
  scope: string,
  startAt: number,
  endAt: number,
): Promise<boolean> {
  requireUser(userId);
  assertRange(startAt, endAt);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return Boolean(
    db.getFirstSync(
      'SELECT 1 FROM syncCoverage WHERE userId = ? AND scope = ? AND startAt <= ? AND endAt >= ? LIMIT 1',
      userId,
      scope,
      startAt,
      endAt,
    ),
  );
}

export type SyncReceipt = { serverId: string; revision: string; updatedAt: number };

function readSyncRevision(db: SQLiteDatabase, userId: string): bigint {
  return BigInt(
    db.getFirstSync<{ revision: string }>('SELECT revision FROM syncState WHERE userId = ?', userId)
      ?.revision ?? '0',
  );
}

function recordReceiptRevision(
  db: SQLiteDatabase,
  userId: string,
  receipt: SyncReceipt,
  revision: bigint,
): void {
  const current = readSyncRevision(db, userId);
  db.runSync(
    `INSERT INTO syncState (userId, revision, lastSyncedAt) VALUES (?, ?, ?)
     ON CONFLICT(userId) DO UPDATE SET revision = excluded.revision,
       lastSyncedAt = MAX(COALESCE(syncState.lastSyncedAt, 0), excluded.lastSyncedAt)`,
    userId,
    (revision > current ? revision : current).toString(),
    receipt.updatedAt,
  );
}

export async function markSynced(
  userId: string,
  localId: string,
  entityType: LocalEntity,
  localEntityId: string,
  receipt: SyncReceipt,
): Promise<void> {
  requireUser(userId);
  if (!receipt.serverId || !receipt.revision || !Number.isFinite(receipt.updatedAt)) {
    throw new Error('SYNC_RECEIPT_REQUIRED');
  }
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  let invalidatesBalances = false;
  db.withTransactionSync(() => {
    const entry = db.getFirstSync<{ operation: string; payload: string }>(
      'SELECT operation, payload FROM outbox WHERE userId = ? AND localId = ?',
      userId,
      localId,
    );
    const revision = BigInt(receipt.revision);
    const applied = appliedRevision(db, userId);
    const receiptAlreadyPulled = applied !== null && revision <= applied;
    invalidatesBalances = affectsAccountBalances(entityType, entry?.operation, entry?.payload);
    if (invalidatesBalances) invalidateAccountBalances(db, userId, revision);
    db.runSync(
      'UPDATE outbox SET status = ?, lastError = NULL, nextRetryAt = NULL WHERE userId = ? AND localId = ?',
      'synced',
      userId,
      localId,
    );
    const hasNewerBalanceWrite =
      invalidatesBalances && hasActiveWrite(db, userId, entityType, localEntityId);
    const relatedArchivePending =
      entityType === 'transaction' &&
      readMetadata(db, userId, categoryArchiveTransactionKey(localEntityId)) !== null;
    const keepRecordVersion = hasNewerBalanceWrite || relatedArchivePending;
    db.runSync(
      'INSERT OR REPLACE INTO idMappings (userId, entityType, localId, cloudId) VALUES (?, ?, ?, ?)',
      userId,
      entityType,
      localEntityId,
      receipt.serverId,
    );
    cloudToLocalIds.get(userId)?.set(receipt.serverId, localEntityId);
    const recordTable: Partial<Record<LocalEntity, string>> = {
      account: 'accounts',
      category: 'categories',
      transaction: 'transactions',
      group: 'groups',
      budget: 'budgets',
      profile: 'appProfile',
    };
    const table = recordTable[entityType];
    const localRecord =
      table === 'appProfile'
        ? db.getFirstSync<{ payload: string }>(
            'SELECT payload FROM appProfile WHERE userId = ?',
            userId,
          )
        : table
          ? db.getFirstSync<{ payload: string }>(
              `SELECT payload FROM ${table} WHERE userId = ? AND id = ?`,
              userId,
              localEntityId,
            )
          : null;
    if (localRecord) {
      putRecord(db, userId, entityType, {
        ...decode<LocalRecord>(localRecord.payload),
        id: localEntityId,
        _id: receipt.serverId,
        cloudId: receipt.serverId,
        ...(keepRecordVersion ? {} : { clientUpdatedAt: undefined }),
        ...(keepRecordVersion || receiptAlreadyPulled ? {} : { updatedAt: receipt.updatedAt }),
      });
    }
    const dependencies = db.getAllSync<{ localId: string; payload: string; dependencies: string }>(
      `SELECT localId, payload, dependencies FROM outbox
       WHERE userId = ? AND status IN ('pending', 'failed', 'syncing')`,
      userId,
    );
    const dependencyKeys = new Set([localEntityId, `${entityType}:${localEntityId}`]);
    for (const dependent of dependencies) {
      const unresolved = JSON.parse(dependent.dependencies) as string[];
      const matching = unresolved.filter((dependency) => dependencyKeys.has(dependency));
      if (matching.length === 0) continue;
      const value = decode<unknown>(dependent.payload);
      db.runSync(
        'UPDATE outbox SET payload = ?, dependencies = ? WHERE userId = ? AND localId = ?',
        encode(rewriteForeignIds(value, localEntityId, receipt.serverId)),
        JSON.stringify(unresolved.filter((dependency) => !dependencyKeys.has(dependency))),
        userId,
        dependent.localId,
      );
    }
    db.runSync(
      `INSERT INTO recordVersions (userId, entityType, recordId, cloudUpdatedAt, clientUpdatedAt, revision)
       VALUES (?, ?, ?, ?, 0, ?) ON CONFLICT(userId, entityType, recordId)
       DO UPDATE SET cloudUpdatedAt = CASE WHEN ? = 1 THEN recordVersions.cloudUpdatedAt ELSE excluded.cloudUpdatedAt END,
         clientUpdatedAt = CASE WHEN ? = 1 THEN recordVersions.clientUpdatedAt ELSE 0 END,
         revision = CASE WHEN ? = 1 THEN recordVersions.revision ELSE excluded.revision END`,
      userId,
      entityType,
      localEntityId,
      receipt.updatedAt,
      receipt.revision,
      receiptAlreadyPulled ? 1 : 0,
      keepRecordVersion ? 1 : 0,
      receiptAlreadyPulled ? 1 : 0,
    );
    recordReceiptRevision(db, userId, receipt, revision);
    if (!keepRecordVersion) deleteMetadata(db, userId, lastCloudKey(entityType, localEntityId));
  });
  try {
    await persistLocalDatabase();
  } finally {
    notify(userId, [
      entityType,
      ...(invalidatesBalances ? ['account' as const] : []),
      'syncStatus',
    ]);
  }
}

export async function markOperationSynced(
  userId: string,
  localId: string,
  receipt: SyncReceipt,
): Promise<void> {
  requireUser(userId);
  if (!receipt.revision || !Number.isFinite(receipt.updatedAt))
    throw new Error('SYNC_RECEIPT_REQUIRED');
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  let invalidatesBalances = false;
  let transactionChanged = false;
  db.withTransactionSync(() => {
    const entry = db.getFirstSync<{
      operation: string;
      entityType: string | null;
      payload: string;
    }>(
      'SELECT operation, entityType, payload FROM outbox WHERE userId = ? AND localId = ?',
      userId,
      localId,
    );
    const revision = BigInt(receipt.revision);
    invalidatesBalances = affectsAccountBalances(
      entry?.entityType ?? null,
      entry?.operation,
      entry?.payload,
    );
    if (invalidatesBalances) invalidateAccountBalances(db, userId, revision);
    transactionChanged = entry?.entityType === 'transaction';
    recordReceiptRevision(db, userId, receipt, revision);
    db.runSync(
      'UPDATE outbox SET status = ?, lastError = NULL, nextRetryAt = NULL WHERE userId = ? AND localId = ?',
      'synced',
      userId,
      localId,
    );
  });
  try {
    await persistLocalDatabase();
  } finally {
    notify(userId, [
      ...(invalidatesBalances ? ['account' as const] : []),
      ...(transactionChanged ? ['transaction' as const] : []),
      'syncStatus',
    ]);
  }
}

export type ProfileDefaultField =
  'defaultAccountId' | 'defaultExpenseCategoryId' | 'defaultIncomeCategoryId';

/**
 * Settles a queued default the server will never accept (its account or category is archived
 * or gone): the entry is dropped instead of waiting for a manual retry, and the local profile
 * forgets that default unless a newer choice already replaced it.
 */
export async function dropRejectedDefault(
  userId: string,
  localId: string,
  field: ProfileDefaultField,
  rejectedId: string,
): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  let profileChanged = false;
  db.withTransactionSync(() => {
    const entry = db.getFirstSync<{ entityType: string | null; recordId: string | null }>(
      'SELECT entityType, recordId FROM outbox WHERE userId = ? AND localId = ?',
      userId,
      localId,
    );
    const profile = db.getFirstSync<{ payload: string }>(
      'SELECT payload FROM appProfile WHERE userId = ?',
      userId,
    );
    if (profile) {
      const record = decode<LocalRecord>(profile.payload);
      if (record[field] === rejectedId) {
        const { [field]: _rejected, ...rest } = record;
        void _rejected;
        db.runSync('UPDATE appProfile SET payload = ? WHERE userId = ?', encode(rest), userId);
        profileChanged = true;
      }
    }
    db.runSync(
      "UPDATE outbox SET status = 'synced', lastError = NULL, nextRetryAt = NULL WHERE userId = ? AND localId = ?",
      userId,
      localId,
    );
    if (entry?.entityType && entry.recordId) {
      const stillQueued = db.getFirstSync<{ localId: string }>(
        `SELECT localId FROM outbox
         WHERE userId = ? AND entityType = ? AND recordId = ?
           AND status IN ('pending', 'failed', 'syncing', 'conflict')
         LIMIT 1`,
        userId,
        entry.entityType,
        entry.recordId,
      );
      // With nothing else queued for the profile, cloud changes apply to it again directly.
      if (!stillQueued)
        db.runSync(
          'UPDATE recordVersions SET clientUpdatedAt = 0 WHERE userId = ? AND entityType = ? AND recordId = ?',
          userId,
          entry.entityType,
          entry.recordId,
        );
    }
  });
  await persistLocalDatabase();
  notify(userId, profileChanged ? ['profile', 'syncStatus'] : ['syncStatus']);
}

export async function retryFailed(userId: string): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  db.runSync(
    "UPDATE outbox SET status = 'pending', nextRetryAt = NULL WHERE userId = ? AND status = 'failed'",
    userId,
  );
  await persistLocalDatabase();
  notify(userId, ['syncStatus']);
}

export async function retryFailedEntry(userId: string, localId: string): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  db.runSync(
    "UPDATE outbox SET status = 'pending', nextRetryAt = NULL, lastError = NULL WHERE userId = ? AND localId = ? AND status = 'failed'",
    userId,
    localId,
  );
  await persistLocalDatabase();
  notify(userId, ['syncStatus']);
}

export async function recoverInterruptedSync(userId: string): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const result = db.runSync(
    "UPDATE outbox SET status = 'pending', nextRetryAt = NULL WHERE userId = ? AND status = 'syncing'",
    userId,
  );
  if (Number(result.changes) > 0) {
    await persistLocalDatabase();
    notify(userId, ['syncStatus']);
  }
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
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  db.withTransactionSync(() => {
    db.runSync(
      `UPDATE outbox
       SET status = 'conflict', retryCount = ?, nextRetryAt = NULL, lastError = ?
       WHERE userId = ? AND localId = ?`,
      options.retryCount ?? entry.retryCount,
      options.lastError ?? entry.lastError ?? null,
      userId,
      entry.localId,
    );
    if (!entry.entityType || !entry.recordId) return;
    const entityType = entry.entityType as LocalEntity;
    const recordId = entry.recordId;
    const openConflict = db.getFirstSync<{
      id: string;
      cloudPayload: string;
      cloudUpdatedAt: number;
    }>(
      `SELECT id, cloudPayload, cloudUpdatedAt FROM conflicts
       WHERE userId = ? AND entityType = ? AND recordId = ? AND resolvedAt IS NULL
       ORDER BY createdAt DESC LIMIT 1`,
      userId,
      entityType,
      recordId,
    );
    const now = Date.now();
    const currentPayload = readRecordPayload(db, userId, entityType, recordId);
    const currentRecord = currentPayload ? decode<LocalRecord>(currentPayload) : null;
    const savedCloudPayload = db.getFirstSync<{ value: string }>(
      'SELECT value FROM localMetadata WHERE userId = ? AND key = ?',
      userId,
      lastCloudKey(entityType, recordId),
    )?.value;
    const savedCloudRecord = savedCloudPayload ? decode<LocalRecord>(savedCloudPayload) : null;

    let decodedEntryPayload: Record<string, unknown>;
    try {
      decodedEntryPayload = decode<Record<string, unknown>>(entry.payload);
    } catch {
      decodedEntryPayload = {};
    }
    const localSnapshot: LocalRecord = options.localRecord ??
      currentRecord ?? { ...decodedEntryPayload, id: recordId };
    const cloudSnapshot: LocalRecord = options.cloudRecord ??
      (openConflict ? decode<LocalRecord>(openConflict.cloudPayload) : null) ??
      savedCloudRecord ??
      currentRecord ?? { id: recordId };
    const localUpdatedAt =
      entry.clientUpdatedAt ??
      (typeof localSnapshot.updatedAt === 'number' ? localSnapshot.updatedAt : now);
    const cloudUpdatedAt =
      typeof cloudSnapshot.updatedAt === 'number'
        ? cloudSnapshot.updatedAt
        : (openConflict?.cloudUpdatedAt ?? now);

    if (openConflict) {
      if (options.cloudRecord) {
        db.runSync(
          'UPDATE conflicts SET cloudPayload = ?, cloudUpdatedAt = ? WHERE userId = ? AND id = ?',
          encode(cloudSnapshot),
          cloudUpdatedAt,
          userId,
          openConflict.id,
        );
      }
    } else {
      db.runSync(
        `INSERT OR REPLACE INTO conflicts
         (id, userId, entityType, recordId, localPayload, cloudPayload, localUpdatedAt, cloudUpdatedAt, createdAt, resolvedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        `${entityType}:${recordId}:outbox:${entry.localId}`,
        userId,
        entityType,
        recordId,
        encode(localSnapshot),
        encode(cloudSnapshot),
        localUpdatedAt,
        cloudUpdatedAt,
        now,
      );
    }
  });
  await persistLocalDatabase();
  notify(userId, ['syncStatus']);
}

function parseOutboxDependencies(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export async function discardFailedEntry(
  userId: string,
  localId: string,
  cloudRecord?: LocalRecord | null,
): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const mutatedScopes = new Set<LocalChangeScope>(['syncStatus']);
  db.withTransactionSync(() => {
    const activeEntries = db.getAllSync<{
      localId: string;
      entityType: string | null;
      recordId: string | null;
      operation: string;
      status: string;
      dependencies: string;
    }>(
      `SELECT localId, entityType, recordId, operation, status, dependencies FROM outbox
       WHERE userId = ? AND status IN ('pending', 'syncing', 'failed', 'conflict')`,
      userId,
    );
    const root = activeEntries.find((entry) => entry.localId === localId);
    if (!root || root.status !== 'failed') return;

    const discardedIds = new Set<string>([root.localId]);
    const discardedKeys = new Set<string>();
    if (root.entityType && root.recordId) {
      discardedKeys.add(root.recordId);
      discardedKeys.add(`${root.entityType}:${root.recordId}`);
    }

    const parsedDeps = new Map<string, string[]>(
      activeEntries.map((entry) => [entry.localId, parseOutboxDependencies(entry.dependencies)]),
    );

    let changed = true;
    while (changed) {
      changed = false;
      for (const entry of activeEntries) {
        if (discardedIds.has(entry.localId)) continue;
        const deps = parsedDeps.get(entry.localId) ?? [];
        if (deps.some((dependency) => discardedKeys.has(dependency))) {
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
      db.runSync('DELETE FROM outbox WHERE userId = ? AND localId = ?', userId, id);
    }
    for (const entry of activeEntries) {
      if (
        entry.operation === 'category.archive' &&
        discardedIds.has(entry.localId) &&
        undoCategoryArchiveTransactions(db, userId, entry.localId)
      ) {
        mutatedScopes.add('transaction');
      }
    }

    const affectedRecords = new Map<
      string,
      { entityType: LocalEntity; recordId: string; isRoot: boolean }
    >();
    for (const entry of activeEntries) {
      if (!discardedIds.has(entry.localId) || !entry.entityType || !entry.recordId) continue;
      const entityType = entry.entityType as LocalEntity;
      const targetKey = `${entityType}:${entry.recordId}`;
      const existing = affectedRecords.get(targetKey);
      affectedRecords.set(targetKey, {
        entityType,
        recordId: entry.recordId,
        isRoot: (existing?.isRoot ?? false) || entry.localId === root.localId,
      });
    }

    for (const { entityType, recordId, isRoot } of affectedRecords.values()) {
      const stillQueued = db.getFirstSync<{ localId: string }>(
        `SELECT localId FROM outbox
         WHERE userId = ? AND entityType = ? AND recordId = ?
           AND status IN ('pending', 'failed', 'syncing', 'conflict')
         LIMIT 1`,
        userId,
        entityType,
        recordId,
      );
      if (stillQueued) continue;

      const savedCloudPayload = db.getFirstSync<{ value: string }>(
        'SELECT value FROM localMetadata WHERE userId = ? AND key = ?',
        userId,
        lastCloudKey(entityType, recordId),
      )?.value;
      const restored =
        (isRoot ? cloudRecord : null) ??
        (savedCloudPayload ? decode<LocalRecord | null>(savedCloudPayload) : null);
      if (!restored && savedCloudPayload === 'null') {
        mutatedScopes.add(entityType);
        deleteRecordById(db, userId, entityType, recordId);
        deleteMetadata(db, userId, lastCloudKey(entityType, recordId));
        continue;
      }

      if (restored) {
        const cleanRecord: LocalRecord = { ...restored, id: recordId };
        delete cleanRecord.clientUpdatedAt;
        mutatedScopes.add(entityType);
        putRecord(db, userId, entityType, cleanRecord);
        db.runSync(
          'DELETE FROM localMetadata WHERE userId = ? AND key = ?',
          userId,
          lastCloudKey(entityType, recordId),
        );
        db.runSync(
          'UPDATE recordVersions SET clientUpdatedAt = 0 WHERE userId = ? AND entityType = ? AND recordId = ?',
          userId,
          entityType,
          recordId,
        );
        continue;
      }

      const mapping = db.getFirstSync<{ cloudId: string }>(
        'SELECT cloudId FROM idMappings WHERE userId = ? AND entityType = ? AND localId = ?',
        userId,
        entityType,
        recordId,
      );
      const currentPayload = readRecordPayload(db, userId, entityType, recordId);
      const currentRecord = currentPayload ? decode<LocalRecord>(currentPayload) : null;
      const versionRow = db.getFirstSync<{ cloudUpdatedAt: number | null }>(
        'SELECT cloudUpdatedAt FROM recordVersions WHERE userId = ? AND entityType = ? AND recordId = ?',
        userId,
        entityType,
        recordId,
      );
      const hasCloudRecord =
        Boolean(mapping?.cloudId) ||
        typeof currentRecord?.cloudId === 'string' ||
        (versionRow?.cloudUpdatedAt !== null && versionRow?.cloudUpdatedAt !== undefined);

      if (!hasCloudRecord) {
        mutatedScopes.add(entityType);
        deleteRecordById(db, userId, entityType, recordId);
        db.runSync(
          'DELETE FROM recordVersions WHERE userId = ? AND entityType = ? AND recordId = ?',
          userId,
          entityType,
          recordId,
        );
        continue;
      }

      mutatedScopes.add(entityType);
      db.runSync(
        'UPDATE recordVersions SET clientUpdatedAt = 0 WHERE userId = ? AND entityType = ? AND recordId = ?',
        userId,
        entityType,
        recordId,
      );
    }
  });
  await persistLocalDatabase();
  notify(userId, mutatedScopes);
}

export async function getSyncCursor(userId: string): Promise<string | null> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return (
    db.getFirstSync<{ cursor: string | null }>(
      'SELECT cursor FROM syncState WHERE userId = ?',
      userId,
    )?.cursor ?? null
  );
}

export async function hasCompletedBootstrap(userId: string): Promise<boolean> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return (
    db.getFirstSync<{ value: string }>(
      "SELECT value FROM localMetadata WHERE userId = ? AND key = 'bootstrapComplete'",
      userId,
    )?.value === '1'
  );
}

export async function markBootstrapCompleted(userId: string): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  db.runSync(
    `INSERT INTO localMetadata (userId, key, value) VALUES (?, 'bootstrapComplete', '1')
     ON CONFLICT(userId, key) DO UPDATE SET value = '1'`,
    userId,
  );
  await persistLocalDatabase();
}

export async function hasCompletedAccountSnapshotRepair(userId: string): Promise<boolean> {
  requireUser(userId);
  await initializeLocalDatabase();
  return !accountBalancesPending(await getLocalDatabase(), userId);
}

export async function requestAccountSnapshotRepair(userId: string): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  db.withTransactionSync(() => invalidateAccountBalances(db, userId, 0n));
  try {
    await persistLocalDatabase();
  } finally {
    notify(userId, ['account', 'syncStatus']);
  }
}

export async function getSyncRevision(userId: string): Promise<string> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return readSyncRevision(db, userId).toString();
}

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

export async function getSyncWindow(userId: string): Promise<LocalSyncWindow> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const result = db.getFirstSync<{ value: string }>(
    'SELECT value FROM localMetadata WHERE userId = ? AND key = ?',
    userId,
    'syncWindowDays',
  );
  if (!result) return 30;
  const value = result.value === 'all' ? 'all' : Number(result.value);
  return syncWindows.includes(value as LocalSyncWindow) ? (value as LocalSyncWindow) : 30;
}

export async function setSyncWindow(userId: string, days: LocalSyncWindow): Promise<void> {
  requireUser(userId);
  if (!syncWindows.includes(days)) throw new Error('INVALID_SYNC_WINDOW');
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const now = Date.now();
  db.withTransactionSync(() => {
    const mutationId = Crypto.randomUUID();
    db.runSync(
      `INSERT INTO localMetadata (userId, key, value) VALUES (?, ?, ?)
       ON CONFLICT(userId, key) DO UPDATE SET value = excluded.value`,
      userId,
      'syncWindowDays',
      String(days),
    );
    db.runSync(
      `INSERT OR IGNORE INTO outbox (localId, userId, operation, payload, clientMutationId, createdAt,
        clientUpdatedAt, retryCount, dependencies, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, '[]', 'pending')`,
      Crypto.randomUUID(),
      userId,
      'sync.bootstrap',
      encode({ days }),
      mutationId,
      now,
      now,
    );
  });
  await persistLocalDatabase();
  notify(userId, ['syncStatus']);
}

export const ACTIVE_OUTBOX_STATUSES = ['pending', 'syncing', 'failed', 'conflict'] as const;
export const SYNCED_OUTBOX_RETENTION_MS = 5 * 60 * 1000;
export const SYNCED_OUTBOX_MAX_RETAINED = 100;

export type PruneSyncedOutboxOptions = {
  olderThanMs?: number;
  maxRetained?: number;
  now?: number;
};

type OutboxRow = {
  localId: string;
  operation: string;
  payload: string;
  clientMutationId: string;
  entityType: string | null;
  recordId: string | null;
  createdAt: number;
  clientUpdatedAt: number;
  baseUpdatedAt: number | null;
  deviceId: string | null;
  dependencies: string;
  retryCount: number;
  nextRetryAt: number | null;
  lastError: string | null;
  status: OutboxEntry['status'];
};

function mapOutboxRow(row: OutboxRow): OutboxEntry {
  return {
    ...row,
    nextRetryAt: row.nextRetryAt ?? undefined,
    entityType: row.entityType ?? undefined,
    recordId: row.recordId ?? undefined,
    dependencies: JSON.parse(row.dependencies) as string[],
    baseUpdatedAt: row.baseUpdatedAt ?? undefined,
    deviceId: row.deviceId ?? undefined,
    lastError: row.lastError ?? undefined,
  };
}

export async function getLocalSyncStatus(userId: string): Promise<LocalSyncStatus> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const counts = db.getFirstSync<{
    pending: number;
    syncing: number;
    failed: number;
    conflicts: number;
  }>(
    `SELECT
       SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN status = 'syncing' THEN 1 ELSE 0 END) AS syncing,
       SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
       SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
     FROM outbox
     WHERE userId = ? AND status IN ('pending', 'syncing', 'failed', 'conflict')`,
    userId,
  );
  const state = db.getFirstSync<{ lastSyncedAt: number | null }>(
    'SELECT lastSyncedAt FROM syncState WHERE userId = ?',
    userId,
  );
  return {
    pending: counts?.pending ?? 0,
    syncing: counts?.syncing ?? 0,
    failed: counts?.failed ?? 0,
    conflicts: counts?.conflicts ?? 0,
    lastSyncedAt: state?.lastSyncedAt ?? null,
    accountBalancesPending: accountBalancesPending(db, userId),
  };
}

export async function listOutbox(userId: string): Promise<OutboxEntry[]> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const rows = db.getAllSync<OutboxRow>(
    'SELECT * FROM outbox WHERE userId = ? ORDER BY createdAt, localId',
    userId,
  );
  return rows.map(mapOutboxRow);
}

export async function listActiveOutbox(
  userId: string,
  statuses: readonly OutboxEntry['status'][] = ACTIVE_OUTBOX_STATUSES,
): Promise<OutboxEntry[]> {
  requireUser(userId);
  if (statuses.length === 0) return [];
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const placeholders = statuses.map(() => '?').join(', ');
  const rows = db.getAllSync<OutboxRow>(
    `SELECT * FROM outbox
     WHERE userId = ? AND status IN (${placeholders})
     ORDER BY createdAt, localId`,
    userId,
    ...statuses,
  );
  return rows.map(mapOutboxRow);
}

export async function getOutboxEntry(userId: string, localId: string): Promise<OutboxEntry | null> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const row = db.getFirstSync<OutboxRow>(
    'SELECT * FROM outbox WHERE userId = ? AND localId = ?',
    userId,
    localId,
  );
  return row ? mapOutboxRow(row) : null;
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
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  let deleted = 0;
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT OR IGNORE INTO localMetadata (userId, key, value)
       SELECT userId, ? || clientMutationId, operation
       FROM outbox
       WHERE userId = ? AND status = 'synced' AND clientMutationId <> '' AND createdAt < ?`,
      ACKNOWLEDGED_MUTATION_PREFIX,
      userId,
      cutoff,
    );
    const expired = db.runSync(
      `DELETE FROM outbox
       WHERE userId = ? AND status = 'synced' AND createdAt < ?`,
      userId,
      cutoff,
    );
    deleted += Number(expired.changes ?? 0);
    db.runSync(
      `INSERT OR IGNORE INTO localMetadata (userId, key, value)
       SELECT userId, ? || clientMutationId, operation
       FROM outbox
       WHERE userId = ? AND status = 'synced' AND clientMutationId <> ''
         AND localId NOT IN (
           SELECT localId FROM outbox
           WHERE userId = ? AND status = 'synced'
           ORDER BY createdAt DESC, localId DESC
           LIMIT ?
         )`,
      ACKNOWLEDGED_MUTATION_PREFIX,
      userId,
      userId,
      maxRetained,
    );
    const excess = db.runSync(
      `DELETE FROM outbox
       WHERE userId = ? AND status = 'synced'
         AND localId NOT IN (
           SELECT localId FROM outbox
           WHERE userId = ? AND status = 'synced'
           ORDER BY createdAt DESC, localId DESC
           LIMIT ?
         )`,
      userId,
      userId,
      maxRetained,
    );
    deleted += Number(excess.changes ?? 0);
  });
  if (deleted > 0) await persistLocalDatabase();
  return deleted;
}

export async function getMappedCloudId(
  userId: string,
  type: LocalEntity,
  localId: string,
): Promise<string | null> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  return (
    db.getFirstSync<{ cloudId: string }>(
      'SELECT cloudId FROM idMappings WHERE userId = ? AND entityType = ? AND localId = ?',
      userId,
      type,
      localId,
    )?.cloudId ?? null
  );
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
  resolvedAt: number | null;
};

export async function readConflicts(
  userId: string,
  options: { includeResolved?: boolean } = {},
): Promise<LocalConflict[]> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const includeResolved = options.includeResolved ?? true;
  const sql = includeResolved
    ? 'SELECT * FROM conflicts WHERE userId = ? ORDER BY createdAt DESC'
    : 'SELECT * FROM conflicts WHERE userId = ? AND resolvedAt IS NULL ORDER BY createdAt DESC';
  const rows = db.getAllSync<{
    id: string;
    entityType: LocalEntity;
    recordId: string;
    localPayload: string;
    cloudPayload: string;
    localUpdatedAt: number;
    cloudUpdatedAt: number;
    createdAt: number;
    resolvedAt: number | null;
  }>(sql, userId);
  return rows.map((row) => ({
    id: row.id,
    entityType: row.entityType,
    recordId: row.recordId,
    localRecord: decode<LocalRecord>(row.localPayload),
    cloudRecord: decode<LocalRecord>(row.cloudPayload),
    localUpdatedAt: row.localUpdatedAt,
    cloudUpdatedAt: row.cloudUpdatedAt,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
  }));
}

export async function resolveConflict(
  userId: string,
  conflictId: string,
  winner: 'local' | 'cloud',
): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const scopes = new Set<LocalChangeScope>(['syncStatus']);
  db.withTransactionSync(() => {
    const conflict = db.getFirstSync<{
      entityType: LocalEntity;
      recordId: string;
      localPayload: string;
      cloudPayload: string;
      resolvedAt: number | null;
    }>('SELECT * FROM conflicts WHERE userId = ? AND id = ?', userId, conflictId);
    if (!conflict) throw new Error('CONFLICT_NOT_FOUND');
    if (conflict.resolvedAt !== null) throw new Error('CONFLICT_ALREADY_RESOLVED');
    scopes.add(conflict.entityType);
    if (winner === 'cloud' && conflict.entityType === 'category') {
      const archives = db.getAllSync<{ localId: string }>(
        `SELECT localId FROM outbox WHERE userId = ? AND entityType = 'category'
         AND recordId = ? AND status = 'conflict' AND operation = 'category.archive'`,
        userId,
        conflict.recordId,
      );
      for (const { localId } of archives) {
        if (undoCategoryArchiveTransactions(db, userId, localId)) scopes.add('transaction');
      }
    }
    const chosen = decode<LocalRecord>(
      winner === 'local' ? conflict.localPayload : conflict.cloudPayload,
    );
    const cloudRecord = decode<LocalRecord>(conflict.cloudPayload);
    const cloudKey = lastCloudKey(conflict.entityType, conflict.recordId);
    const savedCloud = readMetadata(db, userId, cloudKey);
    const latestCloud = savedCloud ? decode<LocalRecord | null>(savedCloud) : cloudRecord;
    const replacement =
      conflict.entityType === 'account' && latestCloud
        ? mergeAccountBalance(chosen, latestCloud, true)
        : chosen;
    if (winner === 'cloud') delete replacement.clientUpdatedAt;
    putRecord(db, userId, conflict.entityType, { ...replacement, id: conflict.recordId });
    if (
      winner === 'local' &&
      (conflict.entityType === 'transaction' || conflict.entityType === 'account')
    ) {
      writeMetadata(db, userId, cloudKey, encode(latestCloud));
    } else {
      deleteMetadata(db, userId, cloudKey);
    }
    db.runSync(
      'UPDATE conflicts SET resolvedAt = ? WHERE userId = ? AND id = ?',
      Date.now(),
      userId,
      conflictId,
    );
    if (winner === 'local' && typeof cloudRecord.version === 'number') {
      const conflictEntries = db.getAllSync<{ localId: string; payload: string }>(
        `SELECT localId, payload FROM outbox
         WHERE userId = ? AND entityType = ? AND recordId = ? AND status = 'conflict'`,
        userId,
        conflict.entityType,
        conflict.recordId,
      );
      for (const entry of conflictEntries) {
        try {
          const parsed = decode<Record<string, unknown>>(entry.payload);
          if (typeof parsed.expectedVersion === 'number') {
            db.runSync(
              'UPDATE outbox SET payload = ? WHERE userId = ? AND localId = ?',
              encode({ ...parsed, expectedVersion: cloudRecord.version }),
              userId,
              entry.localId,
            );
          }
        } catch {
          /* Leave non-object payloads untouched. */
        }
      }
    }
    db.runSync(
      `UPDATE outbox SET status = ?, lastError = NULL, nextRetryAt = NULL
       WHERE userId = ? AND entityType = ? AND recordId = ? AND status = 'conflict'`,
      winner === 'local' ? 'pending' : 'synced',
      userId,
      conflict.entityType,
      conflict.recordId,
    );
  });
  await persistLocalDatabase();
  notify(userId, scopes);
}

// Device-generated reminders are kept in the same inbox but never placed in the cloud outbox.
// Their deterministic IDs make resume/restart reconciliation idempotent.
export async function putLocalNotification(
  userId: string,
  eventKey: string,
  record: LocalRecord,
): Promise<void> {
  requireUser(userId);
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const id = `local:${eventKey}`;
  const result = db.runSync(
    'INSERT OR IGNORE INTO notifications (userId, id, createdAt, payload) VALUES (?, ?, ?, ?)',
    userId,
    id,
    Number(record.createdAt),
    encode({ ...record, id, eventKey }),
  );
  await persistLocalDatabase();
  if (result.changes > 0) notify(userId, ['notification']);
}

/**
 * Changes a device-only reminder in place: `readAt: null` marks it unread, `deletedAt` hides it.
 * Deleted reminders keep their row so reconciliation (INSERT OR IGNORE) never brings them back.
 */
export async function updateDeviceNotification(
  userId: string,
  id: string,
  patch: { readAt?: number | null; deletedAt?: number },
): Promise<void> {
  requireUser(userId);
  if (!id.startsWith('local:')) throw new Error('NOT_DEVICE_NOTIFICATION');
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const row = db.getFirstSync<{ payload: string }>(
    'SELECT payload FROM notifications WHERE userId = ? AND id = ?',
    userId,
    id,
  );
  if (!row) throw new Error('NOTIFICATION_NOT_FOUND');
  const record = { ...decode<LocalRecord>(row.payload) };
  if (patch.readAt === null) delete record.readAt;
  else if (patch.readAt !== undefined) record.readAt = patch.readAt;
  if (patch.deletedAt !== undefined) record.deletedAt = patch.deletedAt;
  db.runSync(
    'UPDATE notifications SET payload = ? WHERE userId = ? AND id = ?',
    encode(record),
    userId,
    id,
  );
  await persistLocalDatabase();
  notify(userId, ['notification']);
}

export async function markDeviceNotificationRead(userId: string, id: string): Promise<void> {
  requireUser(userId);
  if (!id.startsWith('local:')) throw new Error('NOT_DEVICE_NOTIFICATION');
  await initializeLocalDatabase();
  const db = await getLocalDatabase();
  const row = db.getFirstSync<{ payload: string }>(
    'SELECT payload FROM notifications WHERE userId = ? AND id = ?',
    userId,
    id,
  );
  if (!row) throw new Error('NOTIFICATION_NOT_FOUND');
  const record = decode<LocalRecord>(row.payload);
  if (record.readAt !== undefined) return;
  db.runSync(
    'UPDATE notifications SET payload = ? WHERE userId = ? AND id = ?',
    encode({ ...record, readAt: Date.now() }),
    userId,
    id,
  );
  await persistLocalDatabase();
  notify(userId, ['notification']);
}
