/**
 * Controlled personal transaction itemization from authorized GET /transactions/{id}.
 * These are embedded ledger line items, NOT receipt OCR or file-derived content.
 * The adapter must enforce current provider scope and bind its read generation to the
 * exact viewer/profile/connection/grant/selected transaction; no broad or stale fallback.
 */
import { MAX_LINE_ITEMS, MAX_LINE_ITEM_TITLE } from '@convex/splits/domain';

type Stamp = Readonly<{ scopeKey: string; generation: string }>;
type Scope =
  | Readonly<{ kind: 'all-accounts'; accountIds?: never }>
  | Readonly<{ kind: 'selected-account'; accountIds: readonly string[] }>;
type Selection = Readonly<{ transactionId: string; accountId: string; currency: string }>;

export type PersonalItemContext = Readonly<{
  proof: 'verified-provider-account-grant';
  connection: 'connected';
  providerSubjectId: string;
  grantReceiptId: string;
  checkedAtMs: number;
  validUntilMs: number;
  displayStamp: Stamp;
  scopes: readonly string[];
  scope: Scope;
  selection: Selection | null;
}>;

type ReadIdentity = Readonly<{
  source: 'finapp-rest-get-personal-transaction';
  connection: 'connected';
  scope: 'all-accounts';
  providerSubjectId: string;
  grantReceiptId: string;
  displayStamp: Stamp;
  /** Exact transaction id from the actual request path, not from a cached list row. */
  requestTransactionId: string;
}>;

export type PersonalItemSnapshot = ReadIdentity &
  (
    | Readonly<{ status: 'loading' | 'error' }>
    | Readonly<{
        status: 'ready' | 'partial';
        coverage: 'whole-detail-response' | 'partial' | 'unknown';
        freshness:
          | Readonly<{ status: 'fresh'; asOfMs: number; validUntilMs: number }>
          | Readonly<{ status: 'stale' | 'unknown' }>;
        data: unknown;
      }>
  );

type TransactionType = 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';
type PostingStatus = 'pending' | 'posted' | 'voided';

export type PersonalItemRow = Readonly<{
  /** One observation's display position, never a persisted item id. */
  displayKey: string;
  title: string;
  /** Total for this line, not unit price or signed spending. */
  lineTotalMinor: bigint;
  quantity: number | null;
}>;

export type PersonalItemModel = Readonly<{
  scope: 'verified-all-accounts' | null;
  status: 'ready' | 'not-itemized' | 'partial' | 'loading' | 'unavailable' | 'unselected';
  reason: string | null;
  coverage: 'returned-detail-only' | 'unknown';
  asOfMs: number | null;
  transaction: Readonly<{
    currency: string;
    declaredAmountMinor: bigint;
    type: TransactionType;
    postingStatus: PostingStatus;
  }> | null;
  rows: readonly PersonalItemRow[];
  /** Only when all explicitly returned nonempty line items reconcile to the declared amount. */
  reconciledLineTotalMinor: bigint | null;
  /** Whole detail omits items for an unitemized transaction; this is not receipt absence. */
  itemization: 'reconciled' | 'provider-omitted-items' | 'provider-empty-array' | 'unverified';
  unsupported: readonly ['receipt-content-or-linkage', 'unit-prices', 'participant-allocations', 'tags-and-refund-source', 'writes'];
}>;

const MAX_INT64 = 9_223_372_036_854_775_807n;
const MAX_TIME = 8_640_000_000_000;
const INVALID = Symbol('invalid');
const ABSENT = Symbol('absent');
const unsupported = Object.freeze([
  'receipt-content-or-linkage', 'unit-prices', 'participant-allocations', 'tags-and-refund-source', 'writes',
] as const);

function record(value: unknown): value is Record<string, unknown> {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  } catch { return false; }
}

/** Preserve actual own-property absence separately from an own undefined or accessor. */
function exactOwn(value: object, key: string): unknown {
  try {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d) return ABSENT;
    return d.enumerable && Object.prototype.hasOwnProperty.call(d, 'value') ? d.value : INVALID;
  } catch { return INVALID; }
}
function own(value: object, key: string): unknown {
  const field = exactOwn(value, key);
  return field === ABSENT ? undefined : field;
}

function dense(value: unknown, max: number): unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
    const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > max ||
      Reflect.ownKeys(value).length !== length + 1) return null;
    const rows: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const row = own(value, String(i));
      if (row === INVALID || row === undefined) return null;
      rows.push(row);
    }
    return rows;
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
function currency(value: unknown): value is string {
  return typeof value === 'string' && value.length === 3 && !/[^A-Z]/.test(value);
}
function time(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIME;
}
function amount(value: unknown): bigint | null {
  if (typeof value !== 'string' || value.length > 19 || !value.length || value[0] === '0' ||
    /[^0-9]/.test(value)) return null;
  const exact = BigInt(value);
  return exact <= MAX_INT64 ? exact : null;
}

function stampOf(value: unknown): Stamp | null {
  if (!record(value)) return null;
  const scopeKey = own(value, 'scopeKey'), generation = own(value, 'generation');
  return text(scopeKey) && text(generation) ? { scopeKey, generation } : null;
}
function sameStamp(expected: Stamp, raw: unknown): boolean {
  const stamp = stampOf(raw);
  return stamp !== null && stamp.scopeKey === expected.scopeKey && stamp.generation === expected.generation;
}
function scopeOf(raw: unknown): Scope | null {
  if (!record(raw) || own(raw, 'accountId') !== undefined) return null;
  const kind = own(raw, 'kind'), accountIds = own(raw, 'accountIds');
  if (kind === 'all-accounts' && accountIds === undefined) return { kind };
  if (kind !== 'selected-account') return null;
  const keys = dense(accountIds, 1000);
  return keys?.length && keys.every(id) && new Set(keys).size === keys.length ? { kind, accountIds: keys } : null;
}
function selectionOf(raw: unknown): Selection | null {
  if (!record(raw)) return null;
  const transactionId = own(raw, 'transactionId'), accountId = own(raw, 'accountId'), code = own(raw, 'currency');
  return id(transactionId) && id(accountId) && currency(code) ? { transactionId, accountId, currency: code } : null;
}
function contextOf(raw: unknown, nowMs: number): (PersonalItemContext & { selectionInvalid: boolean }) | null {
  if (!record(raw) || own(raw, 'proof') !== 'verified-provider-account-grant' ||
    own(raw, 'connection') !== 'connected') return null;
  const checkedAtMs = own(raw, 'checkedAtMs'), validUntilMs = own(raw, 'validUntilMs');
  const providerSubjectId = own(raw, 'providerSubjectId'), grantReceiptId = own(raw, 'grantReceiptId');
  const displayStamp = stampOf(own(raw, 'displayStamp')), scope = scopeOf(own(raw, 'scope'));
  const scopes = dense(own(raw, 'scopes'), 100);
  if (!time(checkedAtMs) || !time(validUntilMs) || checkedAtMs > nowMs || nowMs >= validUntilMs ||
    !id(providerSubjectId) || !text(grantReceiptId) || !displayStamp || !scope ||
    !scopes || !scopes.every((value): value is string => text(value)) ||
    new Set(scopes).size !== scopes.length) return null;
  const rawSelection = own(raw, 'selection'), selection = selectionOf(rawSelection);
  return { proof: 'verified-provider-account-grant', connection: 'connected', checkedAtMs,
    validUntilMs, providerSubjectId, grantReceiptId, displayStamp, scope, scopes,
    selection, selectionInvalid: rawSelection !== null && selection === null };
}
function txType(value: unknown): value is TransactionType {
  return value === 'expense' || value === 'income' || value === 'transfer' || value === 'refund' || value === 'adjustment';
}
function posting(value: unknown): value is PostingStatus {
  return value === 'posted' || value === 'pending' || value === 'voided';
}
function hidden(reason: string, scope: PersonalItemModel['scope'] = null,
  status: 'loading' | 'unavailable' | 'unselected' = 'unavailable'): PersonalItemModel {
  return { scope, status, reason, coverage: 'unknown', asOfMs: null, transaction: null, rows: [],
    reconciledLineTotalMinor: null, itemization: 'unverified', unsupported };
}

export function buildPersonalItemModel(expected: unknown, raw: unknown, nowMs: number): PersonalItemModel {
  const context = time(nowMs) ? contextOf(expected, nowMs) : null;
  if (!context) return hidden('unverified-provider-grant');
  if (context.scope.kind !== 'all-accounts') return hidden('selected-account-itemization-not-supported');
  if (!context.scopes.includes('transactions:read') && !context.scopes.includes('transactions:write'))
    return hidden('transactions-read-scope-not-granted');
  const scope = 'verified-all-accounts';
  if (context.selectionInvalid) return hidden('invalid-selection', scope);
  const selected = context.selection;
  if (!selected) return hidden('unselected', scope, 'unselected');
  const stop = (reason: string, status: 'loading' | 'unavailable' = 'unavailable') => hidden(reason, scope, status);
  if (!record(raw) || own(raw, 'source') !== 'finapp-rest-get-personal-transaction' ||
    own(raw, 'connection') !== 'connected' || own(raw, 'scope') !== 'all-accounts' ||
    own(raw, 'providerSubjectId') !== context.providerSubjectId ||
    own(raw, 'grantReceiptId') !== context.grantReceiptId ||
    !sameStamp(context.displayStamp, own(raw, 'displayStamp')) ||
    own(raw, 'requestTransactionId') !== selected.transactionId) return stop('scope-or-route-mismatch');

  const status = own(raw, 'status');
  if (status === 'loading') return stop('loading', 'loading');
  if (status === 'partial') return stop('detail-coverage-not-verified');
  if (status !== 'ready') return stop('observation-unavailable');
  const freshness = own(raw, 'freshness');
  if (!record(freshness)) return stop('unknown-freshness');
  const freshnessStatus = own(freshness, 'status');
  if (freshnessStatus === 'stale') return stop('stale-observation');
  if (freshnessStatus !== 'fresh') return stop('unknown-freshness');
  const asOfMs = own(freshness, 'asOfMs'), validUntilMs = own(freshness, 'validUntilMs');
  if (!time(asOfMs) || !time(validUntilMs) || asOfMs > nowMs ||
    asOfMs < context.checkedAtMs || validUntilMs <= asOfMs) return stop('unknown-freshness');
  if (nowMs >= validUntilMs) return stop('stale-observation');
  if (own(raw, 'coverage') !== 'whole-detail-response' ||
    exactOwn(raw, 'hasMore') !== ABSENT || exactOwn(raw, 'nextCursor') !== ABSENT)
    return stop('detail-coverage-not-verified');
  const data = own(raw, 'data');
  if (!record(data)) return stop('personal-owner-detail-not-corroborated');
  // An item envelope from the exact detail route is not a cursor-paginated list.
  if (exactOwn(data, 'hasMore') !== ABSENT || exactOwn(data, 'nextCursor') !== ABSENT)
    return stop('detail-coverage-not-verified');
  if (own(data, 'id') !== selected.transactionId ||
    own(data, 'createdById') !== context.providerSubjectId || own(data, 'group') !== null ||
    exactOwn(data, 'groupId') !== ABSENT || own(data, 'deleted') !== false ||
    own(data, 'accountId') !== selected.accountId || own(data, 'currency') !== selected.currency)
    return stop('personal-owner-detail-not-corroborated');
  const items = exactOwn(data, 'items');
  // REST JSON omits undefined properties. A present own undefined cannot attest
  // provider omission even on an envelope marked as whole.
  if (items === undefined) return stop('detail-item-field-not-json');
  const declaredAmountMinor = amount(own(data, 'amountMinor'));
  const type = own(data, 'type'), postingStatus = own(data, 'status');
  if (declaredAmountMinor === null || !txType(type) || !posting(postingStatus))
    return stop('transaction-metadata-invalid');
  const transaction = { currency: selected.currency, declaredAmountMinor, type, postingStatus };
  const base = { scope, coverage: 'returned-detail-only', asOfMs, transaction, unsupported } as const;
  function partial(reason: string): PersonalItemModel {
    return { ...base, reason, status: 'partial', rows: [], reconciledLineTotalMinor: null, itemization: 'unverified' };
  }
  if (items === ABSENT) {
    return { ...base, status: 'not-itemized', reason: null, rows: [],
      reconciledLineTotalMinor: null, itemization: 'provider-omitted-items' };
  }
  const stored = dense(items, MAX_LINE_ITEMS);
  if (!stored) return partial('itemization-invalid');
  if (!stored.length) {
    return { ...base, status: 'not-itemized', reason: null, rows: [],
      reconciledLineTotalMinor: null, itemization: 'provider-empty-array' };
  }
  const seen = new Set<string>();
  const rows: PersonalItemRow[] = [];
  let total = 0n;
  for (let index = 0; index < stored.length; index++) {
    const item = stored[index];
    if (!record(item) || own(item, 'currency') !== undefined) return partial('itemization-invalid');
    const itemId = own(item, 'id'), title = own(item, 'title'), rawQuantity = own(item, 'quantity');
    if (!text(itemId, 64) || seen.has(itemId) || !text(title, MAX_LINE_ITEM_TITLE) ||
      (rawQuantity !== undefined && (typeof rawQuantity !== 'number' || !Number.isSafeInteger(rawQuantity) || rawQuantity <= 0)))
      return partial('itemization-invalid');
    seen.add(itemId);
    const lineTotalMinor = amount(own(item, 'amountMinor'));
    if (lineTotalMinor === null) return partial('itemization-invalid');
    total += lineTotalMinor;
    rows.push({ displayKey: 'line-' + index, title, lineTotalMinor,
      quantity: typeof rawQuantity === 'number' ? rawQuantity : null });
  }
  if (total !== declaredAmountMinor) return partial('item-totals-do-not-reconcile');
  return { ...base, status: 'ready', reason: null, rows, reconciledLineTotalMinor: total, itemization: 'reconciled' };
}
