/**
 * Controlled non-AI group expense presentation from current authorized FinApp REST data.
 * This is not provider authentication, membership enforcement, a ledger, or payment logic.
 * The trusted host must bind scopeKey to actor/profile/connection/actual grant + receipt,
 * and rotate generation whenever selection/permission/membership changes, including A→B→A.
 */
export type GroupWidgetStamp = Readonly<{ scopeKey: string; generation: string }>;
type Role = 'owner' | 'admin' | 'member';
type Window = Readonly<{ startAt: number; endAt: number }>;
type GroupSelection = Readonly<{ groupId: string; currency: string; window: Window; expenseId?: string }>;
export type GroupWidgetScope = Readonly<{ accountLabel: string; group: GroupSelection | null }> & (
  | { readonly kind: 'all-accounts'; readonly accountId?: never }
  | { readonly kind: 'selected-account'; readonly accountId: string }
);
export type GroupMembershipReceipt = Readonly<{
  proof: 'verified-current-active-group-membership';
  displayStamp: GroupWidgetStamp;
  groupId: string;
  viewerUserId: string;
  role: Role;
  currency: string;
  checkedAtMs: number;
  validUntilMs: number;
}>;
export type GroupWidgetContext = Readonly<{
  connection: 'connected';
  proof: 'verified-provider-account-grant';
  providerSubjectId: string;
  scope: GroupWidgetScope;
  displayStamp: GroupWidgetStamp;
  scopes: readonly string[];
  membership: GroupMembershipReceipt | null;
}>;
type Resource = 'groups' | 'group-detail' | 'group-members' | 'group-balances' |
  'group-expenses' | 'expense-detail' | 'group-settlements';
type Coverage = 'complete' | 'partial' | 'unknown';
export type GroupWidgetSnapshot = Readonly<{
  resource: Resource;
  connection: 'connected';
  scope: GroupWidgetScope;
  displayStamp: GroupWidgetStamp;
  /** Actual authorized REST path binding; list resource only uses null. */
  groupId: string | null;
  expenseId?: string;
  /** Actual authorized request window, not a client-inferred date range. */
  window?: Window;
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'error';
  freshness: Readonly<{ status: 'fresh' | 'stale' | 'unknown'; asOfMs?: number }>;
  coverage: 'complete' | 'page' | 'unknown';
  hasMore: boolean;
  items: readonly Readonly<{ displayStamp: GroupWidgetStamp; data: unknown }>[];
}>;
type Observation<Row> = Readonly<{
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'unavailable';
  reason: string | null;
  coverage: Coverage;
  asOfMs: number | null;
  hasMore: boolean;
  rows: readonly Row[];
}>;
export type GroupRow = Readonly<{ id: string; name: string; currency: string; memberRole: Role; updatedAt: number }>;
export type GroupDetailRow = GroupRow & Readonly<{ description: string | null; groupType: string | null }>;
export type GroupMemberRow = Readonly<{ userId: string; displayName: string; role: Role; joinedAt: number; isViewer: boolean }>;
export type GroupBalanceRow = Readonly<{ userId: string; displayName: string; current: boolean; amountMinor: bigint }>;
export type SuggestedSettlement = Readonly<{
  kind: 'suggestion-only'; fromUserId: string; toUserId: string; amountMinor: bigint; currency: string;
}>;
export type GroupBalancesRow = Readonly<{
  currency: string;
  ledgerStatus: 'ready' | 'incomplete';
  members: readonly GroupBalanceRow[] | null;
  suggestions: readonly SuggestedSettlement[] | null;
  /** Neither a directional debt matrix nor an authorization to pay is supplied by REST. */
  pairwiseDebt: null;
}>;
export type GroupExpenseRow = Readonly<{
  id: string; title: string; amountMinor: bigint; currency: string; occurredAt: number; createdById: string; version: number;
  /** List response omits posting status. */
  status: 'unknown' | 'pending' | 'posted';
}>;
type ExactPaid = Readonly<{ userId: string; displayName: string; amountMinor: bigint }>;
type SplitMethod = 'equal' | 'exact' | 'percentage' | 'shares' | 'itemized';
type ExactShare = ExactPaid & Readonly<{ method: SplitMethod; basisValue: string | null }>;
type LineItem = Readonly<{
  id: string; title: string; amountMinor: bigint; quantity: number | null;
  /** Null means no per-item participant restriction was stored, not inferred identities. */
  participantIds: readonly string[] | null;
}>;
export type ExpenseDetailRow = GroupExpenseRow & Readonly<{
  status: 'pending' | 'posted';
  payers: readonly ExactPaid[] | null;
  shares: readonly ExactShare[] | null;
  items: readonly LineItem[] | null;
  allocationStatus: 'exact-returned-totals' | 'incomplete';
  pairwiseDebt: null;
}>;
export type SettlementRow = Readonly<{
  kind: 'recorded-settlement'; id: string; fromUserId: string; toUserId: string;
  amountMinor: bigint; currency: string; occurredAt: number;
}>;
export type GroupWidgetModel = Readonly<{
  scope: Readonly<{ kind: 'all-accounts'; accountLabel: string; group: GroupSelection | null }> | null;
  groups: Observation<GroupRow>;
  groupDetail: Observation<GroupDetailRow>;
  members: Observation<GroupMemberRow>;
  balances: Observation<GroupBalancesRow>;
  expenses: Observation<GroupExpenseRow>;
  expenseDetail: Observation<ExpenseDetailRow>;
  settlements: Observation<SettlementRow>;
  /** No activity aggregates from paginated records or list rows without posted status. */
  analytics: null;
}>;

const MAX_INT64 = 9223372036854775807n, MIN_INT64 = -9223372036854775808n;
const MAX_TIMESTAMP = 8_640_000_000_000;
const MAX_WINDOW = 366 * 86_400_000;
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
    const rows: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const d = Object.getOwnPropertyDescriptor(value, String(i));
      if (!d?.enumerable || !Object.prototype.hasOwnProperty.call(d, 'value')) return null;
      rows.push(d.value);
    }
    return rows;
  } catch { return null; }
}
function text(value: unknown, max = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim() === value && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}
function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && !/[^A-Za-z0-9_-]/.test(value);
}
function currency(value: unknown): value is string {
  return typeof value === 'string' && value.length === 3 && !/[^A-Z]/.test(value);
}
function time(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIMESTAMP;
}
function positiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
function role(value: unknown): value is Role { return value === 'owner' || value === 'admin' || value === 'member'; }
function method(value: unknown): value is SplitMethod {
  return value === 'equal' || value === 'exact' || value === 'percentage' || value === 'shares' || value === 'itemized';
}
function minor(value: unknown, minimum = MIN_INT64): bigint | null {
  if (typeof value !== 'bigint') {
    if (typeof value !== 'string' || value.length > 20) return null;
    const negative = value.startsWith('-'), digits = negative ? value.slice(1) : value;
    if (!digits.length || /[^0-9]/.test(digits) || (digits[0] === '0' && (digits.length > 1 || negative))) return null;
  }
  const amount = typeof value === 'bigint' ? value : BigInt(value);
  return amount >= minimum && amount <= MAX_INT64 ? amount : null;
}
function windowOf(value: unknown): Window | null {
  if (!record(value)) return null;
  const startAt = own(value, 'startAt'), endAt = own(value, 'endAt');
  return time(startAt) && time(endAt) && startAt < endAt && endAt - startAt <= MAX_WINDOW ? { startAt, endAt } : null;
}
function sameWindow(a: Window, b: Window): boolean { return a.startAt === b.startAt && a.endAt === b.endAt; }
function inWindow(at: number, window: Window): boolean { return at >= window.startAt && at < window.endAt; }
function stamp(value: unknown): GroupWidgetStamp | null {
  if (!record(value)) return null;
  const scopeKey = own(value, 'scopeKey'), generation = own(value, 'generation');
  return text(scopeKey) && text(generation) ? { scopeKey, generation } : null;
}
function sameStamp(a: GroupWidgetStamp, b: GroupWidgetStamp): boolean {
  return a.scopeKey === b.scopeKey && a.generation === b.generation;
}
function selectionOf(value: unknown): GroupSelection | null {
  if (!record(value)) return null;
  const groupId = own(value, 'groupId'), code = own(value, 'currency'), expenseId = own(value, 'expenseId');
  const window = windowOf(own(value, 'window'));
  if (!id(groupId) || !currency(code) || !window || (expenseId !== undefined && !id(expenseId))) return null;
  return { groupId, currency: code, window, ...(id(expenseId) ? { expenseId } : {}) };
}
function scopeOf(value: unknown): GroupWidgetScope | null {
  if (!record(value)) return null;
  const kind = own(value, 'kind'), accountId = own(value, 'accountId'), accountLabel = own(value, 'accountLabel');
  const rawGroup = own(value, 'group'), group = rawGroup === null ? null : selectionOf(rawGroup);
  if (!text(accountLabel) || (rawGroup !== null && !group)) return null;
  if (kind === 'all-accounts' && accountId === undefined) return { kind, accountLabel, group };
  if (kind === 'selected-account' && id(accountId)) return { kind, accountId, accountLabel, group };
  return null;
}
function sameScope(a: GroupWidgetScope, b: GroupWidgetScope): boolean {
  if (a.kind !== b.kind || a.accountId !== b.accountId || a.accountLabel !== b.accountLabel) return false;
  return a.group === null || b.group === null ? a.group === b.group :
    a.group.groupId === b.group.groupId && a.group.currency === b.group.currency &&
    a.group.expenseId === b.group.expenseId && sameWindow(a.group.window, b.group.window);
}
function membershipOf(value: unknown, scope: GroupWidgetScope, currentStamp: GroupWidgetStamp,
  subject: string, nowMs: number): GroupMembershipReceipt | null {
  if (!scope.group || !record(value) || own(value, 'proof') !== 'verified-current-active-group-membership') return null;
  const receiptStamp = stamp(own(value, 'displayStamp')), memberRole = own(value, 'role');
  const checkedAtMs = own(value, 'checkedAtMs'), validUntilMs = own(value, 'validUntilMs');
  if (!receiptStamp || !sameStamp(currentStamp, receiptStamp) || own(value, 'viewerUserId') !== subject ||
    own(value, 'groupId') !== scope.group.groupId || own(value, 'currency') !== scope.group.currency ||
    !role(memberRole) || !time(checkedAtMs) || !time(validUntilMs) || checkedAtMs > nowMs || nowMs >= validUntilMs)
    return null;
  return { proof: 'verified-current-active-group-membership', displayStamp: receiptStamp,
    groupId: scope.group.groupId, viewerUserId: subject, role: memberRole, currency: scope.group.currency, checkedAtMs, validUntilMs };
}
function contextOf(value: unknown, nowMs: number): GroupWidgetContext | null {
  if (!record(value) || own(value, 'connection') !== 'connected' ||
    own(value, 'proof') !== 'verified-provider-account-grant') return null;
  const scope = scopeOf(own(value, 'scope')), currentStamp = stamp(own(value, 'displayStamp'));
  const subject = own(value, 'providerSubjectId'), scopes = dense(own(value, 'scopes'), 100);
  if (!scope || !currentStamp || !id(subject) || !scopes || !scopes.every(item => text(item)) ||
    new Set(scopes).size !== scopes.length) return null;
  return { connection: 'connected', proof: 'verified-provider-account-grant', providerSubjectId: subject, scope,
    displayStamp: currentStamp, scopes: scopes as string[],
    membership: membershipOf(own(value, 'membership'), scope, currentStamp, subject, nowMs) };
}
function allowed(current: GroupWidgetContext, resource: Resource): boolean {
  const prefix = resource === 'group-expenses' || resource === 'expense-detail' || resource === 'group-settlements' ? 'splits' : 'groups';
  return current.scopes.includes(prefix + ':read') || current.scopes.includes(prefix + ':write');
}
function unavailable<Row>(reason: string): Observation<Row> {
  return { status: 'unavailable', reason, coverage: 'unknown', asOfMs: null, hasMore: false, rows: [] };
}
type Read<Row> = { key: string; value: Row; incomplete?: boolean };
function project<Row>(current: GroupWidgetContext, raw: unknown, resource: Resource, nowMs: number,
  read: (row: Record<string, unknown>) => Read<Row> | null): Observation<Row> {
  if (!allowed(current, resource)) return unavailable('resource-scope-not-granted');
  const group = current.scope.group;
  if (resource !== 'groups' && (!group || !current.membership)) return unavailable('current-group-membership-not-verified');
  if (resource === 'expense-detail' && !group?.expenseId) return unavailable('expense-not-selected');
  if (!record(raw) || own(raw, 'connection') !== 'connected' || own(raw, 'resource') !== resource)
    return unavailable('missing-authorized-observation');
  const sourceScope = scopeOf(own(raw, 'scope')), sourceStamp = stamp(own(raw, 'displayStamp'));
  if (!sourceScope || !sameScope(current.scope, sourceScope) || !sourceStamp || !sameStamp(current.displayStamp, sourceStamp) ||
    own(raw, 'groupId') !== (resource === 'groups' ? null : group?.groupId) ||
    own(raw, 'expenseId') !== (resource === 'expense-detail' ? group?.expenseId : undefined))
    return unavailable('scope-mismatch');
  const window = own(raw, 'window');
  if (resource === 'group-expenses' || resource === 'group-settlements') {
    const sourceWindow = windowOf(window);
    if (!group || !sourceWindow || !sameWindow(sourceWindow, group.window)) return unavailable('window-mismatch');
  } else if (window !== undefined) return unavailable('unexpected-window');
  const state = own(raw, 'status');
  if (state === 'loading') return { ...unavailable<Row>('loading'), status: 'loading' };
  if (state !== 'ready' && state !== 'partial' && state !== 'empty') return unavailable('observation-unavailable');
  const fresh = own(raw, 'freshness');
  const asOfMs = record(fresh) ? own(fresh, 'asOfMs') : undefined;
  if (!record(fresh) || own(fresh, 'status') !== 'fresh' || !time(asOfMs) || asOfMs > nowMs ||
    (resource !== 'groups' && (!current.membership || asOfMs < current.membership.checkedAtMs)))
    return unavailable('observation-not-current');
  const coverage = own(raw, 'coverage'), hasMore = own(raw, 'hasMore'), items = dense(own(raw, 'items'));
  const single = resource === 'group-detail' || resource === 'expense-detail' || resource === 'group-balances';
  if ((coverage !== 'complete' && coverage !== 'page' && coverage !== 'unknown') || typeof hasMore !== 'boolean' ||
    !items || (state === 'empty' && items.length > 0) ||
    (single && (items.length !== 1 || coverage !== 'complete' || hasMore))) return unavailable('invalid-observation');
  // First validate every wrapper's current stamp before consulting any
  // of their data properties. A foreign or malformed stamp cannot shadow a
  // current identity, and its data descriptor is not consulted.
  const currentItems: Record<string, unknown>[] = [];
  let incomplete = false;
  for (const item of items) {
    if (!record(item)) { incomplete = true; continue; }
    const rowStamp = stamp(own(item, 'displayStamp'));
    if (!rowStamp || !sameStamp(current.displayStamp, rowStamp)) { incomplete = true; continue; }
    currentItems.push(item);
  }
  // Preflight canonical identities across the whole current observation
  // before projecting labels, amounts or nested rows. Duplicate identities
  // are ambiguous even when one body is malformed or both are identical.
  const unique = new Map<string, Record<string, unknown>>(), seen = new Set<string>();
  for (const item of currentItems) {
    const data = own(item, 'data');
    if (!record(data)) { incomplete = true; continue; }
    const rawId = resource === 'group-balances' ? group?.groupId : own(data, 'id');
    if (!id(rawId)) { incomplete = true; continue; }
    if (seen.has(rawId)) { unique.delete(rawId); incomplete = true; continue; }
    seen.add(rawId);
    unique.set(rawId, data);
  }
  const rows = new Map<string, Row>();
  for (const [rawId, data] of unique) {
    const result = read(data);
    if (!result || result.key !== rawId) { incomplete = true; continue; }
    if (result.incomplete) incomplete = true;
    rows.set(result.key, result.value);
  }
  if (single && rows.size !== 1) return unavailable('invalid-authorized-detail');
  const complete = coverage === 'complete' && !hasMore && state !== 'partial' && !incomplete;
  return { status: complete ? (rows.size > 0 ? 'ready' : 'empty') : 'partial',
    reason: complete ? null : incomplete ? 'some-records-unverified-or-incomplete' : 'observation-not-complete',
    coverage: complete ? 'complete' : coverage === 'unknown' ? 'unknown' : 'partial',
    asOfMs, hasMore, rows: [...rows.values()] };
}
function groupRow(data: Record<string, unknown>): Read<GroupRow> | null {
  const groupId = own(data, 'id'), name = own(data, 'name'), code = own(data, 'currency');
  const memberRole = own(data, 'memberRole'), updatedAt = own(data, 'updatedAt');
  return id(groupId) && text(name) && currency(code) && role(memberRole) && time(updatedAt)
    ? { key: groupId, value: { id: groupId, name, currency: code, memberRole, updatedAt } } : null;
}
function detailRow(data: Record<string, unknown>, membership: GroupMembershipReceipt | null): Read<GroupDetailRow> | null {
  const result = groupRow(data);
  if (!result || !membership || result.key !== membership.groupId || result.value.currency !== membership.currency ||
    result.value.memberRole !== membership.role) return null;
  const description = own(data, 'description'), groupType = own(data, 'groupType');
  return { key: result.key, value: { ...result.value, description: text(description, 500) ? description : null,
    groupType: text(groupType, 40) ? groupType : null } };
}
function memberRow(data: Record<string, unknown>, membership: GroupMembershipReceipt | null): Read<GroupMemberRow> | null {
  // Actual listGroupMembers DTO uses id, not the loose route schema's userId.
  const userId = own(data, 'id'), memberRole = own(data, 'role'), displayName = own(data, 'displayName'), joinedAt = own(data, 'joinedAt');
  if (!membership || !id(userId) || !role(memberRole) || !text(displayName) || !time(joinedAt)) return null;
  return { key: userId, value: { userId, displayName, role: memberRole, joinedAt, isViewer: userId === membership.viewerUserId } };
}
function balanceRow(data: Record<string, unknown>, membership: GroupMembershipReceipt | null): Read<GroupBalancesRow> | null {
  const code = own(data, 'currency'), status = own(data, 'status');
  if (!membership || code !== membership.currency) return null;
  if (status === 'incomplete') return { key: membership.groupId, incomplete: true,
    value: { currency: membership.currency, ledgerStatus: 'incomplete', members: null, suggestions: null, pairwiseDebt: null } };
  if (status !== 'ready') return null;
  const rawMembers = dense(own(data, 'members'));
  if (!rawMembers?.length) return null;
  const members: GroupBalanceRow[] = [], byId = new Map<string, bigint>();
  let sum = 0n;
  for (const candidate of rawMembers) {
    if (!record(candidate)) return null;
    const userId = own(candidate, 'userId'), displayName = own(candidate, 'displayName'), current = own(candidate, 'current');
    const amountMinor = minor(own(candidate, 'amountMinor'));
    if (!id(userId) || byId.has(userId) || !text(displayName) || typeof current !== 'boolean' || amountMinor === null) return null;
    members.push({ userId, displayName, current, amountMinor }); byId.set(userId, amountMinor); sum += amountMinor;
  }
  if (sum !== 0n || !members.some(row => row.userId === membership.viewerUserId && row.current)) return null;
  const rawTransfers = dense(own(data, 'transfers')), suggestions: SuggestedSettlement[] = [];
  const net = new Map(byId), pairs = new Set<string>();
  let valid = rawTransfers !== null;
  for (const candidate of rawTransfers ?? []) {
    if (!record(candidate)) { valid = false; break; }
    const from = own(candidate, 'fromUserId'), to = own(candidate, 'toUserId'), amount = minor(own(candidate, 'amountMinor'), 1n);
    if (!id(from) || !id(to) || from === to || amount === null || (byId.get(from) ?? 0n) >= 0n ||
      (byId.get(to) ?? 0n) <= 0n || pairs.has(from + ':' + to)) { valid = false; break; }
    const debtor = net.get(from)!, creditor = net.get(to)!;
    if (debtor + amount > 0n || creditor - amount < 0n) { valid = false; break; }
    net.set(from, debtor + amount); net.set(to, creditor - amount); pairs.add(from + ':' + to);
    suggestions.push({ kind: 'suggestion-only', fromUserId: from, toUserId: to, amountMinor: amount, currency: membership.currency });
  }
  valid = valid && [...net.values()].every(amount => amount === 0n);
  return { key: membership.groupId, incomplete: !valid, value: { currency: membership.currency, ledgerStatus: 'ready',
    members, suggestions: valid ? suggestions : null, pairwiseDebt: null } };
}
function expenseBase(data: Record<string, unknown>, selected: GroupSelection, version: unknown, list: boolean): GroupExpenseRow | null {
  const expenseId = own(data, 'id'), title = own(data, 'title'), code = own(data, 'currency');
  const occurredAt = own(data, 'occurredAt'), createdById = own(data, 'createdById');
  const amountMinor = minor(own(data, 'amountMinor'), 1n), payloadGroupId = own(data, 'groupId');
  if (!id(expenseId) || !text(title) || code !== selected.currency || own(data, 'type') !== 'expense' ||
    !time(occurredAt) || !id(createdById) || amountMinor === null || !positiveInt(version) ||
    (payloadGroupId !== undefined && payloadGroupId !== selected.groupId) || (list && !inWindow(occurredAt, selected.window)))
    return null;
  return { id: expenseId, title, currency: selected.currency, amountMinor, occurredAt, createdById, version, status: 'unknown' };
}
function expenseRow(data: Record<string, unknown>, selected: GroupSelection | null): Read<GroupExpenseRow> | null {
  if (!selected) return null;
  const deleted = own(data, 'deleted'), status = own(data, 'status');
  if ((deleted !== undefined && deleted !== false) ||
    (status !== undefined && status !== 'posted' && status !== 'pending')) return null;
  const value = expenseBase(data, selected, own(data, 'version'), true);
  // The REST list filters deleted/voided and omits status, and unconditionally
  // returns private account/category IDs. Never read or copy those fields.
  return value ? { key: value.id, value } : null;
}
function allocation(raw: unknown, total: bigint, shares: false): ExactPaid[] | null;
function allocation(raw: unknown, total: bigint, shares: true): ExactShare[] | null;
function allocation(raw: unknown, total: bigint, shares: boolean): (ExactPaid | ExactShare)[] | null {
  const list = dense(raw), seen = new Set<string>(), result: (ExactPaid | ExactShare)[] = [];
  if (!list?.length) return null;
  let sum = 0n;
  for (const candidate of list) {
    if (!record(candidate)) return null;
    const userId = own(candidate, 'userId'), displayName = own(candidate, 'displayName'), amountMinor = minor(own(candidate, 'amountMinor'), 0n);
    if (!id(userId) || seen.has(userId) || !text(displayName) || amountMinor === null) return null;
    const item = { userId, displayName, amountMinor };
    if (shares) {
      const kind = own(candidate, 'method'), basisValue = own(candidate, 'basisValue');
      if (!method(kind)) return null;
      const withoutBasis = kind === 'equal' || kind === 'itemized';
      // Actual assertParticipantSplit requires no basis for equal/itemized,
      // a nonempty decimal digit string for exact/percentage/shares.
      if (withoutBasis ? basisValue !== undefined : typeof basisValue !== 'string' ||
        !basisValue.length || basisValue.length > 32 || /[^0-9]/.test(basisValue)) return null;
      result.push({ ...item, method: kind, basisValue: typeof basisValue === 'string' ? basisValue : null });
    } else result.push(item);
    seen.add(userId); sum += amountMinor;
  }
  return sum === total ? result : null;
}
function lineItems(raw: unknown, total: bigint, shares: readonly ExactShare[] | null): LineItem[] | null {
  if (raw === undefined) return [];
  const list = dense(raw, 100), seen = new Set<string>(), result: LineItem[] = [];
  if (!list) return null;
  if (!list.length) return [];
  const shareIds = new Set(shares?.map(row => row.userId));
  let sum = 0n;
  for (const candidate of list) {
    if (!record(candidate)) return null;
    const itemId = own(candidate, 'id'), title = own(candidate, 'title'), amountMinor = minor(own(candidate, 'amountMinor'), 1n);
    const quantity = own(candidate, 'quantity'), participants = own(candidate, 'participantIds');
    const participantIds = participants === undefined ? [] : dense(participants, 100);
    if (!text(itemId, 64) || seen.has(itemId) || !text(title, 80) || amountMinor === null ||
      (quantity !== undefined && !positiveInt(quantity)) || !participantIds ||
      !participantIds.every(userId => id(userId) && shareIds.has(userId)) ||
      new Set(participantIds).size !== participantIds.length) return null;
    result.push({ id: itemId, title, amountMinor, quantity: positiveInt(quantity) ? quantity : null,
      participantIds: participantIds.length ? participantIds as string[] : null });
    seen.add(itemId); sum += amountMinor;
  }
  return sum === total ? result : null;
}
function expenseDetailRow(data: Record<string, unknown>, selected: GroupSelection | null): Read<ExpenseDetailRow> | null {
  const group = own(data, 'group'), status = own(data, 'status');
  if (!selected?.expenseId || !record(group) || own(group, 'id') !== selected.groupId ||
    own(data, 'id') !== selected.expenseId || own(data, 'deleted') !== false ||
    (status !== 'posted' && status !== 'pending')) return null;
  const base = expenseBase(data, selected, own(group, 'version'), false);
  if (!base) return null;
  const payers = allocation(own(group, 'payers'), base.amountMinor, false);
  const shares = allocation(own(group, 'participants'), base.amountMinor, true);
  const rawItems = lineItems(own(data, 'items'), base.amountMinor, shares);
  const sameMethod = shares !== null && shares.every(row => row.method === shares[0]?.method);
  const anyItemized = shares?.some(row => row.method === 'itemized') ?? false;
  const items = anyItemized && !rawItems?.length ? null : rawItems;
  // Keep independently valid returned sums, but do not call inconsistent
  // stored methods or itemized shares lacking line items an exact split.
  const complete = payers !== null && shares !== null && items !== null && sameMethod;
  return { key: base.id, incomplete: !complete, value: { ...base, status, payers, shares, items,
    allocationStatus: complete ? 'exact-returned-totals' : 'incomplete', pairwiseDebt: null } };
}
function settlementRow(data: Record<string, unknown>, selected: GroupSelection | null): Read<SettlementRow> | null {
  if (!selected || own(data, 'currency') !== selected.currency) return null;
  const settlementId = own(data, 'id'), from = own(data, 'fromUserId'), to = own(data, 'toUserId');
  const occurredAt = own(data, 'occurredAt'), amountMinor = minor(own(data, 'amountMinor'), 1n), payloadGroup = own(data, 'groupId');
  const deleted = own(data, 'deleted');
  if ((deleted !== undefined && deleted !== false) || !id(settlementId) || !id(from) || !id(to) ||
    from === to || amountMinor === null || !time(occurredAt) ||
    !inWindow(occurredAt, selected.window) || (payloadGroup !== undefined && payloadGroup !== selected.groupId)) return null;
  return { key: settlementId, value: { kind: 'recorded-settlement', id: settlementId, fromUserId: from, toUserId: to,
    amountMinor, currency: selected.currency, occurredAt } };
}
export function buildGroupWidgetModel(expected: unknown, observations: Readonly<{
  groups?: unknown; groupDetail?: unknown; members?: unknown; balances?: unknown;
  expenses?: unknown; expenseDetail?: unknown; settlements?: unknown;
}>, nowMs: number): GroupWidgetModel {
  const current = time(nowMs) ? contextOf(expected, nowMs) : null;
  if (!current || current.scope.kind !== 'all-accounts') {
    const reason = current ? 'selected-account-group-resource-not-supported' : 'unverified-connection-scope';
    return { scope: null, groups: unavailable(reason), groupDetail: unavailable(reason), members: unavailable(reason),
      balances: unavailable(reason), expenses: unavailable(reason), expenseDetail: unavailable(reason),
      settlements: unavailable(reason), analytics: null };
  }
  const raw = record(observations) ? observations : {};
  const group = current.scope.group;
  const members = project(current, own(raw, 'members'), 'group-members', nowMs, data => memberRow(data, current.membership));
  const membershipContradicted = members.coverage === 'complete' &&
    !members.rows.some(row => row.isViewer && row.role === current.membership?.role);
  const memberObservation = membershipContradicted
    ? unavailable<GroupMemberRow>('current-viewer-absent-or-role-changed-in-complete-roster')
    : { ...members, rows: members.rows.filter(row => !row.isViewer || row.role === current.membership?.role) };
  // A complete current roster explicitly contradicting this membership receipt
  // invalidates all selected-group observations. A missing, partial, ungranted
  // or unavailable roster is not proof of revocation.
  if (membershipContradicted) {
    const reason = 'current-group-membership-contradicted';
    return { scope: current.scope, groups: project(current, own(raw, 'groups'), 'groups', nowMs, groupRow),
      groupDetail: unavailable(reason), members: memberObservation, balances: unavailable(reason),
      expenses: unavailable(reason), expenseDetail: unavailable(reason), settlements: unavailable(reason), analytics: null };
  }
  return { scope: current.scope,
    groups: project(current, own(raw, 'groups'), 'groups', nowMs, groupRow),
    groupDetail: project(current, own(raw, 'groupDetail'), 'group-detail', nowMs, data => detailRow(data, current.membership)),
    members: memberObservation,
    balances: project(current, own(raw, 'balances'), 'group-balances', nowMs, data => balanceRow(data, current.membership)),
    expenses: project(current, own(raw, 'expenses'), 'group-expenses', nowMs, data => expenseRow(data, group)),
    expenseDetail: project(current, own(raw, 'expenseDetail'), 'expense-detail', nowMs, data => expenseDetailRow(data, group)),
    settlements: project(current, own(raw, 'settlements'), 'group-settlements', nowMs, data => settlementRow(data, group)),
    analytics: null };
}
