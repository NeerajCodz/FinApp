/**
 * Pure category/budget widget data model for a future authorized FinApp REST adapter.
 * No backend authentication, React, Convex, MCP, AI, network, credential or write logic.
 * Caller owns actual provider proof, scope and request generation; compatible with the
 * normal widget displayStamp structure without depending on its unmerged package.
 */
export type CategoryBudgetStamp = Readonly<{ scopeKey: string; generation: string }>;
type CurrencyScope = Readonly<{ kind: 'single'; code: string }> | Readonly<{ kind: 'mixed' }>;
type Month = Readonly<{ key: string; startAt: number; endAt: number }>;
export type CategoryBudgetScope = Readonly<{
  accountLabel: string;
  month: string;
  currency: CurrencyScope;
}> & (
  | { readonly kind: 'all-accounts'; readonly accountId?: never }
  | { readonly kind: 'selected-account'; readonly accountId: string }
);
export type CategoryBudgetDisplayContext = Readonly<{
  connection: 'connected';
  proof: 'verified-provider-account-grant';
  scope: CategoryBudgetScope;
  displayStamp: CategoryBudgetStamp;
  scopes: readonly string[];
}>;
type Resource = 'categories' | 'budgets';
type Coverage = 'complete' | 'partial' | 'unknown';
export type CategoryBudgetSnapshot = Readonly<{
  resource: Resource;
  connection: 'connected';
  scope: CategoryBudgetScope;
  displayStamp: CategoryBudgetStamp;
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'error';
  freshness: Readonly<{ status: 'fresh' | 'stale' | 'unknown'; asOfMs?: number }>;
  /** Complete means every page was collected from one authorized observation. */
  coverage: 'complete' | 'page' | 'unknown';
  hasMore: boolean;
  /** Explicit provider observation, not requested month or local clock.
   * Current /categories overview omits this, so amounts remain unknown. */
  categoryWindow?: Readonly<{ kind: 'provider-utc-month'; startAt: number; endAt: number }>;
  items: readonly Readonly<{ displayStamp: CategoryBudgetStamp; data: unknown }>[];
}>;

export type CategoryWidgetRow = Readonly<{
  id: string;
  name: string;
  icon: string | null;
  kind: 'expense' | 'income' | null;
  currency: string | null;
  /** Unknown is null; measured zero is 0n; negative spent means net refunds. */
  monthSpentMinor: bigint | null;
  monthReceivedMinor: bigint | null;
}>;
export type BudgetTone = 'normal' | 'warning' | 'near-limit' | 'exceeded';
export type BudgetAmounts = Readonly<{
  limitMinor: bigint;
  spentMinor: bigint;
  remainingMinor: bigint;
  /** Exact signed basis points, truncated toward zero as in FinApp's limits query. */
  usedBasisPoints: bigint;
  /** The only display conversion: bounded 0–10000 meter basis points. */
  meterBasisPoints: number;
  alertPercent: number;
  status: BudgetTone;
}>;
export type BudgetWidgetRow = Readonly<{
  categoryId: string;
  name: string;
  icon: string | null;
  currency: string;
  month: string;
  amounts: BudgetAmounts | null;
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
export type CategoryBudgetModel = Readonly<{
  scope: Readonly<{ kind: 'all-accounts'; accountLabel: string; month: string; currency: CurrencyScope }> | null;
  categories: ResourceModel<CategoryWidgetRow>;
  budgets: ResourceModel<BudgetWidgetRow>;
  canRequestCategoryDetail: boolean;
}>;

const MIN_INT64 = -9223372036854775808n;
const MAX_INT64 = 9223372036854775807n;
const MAX_ROWS = 1000;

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
    return d && Object.prototype.hasOwnProperty.call(d, 'value') ? d.value : undefined;
  } catch { return undefined; }
}
function dense(value: unknown, max: number): unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      Object.getOwnPropertyDescriptor(value, Symbol.iterator)) return null;
    const length = own(value, 'length');
    if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0 || length > max)
      return null;
    const rows: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const d = Object.getOwnPropertyDescriptor(value, String(i));
      if (!d || !Object.prototype.hasOwnProperty.call(d, 'value')) return null;
      rows.push(d.value);
    }
    return rows;
  } catch { return null; }
}
function text(value: unknown, max = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim() === value && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}
function currencyCode(value: unknown): value is string {
  return typeof value === 'string' && value.length === 3 && /^[A-Z]{3}$/.test(value);
}
function minor(value: unknown): bigint | null {
  let n: bigint;
  if (typeof value === 'bigint') n = value;
  else if (typeof value === 'string' && value.length <= 20 &&
    value.match(/^(?:0|-?[1-9]\d*)$/)?.[0] === value) n = BigInt(value);
  else return null;
  return n < MIN_INT64 || n > MAX_INT64 ? null : n;
}
function month(value: unknown): Month | null {
  if (typeof value !== 'string' || value.length !== 7) return null;
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!match || Number(match[1]) < 1) return null;
  const year = Number(match[1]), index = Number(match[2]) - 1;
  const start = new Date(0), end = new Date(0);
  // Date.UTC alone coerces years 0–99.
  start.setUTCFullYear(year, index, 1);
  end.setUTCFullYear(year, index + 1, 1);
  return { key: value, startAt: start.getTime(), endAt: end.getTime() };
}
function stamp(value: unknown): CategoryBudgetStamp | null {
  if (!record(value)) return null;
  const scopeKey = own(value, 'scopeKey'), generation = own(value, 'generation');
  return text(scopeKey) && text(generation) ? { scopeKey, generation } : null;
}
function sameStamp(a: CategoryBudgetStamp, b: CategoryBudgetStamp): boolean {
  return a.scopeKey === b.scopeKey && a.generation === b.generation;
}
function scopeOf(value: unknown): CategoryBudgetScope | null {
  if (!record(value)) return null;
  const kind = own(value, 'kind'), accountId = own(value, 'accountId');
  const accountLabel = own(value, 'accountLabel'), window = month(own(value, 'month'));
  const raw = own(value, 'currency');
  if (!text(accountLabel) || !window || !record(raw)) return null;
  const code = own(raw, 'code'), currencyKind = own(raw, 'kind');
  if (currencyKind !== 'single' && currencyKind !== 'mixed') return null;
  const currency: CurrencyScope | null = currencyKind === 'single' && currencyCode(code)
    ? { kind: 'single', code } : currencyKind === 'mixed' && code === undefined
      ? { kind: 'mixed' } : null;
  if (!currency) return null;
  if (kind === 'all-accounts' && accountId === undefined)
    return { kind, accountLabel, month: window.key, currency };
  if (kind === 'selected-account' && text(accountId, 128) && currency.kind === 'single')
    return { kind, accountId, accountLabel, month: window.key, currency };
  return null;
}
function sameScope(a: CategoryBudgetScope, b: CategoryBudgetScope): boolean {
  return a.kind === b.kind && a.accountId === b.accountId && a.accountLabel === b.accountLabel &&
    a.month === b.month && a.currency.kind === b.currency.kind &&
    (a.currency.kind === 'mixed' || (b.currency.kind === 'single' && a.currency.code === b.currency.code));
}
function unavailable<Row>(reason: string, freshness: ResourceModel<Row>['freshness'] = 'unknown'): ResourceModel<Row> {
  return { status: 'unavailable', reason, coverage: 'unknown', freshness, asOfMs: null, hasMore: false, rows: [] };
}
function currentContext(value: unknown): CategoryBudgetDisplayContext | null {
  if (!record(value) || own(value, 'connection') !== 'connected' ||
    own(value, 'proof') !== 'verified-provider-account-grant') return null;
  const scope = scopeOf(own(value, 'scope')), displayStamp = stamp(own(value, 'displayStamp'));
  const scopes = dense(own(value, 'scopes'), 100);
  if (!scope || !displayStamp || !scopes || !scopes.every((item) => text(item)) ||
    new Set(scopes).size !== scopes.length) return null;
  return { connection: 'connected', proof: 'verified-provider-account-grant', scope, displayStamp, scopes: scopes as string[] };
}
function allowed(scopes: readonly string[], resource: Resource): boolean {
  return scopes.includes(resource + ':read') || scopes.includes(resource + ':write');
}
function windowMatches(value: unknown, expected: Month): boolean {
  return record(value) && own(value, 'startAt') === expected.startAt && own(value, 'endAt') === expected.endAt;
}
function acceptsCurrency(scope: CurrencyScope, code: string | null): boolean {
  return code === null || scope.kind === 'mixed' || scope.code === code;
}
function icon(row: Record<string, unknown>): string | null {
  const value = own(row, 'icon');
  return text(value, 80) ? value : null;
}
function readCategory(row: Record<string, unknown>, scope: CategoryBudgetScope, attestedMonth: boolean): CategoryWidgetRow | null {
  const id = own(row, 'id'), name = own(row, 'name'), kind = own(row, 'kind');
  if (!text(id, 128) || !text(name)) return null;
  const rawCurrency = own(row, 'monthCurrency');
  const currency = currencyCode(rawCurrency) ? rawCurrency : null;
  if (!acceptsCurrency(scope.currency, currency)) return null;
  const spent = attestedMonth && currency ? minor(own(row, 'monthSpentMinor')) : null;
  const received = attestedMonth && currency ? minor(own(row, 'monthReceivedMinor')) : null;
  // Category overview carries monthlyLimit fields, but categories:read is not
  // a budget grant. Never inspect or derive budget rows from this response.
  return { id, name, icon: icon(row), kind: kind === 'expense' || kind === 'income' ? kind : null,
    currency, monthSpentMinor: spent, monthReceivedMinor: received !== null && received >= 0n ? received : null };
}
function budgetAmounts(row: Record<string, unknown>): BudgetAmounts | null {
  const limit = minor(own(row, 'limitMinor')), spent = minor(own(row, 'spentMinor'));
  const remaining = minor(own(row, 'remainingMinor'));
  const alert = own(row, 'alertPercent'), percent = own(row, 'percentUsed'), tone = own(row, 'status');
  if (limit === null || limit <= 0n || spent === null || remaining === null ||
    remaining !== limit - spent || typeof alert !== 'number' || !Number.isFinite(alert) ||
    alert < 1 || alert > 100) return null;
  const usedBasisPoints = (spent * 10_000n) / limit;
  // Verify the provider's approximate percent for consistency, not as money.
  if (typeof percent !== 'number' || !Number.isFinite(percent) ||
    percent !== Number(usedBasisPoints) / 100) return null;
  // Match convex/categories/limits.ts threshold order, including refunds.
  const status: BudgetTone = spent >= limit ? 'exceeded'
    : usedBasisPoints >= 9000n ? 'near-limit'
      : usedBasisPoints >= 0n && Number(usedBasisPoints) / 100 >= Math.min(alert, 90) ? 'warning' : 'normal';
  if (tone !== status) return null;
  const meterBasisPoints = Number(usedBasisPoints < 0n ? 0n : usedBasisPoints > 10_000n ? 10_000n : usedBasisPoints);
  return { limitMinor: limit, spentMinor: spent, remainingMinor: remaining, usedBasisPoints,
    meterBasisPoints, alertPercent: alert, status };
}
function readBudget(row: Record<string, unknown>, scope: CategoryBudgetScope, expectedMonth: Month, observedInMonth: boolean): BudgetWidgetRow | null {
  const categoryId = own(row, 'categoryId'), name = own(row, 'name'), currency = own(row, 'currency');
  if (!text(categoryId, 128) || !text(name) || !currencyCode(currency) ||
    !acceptsCurrency(scope.currency, currency) || !observedInMonth || !windowMatches(row, expectedMonth)) return null;
  return { categoryId, name, icon: icon(row), currency, month: expectedMonth.key, amounts: budgetAmounts(row) };
}
function project<Row>(
  current: CategoryBudgetDisplayContext,
  value: unknown,
  resource: Resource,
  nowMs: number,
  readRow: (row: Record<string, unknown>, expectedMonth: Month, attestedMonth: boolean, observedInMonth: boolean) => Row | null,
  rowKey: (row: Row) => string,
  amountsKnown: (row: Row) => boolean,
): ResourceModel<Row> {
  if (!allowed(current.scopes, resource)) return unavailable('missing-resource-scope');
  if (!record(value) || own(value, 'resource') !== resource || own(value, 'connection') !== 'connected')
    return unavailable('missing-current-resource');
  const scope = scopeOf(own(value, 'scope')), displayStamp = stamp(own(value, 'displayStamp'));
  if (!scope || !displayStamp || !sameScope(current.scope, scope) || !sameStamp(current.displayStamp, displayStamp))
    return unavailable('scope-or-generation-mismatch');
  const status = own(value, 'status');
  if (status === 'loading') return { ...unavailable<Row>('loading'), status: 'loading' };
  if (status !== 'ready' && status !== 'partial' && status !== 'empty') return unavailable('resource-error');
  const freshness = own(value, 'freshness');
  const fresh = record(freshness) ? own(freshness, 'status') : undefined;
  const asOf = record(freshness) ? own(freshness, 'asOfMs') : undefined;
  if (fresh !== 'fresh') return unavailable('data-not-current', fresh === 'stale' ? 'stale' : 'unknown');
  if (typeof asOf !== 'number' || !Number.isSafeInteger(asOf) || asOf < 0 || asOf > nowMs)
    return unavailable('observation-time-unverified');
  const items = dense(own(value, 'items'), MAX_ROWS), hasMore = own(value, 'hasMore');
  const inputCoverage = own(value, 'coverage');
  if (!items || typeof hasMore !== 'boolean' || (status === 'empty' && items.length !== 0) ||
    (inputCoverage !== 'complete' && inputCoverage !== 'page' && inputCoverage !== 'unknown'))
    return unavailable('invalid-resource-page');
  const expectedMonth = month(current.scope.month)!;
  // These endpoints describe the provider's current UTC month, never historical requests.
  const observedInMonth = asOf >= expectedMonth.startAt && asOf < expectedMonth.endAt;
  if (!observedInMonth) return unavailable('month-unavailable');
  const window = own(value, 'categoryWindow');
  const attestedMonth = observedInMonth && record(window) && own(window, 'kind') === 'provider-utc-month' &&
    windowMatches(window, expectedMonth);
  // Preflight canonical identities before projecting any labels or amounts.
  // Repetition in one current observation is ambiguous even if one body is
  // malformed or both happen to be identical. A foreign row cannot shadow
  // a current identity, and its data descriptor is not consulted.
  const identityField = resource === 'categories' ? 'id' : 'categoryId';
  const unique = new Map<string, Record<string, unknown>>();
  const seen = new Set<string>();
  let rejected = false;
  for (const item of items) {
    if (!record(item)) { rejected = true; continue; }
    const rowStamp = stamp(own(item, 'displayStamp'));
    if (!rowStamp || !sameStamp(current.displayStamp, rowStamp)) { rejected = true; continue; }
    const raw = own(item, 'data');
    if (!record(raw)) { rejected = true; continue; }
    const identity = own(raw, identityField);
    if (!text(identity, 128)) { rejected = true; continue; }
    if (seen.has(identity)) {
      unique.delete(identity);
      rejected = true;
      continue;
    }
    seen.add(identity);
    unique.set(identity, raw);
  }

  const rows: Row[] = [];
  for (const [identity, raw] of unique) {
    const row = readRow(raw, expectedMonth, attestedMonth, observedInMonth);
    if (!row || rowKey(row) !== identity) { rejected = true; continue; }
    rows.push(row);
  }
  const coverage: Coverage = !hasMore && !rejected && status !== 'partial' && inputCoverage === 'complete'
    ? 'complete' : inputCoverage === 'unknown' && !hasMore && !rejected ? 'unknown' : 'partial';
  const complete = coverage === 'complete' && rows.every(amountsKnown);
  return { status: complete ? (rows.length ? 'ready' : 'empty') : 'partial',
    reason: complete ? null : 'incomplete-or-unknown-data', coverage, freshness: 'fresh', asOfMs: asOf, hasMore, rows };
}

/** Independent normal resource projections. No fake totals, rollover, history or budget joins from pages. */
export function deriveCategoryBudgetModel(
  expected: unknown, categorySnapshot: unknown, budgetSnapshot: unknown, nowMs: number,
): CategoryBudgetModel {
  const blank = (reason: string): CategoryBudgetModel => ({
    scope: null, categories: unavailable(reason), budgets: unavailable(reason), canRequestCategoryDetail: false,
  });
  const current = currentContext(expected);
  if (!current || !Number.isSafeInteger(nowMs) || nowMs < 0) return blank('invalid-current-context');
  if (current.scope.kind !== 'all-accounts') return blank('selected-account-derived-unsupported');
  const currentMonth = month(current.scope.month)!;
  if (nowMs < currentMonth.startAt || nowMs >= currentMonth.endAt) return blank('month-unavailable');
  const { accountLabel, month: monthKey, currency } = current.scope;
  return {
    scope: { kind: 'all-accounts', accountLabel, month: monthKey, currency },
    categories: project(current, categorySnapshot, 'categories', nowMs,
      (row, _expected, attested) => readCategory(row, current.scope, attested), (row) => row.id,
      (row) => row.monthSpentMinor !== null && row.monthReceivedMinor !== null),
    budgets: project(current, budgetSnapshot, 'budgets', nowMs,
      (row, expectedMonth, _attested, observed) => readBudget(row, current.scope, expectedMonth, observed),
      (row) => row.categoryId, (row) => row.amounts !== null),
    canRequestCategoryDetail: allowed(current.scopes, 'categories'),
  };
}
