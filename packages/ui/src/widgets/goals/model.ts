/**
 * Pure normal goal/contribution widget model for a future authorized REST adapter.
 * No network, ledger mutation, credential handling, React, Convex or MCP.
 * Caller owns actual provider authorization and binds scopeKey to the actor,
 * profile, connection, grant and authorization receipt. Rotate generation on
 * every committed selection or authorization change, including A→B→A.
 */
export type GoalWidgetStamp = Readonly<{ scopeKey: string; generation: string }>;
type CurrencyScope = Readonly<{ kind: 'single'; code: string }> | Readonly<{ kind: 'mixed' }>;
export type ContributionWindow = Readonly<{ startAt: number; endAt: number }>;
export type GoalWidgetScope = Readonly<{
  accountLabel: string;
  currency: CurrencyScope;
  contributionWindow: ContributionWindow;
}> & (
  | { readonly kind: 'all-accounts'; readonly accountId?: never }
  | { readonly kind: 'selected-account'; readonly accountId: string }
);
export type GoalWidgetContext = Readonly<{
  connection: 'connected';
  proof: 'verified-provider-account-grant';
  scope: GoalWidgetScope;
  displayStamp: GoalWidgetStamp;
  scopes: readonly string[];
}>;
type Resource = 'goals' | 'goal-contributions' | 'accounts';
type Coverage = 'complete' | 'partial' | 'unknown';
export type GoalWidgetSnapshot = Readonly<{
  resource: Resource;
  connection: 'connected';
  scope: GoalWidgetScope;
  displayStamp: GoalWidgetStamp;
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'error';
  freshness: Readonly<{ status: 'fresh' | 'stale' | 'unknown'; asOfMs?: number }>;
  /** Complete requires every page of one authorized observation, not a page size heuristic. */
  coverage: 'complete' | 'page' | 'unknown';
  hasMore: boolean;
  /** For contributions only: the actual authorized request window, not an inferred date range. */
  contributionWindow?: ContributionWindow;
  items: readonly Readonly<{ displayStamp: GoalWidgetStamp; data: unknown }>[];
}>;
export type GoalWidgetRow = Readonly<{
  id: string;
  name: string;
  currency: string;
  targetAmountMinor: bigint | null;
  /** Plan amount only, not an actual contribution. */
  monthlyContributionMinor: bigint | null;
  targetDate: number | null;
  /** Explicit provider completion marker, not inferred progress. */
  completedAt: number | null;
  /** GET /goals does not expose the account association. */
  linkedAccount: 'unknown';
  /** Public paginated contributions are not an authoritative saved balance. */
  savedAmountMinor: null;
  remainingAmountMinor: null;
  progressBasisPoints: null;
}>;
export type ContributionWidgetRow = Readonly<{
  id: string;
  goalId: string;
  goalName: string;
  currency: string;
  amountMinor: bigint;
  occurredAt: number;
  accountLink: 'verified' | 'unlinked';
}>;
type ResourceModel<Row> = Readonly<{
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'unavailable';
  reason: string | null;
  coverage: Coverage;
  freshness: 'fresh' | 'stale' | 'unknown';
  asOfMs: number | null;
  hasMore: boolean;
  rows: readonly Row[];
}>;
export type ListedContributionSubtotal = Readonly<{
  goalId: string;
  currency: string;
  /** Sum of accepted listed records in the explicit window, never overall savings. */
  listedAmountMinor: bigint | null;
  listedCount: number;
  coverage: Coverage;
}>;
export type GoalWidgetModel = Readonly<{
  scope: Readonly<{ kind: 'all-accounts'; accountLabel: string; currency: CurrencyScope;
    contributionWindow: ContributionWindow }> | null;
  goals: ResourceModel<GoalWidgetRow>;
  contributions: ResourceModel<ContributionWidgetRow>;
  listedContributionSubtotals: readonly ListedContributionSubtotal[];
  progressStatus: 'unavailable-authoritative-progress-not-provided';
}>;

const MAX_INT64 = 9223372036854775807n;
const MAX_ROWS = 1000;
const MAX_TIMESTAMP = 8_640_000_000_000;
const MAX_WINDOW = 366 * 86_400_000;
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
function dense(value: unknown, max: number): unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      Reflect.ownKeys(value).length !== value.length + 1) return null;
    const len = Object.getOwnPropertyDescriptor(value, 'length')?.value;
    if (!Number.isSafeInteger(len) || len < 0 || len > max) return null;
    const rows: unknown[] = [];
    for (let i = 0; i < len; i++) {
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
function providerId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 &&
    !/[^A-Za-z0-9_-]/.test(value);
}
function currencyCode(value: unknown): value is string {
  return typeof value === 'string' && value.length === 3 && !/[^A-Z]/.test(value);
}
function time(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIMESTAMP;
}
function minor(value: unknown, minimum: bigint): bigint | null {
  if (typeof value !== 'bigint' &&
    (typeof value !== 'string' || value.length < 1 || value.length > 19 ||
      /[^0-9]/.test(value) || (value.length > 1 && value[0] === '0'))) return null;
  const amount = typeof value === 'bigint' ? value : BigInt(value);
  return amount >= minimum && amount <= MAX_INT64 ? amount : null;
}
function windowOf(value: unknown): ContributionWindow | null {
  if (!record(value)) return null;
  const startAt = own(value, 'startAt'), endAt = own(value, 'endAt');
  return time(startAt) && time(endAt) && startAt < endAt && endAt - startAt <= MAX_WINDOW
    ? { startAt, endAt } : null;
}
function sameWindow(a: ContributionWindow, b: ContributionWindow): boolean {
  return a.startAt === b.startAt && a.endAt === b.endAt;
}
function stamp(value: unknown): GoalWidgetStamp | null {
  if (!record(value)) return null;
  const scopeKey = own(value, 'scopeKey'), generation = own(value, 'generation');
  return text(scopeKey) && text(generation) ? { scopeKey, generation } : null;
}
function sameStamp(a: GoalWidgetStamp, b: GoalWidgetStamp): boolean {
  return a.scopeKey === b.scopeKey && a.generation === b.generation;
}
function scopeOf(value: unknown): GoalWidgetScope | null {
  if (!record(value)) return null;
  const kind = own(value, 'kind'), accountId = own(value, 'accountId');
  const accountLabel = own(value, 'accountLabel'), contributionWindow = windowOf(own(value, 'contributionWindow'));
  const raw = own(value, 'currency');
  if (!text(accountLabel) || !contributionWindow || !record(raw)) return null;
  const code = own(raw, 'code'), currencyKind = own(raw, 'kind');
  const currency: CurrencyScope | null = currencyKind === 'single' && currencyCode(code)
    ? { kind: 'single', code } : currencyKind === 'mixed' && code === undefined ? { kind: 'mixed' } : null;
  if (!currency) return null;
  if (kind === 'all-accounts' && accountId === undefined)
    return { kind, accountLabel, currency, contributionWindow };
  if (kind === 'selected-account' && providerId(accountId) && currency.kind === 'single')
    return { kind, accountId, accountLabel, currency, contributionWindow };
  return null;
}
function sameScope(a: GoalWidgetScope, b: GoalWidgetScope): boolean {
  return a.kind === b.kind && a.accountId === b.accountId && a.accountLabel === b.accountLabel &&
    sameWindow(a.contributionWindow, b.contributionWindow) && a.currency.kind === b.currency.kind &&
    (a.currency.kind === 'mixed' || (b.currency.kind === 'single' && a.currency.code === b.currency.code));
}
function contextOf(value: unknown): GoalWidgetContext | null {
  if (!record(value) || own(value, 'connection') !== 'connected' ||
    own(value, 'proof') !== 'verified-provider-account-grant') return null;
  const scope = scopeOf(own(value, 'scope')), displayStamp = stamp(own(value, 'displayStamp'));
  const scopes = dense(own(value, 'scopes'), 100);
  if (!scope || !displayStamp || !scopes || !scopes.every(item => text(item)) ||
    new Set(scopes).size !== scopes.length) return null;
  return { connection: 'connected', proof: 'verified-provider-account-grant', scope, displayStamp,
    scopes: scopes as string[] };
}
function allowed(current: GoalWidgetContext, resource: Resource): boolean {
  // Both public goal resources have goals:read; accounts is an independent permission.
  const permission = resource === 'goal-contributions' ? 'goals' : resource;
  return current.scopes.includes(permission + ':read') || current.scopes.includes(permission + ':write');
}
function acceptsCurrency(scope: CurrencyScope, code: string): boolean {
  return scope.kind === 'mixed' || scope.code === code;
}
function unavailable<Row>(reason: string, freshness: ResourceModel<Row>['freshness'] = 'unknown'): ResourceModel<Row> {
  return { status: 'unavailable', reason, coverage: 'unknown', freshness, asOfMs: null, hasMore: false, rows: [] };
}
type ReadResult<Row> = Readonly<{ key: string; value: Row; incomplete?: boolean }>;
function project<Row>(
  current: GoalWidgetContext,
  value: unknown,
  resource: Resource,
  nowMs: number,
  read: (data: Record<string, unknown>, asOfMs: number) => ReadResult<Row> | null,
): ResourceModel<Row> {
  if (!allowed(current, resource)) return unavailable('resource-scope-not-granted');
  if (!record(value) || own(value, 'connection') !== 'connected' || own(value, 'resource') !== resource)
    return unavailable('missing-authorized-observation');
  const scope = scopeOf(own(value, 'scope')), observationStamp = stamp(own(value, 'displayStamp'));
  if (!scope || !sameScope(current.scope, scope) || !observationStamp ||
    !sameStamp(current.displayStamp, observationStamp)) return unavailable('scope-mismatch');
  const status = own(value, 'status');
  if (status === 'loading') return { ...unavailable<Row>('loading'), status: 'loading' };
  if (status !== 'ready' && status !== 'partial' && status !== 'empty') return unavailable('observation-unavailable');
  const freshness = own(value, 'freshness');
  if (!record(freshness)) return unavailable('freshness-unknown');
  const freshnessStatus = own(freshness, 'status'), asOfMs = own(freshness, 'asOfMs');
  if (freshnessStatus !== 'fresh' || !time(asOfMs) || asOfMs > nowMs)
    return unavailable('observation-not-current', freshnessStatus === 'stale' ? 'stale' : 'unknown');
  if (resource === 'goal-contributions') {
    const actualWindow = windowOf(own(value, 'contributionWindow'));
    if (!actualWindow || !sameWindow(current.scope.contributionWindow, actualWindow))
      return unavailable('contribution-window-mismatch');
  }
  const coverage = own(value, 'coverage'), hasMore = own(value, 'hasMore');
  const items = dense(own(value, 'items'), MAX_ROWS);
  if ((coverage !== 'complete' && coverage !== 'page' && coverage !== 'unknown') || typeof hasMore !== 'boolean' ||
    !items || (status === 'empty' && items.length > 0)) return unavailable('invalid-observation');
  const rows = new Map<string, Row>(), seen = new Set<string>();
  let rejected = false;
  for (const item of items) {
    if (!record(item)) { rejected = true; continue; }
    const rowStamp = stamp(own(item, 'displayStamp')), data = own(item, 'data');
    if (!rowStamp || !sameStamp(current.displayStamp, rowStamp) || !record(data)) {
      rejected = true; continue;
    }
    // A malformed same-stamped duplicate cannot leave earlier eligibility proof usable.
    const rawId = own(data, 'id');
    if (!providerId(rawId)) { rejected = true; continue; }
    if (seen.has(rawId)) { rows.delete(rawId); rejected = true; continue; }
    seen.add(rawId);
    const result = read(data, asOfMs);
    if (!result || result.key !== rawId) { rejected = true; continue; }
    if (result.incomplete) rejected = true;
    rows.set(result.key, result.value);
  }
  const complete = coverage === 'complete' && !hasMore && status !== 'partial' && !rejected;
  return {
    status: complete ? (rows.size === 0 ? 'empty' : 'ready') : 'partial',
    reason: complete ? null : rejected ? 'some-records-unverified-or-excluded' : 'observation-not-complete',
    coverage: complete ? 'complete' : coverage === 'unknown' ? 'unknown' : 'partial',
    freshness: 'fresh', asOfMs, hasMore, rows: [...rows.values()],
  };
}
function goalRow(data: Record<string, unknown>, scope: GoalWidgetScope, asOfMs: number): ReadResult<GoalWidgetRow> | null {
  const id = own(data, 'id'), name = own(data, 'name'), currency = own(data, 'currency');
  if (!providerId(id) || !text(name) || !currencyCode(currency) || !acceptsCurrency(scope.currency, currency))
    return null;
  const target = minor(own(data, 'targetAmountMinor'), 1n);
  const rawMonthly = own(data, 'monthlyContributionMinor'), monthly = minor(rawMonthly, 0n);
  const rawTargetDate = own(data, 'targetDate'), targetDate = time(rawTargetDate) ? rawTargetDate : null;
  const rawCompleted = own(data, 'completedAt');
  const completedAt = time(rawCompleted) && rawCompleted <= asOfMs ? rawCompleted : null;
  return { key: id, incomplete: target === null || (rawMonthly !== undefined && monthly === null) ||
      (rawTargetDate !== undefined && targetDate === null) || (rawCompleted !== undefined && completedAt === null),
    value: { id, name, currency, targetAmountMinor: target, monthlyContributionMinor: monthly,
      targetDate, completedAt, linkedAccount: 'unknown',
      savedAmountMinor: null, remainingAmountMinor: null, progressBasisPoints: null } };
}
type EligibleAccount = Readonly<{ id: string; currency: string }>;
function accountRow(data: Record<string, unknown>, scope: GoalWidgetScope): ReadResult<EligibleAccount> | null {
  const id = own(data, 'id'), currency = own(data, 'currency');
  // The adapter must supply this only for an active, owned account from the
  // current authorized accounts resource. A goal accountId alone is not proof.
  if (!providerId(id) || !currencyCode(currency) || !acceptsCurrency(scope.currency, currency) ||
    own(data, 'eligibility') !== 'verified-active-owned-account') return null;
  return { key: id, value: { id, currency } };
}
function contributionRow(
  data: Record<string, unknown>,
  scope: GoalWidgetScope,
  goals: ReadonlyMap<string, GoalWidgetRow>,
  accounts: ReadonlyMap<string, EligibleAccount>,
): ReadResult<ContributionWidgetRow> | null {
  const id = own(data, 'id'), goalId = own(data, 'goalId'), currency = own(data, 'currency');
  const occurredAt = own(data, 'occurredAt'), amountMinor = minor(own(data, 'amountMinor'), 1n);
  const accountId = own(data, 'accountId');
  if (!providerId(id) || !providerId(goalId) || !currencyCode(currency) ||
    !acceptsCurrency(scope.currency, currency) || amountMinor === null || !time(occurredAt) ||
    occurredAt < scope.contributionWindow.startAt || occurredAt >= scope.contributionWindow.endAt) return null;
  const goal = goals.get(goalId);
  if (!goal || goal.currency !== currency) return null;
  if (accountId !== undefined && (!providerId(accountId) || accounts.get(accountId)?.currency !== currency))
    return null;
  return { key: id, value: { id, goalId, goalName: goal.name, currency, amountMinor,
    occurredAt, accountLink: accountId === undefined ? 'unlinked' : 'verified' } };
}
function subtotals(goals: ResourceModel<GoalWidgetRow>, rows: ResourceModel<ContributionWidgetRow>): ListedContributionSubtotal[] {
  const amounts = new Map<string, { total: bigint; count: number }>();
  for (const row of rows.rows) {
    const prior = amounts.get(row.goalId) ?? { total: 0n, count: 0 };
    amounts.set(row.goalId, { total: prior.total + row.amountMinor, count: prior.count + 1 });
  }
  return goals.rows.map(goal => {
    const listed = amounts.get(goal.id);
    const sum = listed ? (listed.total <= MAX_INT64 ? listed.total : null) :
      rows.coverage === 'complete' ? 0n : null;
    return { goalId: goal.id, currency: goal.currency, listedAmountMinor: sum,
      listedCount: listed?.count ?? 0,
      coverage: sum === null && rows.coverage === 'complete' ? 'unknown' : rows.coverage };
  });
}

export function buildGoalWidgetModel(
  expected: unknown,
  goalsObservation: unknown,
  contributionObservation: unknown,
  accountObservation: unknown,
  nowMs: number,
): GoalWidgetModel {
  const current = time(nowMs) ? contextOf(expected) : null;
  if (!current || current.scope.kind !== 'all-accounts') {
    const reason = current ? 'selected-account-goal-resource-not-supported' : 'unverified-connection-scope';
    return { scope: null, goals: unavailable(reason), contributions: unavailable(reason),
      listedContributionSubtotals: [], progressStatus: 'unavailable-authoritative-progress-not-provided' };
  }
  const goals = project(current, goalsObservation, 'goals', nowMs, (data, asOfMs) => goalRow(data, current.scope, asOfMs));
  const accounts = project(current, accountObservation, 'accounts', nowMs, data => accountRow(data, current.scope));
  const goalIndex = new Map(goals.rows.map(row => [row.id, row]));
  const accountIndex = new Map(accounts.rows.map(row => [row.id, row]));
  const contributions = project(current, contributionObservation, 'goal-contributions', nowMs,
    data => contributionRow(data, current.scope, goalIndex, accountIndex));
  // Even an empty complete contribution response cannot attest a goal timeline
  // against an unavailable goal resource. Keep coverage independent, and never
  // surface foreign/unresolved rows. Known totals are for accepted listed rows only.
  return { scope: current.scope, goals, contributions, listedContributionSubtotals: subtotals(goals, contributions),
    progressStatus: 'unavailable-authoritative-progress-not-provided' };
}
