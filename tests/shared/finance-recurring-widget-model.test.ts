import { describe, expect, it } from 'vitest';
import {
  buildFinanceRecurringModel,
  type FinanceRecurringContext,
  type FinanceRecurringControls,
  type FinanceRecurringSnapshot,
} from '../../packages/ui/src/widgets/recurring/model';

const boundary = Date.UTC(2026, 11, 31, 23, 50);
const now = Date.UTC(2027, 0, 1, 0, 30);
const future = Date.UTC(2027, 0, 2, 5);
const stamp = { scopeKey: 'actor-profile-connection-grant', generation: 'read-one' };

const grant: FinanceRecurringContext = {
  connection: 'connected',
  proof: 'verified-provider-account-grant',
  providerSubjectId: 'provider-user',
  grantReceiptId: 'provider-grant-receipt',
  checkedAtMs: now - 60,
  validUntilMs: now + 100,
  scope: { kind: 'all-accounts', accountLabel: 'FinApp selected profile' },
  displayStamp: stamp,
  scopes: ['recurring:read'],
};

const identity = {
  source: 'finapp-rest-get-recurring',
  connection: 'connected',
  scope: 'all-accounts',
  providerSubjectId: grant.providerSubjectId,
  grantReceiptId: grant.grantReceiptId,
  displayStamp: stamp,
} as const;

const rule = {
  id: 'rule-a',
  name: 'Monthly example',
  frequency: 'monthly',
  interval: 2,
  nextOccurrence: boundary,
  endDate: future,
  enabled: true,
  autoCreate: false,
};
const disabled = {
  id: 'rule-b',
  name: 'A displayed disabled schedule',
  frequency: 'custom',
  interval: 3,
  nextOccurrence: future,
  enabled: false,
  autoCreate: true,
};
const controls: FinanceRecurringControls = {
  ruleId: 'rule-a',
  calendar: { timeZone: 'UTC', month: '2026-12' },
};

type DataSnapshot = Extract<FinanceRecurringSnapshot, { status: 'ready' | 'partial' }>;

function page(rows: readonly unknown[] = [rule, disabled], updates: Partial<DataSnapshot> = {}): DataSnapshot {
  return {
    ...identity,
    status: 'ready',
    freshness: { status: 'fresh', asOfMs: now - 10, validUntilMs: now + 50 },
    coverage: 'all-returned-pages',
    hasMore: false,
    rows: rows.map((data) => ({ displayStamp: stamp, data })),
    ...updates,
  };
}

function build(
  observed: unknown = page(),
  selected: unknown = controls,
  expected: unknown = grant,
  clock = now,
) {
  return buildFinanceRecurringModel(expected, observed, selected, clock);
}

describe('ordinary recurring REST schedule model', () => {
  it('serves actual readonly schedule fields with independent flags and unsupplied lifecycle', () => {
    const result = build();
    expect(result.rules.status).toBe('ready');
    expect(result.rules.coverage).toBe('all-returned-pages');
    expect(result.rules.hasMore).toBe(false);
    expect(result.scope).toEqual({ kind: 'all-accounts', accountLabel: 'FinApp selected profile' });
    expect(result.rules.rows[0]).toEqual({
      id: rule.id,
      name: rule.name,
      frequency: 'monthly',
      interval: 2,
      nextOccurrence: { kind: 'reported', epochMs: boundary },
      endDate: { kind: 'reported', epochMs: future },
      enabled: true,
      autoCreate: false,
      lifecycle: 'not-returned',
    });
    expect(result.rules.rows[1]).toMatchObject({
      id: disabled.id,
      frequency: 'custom',
      interval: 3,
      enabled: false,
      autoCreate: true,
      lifecycle: 'not-returned',
      endDate: { kind: 'not-returned', epochMs: null },
    });
    expect(result.selectedRule).toEqual({ status: 'present', rule: result.rules.rows[0] });
    expect(result.occurrenceBasis).toBe('provider-reported-next-timestamp-only');
  });

  it('never inspects private template, native or overbroad data nor makes costs, classification or commitments', () => {
    let reads = 0;
    const forged = {
      ...rule,
      amountMinor: '9007199254740993',
      currency: 'PRIVATE_CURRENCY',
      accountId: 'PRIVATE_ACCOUNT',
      note: 'PRIVATE_NOTE',
      priceHistory: ['PRIVATE_COST'],
      ownerId: 'PRIVATE_OWNER',
      trashedAt: boundary,
      get template() { reads++; throw new Error('private'); },
      get category() { reads++; throw new Error('private'); },
      get reminderSettings() { reads++; throw new Error('private'); },
    };
    const result = build(
      page([forged]),
      controls,
      { ...grant, scopes: ['recurring:read', 'recurring:write', 'transactions:read', 'analytics:read'] },
    );
    expect(reads).toBe(0);
    expect(result.rules.status).toBe('ready');
    expect(result.rules.rows[0].lifecycle).toBe('not-returned');
    const serialized = JSON.stringify(result);
    for (const forbidden of ['9007199254740993', 'PRIVATE_', grant.providerSubjectId,
      grant.grantReceiptId, stamp.scopeKey, stamp.generation, 'trashedAt', 'accountId']) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(result.unsupported).toEqual({
      amountAndCurrency: 'not-returned-by-recurring-rest',
      transactionTemplate: 'not-returned-by-recurring-rest',
      subscriptionClassification: 'not-returned-by-recurring-rest',
      subscriptionCosts: 'not-returned-by-recurring-rest',
      subscriptionPriceHistory: 'not-returned-by-recurring-rest',
      financialCommitments: 'not-returned-by-recurring-rest',
      lifecycle: 'not-returned-by-recurring-rest',
      generatedOccurrences: 'not-derived',
      writes: 'not-supported',
    });
  });

  it('keeps missing, literal zero and invalid date fields distinct, with no epoch calendar artifact', () => {
    const zero = { ...rule, id: 'zero', nextOccurrence: 0, endDate: 0 };
    const missing = { ...disabled, id: 'missing', nextOccurrence: undefined };
    const invalid = { ...rule, id: 'invalid', nextOccurrence: '2027-01-01', endDate: null };
    const model = build(page([zero, missing, invalid]), {
      ...controls, calendar: { timeZone: 'UTC', month: '1970-01' },
    });
    expect(model.rules.status).toBe('partial');
    expect(model.rules.rows.map((row) => row.nextOccurrence)).toEqual([
      { kind: 'reported-zero', epochMs: 0 },
      { kind: 'not-returned', epochMs: null },
      { kind: 'invalid', epochMs: null },
    ]);
    expect(model.rules.rows.map((row) => row.endDate)).toEqual([
      { kind: 'reported-zero', epochMs: 0 },
      { kind: 'not-returned', epochMs: null },
      { kind: 'invalid', epochMs: null },
    ]);
    expect(model.calendar.days.status).toBe('partial');
    expect(model.calendar.days.rows).toEqual([]);
    expect(build(page([zero]), controls).reportedNextDates.status).toBe('empty');
  });

  it('does not invent cadence, flags, or coherent date bounds from imperfect rows', () => {
    const model = build(page([
      { ...rule, frequency: 'fortnight-ish', interval: 0, enabled: 'true', autoCreate: null },
      { ...disabled, nextOccurrence: 8_640_000_000_001, interval: 1.5 },
      { ...rule, id: 'reversed', nextOccurrence: future, endDate: boundary },
    ]));
    expect(model.rules.status).toBe('partial');
    expect(model.rules.rows[0]).toMatchObject({ frequency: null, interval: null, enabled: null, autoCreate: null });
    expect(model.rules.rows[1]).toMatchObject({ interval: null, nextOccurrence: { kind: 'invalid' } });
    expect(model.rules.rows[2].endDate).toEqual({ kind: 'reported', epochMs: boundary });
    expect(model.reportedNextDates.rows.map((date) => date.ruleId)).toEqual(['rule-a', 'reversed']);
  });

  it('does not inspect provider data on unverified, legacy, selected, revoked or unscoped grants', () => {
    let inspected = 0;
    const observed = new Proxy(page(), {
      getOwnPropertyDescriptor(target, field) {
        inspected++;
        return Object.getOwnPropertyDescriptor(target, field);
      },
    });
    const selectedScope = { kind: 'selected-account', accountLabel: 'Savings', accountIds: ['account-a'] };
    const candidates = [
      [{ ...grant, connection: 'offline' }, 'unverified-connection-scope'],
      [{ ...grant, proof: 'legacy-broad-token' }, 'unverified-connection-scope'],
      [{ ...grant, validUntilMs: now }, 'unverified-connection-scope'],
      [{ ...grant, checkedAtMs: now + 1 }, 'unverified-connection-scope'],
      [{ ...grant, scope: { ...grant.scope, accountId: 'forced-account' } }, 'unverified-connection-scope'],
      [{ ...grant, scope: { ...selectedScope, accountIds: [] } }, 'unverified-connection-scope'],
      [{ ...grant, scope: selectedScope }, 'selected-account-recurring-resource-not-supported'],
      [{ ...grant, scopes: ['transactions:read', 'accounts:write'] }, 'recurring-read-scope-not-granted'],
    ] as const;
    for (const [candidate, reason] of candidates) {
      const result = build(observed, controls, candidate);
      expect(result.scope).toBeNull();
      expect(result.rules.reason).toBe(reason);
      expect(result.rules.rows).toEqual([]);
      expect(result.calendar.days.rows).toEqual([]);
      expect(result.selectedRule.status).toBe('unavailable');
    }
    expect(build(observed, controls, grant, NaN).rules.status).toBe('unavailable');
    expect(inspected).toBe(0);
  });

  it('mirrors only the provider matching write-implies-read rule without writing or hiding authorized metadata', () => {
    const current = build(page(), controls, { ...grant, scopes: ['recurring:write'] });
    expect(current.rules.rows.map((row) => row.id)).toEqual(['rule-a', 'rule-b']);
    expect(current.unsupported.writes).toBe('not-supported');
    expect(build(page(), controls, { ...grant, scopes: ['recurring:read', 'recurring:read'] }).rules.status)
      .toBe('unavailable');
  });

  it('binds the source, grant receipt, actor, scope key and generation before accepting any page', () => {
    for (const override of [
      { source: 'native-record' },
      { source: 'mcp-widget' },
      { connection: 'offline' },
      { scope: 'selected-account' },
      { providerSubjectId: 'foreign-user' },
      { grantReceiptId: 'other-receipt' },
      { displayStamp: { ...stamp, scopeKey: 'other-profile' } },
      { displayStamp: { ...stamp, generation: 'old' } },
    ]) {
      const result = build({ ...page(), ...override });
      expect(result.rules.reason).toBe('scope-mismatch');
      expect(result.rules.rows).toEqual([]);
    }
    const recovered = { ...stamp, generation: 'read-three' };
    const rebound = { ...grant, displayStamp: recovered };
    expect(build(page(), controls, rebound).rules.rows).toEqual([]);
    const freshSameOwner = page([], {
      displayStamp: recovered,
      rows: [{ displayStamp: recovered, data: rule }],
    });
    expect(build(freshSameOwner, controls, rebound).rules.rows[0].id).toBe('rule-a');
  });

  it('separates loading, errors, stale cache, TTL expiry, and unavailable freshness', () => {
    expect(build({ ...identity, status: 'loading' }).rules.status).toBe('loading');
    expect(build({ ...identity, status: 'loading' }).calendar.days.status).toBe('loading');
    expect(build({ ...identity, status: 'error' }).rules.reason).toBe('observation-unavailable');
    expect(build(page([rule], { freshness: { status: 'stale' } })).rules.reason).toBe('stale-observation');
    expect(build(page(), controls, grant, now + 50).rules.reason).toBe('stale-observation');
    for (const freshness of [
      { status: 'unknown' },
      { status: 'fresh', asOfMs: now + 1, validUntilMs: now + 50 },
      { status: 'fresh', asOfMs: now - 61, validUntilMs: now + 50 },
      { status: 'fresh', asOfMs: now - 10, validUntilMs: now - 10 },
    ]) {
      const result = build({ ...page(), freshness });
      expect(result.rules.reason).toBe('unverified-observation-freshness');
      expect(result.reportedNextDates.rows).toEqual([]);
    }
  });

  it('does not inspect stale row containers even when the actor, receipt and generation match', () => {
    let rowsInspected = 0;
    const original = page();
    const stale = new Proxy(original, {
      getOwnPropertyDescriptor(target, field) {
        if (field === 'rows') rowsInspected++;
        return Object.getOwnPropertyDescriptor(target, field);
      },
    });
    const result = build(stale, controls, grant, now + 50);
    expect(rowsInspected).toBe(0);
    expect(result.rules.reason).toBe('stale-observation');
    expect(result.rules.asOfMs).toBeNull();
    expect(result.calendar.days.rows).toEqual([]);
  });

  it('drops verified duplicate IDs even with malformed metadata, without letting old-generation rows poison current ones', () => {
    const malformed = { ...rule, name: null };
    for (const rows of [[rule, malformed], [malformed, rule], [rule, { ...rule, name: 'Other' }]]) {
      const result = build(page([...rows, disabled]));
      expect(result.rules.rows.map((row) => row.id)).toEqual(['rule-b']);
      expect(result.rules.coverage).toBe('partial');
      expect(result.selectedRule.status).toBe('not-in-loaded-pages');
    }
    const foreign = { ...stamp, generation: 'superseded-row' };
    const rows = [{ displayStamp: foreign, data: malformed }, { displayStamp: stamp, data: rule }];
    expect(build(page([], { rows })).rules.rows.map((row) => row.id)).toEqual(['rule-a']);
    expect(build(page([], { rows })).rules.status).toBe('partial');
  });

  it('handles malformed collections and own-data descriptors without running field accessors', () => {
    let reads = 0;
    const accessor = { ...rule, get nextOccurrence() { reads++; return boundary; } };
    const projected = build(page([accessor]));
    expect(projected.rules.rows[0].nextOccurrence).toEqual({ kind: 'invalid', epochMs: null });
    expect(projected.reportedNextDates.rows).toEqual([]);
    const nonPlain = Object.create(rule);
    expect(build(page([nonPlain])).rules.rows).toEqual([]);
    const accessorArray = new Array(1);
    Object.defineProperty(accessorArray, '0', { enumerable: true, get() { reads++; return rule; } });
    for (const rows of [new Array(1), accessorArray, new Array(1001).fill(rule)]) {
      const result = build({ ...page(), rows });
      expect(result.rules.reason).toBe('invalid-observation');
      expect(result.rules.rows).toEqual([]);
    }
    expect(reads).toBe(0);
  });

  it('distinguishes a last page or unknown page chain from a fully observed empty result', () => {
    for (const changes of [
      { coverage: 'page' }, { coverage: 'unknown' }, { status: 'partial' }, { hasMore: true },
    ] as const) {
      const result = build({ ...page([]), ...changes });
      expect(result.rules.status).toBe('partial');
      expect(result.reportedNextDates.status).toBe('partial');
      expect(result.calendar.days.status).toBe('partial');
      expect(result.selectedRule.status).toBe('not-in-loaded-pages');
    }
    expect(build(page([], { coverage: 'unknown' })).rules.coverage).toBe('unknown');
    const empty = build(page([]));
    expect(empty.rules.status).toBe('empty');
    expect(empty.reportedNextDates.status).toBe('empty');
    expect(empty.calendar.days.status).toBe('empty');
    expect(empty.selectedRule.status).toBe('not-returned');
  });

  it('keeps caller-controlled selection separate from loading and never auto-selects an unrelated rule', () => {
    expect(build(page(), { ...controls, ruleId: null }).selectedRule).toEqual({ status: 'not-selected', rule: null });
    expect(build(page(), { ...controls, ruleId: '' }).selectedRule).toEqual({ status: 'invalid-selection', rule: null });
    expect(build(page(), { ...controls, ruleId: 'missing' }).selectedRule).toEqual({ status: 'not-returned', rule: null });
    expect(build(page([], { coverage: 'page' }), controls).selectedRule.status).toBe('not-in-loaded-pages');
    expect(build({ ...identity, status: 'loading' }).selectedRule.status).toBe('loading');
    expect(build(page([rule]), { ...controls, ruleId: 'rule-a' }).selectedRule.status).toBe('present');
  });

  it('uses only returned dates, retains flags and relative time and sorts ties without locale or recurrence synthesis', () => {
    const tied = { ...rule, id: 'rule-0', nextOccurrence: boundary };
    const equal = { ...rule, id: 'rule-now', nextOccurrence: now };
    const model = build(page([disabled, rule, equal, tied]));
    expect(model.reportedNextDates.rows.map((date) => [date.ruleId, date.timeRelation, date.enabled, date.autoCreate]))
      .toEqual([
        ['rule-0', 'before-now', true, false],
        ['rule-a', 'before-now', true, false],
        ['rule-now', 'at-now', true, false],
        ['rule-b', 'after-now', false, true],
      ]);
    expect(model.calendar.days.rows.map((day) => [day.dateKey, day.dates.map((date) => date.ruleId)]))
      .toEqual([['2026-12-31', ['rule-0', 'rule-a']]]);
    const noFutureSynthesis = build(page([disabled]), {
      ...controls, calendar: { month: '2027-02', timeZone: 'UTC' },
    });
    expect(noFutureSynthesis.calendar.days.status).toBe('empty');
    expect(noFutureSynthesis.reportedNextDates.rows).toHaveLength(1);
  });

  it('groups the same epoch in explicitly selected IANA month and day boundaries', () => {
    const utc = build(page([rule]), {
      ...controls, calendar: { month: '2026-12', timeZone: 'UTC' },
    });
    const kolkata = build(page([rule]), {
      ...controls, calendar: { month: '2027-01', timeZone: 'Asia/Kolkata' },
    });
    expect(utc.calendar.days.rows[0].dateKey).toBe('2026-12-31');
    expect(kolkata.calendar.days.rows[0].dateKey).toBe('2027-01-01');
    expect(kolkata.calendar.days.rows[0].dates[0].timestampMs).toBe(boundary);
    expect(build(page([rule]), {
      ...controls, calendar: { month: '2026-12', timeZone: 'Asia/Kolkata' },
    }).calendar.days.rows).toEqual([]);
  });

  it('honors daylight-saving rules across local midnight without a fixed offset or calendar forecasts', () => {
    const before = Date.UTC(2027, 2, 14, 4, 30);
    const after = Date.UTC(2027, 2, 15, 4, 30);
    const current = build(page([
      { ...disabled, id: 'before-dst', nextOccurrence: before },
      { ...disabled, id: 'after-dst', nextOccurrence: after },
    ]), { ...controls, calendar: { month: '2027-03', timeZone: 'America/New_York' } });
    expect(current.calendar.days.rows.map((day) => day.dateKey)).toEqual(['2027-03-13', '2027-03-15']);
    expect(current.calendar.days.rows.map((day) => day.dates[0].timestampMs)).toEqual([before, after]);
  });

  it('does not fall back to device timezone or hide valid rules on invalid calendar selection', () => {
    for (const calendar of [
      { month: '2027-1', timeZone: 'UTC' },
      { month: '2027-13', timeZone: 'UTC' },
      { month: '0000-01', timeZone: 'UTC' },
      { month: '2027-01', timeZone: '+05:30' },
      { month: '2027-01', timeZone: 'Mars/Olympus' },
      { month: '2027-01', timeZone: 'UTC\n' },
      { month: '2027-01' },
      undefined,
    ]) {
      const result = build(page(), { ...controls, calendar });
      expect(result.calendar.selection).toBe('invalid-selection');
      expect(result.calendar.days.reason).toBe('invalid-calendar-selection');
      expect(result.rules.status).toBe('ready');
    }
    expect(build(page(), { ...controls, calendar: null }).calendar.selection).toBe('not-selected');
  });
});
