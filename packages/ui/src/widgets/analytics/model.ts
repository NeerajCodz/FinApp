/**
 * Portable read-only presentation data for the actual public FinApp /analytics/summary route.
 * No transaction reconstruction, FX, local native records, MCP, payment or provider calls.
 */
import { aggregateAnalytics, getAnalyticsRange, type AnalyticsPeriod } from '@convex/analytics/domain';

type DisplayStamp = Readonly<{ scopeKey: string; generation: string }>;
type Scope =
  | Readonly<{ kind: 'all-accounts'; accountLabel: string; accountIds?: never }>
  | Readonly<{ kind: 'selected-account'; accountLabel: string; accountIds: readonly string[] }>;
type ClockReceipt = Readonly<{ checkedAtMs: number; validUntilMs: number }>;
type ProfileSettings = ClockReceipt & Readonly<{
  source: 'finapp-rest-get-me';
  providerSubjectId: string;
  grantReceiptId: string;
  displayStamp: DisplayStamp;
  receiptId: string;
  currency: string;
  timeZone: string;
}>;

export type FinanceAnalyticsContext = ClockReceipt & Readonly<{
  connection: 'connected';
  proof: 'verified-provider-account-grant';
  providerSubjectId: string;
  grantReceiptId: string;
  displayStamp: DisplayStamp;
  scope: Scope;
  scopes: readonly string[];
  /** Trusted adapter's same-grant authenticated /me observation; not inferred from a user selection. */
  profileSettings: ProfileSettings;
}>;

type RequestRange = Readonly<{
  period: AnalyticsPeriod;
  startAt: number;
  endAt: number;
  previousStartAt: number;
}>;
type Selection = RequestRange & Readonly<{ currency: string; timeZone: string }>;
type Dimension = 'category' | 'account' | 'merchant';

export type FinanceAnalyticsControls = Readonly<{
  selection: Selection;
  breakdown: Dimension | null;
}>;

type ReadIdentity = Readonly<{
  source: 'finapp-rest-get-analytics-summary';
  connection: 'connected';
  scope: 'all-accounts';
  providerSubjectId: string;
  grantReceiptId: string;
  settingsReceiptId: string;
  displayStamp: DisplayStamp;
  /** Exact actual query sent, excluding unimplemented currency/timezone/account filter parameters. */
  request: RequestRange;
}>;

export type FinanceAnalyticsSnapshot = ReadIdentity &
  (
    | Readonly<{ status: 'loading' | 'error' }>
    | Readonly<{
        status: 'ready' | 'partial';
        coverage: 'whole-summary-response' | 'partial' | 'unknown';
        freshness:
          | Readonly<{ status: 'fresh'; asOfMs: number; validUntilMs: number }>
          | Readonly<{ status: 'stale' | 'unknown' }>;
        data: unknown;
      }>
  );

type MoneyField =
  | Readonly<{ status: 'reported'; minor: bigint }>
  | Readonly<{ status: 'missing' | 'invalid' | 'unavailable'; minor: null }>;
type Phase = 'before-observation' | 'contains-observation' | 'after-observation';
type PeriodBucket = Readonly<{ startAt: number; endAt: number; label: string; phase: Phase }>;
type SpendBucket = PeriodBucket & Readonly<{ netSpentMinor: bigint }>;
type CashflowBucket = PeriodBucket & Readonly<{
  incomeMinor: bigint;
  netSpentMinor: bigint;
  incomeLessNetSpentMinor: bigint;
}>;
type BreakdownRow = Readonly<{ id: string; label: string; netSpentMinor: bigint }>;
type Panel<T> = Readonly<{
  status: 'ready' | 'empty' | 'partial' | 'loading' | 'unavailable';
  reason: string | null;
  data: T | null;
}>;
type Summary = Readonly<{
  netSpent: MoneyField;
  income: MoneyField;
  previousNetSpent: MoneyField;
  /** Exact subtraction of two reported totals; never account balance, savings or spendable cash. */
  incomeLessNetSpent: MoneyField;
}>;
type Breakdown = Readonly<{
  rows: readonly BreakdownRow[];
  /** Refund-negative categories cannot form a positive composition chart. No numeric coercion here. */
  positiveCompositionEligible: boolean;
}>;
type SelectedBreakdown = Readonly<{
  selection: 'unselected' | 'invalid' | 'selected';
  dimension: Dimension | null;
  panel: Panel<Breakdown>;
}>;

// These old IDs are not registered or aliased to the new normal view data.
export const UNEXPOSED_ANALYTICS_LEGACY_IDS = Object.freeze([
  'spending.byCategory', 'spending.categoryRanking', 'spending.byMerchant', 'spending.dayOfWeek',
  'spending.hourHeatmap', 'spending.monthOverMonth', 'spending.yearInReview', 'spending.trend',
  'spending.forecast', 'spending.dailyAverage', 'spending.stackedCategories', 'spending.weekly',
  'spending.merchantTrend', 'spending.anomalies', 'spending.pace', 'spending.needsWants',
  'spending.byAccount', 'spending.yearHeatmap', 'spending.categoryDetail', 'spending.merchantDetail',
  'spending.weekendVsWeekday', 'spending.smallPurchases', 'spending.sharedVsPersonal', 'spending.daily',
  'income.summary', 'income.bySource', 'income.trend', 'income.vsExpenses', 'income.paydays',
  'income.savingsRate', 'income.salaryHistory', 'income.sideIncome',
  'cashflow.monthly', 'cashflow.periodSummary', 'cashflow.waterfall', 'cashflow.runway',
  'cashflow.projection', 'cashflow.weekly', 'cashflow.fixedVsVariable', 'cashflow.netTrend',
] as const);

export type FinanceAnalyticsModel = Readonly<{
  scope: Readonly<{ kind: 'all-accounts'; accountLabel: string }> | null;
  selection: Selection | null;
  coverage: 'whole-provider-response' | 'unavailable';
  asOfMs: number | null;
  /** Metadata derived from the observed requested time bounds, not data-completeness or forecast. */
  windowPhase: Phase | null;
  summary: Panel<Summary>;
  spendingChart: Panel<readonly SpendBucket[]>;
  cashflowChart: Panel<readonly CashflowBucket[]>;
  breakdowns: Readonly<Record<Dimension, Panel<Breakdown>>>;
  selectedBreakdown: SelectedBreakdown;
  basis: 'provider-reported-posted-single-default-currency-net-of-refunds';
  /** The DTO echoes currency, not timezone; current bucket geometry corroborates the profile setting. */
  timezoneBasis: 'verified-profile-and-current-bucket-boundaries-not-response-echo';
  unsupported: readonly [
    'prior-income', 'counts', 'forecasts', 'multi-period-history', 'exchange-rates',
    'per-account-filtered-aggregates', 'transaction-history-reconstruction',
  ];
}>;

const MAX_TIME = 8_640_000_000_000;
const INVALID = Symbol('invalid');
const DAY = 86_400_000;

function record(value: unknown): value is Record<string, unknown> {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  } catch { return false; }
}

function own(value: object, key: string): unknown {
  try {
    const field = Object.getOwnPropertyDescriptor(value, key);
    return field === undefined ? undefined :
      field.enumerable && Object.prototype.hasOwnProperty.call(field, 'value') ? field.value : INVALID;
  } catch { return INVALID; }
}

function dense(value: unknown, max: number): unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
    const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > max ||
      Reflect.ownKeys(value).length !== length + 1) return null;
    const result: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const element = own(value, String(i));
      if (element === undefined || element === INVALID) return null;
      result.push(element);
    }
    return result;
  } catch { return null; }
}

function text(value: unknown, max = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value === value.trim() && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}

function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && !/[^A-Za-z0-9_-]/.test(value);
}

function currency(value: unknown): value is string {
  return typeof value === 'string' && value.length === 3 && !/[^A-Z]/.test(value);
}

function time(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIME;
}

function clockReceipt(value: Record<string, unknown>, nowMs: number): ClockReceipt | null {
  const checkedAtMs = own(value, 'checkedAtMs');
  const validUntilMs = own(value, 'validUntilMs');
  return time(checkedAtMs) && time(validUntilMs) && checkedAtMs <= nowMs && nowMs < validUntilMs
    ? { checkedAtMs, validUntilMs } : null;
}

function namedZone(value: unknown): value is string {
  if (!text(value, 128) ||
    (value !== 'UTC' && !/^(?:[A-Za-z][A-Za-z0-9_.+-]*\/)+[A-Za-z][A-Za-z0-9_.+-]*$/.test(value))) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return true;
  } catch { return false; }
}

function stampOf(raw: unknown): DisplayStamp | null {
  if (!record(raw)) return null;
  const scopeKey = own(raw, 'scopeKey'), generation = own(raw, 'generation');
  return text(scopeKey) && text(generation) ? { scopeKey, generation } : null;
}

function sameStamp(expected: DisplayStamp, raw: unknown): boolean {
  const other = stampOf(raw);
  return other !== null && expected.scopeKey === other.scopeKey && expected.generation === other.generation;
}

function scopeOf(raw: unknown): Scope | null {
  if (!record(raw) || own(raw, 'accountId') !== undefined) return null;
  const kind = own(raw, 'kind'), accountLabel = own(raw, 'accountLabel'), accountIds = own(raw, 'accountIds');
  if (!text(accountLabel)) return null;
  if (kind === 'all-accounts' && accountIds === undefined) return { kind, accountLabel };
  if (kind !== 'selected-account') return null;
  const ids = dense(accountIds, 1000);
  return ids?.length && ids.every(id) && new Set(ids).size === ids.length ? { kind, accountLabel, accountIds: ids } : null;
}

function profileOf(raw: unknown, nowMs: number, providerSubjectId: string, grantReceiptId: string,
  displayStamp: DisplayStamp): ProfileSettings | null {
  if (!record(raw) || own(raw, 'source') !== 'finapp-rest-get-me' ||
    own(raw, 'providerSubjectId') !== providerSubjectId || own(raw, 'grantReceiptId') !== grantReceiptId ||
    !sameStamp(displayStamp, own(raw, 'displayStamp'))) return null;
  const receipt = clockReceipt(raw, nowMs);
  const receiptId = own(raw, 'receiptId'), code = own(raw, 'currency'), timeZone = own(raw, 'timeZone');
  return receipt && text(receiptId) && currency(code) && namedZone(timeZone)
    ? { ...receipt, source: 'finapp-rest-get-me', providerSubjectId, grantReceiptId,
        displayStamp, receiptId, currency: code, timeZone } : null;
}

function contextOf(raw: unknown, nowMs: number): FinanceAnalyticsContext | null {
  if (!record(raw) || own(raw, 'connection') !== 'connected' ||
    own(raw, 'proof') !== 'verified-provider-account-grant') return null;
  const lease = clockReceipt(raw, nowMs);
  const providerSubjectId = own(raw, 'providerSubjectId'), grantReceiptId = own(raw, 'grantReceiptId');
  const scope = scopeOf(own(raw, 'scope')), displayStamp = stampOf(own(raw, 'displayStamp'));
  const scopes = dense(own(raw, 'scopes'), 100);
  if (!lease || !scope || !displayStamp || !id(providerSubjectId) || !text(grantReceiptId) ||
    !scopes || !scopes.every((value): value is string => text(value)) ||
    new Set(scopes).size !== scopes.length) return null;
  const profileSettings = profileOf(own(raw, 'profileSettings'), nowMs, providerSubjectId, grantReceiptId, displayStamp);
  if (!profileSettings || profileSettings.checkedAtMs < lease.checkedAtMs) return null;
  return { ...lease, connection: 'connected', proof: 'verified-provider-account-grant',
    providerSubjectId, grantReceiptId, scope, displayStamp, scopes, profileSettings };
}

function requestOf(raw: unknown): RequestRange | null {
  if (!record(raw)) return null;
  const period = own(raw, 'period'), startAt = own(raw, 'startAt'), endAt = own(raw, 'endAt');
  const previousStartAt = own(raw, 'previousStartAt');
  if ((period !== 'week' && period !== 'month' && period !== 'year') ||
    !time(startAt) || !time(endAt) || !time(previousStartAt) || previousStartAt >= startAt || startAt >= endAt) return null;
  return { period, startAt, endAt, previousStartAt };
}

/** The actual REST request contains exactly these four own enumerable data fields. */
function exactProviderRequest(raw: unknown): RequestRange | null {
  if (!record(raw)) return null;
  try {
    const keys = Reflect.ownKeys(raw);
    if (keys.length !== 4 || keys.some(key =>
      key !== 'period' && key !== 'startAt' && key !== 'endAt' && key !== 'previousStartAt')) return null;
    // requestOf reads own enumerable data descriptors and validates every required value.
    return requestOf(raw);
  } catch { return null; }
}

function sameRequest(a: RequestRange, b: RequestRange): boolean {
  return a.period === b.period && a.startAt === b.startAt && a.endAt === b.endAt &&
    a.previousStartAt === b.previousStartAt;
}

function selectionOf(raw: unknown): Selection | null {
  if (!record(raw) || own(raw, 'accountIds') !== undefined || own(raw, 'accountId') !== undefined) return null;
  const request = requestOf(raw);
  const code = own(raw, 'currency'), timeZone = own(raw, 'timeZone');
  if (!request || !currency(code) || !namedZone(timeZone)) return null;
  const { period, startAt, endAt, previousStartAt } = request;
  // This first ordinary module accepts only the native FinApp canonical period, not custom ranges.
  try {
    const canonical = getAnalyticsRange(period, startAt, timeZone);
    if (canonical.startAt !== startAt || canonical.endAt !== endAt || canonical.previousStartAt !== previousStartAt)
      return null;
    const limits: Record<AnalyticsPeriod, readonly [number, number]> = { week: [6 * DAY, 8 * DAY],
      month: [27 * DAY, 32 * DAY], year: [360 * DAY, 367 * DAY] };
    const [min, max] = limits[period];
    if (endAt - startAt < min || endAt - startAt > max ||
      startAt - previousStartAt < min || startAt - previousStartAt > max) return null;
    return { ...request, currency: code, timeZone };
  } catch { return null; }
}

function money(raw: unknown, nonnegative = false): MoneyField {
  if (raw === undefined) return { status: 'missing', minor: null };
  // REST JSON serializes aggregate BigInts as decimal strings. Totals are not single int64 records.
  if (typeof raw !== 'string' || raw.length > 41 || raw !== raw.trim() ||
    !/^(?:0|[1-9][0-9]{0,39}|-[1-9][0-9]{0,39})$/.test(raw) || (nonnegative && raw.startsWith('-')))
    return { status: 'invalid', minor: null };
  return { status: 'reported', minor: BigInt(raw) };
}

function difference(a: MoneyField, b: MoneyField): MoneyField {
  return a.status === 'reported' && b.status === 'reported'
    ? { status: 'reported', minor: a.minor - b.minor }
    : { status: 'unavailable', minor: null };
}

function panel<T>(status: Panel<T>['status'], reason: string | null, data: T | null = null): Panel<T> {
  return { status, reason, data };
}

function unavailable<T>(reason: string): Panel<T> {
  return panel('unavailable', reason);
}

function phase(startAt: number, endAt: number, asOfMs: number): Phase {
  return endAt <= asOfMs ? 'before-observation' : startAt > asOfMs ? 'after-observation' : 'contains-observation';
}

function chosen(raw: unknown, all: FinanceAnalyticsModel['breakdowns']): SelectedBreakdown {
  if (raw === null) return { selection: 'unselected', dimension: null, panel: unavailable('no-breakdown-selected') };
  if (raw !== 'category' && raw !== 'account' && raw !== 'merchant')
    return { selection: 'invalid', dimension: null, panel: unavailable('invalid-breakdown-selection') };
  return { selection: 'selected', dimension: raw, panel: all[raw] };
}

const unsupported = Object.freeze([
  'prior-income', 'counts', 'forecasts', 'multi-period-history', 'exchange-rates',
  'per-account-filtered-aggregates', 'transaction-history-reconstruction',
] as const);
const basis = 'provider-reported-posted-single-default-currency-net-of-refunds' as const;
const timezoneBasis = 'verified-profile-and-current-bucket-boundaries-not-response-echo' as const;

function hidden(reason: string, scope: FinanceAnalyticsModel['scope'], selection: Selection | null,
  requestedDimension: unknown, status: 'unavailable' | 'loading' = 'unavailable'): FinanceAnalyticsModel {
  const breakdowns = { category: panel<Breakdown>(status, reason), account: panel<Breakdown>(status, reason),
    merchant: panel<Breakdown>(status, reason) };
  return { scope, selection, asOfMs: null, windowPhase: null, coverage: 'unavailable',
    summary: panel(status, reason), spendingChart: panel(status, reason), cashflowChart: panel(status, reason),
    breakdowns, selectedBreakdown: chosen(requestedDimension, breakdowns), basis, timezoneBasis, unsupported };
}

type BucketData = Readonly<{ base: PeriodBucket; spent: MoneyField; income: MoneyField }>;

function bucketsOf(raw: unknown, selection: Selection, asOfMs: number): readonly BucketData[] | null {
  const rows = dense(raw, 31);
  if (!rows) return null;
  try {
    // Reuse the real FinApp calendar boundary function by generating only no-data geometry.
    // Never use the zero amounts created by this helper as observed financial data.
    const canonical = aggregateAnalytics([], [], selection.currency, selection.period,
      selection.startAt, selection.endAt, selection.timeZone).buckets;
    if (rows.length !== canonical.length || !canonical.length ||
      canonical[0].startAt !== selection.startAt ||
      canonical[canonical.length - 1].endAt !== selection.endAt) return null;
    const validated: { row: Record<string, unknown>; base: PeriodBucket }[] = [];
    // First corroborate the complete current bucket geometry and labels.
    // Do not inspect earlier monetary descriptors if a later boundary is invalid.
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], expected = canonical[i];
      if (!record(row) || own(row, 'currency') !== undefined ||
        own(row, 'startAt') !== expected.startAt || own(row, 'endAt') !== expected.endAt) return null;
      const label = own(row, 'label');
      if (!text(label, 80) || label !== expected.label) return null;
      validated.push({ row, base: { startAt: expected.startAt, endAt: expected.endAt,
        label, phase: phase(expected.startAt, expected.endAt, asOfMs) } });
    }
    const projected: BucketData[] = [];
    for (const { row, base } of validated) {
      const spent = money(own(row, 'amountMinor'));
      const income = money(own(row, 'incomeMinor'), true);
      if (base.startAt === base.endAt && (
        (spent.status === 'reported' && spent.minor !== 0n) ||
        (income.status === 'reported' && income.minor !== 0n))) return null;
      projected.push({ base, spent, income });
    }
    return projected;
  } catch { return null; }
}

function breakdownOf(raw: unknown, dimension: Dimension): Panel<Breakdown> {
  if (raw === undefined) return unavailable('breakdown-not-returned');
  const rows = dense(raw, 2000);
  if (!rows) return unavailable('breakdown-invalid');
  const seen = new Set<string>(), projected: BreakdownRow[] = [];
  for (const row of rows) {
    if (!record(row) || own(row, 'currency') !== undefined) return unavailable('breakdown-invalid');
    const itemId = own(row, 'id'), label = own(row, 'label');
    if (!text(label, 1024) || !text(itemId, 1024) || seen.has(itemId) ||
      (dimension === 'merchant' ? itemId !== label : !id(itemId))) return unavailable('breakdown-invalid');
    const amount = money(own(row, 'amountMinor'));
    if (amount.status !== 'reported') return unavailable('breakdown-invalid');
    seen.add(itemId);
    projected.push({ id: itemId, label, netSpentMinor: amount.minor });
  }
  const positiveCompositionEligible = projected.every(row => row.netSpentMinor >= 0n) &&
    projected.some(row => row.netSpentMinor > 0n);
  return panel(projected.length ? 'ready' : 'empty', null, { rows: projected, positiveCompositionEligible });
}

function bucketSum(rows: readonly BucketData[], metric: 'spent' | 'income'): bigint | null {
  let sum = 0n;
  for (const row of rows) {
    const field = row[metric];
    if (field.status !== 'reported') return null;
    sum += field.minor;
  }
  return sum;
}

function breakdownSum(value: Panel<Breakdown>): bigint | null {
  return value.data === null ? null : value.data.rows.reduce((sum, row) => sum + row.netSpentMinor, 0n);
}

function consistent(values: readonly (bigint | null)[]): boolean {
  const known = values.filter((value): value is bigint => value !== null);
  return known.length === 0 || known.every(value => value === known[0]);
}

function spending(rows: readonly BucketData[]): Panel<readonly SpendBucket[]> {
  const projected: SpendBucket[] = [];
  for (const { base, spent } of rows) {
    if (spent.status !== 'reported') return unavailable('bucket-spending-not-complete');
    projected.push({ ...base, netSpentMinor: spent.minor });
  }
  return panel('ready', null, projected);
}

function cashflow(rows: readonly BucketData[]): Panel<readonly CashflowBucket[]> {
  const projected: CashflowBucket[] = [];
  for (const { base, spent, income } of rows) {
    if (spent.status !== 'reported' || income.status !== 'reported') return unavailable('bucket-cashflow-not-complete');
    projected.push({ ...base, incomeMinor: income.minor, netSpentMinor: spent.minor,
      incomeLessNetSpentMinor: income.minor - spent.minor });
  }
  return panel('ready', null, projected);
}

export function buildFinanceAnalyticsModel(expected: unknown, raw: unknown, controls: unknown, nowMs: number): FinanceAnalyticsModel {
  const context = time(nowMs) ? contextOf(expected, nowMs) : null;
  const selectedDimension = record(controls) ? own(controls, 'breakdown') : undefined;
  const stop = (reason: string, scope: FinanceAnalyticsModel['scope'] = null, selection: Selection | null = null,
    status: 'unavailable' | 'loading' = 'unavailable') => hidden(reason, scope, selection, selectedDimension, status);
  if (!context) return stop('unverified-current-grant-or-profile-settings');
  if (context.scope.kind !== 'all-accounts') return stop('selected-account-analytics-not-supported');
  if (!context.scopes.includes('analytics:read') || !context.scopes.includes('profile:read'))
    return stop('analytics-or-profile-read-scope-not-granted');
  const scope = context.scope;
  const selection = record(controls) ? selectionOf(own(controls, 'selection')) : null;
  if (!selection) return stop('invalid-or-noncanonical-selection', scope);
  if (selection.currency !== context.profileSettings.currency || selection.timeZone !== context.profileSettings.timeZone)
    return stop('only-verified-provider-default-currency-and-timezone', scope);

  if (!record(raw) || own(raw, 'source') !== 'finapp-rest-get-analytics-summary' ||
    own(raw, 'connection') !== 'connected' || own(raw, 'scope') !== 'all-accounts' ||
    own(raw, 'providerSubjectId') !== context.providerSubjectId || own(raw, 'grantReceiptId') !== context.grantReceiptId ||
    own(raw, 'settingsReceiptId') !== context.profileSettings.receiptId ||
    !sameStamp(context.displayStamp, own(raw, 'displayStamp'))) return stop('scope-mismatch', scope, selection);
  const request = exactProviderRequest(own(raw, 'request'));
  if (!request || !sameRequest(selection, request)) return stop('request-mismatch', scope, selection);
  const status = own(raw, 'status');
  if (status === 'loading') return stop('loading', scope, selection, 'loading');
  if (status === 'partial') return stop('summary-coverage-unverified', scope, selection);
  if (status !== 'ready') return stop('observation-unavailable', scope, selection);
  const freshness = own(raw, 'freshness');
  if (!record(freshness)) return stop('unknown-freshness', scope, selection);
  const freshnessStatus = own(freshness, 'status');
  if (freshnessStatus === 'stale') return stop('stale-observation', scope, selection);
  if (freshnessStatus !== 'fresh') return stop('unknown-freshness', scope, selection);
  const asOfMs = own(freshness, 'asOfMs'), validUntilMs = own(freshness, 'validUntilMs');
  if (!time(asOfMs) || !time(validUntilMs) || asOfMs > nowMs ||
    asOfMs < context.profileSettings.checkedAtMs || validUntilMs <= asOfMs)
    return stop('unknown-freshness', scope, selection);
  if (nowMs >= validUntilMs) return stop('stale-observation', scope, selection);
  if (own(raw, 'coverage') !== 'whole-summary-response') return stop('summary-coverage-unverified', scope, selection);
  const data = own(raw, 'data');
  if (!record(data) || own(data, 'currency') !== selection.currency ||
    own(data, 'hasMore') !== undefined || own(data, 'nextCursor') !== undefined) return stop('currency-or-response-mismatch', scope, selection);

  const rows = bucketsOf(own(data, 'buckets'), selection, asOfMs);
  // Without exact canonical current bucket boundaries the response does not independently
  // corroborate the verified profile period/timezone. Suppress every financial panel.
  if (!rows) return stop('summary-period-boundaries-not-corroborated', scope, selection);
  const netSpent = money(own(data, 'spentMinor')), income = money(own(data, 'incomeMinor'), true);
  const previousNetSpent = money(own(data, 'previousSpentMinor'));
  const breakdowns = {
    category: breakdownOf(own(data, 'categoryBreakdown'), 'category'),
    account: breakdownOf(own(data, 'accountBreakdown'), 'account'),
    merchant: breakdownOf(own(data, 'merchantBreakdown'), 'merchant'),
  };
  if (!consistent([netSpent.minor, bucketSum(rows, 'spent'),
    breakdownSum(breakdowns.category), breakdownSum(breakdowns.account), breakdownSum(breakdowns.merchant)]) ||
    !consistent([income.minor, bucketSum(rows, 'income')])) return stop('contradictory-provider-aggregates', scope, selection);

  const summary: Summary = { netSpent, income, previousNetSpent, incomeLessNetSpent: difference(income, netSpent) };
  const summaryComplete = [netSpent, income, previousNetSpent].every(value => value.status === 'reported');
  return { scope, selection, coverage: 'whole-provider-response', asOfMs,
    windowPhase: phase(selection.startAt, selection.endAt, asOfMs),
    summary: panel(summaryComplete ? 'ready' : 'partial', summaryComplete ? null : 'some-summary-fields-not-available', summary),
    spendingChart: spending(rows), cashflowChart: cashflow(rows), breakdowns,
    selectedBreakdown: chosen(selectedDimension, breakdowns), basis, timezoneBasis, unsupported };
}
