import { describe, expect, it } from 'vitest';
import {
  buildPersonalItemModel,
  type PersonalItemContext,
  type PersonalItemSnapshot,
} from '../../packages/ui/src/widgets/personal-itemization/model';

const now = 1_800_000_000_000;
const stamp = { scopeKey: 'profile-actor-connection-grant-transaction', generation: 'read-one' };
const selected = { transactionId: 'private-transaction', accountId: 'private-account', currency: 'INR' };
const grant: PersonalItemContext = {
  proof: 'verified-provider-account-grant', connection: 'connected',
  providerSubjectId: 'private-provider-actor', grantReceiptId: 'private-grant-receipt',
  checkedAtMs: now - 30, validUntilMs: now + 100,
  displayStamp: stamp, scopes: ['transactions:read'], scope: { kind: 'all-accounts' },
  selection: selected,
};
const amount = 9_007_199_254_740_993n;
const first = { id: 'private-line-a', title: 'A line', amountMinor: amount.toString(), quantity: 3 };
const second = { id: 'private-line-b', title: 'Another line', amountMinor: '7' };
const detail = {
  id: selected.transactionId, accountId: selected.accountId, currency: selected.currency,
  createdById: grant.providerSubjectId, group: null, deleted: false,
  type: 'refund', status: 'voided', amountMinor: (amount + 7n).toString(),
  items: [first, second],
};
type Ready = Extract<PersonalItemSnapshot, { status: 'ready' | 'partial' }>;
function snapshot(data: unknown = detail, current: PersonalItemContext = grant, changes: Partial<Ready> = {}): Ready {
  return { source: 'finapp-rest-get-personal-transaction', connection: 'connected', scope: 'all-accounts',
    providerSubjectId: current.providerSubjectId, grantReceiptId: current.grantReceiptId,
    displayStamp: current.displayStamp, requestTransactionId: current.selection?.transactionId ?? 'unselected',
    status: 'ready', coverage: 'whole-detail-response',
    freshness: { status: 'fresh', asOfMs: now - 10, validUntilMs: now + 20 }, data, ...changes };
}
function build(raw: unknown = snapshot(), expected: unknown = grant, clock = now) {
  return buildPersonalItemModel(expected, raw, clock);
}

describe('ordinary controlled personal ledger itemization', () => {
  it('keeps exact provider line totals, quantity and status without unit-price, spend, or payment inference', () => {
    const model = build();
    expect(model.status).toBe('ready');
    expect(model.transaction).toEqual({
      currency: 'INR', declaredAmountMinor: amount + 7n, type: 'refund', postingStatus: 'voided',
    });
    expect(model.rows).toEqual([
      { displayKey: 'line-0', title: first.title, lineTotalMinor: amount, quantity: 3 },
      { displayKey: 'line-1', title: second.title, lineTotalMinor: 7n, quantity: null },
    ]);
    expect(model.reconciledLineTotalMinor).toBe(amount + 7n);
    expect(model.itemization).toBe('reconciled');
    expect(model.coverage).toBe('returned-detail-only');
    expect(model.rows[0]).not.toHaveProperty('unitPrice');
    expect(model.unsupported).toContain('receipt-content-or-linkage');
    expect(model.unsupported).toContain('tags-and-refund-source');
  });

  it('never inspects transaction notes or attachment fields or personal line participant metadata and never exposes private IDs', () => {
    const privateFields: PropertyKey[] = [];
    const line = new Proxy({ ...first, participantIds: ['private-member'], imageUrl: 'private-image', note: 'private-line-note' }, {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'participantIds' || key === 'imageUrl' || key === 'note') privateFields.push(key);
        return Object.getOwnPropertyDescriptor(target, key);
      },
    });
    const response = new Proxy({ ...detail, items: [line, second],
      merchant: 'private-merchant', note: 'private-note', attachments: ['private-attachment'] }, {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'merchant' || key === 'note' || key === 'attachments') privateFields.push(key);
        return Object.getOwnPropertyDescriptor(target, key);
      },
    });
    const model = build(snapshot(response));
    expect(model.status).toBe('ready');
    expect(privateFields).toEqual([]);
    const json = JSON.stringify(model, (_key, v) => typeof v === 'bigint' ? v.toString() : v);
    for (const value of [first.id, second.id, selected.accountId, selected.transactionId, grant.providerSubjectId,
      grant.grantReceiptId, stamp.scopeKey, stamp.generation, 'private-member', 'private-image',
      'private-line-note', 'private-merchant', 'private-note', 'private-attachment']) expect(json).not.toContain(value);
  });

  it('uses explicit complete provider omitted/empty items as not itemized, never a zero total or no receipts', () => {
    const { items: _items, ...noItems } = detail;
    for (const [data, expected] of [
      [noItems, 'provider-omitted-items'], [{ ...noItems, items: [] }, 'provider-empty-array'],
    ] as const) {
      const model = build(snapshot(data));
      expect(model.status).toBe('not-itemized');
      expect(model.itemization).toBe(expected);
      expect(model.rows).toEqual([]);
      expect(model.reconciledLineTotalMinor).toBeNull();
      expect(model.transaction?.declaredAmountMinor).toBe(amount + 7n);
    }
    const unknown = build(snapshot(noItems, grant, { coverage: 'unknown' }));
    expect(unknown.status).toBe('unavailable');
    expect(unknown.itemization).toBe('unverified');
    expect(build(snapshot({ ...detail, items: null })).status).toBe('partial');
  });

  it('requires actual absent JSON items/groupId and rejects contradictory pagination before touching amounts', () => {
    let moneyReads = 0;
    let itemReads = 0;
    const wrapped = (value: Record<string, unknown>) => new Proxy(value, {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'amountMinor') moneyReads++;
        if (key === 'items') itemReads++;
        return Object.getOwnPropertyDescriptor(target, key);
      },
    });
    const presentUndefinedItems = build(snapshot(wrapped({ ...detail, items: undefined })));
    expect(presentUndefinedItems.reason).toBe('detail-item-field-not-json');
    expect(presentUndefinedItems.itemization).toBe('unverified');
    expect(presentUndefinedItems.transaction).toBeNull();
    expect(moneyReads).toBe(0);
    expect(itemReads).toBe(1);
    itemReads = 0;
    for (const change of [{ groupId: undefined }, { groupId: null }]) {
      expect(build(snapshot(wrapped({ ...detail, ...change }))).reason)
        .toBe('personal-owner-detail-not-corroborated');
    }
    for (const change of [{ hasMore: false }, { hasMore: undefined }, { nextCursor: null }, { nextCursor: undefined }]) {
      expect(build(snapshot(wrapped({ ...detail, ...change }))).reason).toBe('detail-coverage-not-verified');
      expect(build({ ...snapshot(wrapped(detail)), ...change }).reason).toBe('detail-coverage-not-verified');
    }
    expect(moneyReads).toBe(0);
    expect(itemReads).toBe(0);
  });

  it('rejects noncanonical, zero, negative or out-of-signed64 line and transaction money', () => {
    for (const bad of [0, 1n, '', '0', '-1', '01', '1e3', '1.0', '1\n', '9223372036854775808']) {
      const invalid = build(snapshot({ ...detail, items: [{ ...first, amountMinor: bad }, second] }));
      expect(invalid.status).toBe('partial');
      expect(invalid.rows).toEqual([]);
      expect(build(snapshot({ ...detail, amountMinor: bad })).reason).toBe('transaction-metadata-invalid');
    }
    const max = '9223372036854775807';
    const valid = build(snapshot({ ...detail, amountMinor: max, items: [{ ...first, amountMinor: max }] }));
    expect(valid.reconciledLineTotalMinor).toBe(BigInt(max));
  });

  it('withholds every item row on duplicate identities, malformed fields or sums that fail exact total reconciliation', () => {
    for (const rows of [
      [first, { ...second, id: first.id }],
      [{ ...first, quantity: 0 }, second],
      [{ ...first, quantity: 1.5 }, second],
      [{ ...first, quantity: '3' }, second],
      [{ ...first, title: ' ' }, second],
      [{ ...first, title: 'x'.repeat(81) }, second],
      [{ ...first, id: 'x'.repeat(65) }, second],
      [{ ...first, currency: 'USD' }, second],
    ]) {
      const result = build(snapshot({ ...detail, items: rows }));
      expect(result.reason).toBe('itemization-invalid');
      expect(result.rows).toEqual([]);
      expect(result.reconciledLineTotalMinor).toBeNull();
    }
    expect(build(snapshot({ ...detail, items: [first] })).reason).toBe('item-totals-do-not-reconcile');
    expect(build(snapshot({ ...detail, items: [first] })).transaction?.declaredAmountMinor).toBe(amount + 7n);
  });

  it('checks actual owner, nondeleted personal shape, account, currency and selected transaction before any item descriptor', () => {
    let inspected = 0;
    for (const change of [
      { createdById: 'foreign-user' }, { id: 'other-transaction' }, { deleted: true }, { deleted: undefined },
      { group: { id: 'private-group' } }, { group: undefined }, { groupId: 'private-group' },
      { accountId: 'other-account' }, { currency: 'USD' },
    ]) {
      const value = new Proxy({ ...detail, ...change }, {
        getOwnPropertyDescriptor(target, key) {
          if (key === 'items' || key === 'amountMinor') inspected++;
          return Object.getOwnPropertyDescriptor(target, key);
        },
      });
      const result = build(snapshot(value));
      expect(result.reason).toBe('personal-owner-detail-not-corroborated');
      expect(result.rows).toEqual([]);
      expect(result.transaction).toBeNull();
    }
    expect(inspected).toBe(0);
  });

  it('denies unverified, legacy, selected-account, malformed or expired grants before inspecting payload', () => {
    let reads = 0;
    const raw = new Proxy(snapshot(), {
      getOwnPropertyDescriptor(target, field) { reads++; return Object.getOwnPropertyDescriptor(target, field); },
    });
    for (const expected of [
      null, { ...grant, proof: 'legacy' }, { ...grant, connection: 'offline' },
      { ...grant, validUntilMs: now },
      { ...grant, checkedAtMs: now + 1 },
      { ...grant, scope: { kind: 'selected-account', accountIds: [selected.accountId] } },
      { ...grant, scope: { kind: 'all-accounts', accountIds: [selected.accountId] } },
      { ...grant, scopes: ['receipts:read', 'splits:read'] },
      { ...grant, scopes: ['transactions:read', 'transactions:read'] },
    ]) expect(build(raw, expected).status).toBe('unavailable');
    expect(build(raw, grant, NaN).rows).toEqual([]);
    expect(reads).toBe(0);
    expect(build(snapshot(), { ...grant, scopes: ['transactions:write'] }).status).toBe('ready');
    expect(build(snapshot(), { ...grant, selection: null }).status).toBe('unselected');
  });

  it('matches exact route, actor, receipt and current generation; rebind cannot display an earlier observation', () => {
    for (const changes of [
      { source: 'finapp-rest-get-group-expense' }, { source: 'native-record' },
      { providerSubjectId: 'other' }, { grantReceiptId: 'old-grant' }, { scope: 'selected-account' },
      { requestTransactionId: 'some-other-transaction' },
      { displayStamp: { ...stamp, scopeKey: 'other-profile' } },
      { displayStamp: { ...stamp, generation: 'previous' } },
    ]) expect(build({ ...snapshot(), ...changes }).reason).toBe('scope-or-route-mismatch');
    const later = { ...grant, displayStamp: { ...stamp, generation: 'read-three' } };
    expect(build(snapshot(), later).status).toBe('unavailable');
    expect(build(snapshot(detail, later), later).status).toBe('ready');
  });

  it('does not promote partial/unknown or stale detail into known itemization or empty data', () => {
    expect(build({ ...snapshot(), status: 'loading' }).status).toBe('loading');
    expect(build({ ...snapshot(), status: 'error' }).status).toBe('unavailable');
    for (const changes of [{ status: 'partial' }, { coverage: 'partial' }, { coverage: 'unknown' }]) {
      expect(build({ ...snapshot(), ...changes }).reason).toBe('detail-coverage-not-verified');
    }
    expect(build(snapshot(detail, grant, { freshness: { status: 'stale' } })).reason).toBe('stale-observation');
    expect(build(snapshot(), grant, now + 20).reason).toBe('stale-observation');
    for (const freshness of [
      { status: 'unknown' },
      { status: 'fresh', asOfMs: now + 1, validUntilMs: now + 20 },
      { status: 'fresh', asOfMs: now - 31, validUntilMs: now + 20 },
    ]) expect(build({ ...snapshot(), freshness }).reason).toBe('unknown-freshness');
  });

  it('rejects sparse, oversized, inherited or accessor data instead of silently dropping rows', () => {
    let reads = 0;
    const bad = new Array(1);
    Object.defineProperty(bad, '0', { enumerable: true, get() { reads++; return first; } });
    for (const items of [new Array(1), bad, new Array(101).fill(first), [Object.create(first)],
      [{ ...first, get amountMinor() { reads++; return first.amountMinor; } }]]) {
      const model = build(snapshot({ ...detail, items }));
      expect(model.status).toBe('partial');
      expect(model.rows).toEqual([]);
    }
    expect(build(snapshot({ ...detail, get items() { reads++; return detail.items; } })).status).toBe('partial');
    expect(reads).toBe(0);
  });
});
