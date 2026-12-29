import { describe, expect, it } from 'vitest';
import { buildRecurringDirectoryPresentation } from '../../packages/ui/src/widgets/recurring/presentation';
import { formatFrequencyInterval } from '../../packages/ui/src/finance/recurringCadence';
import type { FinanceRecurringContext, FinanceRecurringSnapshot } from '../../packages/ui/src/widgets/recurring/model';

const now = Date.UTC(2027, 0, 1, 0, 30);
const stamp = { scopeKey: 'synthetic-scope', generation: 'read-one' };
const grant: FinanceRecurringContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  providerSubjectId: 'provider-private-id', grantReceiptId: 'private-grant-receipt',
  checkedAtMs: now - 60, validUntilMs: now + 100,
  scope: { kind: 'all-accounts', accountLabel: 'Synthetic profile' },
  displayStamp: stamp, scopes: ['recurring:read'],
};
const identity = {
  source: 'finapp-rest-get-recurring', connection: 'connected', scope: 'all-accounts',
  providerSubjectId: grant.providerSubjectId, grantReceiptId: grant.grantReceiptId, displayStamp: stamp,
} as const;
const rule = {
  id: 'private-rule-one', name: 'Monthly example', frequency: 'monthly', interval: 2,
  nextOccurrence: Date.UTC(2026, 11, 31, 23, 50),
  endDate: Date.UTC(2027, 0, 2, 5),
  enabled: true, autoCreate: false,
};
type Page = Extract<FinanceRecurringSnapshot, { status: 'ready' | 'partial' }>;
function page(rows: readonly unknown[] = [rule], overrides: Partial<Page> = {}): Page {
  return {
    ...identity, status: 'ready', coverage: 'all-returned-pages', hasMore: false,
    freshness: { status: 'fresh', asOfMs: now - 10, validUntilMs: now + 50 },
    rows: rows.map((data) => ({ displayStamp: stamp, data })), ...overrides,
  };
}
const build = (snapshot: unknown = page(), context: unknown = grant, clock = now) =>
  buildRecurringDirectoryPresentation(context, snapshot, clock);

describe('normal recurring directory exact controlled copy', () => {
  it('uses the real cadence helper and exact already-reported UTC timestamps, not generated future dates', () => {
    const view = build();
    expect(view).toEqual({
      scopeLabel: 'All accounts grant · Synthetic profile',
      status: 'ready', message: 'All returned pages received.',
      asOfLabel: 'Observed at: 2027-01-01 00:29:59.990 UTC', hasMore: false,
      rows: [{
        key: 0, name: rule.name, cadence: 'Every 2 months',
        nextLabel: 'Reported next: 2026-12-31 23:50:00.000 UTC',
        endLabel: 'Reported end: 2027-01-02 05:00:00.000 UTC',
        enabledLabel: 'Enabled flag: Yes', autoCreateLabel: 'Auto-create flag: No',
      }],
    });
    expect(JSON.stringify(view)).not.toContain(rule.id);
    const two = build(page([rule, { ...rule, id: 'private-rule-two', name: 'Second' }]));
    expect(two.rows.map(row => row.key)).toEqual([0, 1]);
    for (const id of [rule.id, 'private-rule-two']) expect(JSON.stringify(two)).not.toContain(id);
    expect(view.rows[0]?.cadence).toBe(formatFrequencyInterval('monthly', 2));
    expect(build(page([{ ...rule, frequency: 'custom', interval: 3 }])).rows[0]?.cadence)
      .toBe(formatFrequencyInterval('custom', 3));
    expect(formatFrequencyInterval('custom', 3)).toBe('Every 3 days');
    for (const frequency of ['daily', 'weekly', 'monthly', 'yearly', 'custom']) {
      expect(build(page([{ ...rule, frequency, interval: 1 }])).rows[0]?.cadence)
        .toBe(formatFrequencyInterval(frequency, 1));
    }
  });

  it('keeps reported zero, omitted, invalid values and unknown cadence/flags distinct', () => {
    const rows = build(page([
      { ...rule, id: 'zero', nextOccurrence: 0, endDate: 0, enabled: false, autoCreate: true },
      { ...rule, id: 'omitted', nextOccurrence: undefined, endDate: undefined,
        interval: undefined, enabled: undefined, autoCreate: null },
      { ...rule, id: 'invalid', nextOccurrence: '2027-01-01', endDate: null, frequency: 'invalid' },
    ]));
    expect(rows.status).toBe('partial');
    expect(rows.rows[0]).toMatchObject({
      nextLabel: 'Reported next: Reported zero timestamp (no date inferred)',
      endLabel: 'Reported end: Reported zero timestamp (no date inferred)',
      enabledLabel: 'Enabled flag: No', autoCreateLabel: 'Auto-create flag: Yes',
    });
    expect(rows.rows[1]).toMatchObject({
      nextLabel: 'Reported next: Not returned', endLabel: 'Reported end: Not returned',
      cadence: 'Frequency or interval unavailable', enabledLabel: 'Enabled flag: Unavailable',
      autoCreateLabel: 'Auto-create flag: Unavailable',
    });
    expect(rows.rows[2]).toMatchObject({
      nextLabel: 'Reported next: Invalid reported timestamp',
      endLabel: 'Reported end: Invalid reported timestamp', cadence: 'Frequency or interval unavailable',
    });
    expect(JSON.stringify(rows)).not.toContain('1970-01-01');
  });

  it('reads no richer template or cost fields and includes no provider identity in copy', () => {
    let reads = 0;
    const row = { ...rule, amountMinor: '9007199254740993', currency: 'PRIVATE_CURRENCY',
      accountId: 'PRIVATE_ACCOUNT', archivedAt: now, priceHistory: [123],
      get template() { reads++; throw Error('not part of projection'); },
      get category() { reads++; throw Error('not part of projection'); },
    };
    const view = build(page([row]));
    expect(reads).toBe(0);
    expect(view.status).toBe('ready');
    const text = JSON.stringify(view);
    for (const forbidden of ['provider-private-id', 'private-grant-receipt', 'synthetic-scope',
      'read-one', rule.id, '9007199254740993', 'PRIVATE_', 'priceHistory', 'archivedAt', 'active', 'paused']) {
      expect(text).not.toContain(forbidden);
    }
  });

  it('distinguishes complete-empty, partial-empty, more pages, current loading and error', () => {
    expect(build(page([]))).toMatchObject({
      status: 'empty', message: 'No schedule metadata returned in the complete response.', rows: [],
    });
    expect(build(page([], { coverage: 'unknown' }))).toMatchObject({
      status: 'partial', message: 'Returned pages are incomplete or their coverage is unknown.', rows: [],
    });
    expect(build(page([rule], { status: 'partial', coverage: 'page', hasMore: true }))).toMatchObject({
      status: 'partial', hasMore: true, rows: [{ name: rule.name }],
    });
    expect(build({ ...identity, status: 'loading' })).toMatchObject({
      status: 'loading', asOfLabel: null, rows: [],
    });
    expect(build({ ...identity, status: 'error' })).toMatchObject({
      status: 'unavailable', asOfLabel: null, rows: [],
    });
  });

  it('selected, revoked, stale, superseded and missing read grant suppress old rows/metadata', () => {
    let reads = 0;
    const old = { ...rule, get name() { reads++; throw Error('old row'); } };
    const contextSelected = { ...grant, scope: {
      kind: 'selected-account', accountLabel: 'Do not broaden', accountIds: ['selected-id'],
    } };
    const selected = build(page([old]), contextSelected);
    expect(selected).toMatchObject({
      scopeLabel: null, status: 'unavailable',
      message: 'Recurring schedule metadata is not supported for the selected account.', rows: [],
    });
    for (const view of [
      build(page([old]), { ...grant, displayStamp: { ...stamp, generation: 'new-read' } }),
      build(page([old]), null),
      build(page([old]), { ...grant, scopes: ['transactions:read'] }),
      build(page([old]), grant, now + 50),
    ]) {
      expect(view.status).toBe('unavailable');
      expect(view.rows).toEqual([]);
      expect(view.asOfLabel).toBeNull();
      expect(JSON.stringify(view)).not.toContain(rule.id);
    }
    expect(reads).toBe(0);
  });
});
