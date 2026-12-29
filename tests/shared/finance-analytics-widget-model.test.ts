import { describe, expect, it } from 'vitest';
import { aggregateAnalytics, getAnalyticsRange, type AnalyticsPeriod } from '@convex/analytics/domain';
import {
  buildFinanceAnalyticsModel,
  UNEXPOSED_ANALYTICS_LEGACY_IDS,
  type FinanceAnalyticsContext,
  type FinanceAnalyticsControls,
  type FinanceAnalyticsSnapshot,
} from '../../packages/ui/src/widgets/analytics/model';

const now = Date.UTC(2027, 0, 7, 12);
const big = 9_007_199_254_740_993n;
const netSpent = big - 12n;
const income = big + 15n;
const stamp = { scopeKey: 'actor-profile-connection-grant', generation: 'read-one' };

function selection(period: AnalyticsPeriod = 'week', zone = 'UTC', at = now, currency = 'USD') {
  return { period, ...getAnalyticsRange(period, at, zone), timeZone: zone, currency };
}

const controls: FinanceAnalyticsControls = {
  selection: selection(),
  breakdown: 'category',
};

function context(timeZone = 'UTC', currency = 'USD'): FinanceAnalyticsContext {
  return {
    connection: 'connected',
    proof: 'verified-provider-account-grant',
    providerSubjectId: 'provider-user',
    grantReceiptId: 'provider-grant',
    displayStamp: stamp,
    checkedAtMs: now - 60,
    validUntilMs: now + 100,
    scope: { kind: 'all-accounts', accountLabel: 'FinApp' },
    scopes: ['analytics:read', 'profile:read'],
    profileSettings: {
      source: 'finapp-rest-get-me',
      providerSubjectId: 'provider-user',
      grantReceiptId: 'provider-grant',
      displayStamp: stamp,
      receiptId: 'settings-receipt',
      checkedAtMs: now - 30,
      validUntilMs: now + 80,
      currency,
      timeZone,
    },
  };
}

const grant = context();

function dto(selected: FinanceAnalyticsControls['selection'] = controls.selection) {
  const geom = aggregateAnalytics([], [], selected.currency, selected.period, selected.startAt,
    selected.endAt, selected.timeZone).buckets;
  return {
    currency: selected.currency,
    spentMinor: netSpent.toString(),
    incomeMinor: income.toString(),
    previousSpentMinor: '-99',
    buckets: geom.map((bucket, i) => ({
      startAt: bucket.startAt, endAt: bucket.endAt, label: bucket.label,
      // Assign synthetic explicit signed response values, not fallback geometry amounts.
      amountMinor: (i === 0 ? big : i === 1 ? -12n : 0n).toString(),
      incomeMinor: (i === 2 ? income : 0n).toString(),
    })),
    categoryBreakdown: [
      { id: 'cat-a', label: 'Food', amountMinor: big.toString() },
      { id: '__uncategorized__', label: 'Uncategorized', amountMinor: '-12' },
    ],
    accountBreakdown: [
      { id: 'acct-a', label: 'Example account', amountMinor: netSpent.toString() },
    ],
    merchantBreakdown: [
      { id: 'Market', label: 'Market', amountMinor: big.toString() },
      { id: 'Unspecified merchant', label: 'Unspecified merchant', amountMinor: '-12' },
    ],
  };
}

type Ready = Extract<FinanceAnalyticsSnapshot, { status: 'ready' | 'partial' }>;

function snapshot(
  data: unknown = dto(),
  selected: FinanceAnalyticsControls['selection'] = controls.selection,
  expected: FinanceAnalyticsContext = grant,
  changes: Partial<Ready> = {},
): Ready {
  const { period, startAt, endAt, previousStartAt } = selected;
  return {
    source: 'finapp-rest-get-analytics-summary',
    connection: 'connected',
    scope: 'all-accounts',
    providerSubjectId: expected.providerSubjectId,
    grantReceiptId: expected.grantReceiptId,
    settingsReceiptId: expected.profileSettings.receiptId,
    displayStamp: expected.displayStamp,
    request: { period, startAt, endAt, previousStartAt },
    status: 'ready',
    coverage: 'whole-summary-response',
    freshness: { status: 'fresh', asOfMs: now - 10, validUntilMs: now + 40 },
    data,
    ...changes,
  };
}

function build(raw: unknown = snapshot(), selected: unknown = controls, expected: unknown = grant, clock = now) {
  return buildFinanceAnalyticsModel(expected, raw, selected, clock);
}

describe('ordinary FinApp public analytics presentation data', () => {
  it('retains exact current and prior reported money, refund sign and two independent bucket chart variants', () => {
    const model = build();
    expect(model.summary.status).toBe('ready');
    expect(model.selection).toEqual(controls.selection);
    expect(model.coverage).toBe('whole-provider-response');
    expect(model.asOfMs).toBe(now - 10);
    expect(model.summary.data).toEqual({
      netSpent: { status: 'reported', minor: netSpent },
      income: { status: 'reported', minor: income },
      previousNetSpent: { status: 'reported', minor: -99n },
      incomeLessNetSpent: { status: 'reported', minor: 27n },
    });
    expect(model.spendingChart.data?.[1].netSpentMinor).toBe(-12n);
    expect(model.cashflowChart.data?.[1]).toMatchObject({ incomeMinor: 0n, netSpentMinor: -12n, incomeLessNetSpentMinor: 12n });
    expect(model.cashflowChart.data?.[2]).toMatchObject({ incomeMinor: income, netSpentMinor: 0n, incomeLessNetSpentMinor: income });
    expect(model.spendingChart.data?.[2]).not.toHaveProperty('incomeMinor');
    expect(model.cashflowChart.data?.[2]).not.toHaveProperty('balanceMinor');
    expect(model.spendingChart.data).toHaveLength(7);
    expect(model.timezoneBasis).toBe('verified-profile-and-current-bucket-boundaries-not-response-echo');
    expect(model.windowPhase).toBe('contains-observation');
  });

  it('renders consistent provider category, account, and merchant tables with independent control and negative-aware composition', () => {
    const result = build();
    expect(result.breakdowns.category.data?.rows[1]).toEqual({
      id: '__uncategorized__', label: 'Uncategorized', netSpentMinor: -12n,
    });
    expect(result.breakdowns.category.data?.positiveCompositionEligible).toBe(false);
    expect(result.breakdowns.account.data?.positiveCompositionEligible).toBe(true);
    expect(result.breakdowns.merchant.data?.rows[1].label).toBe('Unspecified merchant');
    expect(result.selectedBreakdown).toMatchObject({ selection: 'selected', dimension: 'category' });
    expect(build(snapshot(), { ...controls, breakdown: 'merchant' }).selectedBreakdown.panel).toEqual(result.breakdowns.merchant);
    expect(build(snapshot(), { ...controls, breakdown: null }).selectedBreakdown).toMatchObject({
      selection: 'unselected', dimension: null,
    });
    expect(build(snapshot(), { ...controls, breakdown: 'transactionCount' }).selectedBreakdown).toMatchObject({
      selection: 'invalid', dimension: null,
    });
  });

  it('does not read or reconstruct previous income, counts, forecasts, identity or native financial details', () => {
    let calls = 0;
    const raw = {
      ...dto(),
      previousIncomeMinor: '12345',
      transactionCount: 123,
      forecast: 'private-forecast',
      privateNote: 'private-note',
      get transactions() { calls++; throw new Error('private'); },
      get accountBalances() { calls++; throw new Error('private'); },
    };
    const result = build(snapshot(raw));
    expect(result.summary.status).toBe('ready');
    expect(calls).toBe(0);
    expect(result.summary.data).not.toHaveProperty('previousIncome');
    const s = JSON.stringify(result, (_k, value) => typeof value === 'bigint' ? value.toString() : value);
    for (const prohibited of [grant.providerSubjectId, grant.grantReceiptId, grant.profileSettings.receiptId,
      stamp.scopeKey, stamp.generation, '12345', 'private-forecast', 'private-note', 'transactionCount']) {
      expect(s).not.toContain(prohibited);
    }
    expect(result.unsupported).toContain('prior-income');
    expect(result.unsupported).toContain('exchange-rates');
    expect(result.unsupported).toContain('forecasts');
    expect(UNEXPOSED_ANALYTICS_LEGACY_IDS).toContain('cashflow.waterfall');
    expect(UNEXPOSED_ANALYTICS_LEGACY_IDS).toContain('spending.forecast');
    expect(UNEXPOSED_ANALYTICS_LEGACY_IDS).toContain('income.paydays');
    expect(new Set(UNEXPOSED_ANALYTICS_LEGACY_IDS).size).toBe(UNEXPOSED_ANALYTICS_LEGACY_IDS.length);
  });

  it('distinguishes missing, invalid and actual zero monetary values, never reconstructing absent summary fields', () => {
    const data = dto();
    const result = build(snapshot({ ...data, spentMinor: undefined, incomeMinor: '-1', previousSpentMinor: undefined }));
    expect(result.summary.status).toBe('partial');
    expect(result.summary.data).toEqual({
      netSpent: { status: 'missing', minor: null },
      income: { status: 'invalid', minor: null },
      previousNetSpent: { status: 'missing', minor: null },
      incomeLessNetSpent: { status: 'unavailable', minor: null },
    });
    expect(result.spendingChart.status).toBe('ready');
    expect(result.cashflowChart.status).toBe('ready');
    const zeros = build(snapshot({
      ...data, spentMinor: '0', incomeMinor: '0', previousSpentMinor: '0',
      buckets: data.buckets.map((bucket) => ({ ...bucket, amountMinor: '0', incomeMinor: '0' })),
      categoryBreakdown: [], accountBreakdown: [], merchantBreakdown: [],
    }));
    expect(zeros.summary.status).toBe('ready');
    expect(zeros.summary.data?.netSpent).toEqual({ status: 'reported', minor: 0n });
    expect(zeros.breakdowns.account.status).toBe('empty');
    expect(zeros.breakdowns.account.data).toEqual({ rows: [], positiveCompositionEligible: false });
    expect(zeros.spendingChart.data?.every((row) => row.netSpentMinor === 0n)).toBe(true);
  });

  it('parses exact canonical signed decimal aggregate strings beyond signed64, with no rounded or guessed numbers', () => {
    for (const invalid of [1, 1n, '', '-0', '01', '-01', '1.0', '1e3', '1\n', ' 1', '1\u2028', '9'.repeat(41), null]) {
      const result = build(snapshot({ ...dto(), previousSpentMinor: invalid }));
      expect(result.summary.data?.previousNetSpent).toEqual({ status: 'invalid', minor: null });
    }
    const large = '9223372036854775812345678';
    expect(build(snapshot({ ...dto(), previousSpentMinor: large })).summary.data?.previousNetSpent)
      .toEqual({ status: 'reported', minor: BigInt(large) });
  });

  it('does not touch source payload on expired, selected, legacy, cross-actor settings or unscoped grants', () => {
    let touches = 0;
    const raw = new Proxy(snapshot(), {
      getOwnPropertyDescriptor(target, property) {
        touches++;
        return Object.getOwnPropertyDescriptor(target, property);
      },
    });
    for (const candidate of [
      { ...grant, proof: 'legacy' },
      { ...grant, connection: 'offline' },
      { ...grant, validUntilMs: now },
      { ...grant, scope: { kind: 'selected-account', accountLabel: 'Savings', accountIds: ['acct-a'] } },
      { ...grant, scope: { ...grant.scope, accountIds: ['acct-a'] } },
      { ...grant, scopes: ['analytics:read'] },
      { ...grant, scopes: ['transactions:read', 'profile:read'] },
      { ...grant, scopes: ['analytics:write', 'profile:read'] },
      { ...grant, profileSettings: { ...grant.profileSettings, providerSubjectId: 'other' } },
      { ...grant, profileSettings: { ...grant.profileSettings, grantReceiptId: 'other' } },
      { ...grant, profileSettings: { ...grant.profileSettings, validUntilMs: now } },
    ]) {
      const result = build(raw, controls, candidate);
      expect(result.scope).toBeNull();
      expect(result.selection).toBeNull();
      expect(result.summary.status).toBe('unavailable');
      expect(result.spendingChart.data).toBeNull();
    }
    expect(touches).toBe(0);
  });

  it('supports only canonical periods and the provider default currency and actual verified timezone', () => {
    const valid = controls.selection;
    for (const selection of [
      { ...valid, startAt: valid.startAt + 1 },
      { ...valid, previousStartAt: valid.previousStartAt + 1 },
      { ...valid, timeZone: 'Mars/Olympus' },
      { ...valid, currency: 'EUR' },
      { ...valid, timeZone: 'Asia/Kolkata' },
      { ...valid, accountId: 'acct-a' },
      { ...valid, accountIds: ['acct-a'] },
    ]) {
      expect(build(snapshot(), { ...controls, selection }).summary.status).toBe('unavailable');
    }
    expect(build(snapshot(), { ...controls, selection: { ...valid, currency: 'EUR' } }).summary.reason)
      .toBe('only-verified-provider-default-currency-and-timezone');
    expect(build(snapshot(), { ...controls, selection: undefined }).selection).toBeNull();
  });

  it('fences source identity, profile receipt, committed read generation, and exact historical query selection', () => {
    for (const changes of [
      { source: 'native-records' }, { source: 'transaction-pages' },
      { scope: 'selected-account' }, { connection: 'offline' },
      { providerSubjectId: 'foreign' }, { grantReceiptId: 'old' }, { settingsReceiptId: 'old-settings' },
      { displayStamp: { ...stamp, generation: 'old' } }, { displayStamp: { ...stamp, scopeKey: 'other-profile' } },
      { request: { ...snapshot().request, endAt: controls.selection.endAt + 1 } },
      { request: { ...snapshot().request, accountId: 'acct-a' } },
      { request: { ...snapshot().request, currency: 'USD' } },
    ]) {
      expect(build({ ...snapshot(), ...changes }).summary.status).toBe('unavailable');
    }
    const laterStamp = { ...stamp, generation: 'read-three' };
    const sameActorRebound = { ...grant, displayStamp: laterStamp,
      profileSettings: { ...grant.profileSettings, displayStamp: laterStamp } };
    expect(build(snapshot(), controls, sameActorRebound).summary.status).toBe('unavailable');
    expect(build(snapshot(dto(), controls.selection, sameActorRebound), controls, sameActorRebound).summary.status)
      .toBe('ready');
  });

  it('requires exactly four own enumerable request data fields, never accepting ignored filters or unknown keys', () => {
    const exact = snapshot().request;
    const hiddenExtra = Object.defineProperty({ ...exact }, 'unknown', { value: 1, enumerable: false });
    const hiddenRequired = Object.defineProperty({ ...exact }, 'period', { value: exact.period, enumerable: false });
    let descriptorReads = 0;
    const accessor = { ...exact, get endAt() { descriptorReads++; return exact.endAt; } };
    for (const request of [
      { ...exact, dimension: 'merchant' },
      { ...exact, cursor: 'extra' },
      { ...exact, limit: 100 },
      { ...exact, timezone: 'UTC' },
      { ...exact, accountIds: ['acct-a'] },
      { ...exact, unknown: undefined },
      { ...exact, [Symbol('extra')]: true },
      hiddenExtra, hiddenRequired, accessor,
    ]) {
      const result = build({ ...snapshot(), request });
      expect(result.summary.reason).toBe('request-mismatch');
      expect(result.summary.data).toBeNull();
    }
    expect(descriptorReads).toBe(0);
    expect(build({ ...snapshot(), request: { ...exact } }).summary.status).toBe('ready');
  });

  it('distinguishes stale, loading, errors and incomplete response coverage; never promotes a partial page to an aggregate', () => {
    expect(build({ ...snapshot(), status: 'loading' }).summary.status).toBe('loading');
    expect(build({ ...snapshot(), status: 'error' }).summary.reason).toBe('observation-unavailable');
    expect(build(snapshot(dto(), controls.selection, grant, { freshness: { status: 'stale' } })).summary.reason)
      .toBe('stale-observation');
    expect(build(snapshot(), controls, grant, now + 40).summary.reason).toBe('stale-observation');
    for (const freshness of [
      { status: 'unknown' },
      { status: 'fresh', asOfMs: now + 1, validUntilMs: now + 40 },
      { status: 'fresh', asOfMs: now - 31, validUntilMs: now + 40 },
    ]) expect(build({ ...snapshot(), freshness }).summary.reason).toBe('unknown-freshness');
    for (const changes of [{ status: 'partial' }, { coverage: 'partial' }, { coverage: 'unknown' }]) {
      const result = build({ ...snapshot(), ...changes });
      expect(result.summary.reason).toBe('summary-coverage-unverified');
      expect(result.coverage).toBe('unavailable');
    }
    expect(build(snapshot({ ...dto(), hasMore: true, nextCursor: 'opaque' })).summary.status).toBe('unavailable');
  });

  it('rejects a wrong currency and row-level currencies instead of aggregating or inventing an FX rate', () => {
    expect(build(snapshot({ ...dto(), currency: 'EUR' })).summary.reason).toBe('currency-or-response-mismatch');
    const data = dto();
    expect(build(snapshot({
      ...data, buckets: [{ ...data.buckets[0], currency: 'EUR' }, ...data.buckets.slice(1)],
    })).summary.reason).toBe('summary-period-boundaries-not-corroborated');
    const model = build(snapshot({
      ...data, accountBreakdown: [{ ...data.accountBreakdown[0], currency: 'EUR' }],
    }));
    expect(model.breakdowns.account.status).toBe('unavailable');
    expect(model.breakdowns.account.data).toBeNull();
    expect(model.summary.status).toBe('ready');
  });

  it('requires the entire exact current provider bucket geometry and labels before exposing any financial panel', () => {
    const data = dto(), [first, second, ...rest] = data.buckets;
    const malformed = [
      [],
      data.buckets.slice(1),
      [second, first, ...rest],
      [{ ...first, startAt: first.startAt + 1 }, second, ...rest],
      [{ ...first, label: 'Wrong displayed date' }, second, ...rest],
      [first, { ...second, endAt: second.endAt + 1 }, ...rest],
    ];
    for (const buckets of malformed) {
      const result = build(snapshot({ ...data, buckets }));
      expect(result.summary.reason).toBe('summary-period-boundaries-not-corroborated');
      expect(result.breakdowns.category.data).toBeNull();
    }
    expect(build(snapshot({ ...data, buckets: undefined })).summary.status).toBe('unavailable');
    expect(first.startAt).toBe(Date.UTC(2027, 0, 4));
    expect(first.endAt).toBe(Date.UTC(2027, 0, 5));
    expect(data.buckets[6].endAt).toBe(Date.UTC(2027, 0, 11));
  });

  it('does not inspect even earlier monetary descriptors before corroborating every bucket boundary and label', () => {
    const original = dto();
    let inspectedMoney = 0;
    const first = new Proxy(original.buckets[0], {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'amountMinor' || key === 'incomeMinor') inspectedMoney++;
        return Object.getOwnPropertyDescriptor(target, key);
      },
    });
    const rest = original.buckets.slice(1);
    for (const last of [
      { ...rest[rest.length - 1], endAt: rest[rest.length - 1].endAt + 1 },
      { ...rest[rest.length - 1], label: 'Wrong final date' },
    ]) {
      const data = new Proxy({ ...original, buckets: [first, ...rest.slice(0, -1), last] }, {
        getOwnPropertyDescriptor(target, key) {
          if (key === 'spentMinor' || key === 'incomeMinor' || key === 'previousSpentMinor') inspectedMoney++;
          return Object.getOwnPropertyDescriptor(target, key);
        },
      });
      const result = build(snapshot(data));
      expect(result.summary.reason).toBe('summary-period-boundaries-not-corroborated');
      expect(result.spendingChart.data).toBeNull();
    }
    expect(inspectedMoney).toBe(0);
    expect(build(snapshot({ ...original, buckets: [first, ...rest] })).summary.status).toBe('ready');
    expect(inspectedMoney).toBe(2);
  });

  it('preserves independent valid sections but never fills missing bucket amounts or invalid breakdown rows', () => {
    const data = dto(), [first, ...rest] = data.buckets;
    const result = build(snapshot({
      ...data,
      buckets: [{ ...first, incomeMinor: undefined }, ...rest],
      accountBreakdown: undefined,
      categoryBreakdown: [data.categoryBreakdown[0], { ...data.categoryBreakdown[0], label: null }],
    }));
    expect(result.summary.status).toBe('ready');
    expect(result.spendingChart.status).toBe('ready');
    expect(result.cashflowChart.reason).toBe('bucket-cashflow-not-complete');
    expect(result.breakdowns.account.reason).toBe('breakdown-not-returned');
    expect(result.breakdowns.category.reason).toBe('breakdown-invalid');
    expect(result.breakdowns.merchant.status).toBe('ready');
    expect(build(snapshot({
      ...data, buckets: [{ ...first, amountMinor: undefined }, ...rest],
    })).spendingChart.data).toBeNull();
  });

  it('withholds contradictory provider amounts even if the top-level total itself is absent', () => {
    const data = dto();
    for (const changed of [
      { ...data, spentMinor: '0' },
      { ...data, incomeMinor: '0' },
      { ...data, categoryBreakdown: [] },
      { ...data, spentMinor: undefined, accountBreakdown: [{ id: 'acct-a', label: 'Example', amountMinor: '1' }] },
    ]) {
      const result = build(snapshot(changed));
      expect(result.summary.reason).toBe('contradictory-provider-aggregates');
      expect(result.spendingChart.data).toBeNull();
      expect(result.breakdowns.merchant.data).toBeNull();
    }
  });

  it('does not execute own accessor data or sparse-array entries, and never reads stale data before the clock gate', () => {
    const data = dto();
    let reads = 0;
    const accessor = {
      ...data,
      get previousSpentMinor() { reads++; return '30'; },
    };
    expect(build(snapshot(accessor)).summary.data?.previousNetSpent).toEqual({ status: 'invalid', minor: null });
    const sparse = data.buckets.slice();
    Object.defineProperty(sparse, '0', { enumerable: true, get() { reads++; return data.buckets[0]; } });
    expect(build(snapshot({ ...data, buckets: sparse })).summary.status).toBe('unavailable');
    const stale = new Proxy(snapshot(), {
      getOwnPropertyDescriptor(target, property) {
        if (property === 'data') reads++;
        return Object.getOwnPropertyDescriptor(target, property);
      },
    });
    expect(build(stale, controls, grant, now + 40).summary.reason).toBe('stale-observation');
    expect(reads).toBe(0);
  });

  it('uses real FinApp timezone-aware bucket geometry across DST rather than assuming UTC or 24-hour days', () => {
    const selected = selection('month', 'America/New_York', Date.UTC(2027, 2, 20));
    const profile = context('America/New_York');
    const model = build(snapshot(dto(selected), selected, profile), { ...controls, selection: selected }, profile);
    expect(model.summary.status).toBe('ready');
    const bucket = model.spendingChart.data?.find((row) => row.startAt === Date.UTC(2027, 2, 14, 5));
    expect(bucket?.endAt).toBe(Date.UTC(2027, 2, 15, 4));
    expect((bucket?.endAt ?? 0) - (bucket?.startAt ?? 0)).toBe(23 * 3_600_000);
    expect(model.windowPhase).toBe('after-observation');
    expect(model.spendingChart.data?.every((row) => row.phase === 'after-observation')).toBe(true);
  });

  it('keeps only one provider-reported current window, never treating future-zero buckets as forecast or past windows as complete history', () => {
    const current = build();
    expect(current.spendingChart.data?.[0].phase).toBe('before-observation');
    expect(current.spendingChart.data?.[3].phase).toBe('contains-observation');
    expect(current.spendingChart.data?.[6].phase).toBe('after-observation');
    const past = selection('year', 'UTC', Date.UTC(2026, 5, 1));
    const oldWindow = build(snapshot(dto(past), past), { ...controls, selection: past });
    expect(oldWindow.windowPhase).toBe('before-observation');
    expect(oldWindow.cashflowChart.data).toHaveLength(12);
    expect(oldWindow.unsupported).toContain('multi-period-history');
    expect(oldWindow.unsupported).toContain('forecasts');
  });
});
