/**
 * Metadata-only controlled model of actual FinApp receipt GET responses.
 * The caller must provide an authorized, sanitized observation. Bind scopeKey to the exact
 * viewer/profile/connection/grant and target, and rotate generation on each committed read or
 * access/selection change, including A → B → A. Never fetch files here.
 * No bearer URL reading, local file paths, native upload queue, AI, or mutations.
 */
type Stamp = Readonly<{ scopeKey: string; generation: string }>;
type Lease = Readonly<{ checkedAtMs: number; validUntilMs: number }>;

type AccountScope =
  | Readonly<{ kind: 'all-accounts'; accountIds?: never }>
  | Readonly<{ kind: 'selected-account'; accountIds: readonly string[] }>;

export type ReceiptTarget =
  | Readonly<{ kind: 'personal-transaction'; transactionId: string; groupId?: never }>
  | Readonly<{ kind: 'group-expense'; transactionId: string; groupId: string }>;

type AccessBase = Lease & Readonly<{
  actorId: string;
  receiptId: string;
  grantReceiptId: string;
  displayStamp: Stamp;
  /** In addition to owner/membership, verify the exact nondeleted receipt-route target. */
  receiptEligibility: 'verified-current-nondeleted-receipt-route-target';
  deleted: false;
}>;
export type ReceiptTargetAccess = AccessBase &
  (
    | Readonly<{
        proof: 'verified-current-owner-visible-personal-transaction';
        target: Extract<ReceiptTarget, { kind: 'personal-transaction' }>;
      }>
    | Readonly<{
        proof: 'verified-current-group-member-visible-expense';
        target: Extract<ReceiptTarget, { kind: 'group-expense' }>;
      }>
  );

export type ReceiptMetadataContext = Lease & Readonly<{
  connection: 'connected';
  proof: 'verified-provider-account-grant';
  providerSubjectId: string;
  grantReceiptId: string;
  scope: AccountScope;
  displayStamp: Stamp;
  scopes: readonly string[];
  target: ReceiptTarget | null;
  /** Current provider receipt eligibility and visibility proof; not generic expense audit access or a UI assertion. */
  targetAccess: ReceiptTargetAccess | null;
}>;

type ReadIdentity = Readonly<{
  source: 'finapp-rest-transaction-receipts' | 'finapp-rest-expense-receipts';
  connection: 'connected';
  scope: 'all-accounts';
  actorId: string;
  grantReceiptId: string;
  accessReceiptId: string;
  displayStamp: Stamp;
  /** Exact requested transaction/expense path id and verified group binding. */
  target: ReceiptTarget;
}>;

export type ReceiptMetadataSnapshot = ReadIdentity &
  (
    | Readonly<{ status: 'loading' | 'error' }>
    | Readonly<{
        status: 'ready' | 'partial';
        freshness:
          | Readonly<{ status: 'fresh'; asOfMs: number; validUntilMs: number }>
          | Readonly<{ status: 'stale' | 'unknown' }>;
        /**
         * A same-read REST array projection, no cursor/count. The adapter must remove URL and
         * owner/write fields before delivering data to any ordinary portable cache or view.
         */
        coverage: 'whole-returned-array' | 'partial' | 'unknown';
        rows: readonly Readonly<{ displayStamp: Stamp; data: unknown }>[];
      }>
  );

type MimeType =
  | 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'image/heif' | 'image/gif'
  | 'application/pdf';

type NumberField =
  | Readonly<{ status: 'reported'; value: number }>
  | Readonly<{ status: 'reported-zero'; value: 0 }>
  | Readonly<{ status: 'missing' | 'invalid'; value: null }>;

export type ReceiptMetadataRow = Readonly<{
  /** Presentation-local only; never a receipt or storage ID and never a mutation/download target. */
  displayKey: string;
  mimeType: MimeType | null;
  kind: 'image' | 'pdf' | 'unknown';
  sizeBytes: NumberField;
  createdAtMs: NumberField;
}>;

export type ReceiptMetadataModel = Readonly<{
  scope: 'verified-all-accounts' | null;
  targetKind: ReceiptTarget['kind'] | null;
  status: 'ready' | 'empty' | 'partial' | 'loading' | 'unavailable' | 'unselected';
  reason: string | null;
  coverage: 'returned-result-only' | 'partial' | 'unknown';
  asOfMs: number | null;
  rows: readonly ReceiptMetadataRow[];
  /** Actual upstream reads take at most 2 * maxPerTransaction; no total or next cursor. */
  resultLimit: 20;
  underlyingAttachmentCount: null;
  contentAvailability: 'not-assessed';
  /** No image/PDF retrieval, preview/download, OCR, file names or write permissions inferred. */
  unsupported: readonly [
    'preview', 'download', 'file-name', 'file-content', 'receipt-line-items', 'write-or-remove',
  ];
}>;

const MAX_TIME = 8_640_000_000_000;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_RETURNED = 20;
const INVALID = Symbol('invalid');
const unsupported = Object.freeze([
  'preview', 'download', 'file-name', 'file-content', 'receipt-line-items', 'write-or-remove',
] as const);

function record(value: unknown): value is Record<string, unknown> {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch { return false; }
}

function own(value: object, key: string): unknown {
  try {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field) return undefined;
    return field.enumerable && Object.prototype.hasOwnProperty.call(field, 'value') ? field.value : INVALID;
  } catch { return INVALID; }
}

function dense(value: unknown, maximum: number): unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
    const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > maximum ||
      Reflect.ownKeys(value).length !== length + 1) return null;
    const items: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const cell = own(value, String(i));
      if (cell === undefined || cell === INVALID) return null;
      items.push(cell);
    }
    return items;
  } catch { return null; }
}

function text(value: unknown, max = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value === value.trim() && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}

function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 &&
    !/[^A-Za-z0-9_-]/.test(value);
}

function time(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIME;
}

function lease(raw: Record<string, unknown>, nowMs: number): Lease | null {
  const checkedAtMs = own(raw, 'checkedAtMs'), validUntilMs = own(raw, 'validUntilMs');
  return time(checkedAtMs) && time(validUntilMs) && checkedAtMs <= nowMs && nowMs < validUntilMs
    ? { checkedAtMs, validUntilMs } : null;
}

function stampOf(raw: unknown): Stamp | null {
  if (!record(raw)) return null;
  const scopeKey = own(raw, 'scopeKey'), generation = own(raw, 'generation');
  return text(scopeKey) && text(generation) ? { scopeKey, generation } : null;
}

function sameStamp(expected: Stamp, raw: unknown): boolean {
  const stamp = stampOf(raw);
  return stamp !== null && stamp.scopeKey === expected.scopeKey && stamp.generation === expected.generation;
}

function scopeOf(raw: unknown): AccountScope | null {
  if (!record(raw) || own(raw, 'accountId') !== undefined) return null;
  const kind = own(raw, 'kind'), accountIds = own(raw, 'accountIds');
  if (kind === 'all-accounts' && accountIds === undefined) return { kind };
  if (kind !== 'selected-account') return null;
  const ids = dense(accountIds, 1000);
  return ids?.length && ids.every(id) && new Set(ids).size === ids.length ? { kind, accountIds: ids } : null;
}

function targetOf(raw: unknown): ReceiptTarget | null {
  if (!record(raw)) return null;
  const kind = own(raw, 'kind'), transactionId = own(raw, 'transactionId'), groupId = own(raw, 'groupId');
  if (!id(transactionId)) return null;
  if (kind === 'personal-transaction' && groupId === undefined) return { kind, transactionId };
  if (kind === 'group-expense' && id(groupId)) return { kind, transactionId, groupId };
  return null;
}

function sameTarget(a: ReceiptTarget, b: ReceiptTarget): boolean {
  return a.kind === b.kind && a.transactionId === b.transactionId && a.groupId === b.groupId;
}

type VerifiedContext = Omit<ReceiptMetadataContext, 'targetAccess' | 'target'> &
  Readonly<{ target: ReceiptTarget | null; targetWasInvalid: boolean; access: unknown }>;

function contextOf(raw: unknown, nowMs: number): VerifiedContext | null {
  if (!record(raw) || own(raw, 'connection') !== 'connected' ||
    own(raw, 'proof') !== 'verified-provider-account-grant') return null;
  const checked = lease(raw, nowMs);
  const providerSubjectId = own(raw, 'providerSubjectId'), grantReceiptId = own(raw, 'grantReceiptId');
  const scope = scopeOf(own(raw, 'scope')), displayStamp = stampOf(own(raw, 'displayStamp'));
  const scopes = dense(own(raw, 'scopes'), 100);
  if (!checked || !id(providerSubjectId) || !text(grantReceiptId) || !scope || !displayStamp ||
    !scopes || !scopes.every((entry): entry is string => text(entry)) ||
    new Set(scopes).size !== scopes.length) return null;
  const rawTarget = own(raw, 'target');
  const target = targetOf(rawTarget);
  return { ...checked, connection: 'connected', proof: 'verified-provider-account-grant',
    providerSubjectId, grantReceiptId, scope, displayStamp, scopes,
    target, targetWasInvalid: rawTarget !== null && target === null, access: own(raw, 'targetAccess') };
}

function accessOf(context: VerifiedContext, target: ReceiptTarget, nowMs: number): Readonly<Lease & { receiptId: string }> | null {
  const raw = context.access;
  if (!record(raw) || own(raw, 'actorId') !== context.providerSubjectId ||
    own(raw, 'grantReceiptId') !== context.grantReceiptId ||
    !sameStamp(context.displayStamp, own(raw, 'displayStamp')) ||
    own(raw, 'receiptEligibility') !== 'verified-current-nondeleted-receipt-route-target' ||
    own(raw, 'deleted') !== false) return null;
  const proof = own(raw, 'proof');
  // A deleted group expense can remain readable for audit, but is not a receipt
  // target. Receipt eligibility and an explicit nondeleted fact are independent
  // requirements, not inferred from the current visibility/membership proof.
  // The expense route also requires current membership even for its owner.
  if (target.kind === 'personal-transaction'
    ? proof !== 'verified-current-owner-visible-personal-transaction'
    : proof !== 'verified-current-group-member-visible-expense') return null;
  const observedTarget = targetOf(own(raw, 'target'));
  const current = lease(raw, nowMs), receiptId = own(raw, 'receiptId');
  if (!current || current.checkedAtMs < context.checkedAtMs || !text(receiptId) ||
    !observedTarget || !sameTarget(target, observedTarget)) return null;
  return { ...current, receiptId };
}

function allowed(context: VerifiedContext, target: ReceiptTarget): boolean {
  if (!context.scopes.includes('receipts:read')) return false;
  const resource = target.kind === 'personal-transaction' ? 'transactions' : 'splits';
  return context.scopes.includes(resource + ':read') || context.scopes.includes(resource + ':write');
}

function mimeOf(value: unknown): MimeType | null {
  switch (value) {
    case 'image/jpeg': case 'image/png': case 'image/webp': case 'image/heic':
    case 'image/heif': case 'image/gif': case 'application/pdf':
      return value;
    default: return null;
  }
}

function quantity(value: unknown, max: number): NumberField {
  if (value === undefined) return { status: 'missing', value: null };
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max)
    return { status: 'invalid', value: null };
  if (value === 0) return { status: 'reported-zero', value: 0 };
  return { status: 'reported', value };
}

const capabilities = {
  resultLimit: MAX_RETURNED,
  underlyingAttachmentCount: null,
  contentAvailability: 'not-assessed',
  unsupported,
} as const;

function hidden(reason: string, scope: ReceiptMetadataModel['scope'] = null,
  targetKind: ReceiptMetadataModel['targetKind'] = null,
  status: 'unavailable' | 'loading' | 'unselected' = 'unavailable'): ReceiptMetadataModel {
  return { scope, targetKind, status, reason, coverage: 'unknown', asOfMs: null, rows: [], ...capabilities };
}

export function buildReceiptMetadataModel(expected: unknown, raw: unknown, nowMs: number): ReceiptMetadataModel {
  const context = time(nowMs) ? contextOf(expected, nowMs) : null;
  if (!context) return hidden('unverified-current-provider-grant');
  if (context.scope.kind !== 'all-accounts') return hidden('selected-account-receipts-not-supported');
  const scope = 'verified-all-accounts';
  const target = context.target;
  if (context.targetWasInvalid) return hidden('invalid-receipt-target', scope);
  if (!target) return hidden('no-receipt-target', scope, null, 'unselected');
  if (!allowed(context, target)) return hidden('receipt-or-ledger-scope-not-granted');
  const access = accessOf(context, target, nowMs);
  if (!access) return hidden('current-target-access-not-verified', scope, target.kind);
  const stop = (reason: string, status: 'unavailable' | 'loading' = 'unavailable') =>
    hidden(reason, scope, target.kind, status);

  const source = target.kind === 'personal-transaction'
    ? 'finapp-rest-transaction-receipts' : 'finapp-rest-expense-receipts';
  if (!record(raw) || own(raw, 'source') !== source || own(raw, 'connection') !== 'connected' ||
    own(raw, 'scope') !== 'all-accounts' || own(raw, 'actorId') !== context.providerSubjectId ||
    own(raw, 'grantReceiptId') !== context.grantReceiptId || own(raw, 'accessReceiptId') !== access.receiptId ||
    !sameStamp(context.displayStamp, own(raw, 'displayStamp'))) return stop('scope-mismatch');
  const observedTarget = targetOf(own(raw, 'target'));
  if (!observedTarget || !sameTarget(target, observedTarget)) return stop('target-mismatch');
  const status = own(raw, 'status');
  if (status === 'loading') return stop('loading', 'loading');
  if (status !== 'ready' && status !== 'partial') return stop('observation-unavailable');

  const freshness = own(raw, 'freshness');
  if (!record(freshness)) return stop('unknown-freshness');
  const freshnessStatus = own(freshness, 'status');
  if (freshnessStatus === 'stale') return stop('stale-observation');
  if (freshnessStatus !== 'fresh') return stop('unknown-freshness');
  const asOfMs = own(freshness, 'asOfMs'), validUntilMs = own(freshness, 'validUntilMs');
  if (!time(asOfMs) || !time(validUntilMs) || asOfMs > nowMs ||
    asOfMs < access.checkedAtMs || validUntilMs <= asOfMs) return stop('unknown-freshness');
  if (nowMs >= validUntilMs) return stop('stale-observation');

  const observedCoverage = own(raw, 'coverage');
  if (observedCoverage !== 'whole-returned-array' && observedCoverage !== 'partial' && observedCoverage !== 'unknown')
    return stop('invalid-observation');
  // This actual REST operation is an item envelope containing an array, not a cursor-paged list.
  if (own(raw, 'hasMore') !== undefined || own(raw, 'nextCursor') !== undefined) return stop('invalid-observation');
  const batch = dense(own(raw, 'rows'), MAX_RETURNED);
  if (!batch) return stop('invalid-observation');
  const seen = new Set<string>(), rows = new Map<string, ReceiptMetadataRow>();
  let incomplete = false;
  for (let index = 0; index < batch.length; index++) {
    const wrapper = batch[index];
    if (!record(wrapper) || !sameStamp(context.displayStamp, own(wrapper, 'displayStamp'))) {
      incomplete = true;
      continue;
    }
    const data = own(wrapper, 'data');
    if (!record(data)) { incomplete = true; continue; }
    const receiptId = own(data, 'id');
    if (!id(receiptId) || seen.has(receiptId)) {
      if (id(receiptId)) rows.delete(receiptId);
      incomplete = true;
      continue;
    }
    seen.add(receiptId);
    // Read only these four data descriptors. In particular never read url, canRemove,
    // storageId, transactionId, ownerId, previews, file names or attached text.
    const mimeType = mimeOf(own(data, 'mimeType'));
    const sizeBytes = quantity(own(data, 'size'), MAX_BYTES);
    const createdAtMs = quantity(own(data, 'createdAt'), asOfMs);
    if (mimeType === null || sizeBytes.status !== 'reported' || createdAtMs.status !== 'reported') incomplete = true;
    // This id is a current observation-local position, not the source receipt ID.
    rows.set(receiptId, { displayKey: 'receipt-metadata-' + index,
      mimeType, kind: mimeType === null ? 'unknown' : mimeType === 'application/pdf' ? 'pdf' : 'image',
      sizeBytes, createdAtMs });
  }
  const capped = batch.length === MAX_RETURNED;
  const completeReturned = observedCoverage === 'whole-returned-array' && !incomplete && !capped && status === 'ready';
  return {
    scope, targetKind: target.kind, asOfMs,
    status: completeReturned ? (rows.size ? 'ready' : 'empty') : 'partial',
    reason: completeReturned ? null : capped ? 'provider-result-cap-reached' : incomplete ? 'some-returned-metadata-invalid' : 'observation-not-complete',
    coverage: completeReturned ? 'returned-result-only' : observedCoverage === 'unknown' ? 'unknown' : 'partial',
    rows: [...rows.values()], ...capabilities,
  };
}
