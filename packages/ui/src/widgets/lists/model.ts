/**
 * Pure normal finance-list projection of the sanitized authenticated FinApp REST API.
 * No provider authorization, share-link resolution, native/MCP/AI, writes or network.
 * The trusted adapter binds scopeKey to actor/profile/connection/grant/current receipt;
 * generation rotates on every committed list/archive/permission change, including A→B→A.
 */
export type FinanceListStamp = Readonly<{ scopeKey: string; generation: string }>;
type Role = 'owner' | 'editor' | 'viewer';
type Directory = 'active' | 'archived';
export type FinanceListScope = Readonly<{
  accountLabel: string; directory: Directory; listId: string | null;
}> & (
  | { readonly kind: 'all-accounts'; readonly accountId?: never }
  | { readonly kind: 'selected-account'; readonly accountId: string }
);
export type ListAccessReceipt = Readonly<{
  proof: 'verified-current-active-list-access';
  receiptId: string;
  displayStamp: FinanceListStamp;
  listId: string;
  viewerUserId: string;
  role: Role;
  checkedAtMs: number;
  validUntilMs: number;
}>;
export type FinanceListContext = Readonly<{
  connection: 'connected';
  proof: 'verified-provider-account-grant';
  providerSubjectId: string;
  scope: FinanceListScope;
  displayStamp: FinanceListStamp;
  scopes: readonly string[];
  access: ListAccessReceipt | null;
}>;
type Freshness = Readonly<{ status: 'fresh' | 'stale' | 'unknown'; asOfMs?: number }>;
export type ListDirectorySnapshot = Readonly<{
  resource: 'lists';
  connection: 'connected';
  scope: FinanceListScope;
  displayStamp: FinanceListStamp;
  /** Actual /lists?archived=true/false binding, not the individual list lifecycle. */
  directory: Directory;
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'error';
  freshness: Freshness;
  coverage: 'complete' | 'page' | 'unknown';
  hasMore: boolean;
  rows: readonly Readonly<{ displayStamp: FinanceListStamp; data: unknown }>[];
}>;
export type OwnerPrivateItemProof = Readonly<{
  /** Only the trusted adapter may attest owner-only privateDetails was returned by the current sanitized GET. */
  proof: 'verified-owner-private-list-item-details';
  displayStamp: FinanceListStamp;
  /** Exact authorized detail read that returned this item, not merely its grant generation. */
  detailObservationId: string;
  accessReceiptId: string;
  listId: string;
  itemId: string;
  ownerUserId: string;
}>;
export type ListDetailSnapshot = Readonly<{
  resource: 'list-detail';
  connection: 'connected';
  scope: FinanceListScope;
  displayStamp: FinanceListStamp;
  listId: string;
  accessReceiptId: string;
  status: 'ready' | 'loading' | 'error';
  freshness: Freshness;
  /** Required for private fields: trusted adapter-assigned opaque ID unique to this successful GET /lists/{id}. */
  detailObservationId?: string;
  /** Detached metadata and items from ONE authorized /lists/{id} response, not native list data. */
  data: unknown;
  items: readonly Readonly<{ displayStamp: FinanceListStamp; data: unknown; privateDetailProof?: OwnerPrivateItemProof }>[];
  coverage: 'complete' | 'unknown';
}>;
type Coverage = 'complete-returned-result' | 'partial' | 'unknown';
type Observation<Row> = Readonly<{
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'unavailable';
  reason: string | null;
  coverage: Coverage;
  asOfMs: number | null;
  hasMore: boolean;
  rows: readonly Row[];
}>;
export type ListMetadata = Readonly<{
  id: string; name: string; description: string | null; icon: string | null; color: string | null;
  role: Role; updatedAt: number;
  /** Stored provider link count, NOT the number of visible rows or the number of transactions posted. */
  reportedLinkedCount: number | null;
}>;
export type ListDirectoryRow = ListMetadata & Readonly<{ shared: boolean | null }>;
type ItemType = 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';
export type VisibleListItem = Readonly<{
  /** Ephemeral display key for this observation only: never a transaction ID or mutation target. */
  displayKey: string;
  title: string;
  type: ItemType;
  currency: string;
  amountMinor: bigint;
  contributor: string;
  occurredAt: number | null;
  categoryName: string | null;
  categoryIcon: string | null;
  /** List DTO omits transaction posting status; no posted totals may be inferred. */
  postingStatus: 'unknown';
  privateDetails: Readonly<{ merchant: string | null; note: string | null }> | null;
  privateDetailsStatus: 'available-owner-private' | 'not-authorized-or-not-returned';
}>;
export type FinanceListModel = Readonly<{
  scope: Readonly<{ kind: 'all-accounts'; accountLabel: string; directory: Directory; listId: string | null }> | null;
  directory: Observation<ListDirectoryRow>;
  metadata: Observation<ListMetadata>;
  visibleItems: Observation<VisibleListItem>;
  /** Whole-directory source may cap owned/created lists before REST pagination. */
  directoryCompleteness: 'returned-provider-result-only';
  /** No public DTO proves a posting-filtered aggregate or underlying transaction details. */
  analytics: null;
}>;

const MAX_INT64 = 9223372036854775807n;
const MAX_TIME = 8_640_000_000_000;
const MAX_ROWS = 1000;
const INVALID = Symbol('invalid-field');
function record(value: unknown): value is Record<string, unknown> {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  } catch { return false; }
}
function own(value: object, key: PropertyKey): unknown {
  try {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d) return undefined;
    return d.enumerable && Object.prototype.hasOwnProperty.call(d, 'value') ? d.value : INVALID;
  } catch { return INVALID; }
}
function dense(value: unknown, max = MAX_ROWS): unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
    const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > max ||
      Reflect.ownKeys(value).length !== length + 1) return null;
    const out: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const d = Object.getOwnPropertyDescriptor(value, String(i));
      if (!d?.enumerable || !Object.prototype.hasOwnProperty.call(d, 'value')) return null;
      out.push(d.value);
    }
    return out;
  } catch { return null; }
}
function text(value: unknown, max = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value === value.trim() && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}
function longText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim().length > 0 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(value);
}
function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && !/[^A-Za-z0-9_-]/.test(value);
}
function role(value: unknown): value is Role { return value === 'owner' || value === 'editor' || value === 'viewer'; }
function currency(value: unknown): value is string {
  return typeof value === 'string' && value.length === 3 && !/[^A-Z]/.test(value);
}
function time(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIME;
}
function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function amount(value: unknown): bigint | null {
  if (typeof value !== 'bigint' && (typeof value !== 'string' || !value.length || value.length > 19 ||
    /[^0-9]/.test(value) || value[0] === '0')) return null;
  const exact = typeof value === 'bigint' ? value : BigInt(value);
  return exact > 0n && exact <= MAX_INT64 ? exact : null;
}
function itemType(value: unknown): value is ItemType {
  return value === 'expense' || value === 'income' || value === 'transfer' || value === 'refund' || value === 'adjustment';
}
function contributor(value: unknown): value is string {
  if (value === 'You') return true;
  if (typeof value !== 'string' || !value.startsWith('Contributor ')) return false;
  const digits = value.slice(12);
  return digits.length > 0 && digits.length <= 9 && digits[0] !== '0' && !/[^0-9]/.test(digits);
}
function positionKey(value: string): boolean {
  if (!value.startsWith('item-')) return false;
  const digits = value.slice(5);
  return digits.length > 0 && digits.length <= 9 && !/[^0-9]/.test(digits) &&
    (digits.length === 1 || digits[0] !== '0');
}
function stamp(value: unknown): FinanceListStamp | null {
  if (!record(value)) return null;
  const scopeKey = own(value, 'scopeKey'), generation = own(value, 'generation');
  return text(scopeKey) && text(generation) ? { scopeKey, generation } : null;
}
function sameStamp(a: FinanceListStamp, b: FinanceListStamp): boolean {
  return a.scopeKey === b.scopeKey && a.generation === b.generation;
}
function scopeOf(value: unknown): FinanceListScope | null {
  if (!record(value)) return null;
  const kind = own(value, 'kind'), accountId = own(value, 'accountId'), accountLabel = own(value, 'accountLabel');
  const directory = own(value, 'directory'), listId = own(value, 'listId');
  if (!text(accountLabel) || (directory !== 'active' && directory !== 'archived') || (listId !== null && !id(listId))) return null;
  const parsedListId = id(listId) ? listId : null;
  if (kind === 'all-accounts' && accountId === undefined) return { kind, accountLabel, directory, listId: parsedListId };
  if (kind === 'selected-account' && id(accountId)) return { kind, accountId, accountLabel, directory, listId: parsedListId };
  return null;
}
function sameScope(a: FinanceListScope, b: FinanceListScope): boolean {
  return a.kind === b.kind && a.accountId === b.accountId && a.accountLabel === b.accountLabel &&
    a.directory === b.directory && a.listId === b.listId;
}
function accessOf(value: unknown, scope: FinanceListScope, currentStamp: FinanceListStamp, viewer: string, nowMs: number): ListAccessReceipt | null {
  if (!scope.listId || !record(value) || own(value, 'proof') !== 'verified-current-active-list-access') return null;
  const receipt = own(value, 'receiptId'), receiptStamp = stamp(own(value, 'displayStamp')), accessRole = own(value, 'role');
  const checkedAtMs = own(value, 'checkedAtMs'), validUntilMs = own(value, 'validUntilMs');
  if (!text(receipt) || !receiptStamp || !sameStamp(currentStamp, receiptStamp) ||
    own(value, 'listId') !== scope.listId || own(value, 'viewerUserId') !== viewer || !role(accessRole) ||
    !time(checkedAtMs) || !time(validUntilMs) || checkedAtMs > nowMs || nowMs >= validUntilMs) return null;
  return { proof: 'verified-current-active-list-access', receiptId: receipt, displayStamp: receiptStamp,
    listId: scope.listId, viewerUserId: viewer, role: accessRole, checkedAtMs, validUntilMs };
}
function contextOf(value: unknown, nowMs: number): FinanceListContext | null {
  if (!record(value) || own(value, 'connection') !== 'connected' ||
    own(value, 'proof') !== 'verified-provider-account-grant') return null;
  const scope = scopeOf(own(value, 'scope')), currentStamp = stamp(own(value, 'displayStamp'));
  const providerSubjectId = own(value, 'providerSubjectId'), scopes = dense(own(value, 'scopes'), 100);
  if (!scope || !currentStamp || !id(providerSubjectId) || !scopes ||
    !scopes.every(item => text(item)) || new Set(scopes).size !== scopes.length) return null;
  return { connection: 'connected', proof: 'verified-provider-account-grant', providerSubjectId, scope,
    displayStamp: currentStamp, scopes: scopes as string[],
    access: accessOf(own(value, 'access'), scope, currentStamp, providerSubjectId, nowMs) };
}
function allowed(context: FinanceListContext, resource: 'lists' | 'transactions'): boolean {
  return context.scopes.includes(resource + ':read') || context.scopes.includes(resource + ':write');
}
function currentObservation(context: FinanceListContext, raw: Record<string, unknown>, resource: 'lists' | 'list-detail'): boolean {
  const scope = scopeOf(own(raw, 'scope')), sourceStamp = stamp(own(raw, 'displayStamp'));
  return own(raw, 'connection') === 'connected' && own(raw, 'resource') === resource &&
    scope !== null && sameScope(context.scope, scope) && sourceStamp !== null && sameStamp(context.displayStamp, sourceStamp);
}
function freshAt(value: unknown, nowMs: number): number | null {
  if (!record(value) || own(value, 'status') !== 'fresh') return null;
  const asOfMs = own(value, 'asOfMs');
  return time(asOfMs) && asOfMs <= nowMs ? asOfMs : null;
}
function unavailable<Row>(reason: string): Observation<Row> {
  return { status: 'unavailable', reason, coverage: 'unknown', asOfMs: null, hasMore: false, rows: [] };
}
function loading<Row>(): Observation<Row> {
  return { ...unavailable<Row>('loading'), status: 'loading' };
}
function observation<Row>(rows: Row[], asOfMs: number, complete: boolean, hasMore: boolean,
  unknown = false): Observation<Row> {
  return { status: complete ? (rows.length ? 'ready' : 'empty') : 'partial',
    reason: complete ? null : 'observation-not-complete-or-some-records-excluded',
    coverage: complete ? 'complete-returned-result' : unknown ? 'unknown' : 'partial', asOfMs, hasMore, rows };
}
function listIcon(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('phosphor:')) return false;
  const code = value.slice(9);
  return code.length >= 2 && code.length <= 80 && !/[^A-Za-z0-9]/.test(code);
}
function listColor(value: unknown): value is string {
  return typeof value === 'string' && value.length === 7 && value[0] === '#' && !/[^A-Fa-f0-9]/.test(value.slice(1));
}
function metadata(data: Record<string, unknown>): ListMetadata | null {
  const listId = own(data, 'id'), name = own(data, 'name'), accessRole = own(data, 'role'), updatedAt = own(data, 'updatedAt');
  if (!id(listId) || !text(name, 80) || !role(accessRole) || !time(updatedAt)) return null;
  const description = own(data, 'description'), icon = own(data, 'icon'), color = own(data, 'color');
  const reportedCount = own(data, 'transactionCount');
  return { id: listId, name, role: accessRole, updatedAt, description: longText(description, 240) ? description : null,
    icon: listIcon(icon) ? icon : null, color: listColor(color) ? color : null,
    reportedLinkedCount: count(reportedCount) ? reportedCount : null };
}
type DirectoryAssessment = Readonly<{
  result: Observation<ListDirectoryRow>;
  contradictsAccess: boolean;
}>;
function withoutRoleEvidence(result: Observation<ListDirectoryRow>): DirectoryAssessment {
  return { result, contradictsAccess: false };
}
function directory(context: FinanceListContext, raw: unknown, nowMs: number): DirectoryAssessment {
  if (!allowed(context, 'lists')) return withoutRoleEvidence(unavailable('lists-scope-not-granted'));
  if (!record(raw) || !currentObservation(context, raw, 'lists') || own(raw, 'directory') !== context.scope.directory)
    return withoutRoleEvidence(unavailable('scope-mismatch'));
  const state = own(raw, 'status');
  if (state === 'loading') return withoutRoleEvidence(loading());
  if (state !== 'ready' && state !== 'partial' && state !== 'empty') return withoutRoleEvidence(unavailable('observation-unavailable'));
  const asOfMs = freshAt(own(raw, 'freshness'), nowMs), page = own(raw, 'coverage'), hasMore = own(raw, 'hasMore');
  const wrapped = dense(own(raw, 'rows'));
  if (asOfMs === null || (page !== 'complete' && page !== 'page' && page !== 'unknown') || typeof hasMore !== 'boolean' ||
    !wrapped || (state === 'empty' && wrapped.length > 0)) return withoutRoleEvidence(unavailable('invalid-or-stale-observation'));
  const seen = new Set<string>(), rows = new Map<string, ListDirectoryRow>();
  const access = context.access;
  let rejected = false;
  let contradictsAccess = false;
  for (const wrapper of wrapped) {
    if (!record(wrapper)) { rejected = true; continue; }
    const rowStamp = stamp(own(wrapper, 'displayStamp')), data = own(wrapper, 'data');
    if (!rowStamp || !sameStamp(context.displayStamp, rowStamp) || !record(data)) { rejected = true; continue; }
    const rawId = own(data, 'id');
    if (!id(rawId)) { rejected = true; continue; }
    // An explicit current role defeats an older lease even when unrelated display
    // fields are malformed or duplicate-ID pruning will remove this row altogether.
    if (access && rawId === access.listId && asOfMs >= access.checkedAtMs) {
      const reportedRole = own(data, 'role');
      if (role(reportedRole) && reportedRole !== access.role) contradictsAccess = true;
    }
    if (seen.has(rawId)) { rows.delete(rawId); rejected = true; continue; }
    seen.add(rawId);
    const value = metadata(data), shared = own(data, 'isShared');
    // Archived directory contains personally archived shared lists, never intrinsic owners.
    if (!value || (context.scope.directory === 'archived' && value.role === 'owner')) { rejected = true; continue; }
    if (value.reportedLinkedCount === null) rejected = true;
    rows.set(rawId, { ...value, shared: typeof shared === 'boolean' ? shared : null });
  }
  return {
    result: observation([...rows.values()], asOfMs, page === 'complete' && !hasMore && state !== 'partial' && !rejected, hasMore, page === 'unknown'),
    contradictsAccess,
  };
}
function ownerPrivateProof(context: FinanceListContext, value: unknown, itemId: string,
  detailObservationId: string): boolean {
  if (!context.access || !record(value) || own(value, 'proof') !== 'verified-owner-private-list-item-details') return false;
  const proofStamp = stamp(own(value, 'displayStamp'));
  return proofStamp !== null && sameStamp(context.displayStamp, proofStamp) &&
    own(value, 'detailObservationId') === detailObservationId &&
    own(value, 'accessReceiptId') === context.access.receiptId && own(value, 'listId') === context.access.listId &&
    own(value, 'itemId') === itemId && own(value, 'ownerUserId') === context.providerSubjectId;
}
function itemRow(context: FinanceListContext, raw: Record<string, unknown>, wrapper: Record<string, unknown>,
  itemId: string, index: number, detailObservationId: string | null): { value: VisibleListItem; incomplete: boolean } | null {
  const title = own(raw, 'title'), type = own(raw, 'type'), code = own(raw, 'currency'), money = amount(own(raw, 'amountMinor'));
  const label = own(raw, 'contributor'), removable = own(raw, 'canRemove');
  if (!context.access || !text(title) || !itemType(type) || !currency(code) || money === null ||
    !contributor(label) || typeof removable !== 'boolean' ||
    (removable && context.access.role === 'viewer') || (!removable && !positionKey(itemId))) return null;
  const rawAt = own(raw, 'occurredAt'), categoryName = own(raw, 'categoryName'), categoryIcon = own(raw, 'categoryIcon');
  const occurredAt = time(rawAt) ? rawAt : null;
  const safeCategoryName = text(categoryName) ? categoryName : null, safeCategoryIcon = text(categoryIcon, 80) ? categoryIcon : null;
  let privateDetails: VisibleListItem['privateDetails'] = null;
  // Never inspect private data on a list-only read, on role/contributor inference,
  // or with a stale/foreign own-item proof. The provider intentionally omits transactionId.
  if (allowed(context, 'transactions') && detailObservationId !== null &&
    ownerPrivateProof(context, own(wrapper, 'privateDetailProof'), itemId, detailObservationId)) {
    const source = own(raw, 'privateDetails');
    if (record(source)) {
      const merchant = own(source, 'merchant'), note = own(source, 'note');
      const safeMerchant = longText(merchant, 200) ? merchant : null, safeNote = longText(note, 2000) ? note : null;
      if (safeMerchant !== null || safeNote !== null) privateDetails = { merchant: safeMerchant, note: safeNote };
    }
  }
  return { incomplete: (rawAt !== undefined && occurredAt === null) ||
      (categoryName !== undefined && safeCategoryName === null) || (categoryIcon !== undefined && safeCategoryIcon === null),
    value: { displayKey: 'visible-item-' + index, title, type, currency: code, amountMinor: money, contributor: label,
      occurredAt, categoryName: safeCategoryName, categoryIcon: safeCategoryIcon, postingStatus: 'unknown', privateDetails,
      privateDetailsStatus: privateDetails ? 'available-owner-private' : 'not-authorized-or-not-returned' } };
}
function detail(context: FinanceListContext, raw: unknown, nowMs: number): Pick<FinanceListModel, 'metadata' | 'visibleItems'> {
  const unavailableDetail = (reason: string) => ({ metadata: unavailable<ListMetadata>(reason), visibleItems: unavailable<VisibleListItem>(reason) });
  if (!allowed(context, 'lists')) return unavailableDetail('lists-scope-not-granted');
  if (!context.access || !context.scope.listId) return unavailableDetail('current-list-access-not-verified');
  if (!record(raw) || !currentObservation(context, raw, 'list-detail') || own(raw, 'listId') !== context.access.listId ||
    own(raw, 'accessReceiptId') !== context.access.receiptId) return unavailableDetail('scope-mismatch');
  const status = own(raw, 'status');
  if (status === 'loading') return { metadata: loading<ListMetadata>(), visibleItems: loading<VisibleListItem>() };
  if (status !== 'ready') return unavailableDetail('observation-unavailable');
  const asOfMs = freshAt(own(raw, 'freshness'), nowMs), data = own(raw, 'data');
  if (asOfMs === null || asOfMs < context.access.checkedAtMs || !record(data)) return unavailableDetail('observation-not-current');
  const value = metadata(data);
  if (!value || value.id !== context.access.listId || value.role !== context.access.role) return unavailableDetail('list-access-mismatch');
  const metadataObservation = observation([value], asOfMs, value.reportedLinkedCount !== null, false);
  const covered = own(raw, 'coverage'), items = dense(own(raw, 'items'));
  if (!items || (covered !== 'complete' && covered !== 'unknown')) {
    return { metadata: metadataObservation, visibleItems: unavailable('invalid-item-observation') };
  }
  const rawObservationId = own(raw, 'detailObservationId');
  const observationId = text(rawObservationId) ? rawObservationId : null;
  const rows = new Map<string, VisibleListItem>(), seen = new Set<string>();
  let rejected = false;
  items.forEach((wrapper, index) => {
    if (!record(wrapper)) { rejected = true; return; }
    const rowStamp = stamp(own(wrapper, 'displayStamp')), item = own(wrapper, 'data');
    if (!rowStamp || !sameStamp(context.displayStamp, rowStamp) || !record(item)) { rejected = true; return; }
    const itemId = own(item, 'id');
    if (!id(itemId)) { rejected = true; return; }
    if (seen.has(itemId)) { rows.delete(itemId); rejected = true; return; }
    seen.add(itemId);
    const result = itemRow(context, item, wrapper, itemId, index, observationId);
    if (!result) { rejected = true; return; }
    if (result.incomplete) rejected = true;
    rows.set(itemId, result.value);
  });
  return { metadata: metadataObservation, visibleItems: observation([...rows.values()], asOfMs, covered === 'complete' && !rejected, false, covered === 'unknown') };
}
export function buildFinanceListModel(expected: unknown, directoryObservation: unknown, detailObservation: unknown, nowMs: number): FinanceListModel {
  const context = time(nowMs) ? contextOf(expected, nowMs) : null;
  if (!context || context.scope.kind !== 'all-accounts') {
    const reason = context ? 'selected-account-list-resource-not-supported' : 'unverified-connection-scope';
    return { scope: null, directory: unavailable(reason), metadata: unavailable(reason), visibleItems: unavailable(reason),
      directoryCompleteness: 'returned-provider-result-only', analytics: null };
  }
  const assessedDirectory = directory(context, directoryObservation, nowMs);
  // Absence, an incomplete page, or excluded display records alone do not prove revocation.
  const selected = assessedDirectory.contradictsAccess
    ? { metadata: unavailable<ListMetadata>('current-directory-role-contradicts-access'),
        visibleItems: unavailable<VisibleListItem>('current-directory-role-contradicts-access') }
    : detail(context, detailObservation, nowMs);
  return { scope: context.scope, directory: assessedDirectory.result,
    ...selected, directoryCompleteness: 'returned-provider-result-only', analytics: null };
}
