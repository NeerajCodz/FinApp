/**
 * Controlled ordinary FinApp schedule projection, backed by authenticated GET /recurring metadata only.
 * This is not grant verification. The trusted adapter must enforce the provider grant and bind the
 * display scope to the viewer/profile/connection/grant and each committed generation to one read.
 * For assembled pages, freshness uses the earliest response and the shortest applicable window.
 * Discard superseded reads, rotate on an A → B → A rebind, and never fall back to broad data.
 */
export type RecurringDisplayStamp = Readonly<{ scopeKey: string; generation: string }>;

export type FinanceRecurringContext = Readonly<{
  connection: 'connected';
  proof: 'verified-provider-account-grant';
  providerSubjectId: string;
  grantReceiptId: string;
  checkedAtMs: number;
  validUntilMs: number;
  scope:
    | Readonly<{ kind: 'all-accounts'; accountLabel: string; accountIds?: never }>
    | Readonly<{ kind: 'selected-account'; accountLabel: string; accountIds: readonly string[] }>;
  displayStamp: RecurringDisplayStamp;
  scopes: readonly string[];
}>;

type ReadFreshness =
  | Readonly<{ status: 'fresh'; asOfMs: number; validUntilMs: number }>
  | Readonly<{ status: 'stale' | 'unknown' }>;

type ReadIdentity = Readonly<{
  source: 'finapp-rest-get-recurring';
  connection: 'connected';
  scope: 'all-accounts';
  providerSubjectId: string;
  grantReceiptId: string;
  displayStamp: RecurringDisplayStamp;
}>;

export type FinanceRecurringSnapshot = ReadIdentity &
  (
    | Readonly<{ status: 'loading' | 'error' }>
    | Readonly<{
        status: 'ready' | 'partial';
        freshness: ReadFreshness;
        /**
         * Only the trusted adapter can attest that the authenticated cursor chain was
         * consumed from its first page. A bare last page is not all-returned-pages.
         */
        coverage: 'all-returned-pages' | 'page' | 'unknown';
        hasMore: boolean;
        rows: readonly Readonly<{ displayStamp: RecurringDisplayStamp; data: unknown }>[];
      }>
  );

export type FinanceRecurringControls = Readonly<{
  ruleId: string | null;
  calendar: Readonly<{ month: string; timeZone: string }> | null;
}>;

type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
type DateField =
  | Readonly<{ kind: 'reported'; epochMs: number }>
  | Readonly<{ kind: 'reported-zero'; epochMs: 0 }>
  | Readonly<{ kind: 'not-returned' | 'invalid'; epochMs: null }>;

export type RecurringScheduleRule = Readonly<{
  id: string;
  name: string;
  frequency: RecurringFrequency | null;
  interval: number | null;
  nextOccurrence: DateField;
  endDate: DateField;
  enabled: boolean | null;
  autoCreate: boolean | null;
  /** Enabled is the provider flag, not proof that this row is active or will post. */
  lifecycle: 'not-returned';
}>;

export type ReportedRecurringDate = Readonly<{
  ruleId: string;
  name: string;
  timestampMs: number;
  timeRelation: 'before-now' | 'at-now' | 'after-now';
  enabled: boolean | null;
  autoCreate: boolean | null;
}>;

type CalendarDay = Readonly<{ dateKey: string; dates: readonly ReportedRecurringDate[] }>;
type Observation<Row> = Readonly<{
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'unavailable';
  reason: string | null;
  coverage: 'all-returned-pages' | 'partial' | 'unknown';
  asOfMs: number | null;
  hasMore: boolean | null;
  rows: readonly Row[];
}>;

type RuleSelection =
  | Readonly<{ status: 'present'; rule: RecurringScheduleRule }>
  | Readonly<{
      status: 'not-selected' | 'invalid-selection' | 'not-in-loaded-pages' | 'not-returned' | 'loading' | 'unavailable';
      rule: null;
    }>;

const unsupported = Object.freeze({
  amountAndCurrency: 'not-returned-by-recurring-rest',
  transactionTemplate: 'not-returned-by-recurring-rest',
  subscriptionClassification: 'not-returned-by-recurring-rest',
  subscriptionCosts: 'not-returned-by-recurring-rest',
  subscriptionPriceHistory: 'not-returned-by-recurring-rest',
  financialCommitments: 'not-returned-by-recurring-rest',
  lifecycle: 'not-returned-by-recurring-rest',
  generatedOccurrences: 'not-derived',
  writes: 'not-supported',
} as const);

export type FinanceRecurringModel = Readonly<{
  scope: Readonly<{ kind: 'all-accounts'; accountLabel: string }> | null;
  rules: Observation<RecurringScheduleRule>;
  selectedRule: RuleSelection;
  /** Only the one exact nextOccurrence returned per row; not obligations or evidence of a charge. */
  reportedNextDates: Observation<ReportedRecurringDate>;
  calendar: Readonly<{
    selection: 'not-selected' | 'invalid-selection' | 'selected';
    month: string | null;
    timeZone: string | null;
    days: Observation<CalendarDay>;
  }>;
  occurrenceBasis: 'provider-reported-next-timestamp-only';
  unsupported: typeof unsupported;
}>;

const MAX_TIME = 8_640_000_000_000;
const INVALID = Symbol('invalid-field');

function isRecord(value: unknown): value is Record<string, unknown> {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  } catch {
    return false;
  }
}

function own(value: object, key: string): unknown {
  try {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field) return undefined;
    return field.enumerable && Object.prototype.hasOwnProperty.call(field, 'value')
      ? field.value
      : INVALID;
  } catch {
    return INVALID;
  }
}

function dense(value: unknown, max: number): unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
    const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > max) return null;
    if (Reflect.ownKeys(value).length !== length + 1) return null;
    const rows: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const cell = own(value, String(i));
      if (cell === undefined || cell === INVALID) return null;
      rows.push(cell);
    }
    return rows;
  } catch {
    return null;
  }
}

function boundedText(value: unknown, max = 256): value is string {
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

function stampOf(value: unknown): RecurringDisplayStamp | null {
  if (!isRecord(value)) return null;
  const scopeKey = own(value, 'scopeKey');
  const generation = own(value, 'generation');
  return boundedText(scopeKey) && boundedText(generation) ? { scopeKey, generation } : null;
}

function hasStamp(expected: RecurringDisplayStamp, raw: unknown): boolean {
  const other = stampOf(raw);
  return other !== null && expected.scopeKey === other.scopeKey && expected.generation === other.generation;
}

function scopeOf(value: unknown): FinanceRecurringContext['scope'] | null {
  if (!isRecord(value) || own(value, 'accountId') !== undefined) return null;
  const kind = own(value, 'kind');
  const accountLabel = own(value, 'accountLabel');
  const accountIds = own(value, 'accountIds');
  if (!boundedText(accountLabel)) return null;
  if (kind === 'all-accounts' && accountIds === undefined) return { kind, accountLabel };
  if (kind !== 'selected-account') return null;
  const selectedIds = dense(accountIds, 1000);
  if (!selectedIds?.length || !selectedIds.every(id) || new Set(selectedIds).size !== selectedIds.length) return null;
  return { kind, accountLabel, accountIds: selectedIds };
}

function contextOf(value: unknown, nowMs: number): FinanceRecurringContext | null {
  if (!isRecord(value) || own(value, 'connection') !== 'connected' ||
      own(value, 'proof') !== 'verified-provider-account-grant') return null;
  const scope = scopeOf(own(value, 'scope'));
  const displayStamp = stampOf(own(value, 'displayStamp'));
  const scopes = dense(own(value, 'scopes'), 100);
  const providerSubjectId = own(value, 'providerSubjectId');
  const grantReceiptId = own(value, 'grantReceiptId');
  const checkedAtMs = own(value, 'checkedAtMs');
  const validUntilMs = own(value, 'validUntilMs');
  if (!scope || !displayStamp || !id(providerSubjectId) || !boundedText(grantReceiptId) ||
      !time(checkedAtMs) || !time(validUntilMs) || checkedAtMs > nowMs || nowMs >= validUntilMs ||
      !scopes || !scopes.every((item): item is string => boundedText(item)) ||
      new Set(scopes).size !== scopes.length) return null;
  return { connection: 'connected', proof: 'verified-provider-account-grant', scope, displayStamp,
    scopes, providerSubjectId, grantReceiptId, checkedAtMs, validUntilMs };
}

function dateOf(raw: unknown): DateField {
  if (raw === undefined) return { kind: 'not-returned', epochMs: null };
  if (!time(raw)) return { kind: 'invalid', epochMs: null };
  if (raw === 0) return { kind: 'reported-zero', epochMs: 0 };
  return { kind: 'reported', epochMs: raw };
}

function frequencyOf(value: unknown): RecurringFrequency | null {
  switch (value) {
    case 'daily':
    case 'weekly':
    case 'monthly':
    case 'yearly':
    case 'custom':
      return value;
    default:
      return null;
  }
}

function rowOf(data: Record<string, unknown>, ruleId: string): RecurringScheduleRule | null {
  const name = own(data, 'name');
  if (!boundedText(name)) return null;
  const rawInterval = own(data, 'interval');
  const rawEnabled = own(data, 'enabled');
  const rawAutoCreate = own(data, 'autoCreate');
  return {
    id: ruleId,
    name,
    frequency: frequencyOf(own(data, 'frequency')),
    interval: typeof rawInterval === 'number' && Number.isSafeInteger(rawInterval) && rawInterval > 0
      ? rawInterval
      : null,
    nextOccurrence: dateOf(own(data, 'nextOccurrence')),
    endDate: dateOf(own(data, 'endDate')),
    enabled: typeof rawEnabled === 'boolean' ? rawEnabled : null,
    autoCreate: typeof rawAutoCreate === 'boolean' ? rawAutoCreate : null,
    lifecycle: 'not-returned',
  };
}

function incomplete(row: RecurringScheduleRule): boolean {
  return row.frequency === null || row.interval === null || row.enabled === null ||
    row.autoCreate === null || row.nextOccurrence.kind === 'invalid' ||
    row.nextOccurrence.kind === 'not-returned' || row.endDate.kind === 'invalid' ||
    (row.endDate.kind === 'reported' && row.nextOccurrence.kind === 'reported' &&
      row.endDate.epochMs < row.nextOccurrence.epochMs);
}

function unavailable<Row>(reason: string): Observation<Row> {
  return { status: 'unavailable', reason, coverage: 'unknown', asOfMs: null, hasMore: null, rows: [] };
}

function readRules(context: FinanceRecurringContext, raw: unknown, nowMs: number): Observation<RecurringScheduleRule> {
  if (!isRecord(raw) || own(raw, 'source') !== 'finapp-rest-get-recurring' ||
      own(raw, 'connection') !== 'connected' || own(raw, 'scope') !== 'all-accounts' ||
      own(raw, 'providerSubjectId') !== context.providerSubjectId ||
      own(raw, 'grantReceiptId') !== context.grantReceiptId ||
      !hasStamp(context.displayStamp, own(raw, 'displayStamp'))) return unavailable('scope-mismatch');

  const status = own(raw, 'status');
  if (status === 'loading') {
    return { ...unavailable<RecurringScheduleRule>('loading'), status: 'loading' };
  }
  if (status !== 'ready' && status !== 'partial') return unavailable('observation-unavailable');
  const freshness = own(raw, 'freshness');
  if (!isRecord(freshness)) return unavailable('unverified-observation-freshness');
  const freshnessStatus = own(freshness, 'status');
  if (freshnessStatus === 'stale') return unavailable('stale-observation');
  if (freshnessStatus !== 'fresh') return unavailable('unverified-observation-freshness');
  const asOfMs = own(freshness, 'asOfMs');
  const validUntilMs = own(freshness, 'validUntilMs');
  if (!time(asOfMs) || !time(validUntilMs) || asOfMs > nowMs ||
      asOfMs < context.checkedAtMs || validUntilMs <= asOfMs)
    return unavailable('unverified-observation-freshness');
  if (nowMs >= validUntilMs) return unavailable('stale-observation');

  const suppliedCoverage = own(raw, 'coverage');
  const hasMore = own(raw, 'hasMore');
  if (typeof hasMore !== 'boolean' ||
      (suppliedCoverage !== 'all-returned-pages' && suppliedCoverage !== 'page' && suppliedCoverage !== 'unknown'))
    return unavailable('invalid-observation');
  const batch = dense(own(raw, 'rows'), 1000);
  if (!batch) return unavailable('invalid-observation');

  const rows = new Map<string, RecurringScheduleRule>();
  const seen = new Set<string>();
  let incompleteRows = false;
  for (const wrapper of batch) {
    if (!isRecord(wrapper) || !hasStamp(context.displayStamp, own(wrapper, 'displayStamp'))) {
      incompleteRows = true;
      continue;
    }
    const data = own(wrapper, 'data');
    if (!isRecord(data)) {
      incompleteRows = true;
      continue;
    }
    const ruleId = own(data, 'id');
    if (!id(ruleId) || seen.has(ruleId)) {
      if (id(ruleId)) rows.delete(ruleId);
      incompleteRows = true;
      continue;
    }
    seen.add(ruleId);
    const row = rowOf(data, ruleId);
    if (!row || incomplete(row)) incompleteRows = true;
    if (row) rows.set(ruleId, row);
  }

  const complete = suppliedCoverage === 'all-returned-pages' && status === 'ready' &&
    !hasMore && !incompleteRows;
  return {
    status: complete ? (rows.size ? 'ready' : 'empty') : 'partial',
    coverage: complete ? 'all-returned-pages' : suppliedCoverage === 'unknown' ? 'unknown' : 'partial',
    asOfMs,
    hasMore,
    reason: complete ? null : incompleteRows ? 'some-rule-metadata-incomplete' : 'pages-not-complete',
    rows: [...rows.values()],
  };
}

function selectionOf(requestedId: unknown, rules: Observation<RecurringScheduleRule>): RuleSelection {
  if (requestedId === null) return { status: 'not-selected', rule: null };
  if (!id(requestedId)) return { status: 'invalid-selection', rule: null };
  if (rules.status === 'loading' || rules.status === 'unavailable') return { status: rules.status, rule: null };
  const found = rules.rows.find((row) => row.id === requestedId);
  if (found) return { status: 'present', rule: found };
  return { status: rules.coverage === 'all-returned-pages' ? 'not-returned' : 'not-in-loaded-pages', rule: null };
}

function withRows<Before, After>(source: Observation<Before>, rows: readonly After[]): Observation<After> {
  const status = source.status === 'ready' || source.status === 'empty'
    ? rows.length ? 'ready' : 'empty'
    : source.status;
  return { ...source, status, rows };
}

function nextDates(rules: Observation<RecurringScheduleRule>, nowMs: number): Observation<ReportedRecurringDate> {
  const dates: ReportedRecurringDate[] = [];
  for (const row of rules.rows) {
    if (row.nextOccurrence.kind !== 'reported') continue;
    const timestampMs = row.nextOccurrence.epochMs;
    dates.push({
      ruleId: row.id,
      name: row.name,
      timestampMs,
      timeRelation: timestampMs < nowMs ? 'before-now' : timestampMs === nowMs ? 'at-now' : 'after-now',
      enabled: row.enabled,
      autoCreate: row.autoCreate,
    });
  }
  dates.sort((a, b) => a.timestampMs - b.timestampMs || (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0));
  return withRows(rules, dates);
}

function calendarOf(requested: unknown, dates: Observation<ReportedRecurringDate>): FinanceRecurringModel['calendar'] {
  if (requested === null) {
    return { selection: 'not-selected', month: null, timeZone: null, days: unavailable('no-calendar-selected') };
  }
  const invalid = (): FinanceRecurringModel['calendar'] =>
    ({ selection: 'invalid-selection', month: null, timeZone: null, days: unavailable('invalid-calendar-selection') });
  if (!isRecord(requested)) return invalid();
  const month = own(requested, 'month');
  const timeZone = own(requested, 'timeZone');
  if (!boundedText(month, 7) || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) || month.startsWith('0000-') ||
      !boundedText(timeZone, 128) ||
      (timeZone !== 'UTC' && !/^(?:[A-Za-z][A-Za-z0-9_.+-]*\/)+[A-Za-z][A-Za-z0-9_.+-]*$/.test(timeZone)))
    return invalid();

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      year: 'numeric', month: '2-digit', day: '2-digit', calendar: 'gregory', numberingSystem: 'latn', timeZone,
    });
  } catch (error) {
    if (error instanceof RangeError) return invalid();
    return { selection: 'selected', month, timeZone, days: unavailable('timezone-format-unavailable') };
  }

  if (dates.status === 'unavailable' || dates.status === 'loading') {
    return { selection: 'selected', month, timeZone, days: withRows(dates, []) };
  }
  const days = new Map<string, ReportedRecurringDate[]>();
  try {
    if (typeof formatter.formatToParts !== 'function') throw new Error('calendar parts unavailable');
    for (const date of dates.rows) {
      const parts = formatter.formatToParts(date.timestampMs);
      const year = parts.find((part) => part.type === 'year')?.value;
      const monthPart = parts.find((part) => part.type === 'month')?.value;
      const day = parts.find((part) => part.type === 'day')?.value;
      if (!year || !monthPart || !day || !/^\d{4}$/.test(year) ||
          !/^(?:0[1-9]|1[0-2])$/.test(monthPart) || !/^(?:0[1-9]|[12]\d|3[01])$/.test(day))
        throw new Error('calendar parts invalid');
      if (year + '-' + monthPart !== month) continue;
      const key = year + '-' + monthPart + '-' + day;
      const grouped = days.get(key);
      if (grouped) grouped.push(date);
      else days.set(key, [date]);
    }
  } catch {
    return { selection: 'selected', month, timeZone, days: unavailable('timezone-format-unavailable') };
  }
  const grouped = [...days].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([dateKey, dates]) => ({ dateKey, dates }));
  return { selection: 'selected', month, timeZone, days: withRows(dates, grouped) };
}

export function buildFinanceRecurringModel(
  expected: unknown,
  snapshot: unknown,
  controls: unknown,
  nowMs: number,
): FinanceRecurringModel {
  const context = time(nowMs) ? contextOf(expected, nowMs) : null;
  let scope: FinanceRecurringModel['scope'] = null;
  let rules: Observation<RecurringScheduleRule>;
  if (!context) {
    rules = unavailable('unverified-connection-scope');
  } else if (context.scope.kind !== 'all-accounts') {
    rules = unavailable('selected-account-recurring-resource-not-supported');
  } else if (!context.scopes.includes('recurring:read') && !context.scopes.includes('recurring:write')) {
    rules = unavailable('recurring-read-scope-not-granted');
  } else {
    scope = context.scope;
    rules = readRules(context, snapshot, nowMs);
  }
  const reportedNextDates = nextDates(rules, nowMs);
  const requestedRule = isRecord(controls) ? own(controls, 'ruleId') : undefined;
  const calendar = isRecord(controls) ? own(controls, 'calendar') : undefined;
  return {
    scope,
    rules,
    selectedRule: selectionOf(requestedRule, rules),
    reportedNextDates,
    calendar: calendarOf(calendar, reportedNextDates),
    occurrenceBasis: 'provider-reported-next-timestamp-only',
    unsupported,
  };
}
