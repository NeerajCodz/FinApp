import { describe, expect, it } from 'vitest';
import {
  buildReceiptMetadataModel,
  type ReceiptMetadataContext,
  type ReceiptMetadataSnapshot,
  type ReceiptTarget,
  type ReceiptTargetAccess,
} from '../../packages/ui/src/widgets/receipt-metadata/model';

const now = 1_800_000_000_000;
const stamp = { scopeKey: 'profile-connection-actor-grant-target', generation: 'read-one' };
const personalTarget = {
  kind: 'personal-transaction', transactionId: 'private-personal-id',
} as const;
const groupTarget = {
  kind: 'group-expense', transactionId: 'private-expense-id', groupId: 'private-group-id',
} as const;

function context(target: ReceiptTarget = personalTarget): ReceiptMetadataContext {
  const base = {
    actorId: 'provider-user',
    receiptId: 'current-resource-receipt',
    grantReceiptId: 'current-grant-receipt',
    displayStamp: stamp,
    checkedAtMs: now - 40,
    validUntilMs: now + 90,
    receiptEligibility: 'verified-current-nondeleted-receipt-route-target' as const,
    deleted: false as const,
  };
  const targetAccess: ReceiptTargetAccess = target.kind === 'personal-transaction'
    ? { ...base, proof: 'verified-current-owner-visible-personal-transaction', target }
    : { ...base, proof: 'verified-current-group-member-visible-expense', target };
  return {
    connection: 'connected',
    proof: 'verified-provider-account-grant',
    providerSubjectId: base.actorId,
    grantReceiptId: base.grantReceiptId,
    checkedAtMs: now - 100,
    validUntilMs: now + 100,
    scope: { kind: 'all-accounts' },
    displayStamp: stamp,
    scopes: [target.kind === 'personal-transaction' ? 'transactions:read' : 'splits:read', 'receipts:read'],
    target,
    targetAccess,
  };
}

const grant = context();
const group = context(groupTarget);
const photo = {
  id: 'private-receipt-photo',
  mimeType: 'image/png',
  size: 1200,
  createdAt: now - 1_000,
};
const pdf = {
  id: 'private-receipt-document',
  mimeType: 'application/pdf',
  size: 10 * 1024 * 1024,
  createdAt: now - 900,
};

type Ready = Extract<ReceiptMetadataSnapshot, { status: 'ready' | 'partial' }>;

function snapshot(
  rows: readonly unknown[] = [photo, pdf],
  current: ReceiptMetadataContext = grant,
  overrides: Partial<Ready> = {},
): Ready {
  const target = current.target ?? personalTarget;
  return {
    source: target.kind === 'personal-transaction' ? 'finapp-rest-transaction-receipts' : 'finapp-rest-expense-receipts',
    connection: 'connected',
    scope: 'all-accounts',
    actorId: current.providerSubjectId,
    grantReceiptId: current.grantReceiptId,
    accessReceiptId: current.targetAccess?.receiptId ?? 'empty-receipt',
    target,
    displayStamp: current.displayStamp,
    status: 'ready',
    freshness: { status: 'fresh', asOfMs: now - 10, validUntilMs: now + 50 },
    coverage: 'whole-returned-array',
    rows: rows.map((data) => ({ displayStamp: current.displayStamp, data })),
    ...overrides,
  };
}

function build(raw: unknown = snapshot(), expected: unknown = grant, clock = now) {
  return buildReceiptMetadataModel(expected, raw, clock);
}

describe('ordinary controlled FinApp receipt metadata', () => {
  it('returns only reported MIME, stored size and creation time with a view-local key', () => {
    const model = build();
    expect(model.status).toBe('ready');
    expect(model.coverage).toBe('returned-result-only');
    expect(model.scope).toBe('verified-all-accounts');
    expect(model.targetKind).toBe('personal-transaction');
    expect(model.asOfMs).toBe(now - 10);
    expect(model.rows).toEqual([
      {
        displayKey: 'receipt-metadata-0', mimeType: 'image/png', kind: 'image',
        sizeBytes: { status: 'reported', value: 1200 }, createdAtMs: { status: 'reported', value: photo.createdAt },
      },
      {
        displayKey: 'receipt-metadata-1', mimeType: 'application/pdf', kind: 'pdf',
        sizeBytes: { status: 'reported', value: pdf.size }, createdAtMs: { status: 'reported', value: pdf.createdAt },
      },
    ]);
    expect(model.resultLimit).toBe(20);
    expect(model.underlyingAttachmentCount).toBeNull();
    expect(model.contentAvailability).toBe('not-assessed');
  });

  it('never reads bearer URL, file name, storage/user/transaction ids, removal flags or private preview descriptors', () => {
    const data = {
      ...photo,
      storageId: 'private-storage-value',
      ownerId: 'private-owner-value',
      transactionId: 'private-linked-transaction-value',
      canRemove: true,
      fileName: 'private-filename-value',
      url: 'private-bearer-url-value',
      text: 'private-content-value',
      get previewUrl() { throw new Error('must not read'); },
    };
    const inspected: PropertyKey[] = [];
    const row = new Proxy(data, {
      getOwnPropertyDescriptor(target, field) {
        inspected.push(field);
        return Object.getOwnPropertyDescriptor(target, field);
      },
    });
    const result = build(snapshot([row]));
    expect(new Set(inspected)).toEqual(new Set(['id', 'mimeType', 'size', 'createdAt']));
    expect(result.status).toBe('ready');
    const serialized = JSON.stringify(result);
    for (const value of [photo.id, data.storageId, data.ownerId, data.transactionId, data.fileName, data.url,
      data.text, personalTarget.transactionId, grant.providerSubjectId, grant.grantReceiptId,
      grant.targetAccess?.receiptId, stamp.scopeKey, stamp.generation]) {
      expect(serialized).not.toContain(value);
    }
    expect(result.unsupported).toContain('write-or-remove');
    expect(result.unsupported).toContain('receipt-line-items');
  });

  it('does not infer content availability, loading of file bytes, or permission from URL and writer truthiness', () => {
    const withPrivate = build(snapshot([{ ...photo, url: 'synthetic-bearer', canRemove: true }]));
    const nullUrl = build(snapshot([{ ...photo, url: null, canRemove: false }]));
    const absentUrl = build(snapshot([photo]));
    expect(withPrivate).toEqual(nullUrl);
    expect(withPrivate).toEqual(absentUrl);
    expect(withPrivate.contentAvailability).toBe('not-assessed');
    expect(withPrivate.unsupported).toContain('preview');
    expect(withPrivate.unsupported).toContain('download');
  });

  it('preserves canonical MIME values and bounded metadata without substituting unsupported or missing fields', () => {
    const mimes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf'];
    const result = build(snapshot(mimes.map((mimeType, i) => ({ ...photo, id: 'meta-' + i, mimeType }))));
    expect(result.rows.map((row) => row.mimeType)).toEqual(mimes);
    expect(result.rows.map((row) => row.kind)).toEqual(['image', 'image', 'image', 'image', 'image', 'image', 'pdf']);
    for (const mimeType of ['image/jpg', 'IMAGE/PNG', 'text/plain', 'https://private', null, undefined]) {
      const unknown = build(snapshot([{ ...photo, mimeType }]));
      expect(unknown.rows[0]).toMatchObject({ mimeType: null, kind: 'unknown' });
      expect(unknown.status).toBe('partial');
    }
    const values = build(snapshot([
      { ...photo, id: 'zero', size: 0, createdAt: 0 },
      { ...photo, id: 'missing', size: undefined, createdAt: undefined },
      { ...photo, id: 'invalid', size: pdf.size + 1, createdAt: now },
      { ...photo, id: 'negative', size: -1, createdAt: -1 },
    ]));
    expect(values.status).toBe('partial');
    expect(values.rows.map((row) => row.sizeBytes)).toEqual([
      { status: 'reported-zero', value: 0 }, { status: 'missing', value: null },
      { status: 'invalid', value: null }, { status: 'invalid', value: null },
    ]);
    expect(values.rows.map((row) => row.createdAtMs)).toEqual(values.rows.map((row) => row.sizeBytes));
    expect(build(snapshot([{ ...photo, size: '1200' }])).rows[0].sizeBytes.status).toBe('invalid');
  });

  it('requires current group membership for a visible group expense even if receipt owner or personal-owner evidence is claimed', () => {
    const expectedGroup = build(snapshot([photo], group), group);
    expect(expectedGroup.status).toBe('ready');
    expect(expectedGroup.targetKind).toBe('group-expense');
    expect(JSON.stringify(expectedGroup)).not.toContain(groupTarget.groupId);
    expect(JSON.stringify(expectedGroup)).not.toContain(groupTarget.transactionId);
    for (const targetAccess of [
      null,
      { ...group.targetAccess, proof: 'verified-current-owner-visible-personal-transaction' },
      { ...group.targetAccess, actorId: 'foreign-user' },
      { ...group.targetAccess, target: { ...groupTarget, groupId: 'other-group' } },
      { ...group.targetAccess, checkedAtMs: now - 110 },
      { ...group.targetAccess, validUntilMs: now },
    ]) {
      expect(build(snapshot([photo], group), { ...group, targetAccess }).reason)
        .toBe('current-target-access-not-verified');
    }
  });

  it('does not treat current group audit visibility, deleted or unknown lifecycle as receipt eligibility', () => {
    let inspectedRows = 0;
    const raw = new Proxy(snapshot([photo], group), {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'rows') inspectedRows++;
        return Object.getOwnPropertyDescriptor(target, key);
      },
    });
    for (const targetAccess of [
      { ...group.targetAccess, deleted: true },
      { ...group.targetAccess, deleted: undefined },
      { ...group.targetAccess, receiptEligibility: undefined },
      { ...group.targetAccess, receiptEligibility: 'verified-current-visible-audit-context' },
    ]) {
      const result = build(raw, { ...group, targetAccess });
      expect(result.reason).toBe('current-target-access-not-verified');
      expect(result.rows).toEqual([]);
    }
    expect(inspectedRows).toBe(0);
    expect(build(snapshot([photo]), { ...grant, targetAccess: { ...grant.targetAccess, deleted: true } }).reason)
      .toBe('current-target-access-not-verified');
    expect(build(snapshot([photo], group), group).status).toBe('ready');
  });

  it('requires exact receipts read and matching ledger scope, not an unrelated write or inferred role', () => {
    for (const scopes of [
      ['transactions:read'], ['receipts:read'], ['receipts:read', 'splits:read'],
      ['receipts:write', 'transactions:read'], ['receipts:read', 'groups:read'],
    ]) expect(build(snapshot(), { ...grant, scopes }).reason).toBe('receipt-or-ledger-scope-not-granted');
    expect(build(snapshot(), { ...grant, scopes: ['receipts:read', 'transactions:write'] }).status).toBe('ready');
    expect(build(snapshot([], group), { ...group, scopes: ['receipts:read', 'splits:write'] }).status).toBe('empty');
    expect(build(snapshot([], group), { ...group, scopes: ['receipts:read', 'transactions:read'] }).status).toBe('unavailable');
  });

  it('withholds data before inspection on missing, malformed, expired or selected-account grant', () => {
    let reads = 0;
    const incoming = new Proxy(snapshot(), {
      getOwnPropertyDescriptor(target, property) {
        reads++;
        return Object.getOwnPropertyDescriptor(target, property);
      },
    });
    for (const expected of [
      null,
      { ...grant, proof: 'legacy' },
      { ...grant, connection: 'offline' },
      { ...grant, validUntilMs: now },
      { ...grant, checkedAtMs: now + 1 },
      { ...grant, scope: { kind: 'all-accounts', accountIds: ['account-scope'] } },
      { ...grant, scope: { kind: 'selected-account', accountIds: ['account-scope'] } },
      { ...grant, scopes: ['receipts:read', 'transactions:read', 'receipts:read'] },
      { ...grant, targetAccess: null },
    ]) {
      expect(build(incoming, expected).rows).toEqual([]);
      expect(build(incoming, expected).status).toBe('unavailable');
    }
    expect(build(incoming, grant, NaN).rows).toEqual([]);
    expect(reads).toBe(0);
  });

  it('fences exact route, actor, grant/target-lease receipt, committed read generation and private target identity', () => {
    for (const override of [
      { source: 'native-attachment-query' }, { source: 'finapp-rest-expense-receipts' },
      { connection: 'offline' }, { scope: 'selected-account' },
      { actorId: 'foreign-user' }, { accessReceiptId: 'older-access' }, { grantReceiptId: 'older-grant' },
      { target: { ...personalTarget, transactionId: 'other-transaction' } },
      { target: { ...personalTarget, groupId: 'smuggled-group' } },
      { displayStamp: { ...stamp, generation: 'read-zero' } },
      { displayStamp: { ...stamp, scopeKey: 'different-profile' } },
    ]) expect(build({ ...snapshot(), ...override }).status).toBe('unavailable');

    expect(build({
      ...snapshot([photo], group), target: { ...groupTarget, groupId: 'different-group' },
    }, group).reason).toBe('target-mismatch');

    const reboundStamp = { ...stamp, generation: 'read-three' };
    const rebound = { ...grant, displayStamp: reboundStamp,
      targetAccess: grant.targetAccess && { ...grant.targetAccess, displayStamp: reboundStamp } };
    expect(build(snapshot(), rebound).status).toBe('unavailable');
    expect(build(snapshot([photo], rebound), rebound).status).toBe('ready');
  });

  it('distinguishes invalid, unselected and access-unverified target without probing stale metadata', () => {
    expect(build(snapshot(), { ...grant, target: null }).status).toBe('unselected');
    expect(build(snapshot(), { ...grant, target: { kind: 'group-expense', transactionId: 'id' } }).reason)
      .toBe('invalid-receipt-target');
    expect(build(snapshot(), { ...grant, target: { ...personalTarget, transactionId: 'new-target' } }).reason)
      .toBe('current-target-access-not-verified');
    expect(build(snapshot(), { ...grant, targetAccess: { ...grant.targetAccess, grantReceiptId: 'different' } }).reason)
      .toBe('current-target-access-not-verified');
  });

  it('separates loading, errors, unknown freshness and expired observations without accessing stale row arrays', () => {
    expect(build({ ...snapshot(), status: 'loading' }).status).toBe('loading');
    expect(build({ ...snapshot(), status: 'error' }).reason).toBe('observation-unavailable');
    expect(build(snapshot([photo], grant, { freshness: { status: 'stale' } })).reason).toBe('stale-observation');
    for (const freshness of [
      { status: 'unknown' },
      { status: 'fresh', asOfMs: now + 1, validUntilMs: now + 50 },
      { status: 'fresh', asOfMs: now - 41, validUntilMs: now + 50 },
      { status: 'fresh', asOfMs: now - 10, validUntilMs: now - 10 },
    ]) expect(build({ ...snapshot(), freshness }).reason).toBe('unknown-freshness');

    let reads = 0;
    const old = new Proxy(snapshot(), {
      getOwnPropertyDescriptor(target, field) {
        if (field === 'rows') reads++;
        return Object.getOwnPropertyDescriptor(target, field);
      },
    });
    expect(build(old, grant, now + 50).reason).toBe('stale-observation');
    expect(reads).toBe(0);
  });

  it('does not equate an upstream capped result, unknown read, or partial empty array with total attachment count', () => {
    const capped = build(snapshot(Array.from({ length: 20 }, (_, i) => ({ ...photo, id: 'receipt-' + i }))));
    expect(capped.status).toBe('partial');
    expect(capped.reason).toBe('provider-result-cap-reached');
    expect(capped.rows).toHaveLength(20);
    expect(capped.underlyingAttachmentCount).toBeNull();
    expect(build(snapshot(Array.from({ length: 21 }, (_, i) => ({ ...photo, id: 'receipt-' + i })))).status)
      .toBe('unavailable');
    for (const overrides of [{ coverage: 'partial' }, { coverage: 'unknown' }, { status: 'partial' }] as const) {
      const result = build({ ...snapshot([]), ...overrides });
      expect(result.status).toBe('partial');
      expect(result.rows).toEqual([]);
    }
    expect(build(snapshot([])).status).toBe('empty');
    expect(build(snapshot([])).coverage).toBe('returned-result-only');
    expect(build({ ...snapshot([]), hasMore: true, nextCursor: 'not-this-route' }).reason).toBe('invalid-observation');
  });

  it('removes all duplicate current IDs in either order, without letting an old generation poison unrelated rows', () => {
    for (const rows of [
      [photo, { ...photo, mimeType: null }],
      [{ ...photo, mimeType: null }, photo],
      [photo, { ...photo, size: 200 }],
    ]) {
      const result = build(snapshot([...rows, pdf]));
      expect(result.rows.map((row) => row.kind)).toEqual(['pdf']);
      expect(result.status).toBe('partial');
    }
    const raw = snapshot([], grant, { rows: [
      { displayStamp: { ...stamp, generation: 'old' }, data: photo },
      { displayStamp: stamp, data: photo },
    ] });
    expect(build(raw).rows.map((row) => row.kind)).toEqual(['image']);
    expect(build(raw).status).toBe('partial');
  });

  it('handles missing and accessor-backed descriptors, malformed batches and untrusted prototypes', () => {
    let reads = 0;
    const ownGetter = { ...photo, get mimeType() { reads++; return 'image/png'; } };
    const result = build(snapshot([ownGetter]));
    expect(result.rows[0].mimeType).toBeNull();
    expect(result.status).toBe('partial');
    const accessor = new Array(1);
    Object.defineProperty(accessor, '0', { enumerable: true, get() { reads++; return photo; } });
    for (const rows of [accessor, new Array(1), null, {}]) {
      expect(build({ ...snapshot(), rows }).reason).toBe('invalid-observation');
    }
    expect(build(snapshot([Object.create(photo)])).rows).toEqual([]);
    expect(reads).toBe(0);
  });
});
