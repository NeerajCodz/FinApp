import { describe, expect, it } from 'vitest';
import { buildFinanceListModel, type FinanceListContext, type ListDirectorySnapshot, type ListDetailSnapshot,
  type OwnerPrivateItemProof } from '../../packages/ui/src/widgets/lists/model';

const now = 1_800_000_000_000;
const stamp = { scopeKey: 'actor-profile-connection-grant-receipt', generation: 'generation-1' };
const access = { proof: 'verified-current-active-list-access' as const, receiptId: 'list-access-receipt',
  displayStamp: stamp, listId: 'list-a', viewerUserId: 'viewer', role: 'editor' as const,
  checkedAtMs: now - 20, validUntilMs: now + 100 };
const context: FinanceListContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', providerSubjectId: 'viewer',
  scope: { kind: 'all-accounts', accountLabel: 'FinApp', directory: 'active', listId: 'list-a' },
  displayStamp: stamp, scopes: ['lists:read', 'transactions:read'], access,
};
const list = { id: 'list-a', name: 'Trip', role: 'editor', description: 'Trip costs', icon: 'phosphor:Airplane',
  color: '#ABC123', transactionCount: 4, updatedAt: now - 100, isShared: true };
const secondList = { ...list, id: 'list-b', name: 'Books', transactionCount: 0, role: 'owner', isShared: false };
const item = { id: 'relation-a', title: 'Train', type: 'expense', currency: 'INR', amountMinor: '9007199254740993',
  contributor: 'You', canRemove: true, occurredAt: now - 300, categoryName: 'Travel', categoryIcon: 'phosphor:Train',
  privateDetails: { merchant: 'Own merchant', note: 'Own note\nsecond line' } };
const anonymousItem = { id: 'item-2', title: 'Books', type: 'refund', currency: 'USD', amountMinor: '17',
  contributor: 'Contributor 2', canRemove: false };
const firstDetailObservationId = 'provider-list-detail-read-1';
const privateProof: OwnerPrivateItemProof = { proof: 'verified-owner-private-list-item-details', displayStamp: stamp,
  detailObservationId: firstDetailObservationId, accessReceiptId: access.receiptId, listId: 'list-a',
  itemId: 'relation-a', ownerUserId: 'viewer' };

function directory(rows: readonly unknown[], change: Partial<ListDirectorySnapshot> = {},
  expected: FinanceListContext = context): ListDirectorySnapshot {
  return { resource: 'lists', connection: 'connected', scope: expected.scope, displayStamp: expected.displayStamp,
    directory: expected.scope.directory, status: 'ready', freshness: { status: 'fresh', asOfMs: now - 5 },
    coverage: 'complete', hasMore: false, rows: rows.map(data => ({ data, displayStamp: expected.displayStamp })), ...change };
}
function detail(data: unknown = list, rows: readonly unknown[] = [item, anonymousItem],
  change: Partial<ListDetailSnapshot> = {}, expected: FinanceListContext = context): ListDetailSnapshot {
  return { resource: 'list-detail', connection: 'connected', scope: expected.scope, displayStamp: expected.displayStamp,
    listId: expected.scope.listId ?? 'unselected', accessReceiptId: expected.access?.receiptId ?? 'no-receipt',
    status: 'ready', freshness: { status: 'fresh', asOfMs: now - 5 }, data, coverage: 'complete',
    detailObservationId: firstDetailObservationId,
    items: rows.map(row => ({ data: row, displayStamp: expected.displayStamp,
      ...(row === item ? { privateDetailProof: privateProof } : {}) })), ...change };
}
function model(dir: unknown = directory([list, secondList]), selected: unknown = detail(),
  expected: unknown = context, clock = now) {
  return buildFinanceListModel(expected, dir, selected, clock);
}
describe('normal finance-list model', () => {
  it('projects actual sanitized directory/detail metadata, separates stored count from visible items and exact currencies', () => {
    const result = model();
    expect(result.directory.status).toBe('ready');
    expect(result.directory.coverage).toBe('complete-returned-result');
    expect(result.directoryCompleteness).toBe('returned-provider-result-only');
    expect(result.directory.rows[1].reportedLinkedCount).toBe(0);
    expect(result.metadata.rows[0]).toEqual({ id: 'list-a', name: 'Trip', role: 'editor', updatedAt: list.updatedAt,
      description: 'Trip costs', icon: 'phosphor:Airplane', color: '#ABC123', reportedLinkedCount: 4 });
    expect(result.visibleItems.rows).toHaveLength(2);
    expect(result.visibleItems.rows[0].amountMinor).toBe(9007199254740993n);
    expect(result.visibleItems.rows[1].amountMinor).toBe(17n);
    expect(result.visibleItems.rows.map(row => row.currency)).toEqual(['INR', 'USD']);
    expect(result.visibleItems.rows[1].type).toBe('refund');
    expect(result.visibleItems.rows[0].postingStatus).toBe('unknown');
    expect(result.analytics).toBeNull();
  });

  it('drops all public links, collaborator emails, hidden transaction IDs and even raw item relation IDs', () => {
    let calls = 0;
    const dangerousList = { ...list, publicToken: 'PRIVATE_PUBLIC_TOKEN', links: [{ token: 'PRIVATE_LINK' }],
      members: [{ email: 'PRIVATE_MEMBER_EMAIL' }], ownerName: 'PRIVATE_OWNER',
      get recipients() { calls++; throw new Error('private getter'); } };
    const dangerousItem = { ...item, transactionId: 'PRIVATE_TX', accountId: 'PRIVATE_ACCOUNT',
      categoryId: 'PRIVATE_CATEGORY', contributorId: 'PRIVATE_USER',
      receiptUrl: 'PRIVATE_RECEIPT', get transferAccountId() { calls++; throw new Error('private getter'); } };
    const result = model(directory([dangerousList]), detail(dangerousList, [dangerousItem, anonymousItem]));
    const visible = JSON.stringify(result, (_, value) => typeof value === 'bigint' ? String(value) : value);
    expect(visible).not.toContain('PRIVATE_');
    expect(visible).not.toContain('relation-a');
    expect(visible).not.toContain('item-2"');
    expect(result.visibleItems.rows.map(row => row.displayKey)).toEqual(['visible-item-0', 'visible-item-1']);
    expect(Object.keys(result.visibleItems.rows[0])).not.toContain('canRemove');
    expect(calls).toBe(0);
  });

  it('does not infer source transaction ownership from list role or contributor identity and requires an independent transactions permission', () => {
    const result = model();
    expect(result.visibleItems.rows[0].privateDetails).toEqual({ merchant: 'Own merchant', note: 'Own note\nsecond line' });
    expect(result.visibleItems.rows[0].privateDetailsStatus).toBe('available-owner-private');
    let calls = 0;
    const getter = { ...item, get privateDetails() { calls++; return item.privateDetails; } };
    const readOnly = model(undefined, detail(list, [getter], { items: [{ data: getter, displayStamp: stamp, privateDetailProof: privateProof }] }),
      { ...context, scopes: ['lists:read'] });
    expect(readOnly.visibleItems.rows[0].privateDetails).toBeNull();
    expect(calls).toBe(0);
    const noProof = model(undefined, detail(list, [{ ...item }]));
    expect(noProof.visibleItems.rows[0].privateDetails).toBeNull();
    const transactionOnly = model(undefined, undefined, { ...context, scopes: ['transactions:read'] });
    expect(transactionOnly.directory.rows).toEqual([]);
    expect(transactionOnly.visibleItems.rows).toEqual([]);
    const matchingWrite = model(undefined, undefined, { ...context, scopes: ['lists:write', 'transactions:write'] });
    expect(matchingWrite.visibleItems.rows[0].privateDetails?.merchant).toBe('Own merchant');
    expect(Object.keys(matchingWrite)).not.toContain('commands');
  });

  it('rejects stale, wrong-list, wrong-item, foreign-owner and old authorization private-detail proof without hiding safe rows', () => {
    for (const proof of [
      { ...privateProof, accessReceiptId: 'old-receipt' }, { ...privateProof, listId: 'foreign-list' },
      { ...privateProof, itemId: 'different-item' }, { ...privateProof, ownerUserId: 'other' },
      { ...privateProof, displayStamp: { ...stamp, generation: 'old' } },
    ]) {
      const result = model(undefined, detail(list, [item], { items: [{ data: item, displayStamp: stamp, privateDetailProof: proof }] }));
      expect(result.visibleItems.rows[0].title).toBe('Train');
      expect(result.visibleItems.rows[0].privateDetails).toBeNull();
      expect(result.visibleItems.rows[0].privateDetailsStatus).toBe('not-authorized-or-not-returned');
    }
    const observation = detail(list, [item], { accessReceiptId: 'previous-list-receipt' });
    expect(model(undefined, observation).visibleItems.rows).toEqual([]);
  });

  it('permits owner-private metadata for a genuinely owned viewer contribution only with exact proof, never guesses from owner role', () => {
    const viewerContext = { ...context, access: { ...access, role: 'viewer' as const } };
    const viewerList = { ...list, role: 'viewer' };
    const viewerItem = { ...item, id: 'item-0', contributor: 'Contributor 9', canRemove: false };
    const proof = { ...privateProof, itemId: 'item-0' };
    const result = model(directory([viewerList], {}, viewerContext),
      detail(viewerList, [viewerItem], { items: [{ data: viewerItem, displayStamp: stamp, privateDetailProof: proof }] }, viewerContext), viewerContext);
    expect(result.visibleItems.rows[0].privateDetails?.merchant).toBe('Own merchant');
    const ownerContext = { ...context, access: { ...access, role: 'owner' as const } };
    const ownerList = { ...list, role: 'owner' };
    const ownerNoProof = model(directory([ownerList], {}, ownerContext), detail(ownerList, [{ ...item }], {}, ownerContext), ownerContext);
    expect(ownerNoProof.visibleItems.rows[0].privateDetails).toBeNull();
    const denied = model(directory([viewerList], {}, viewerContext), detail(viewerList, [item], {}, viewerContext), viewerContext);
    expect(denied.visibleItems.rows).toEqual([]);
  });

  it('keeps optional visibility-controlled date/category absent, anonymized contributor explicit, and no source names or guessed status', () => {
    const result = model();
    expect(result.visibleItems.rows[0].occurredAt).toBe(item.occurredAt);
    expect(result.visibleItems.rows[0].categoryName).toBe('Travel');
    expect(result.visibleItems.rows[1].occurredAt).toBeNull();
    expect(result.visibleItems.rows[1].categoryName).toBeNull();
    expect(result.visibleItems.rows[1].categoryIcon).toBeNull();
    expect(result.visibleItems.rows.map(row => row.contributor)).toEqual(['You', 'Contributor 2']);
    for (const contributor of ['Other user', 'user@example.com', 'Contributor 0', 'Contributor 1\n', 'Contributor 01']) {
      expect(model(undefined, detail(list, [{ ...anonymousItem, contributor }])).visibleItems.rows).toEqual([]);
    }
    const guessed = model(undefined, detail(list, [{ ...anonymousItem, status: 'posted', occurredAt: now + 3 }]));
    expect(guessed.visibleItems.rows[0].postingStatus).toBe('unknown');
  });

  it('fails closed on selected-account, unverified, legacy broad or disconnected context, with no fallback', () => {
    for (const expected of [{ ...context, scope: { ...context.scope, kind: 'selected-account', accountId: 'account-a' } },
      { ...context, proof: 'legacy-broad-token' }, { ...context, connection: 'offline' },
      { ...context, scopes: ['lists:read', 'lists:read'] }, { ...context, providerSubjectId: '' }]) {
      const result = model(undefined, undefined, expected);
      expect(result.scope).toBeNull();
      expect(result.directory.rows).toEqual([]);
      expect(result.metadata.rows).toEqual([]);
      expect(result.visibleItems.rows).toEqual([]);
    }
  });

  it('requires current active list access receipt, role and exact list path for detail independently of directory', () => {
    for (const receipt of [null, { ...access, viewerUserId: 'foreign' }, { ...access, listId: 'list-b' },
      { ...access, role: 'admin' }, { ...access, validUntilMs: now },
      { ...access, checkedAtMs: now + 1 }, { ...access, proof: 'unverified-link' }]) {
      const result = model(undefined, undefined, { ...context, access: receipt });
      expect(result.directory.status).toBe('ready');
      expect(result.metadata.status).toBe('unavailable');
      expect(result.visibleItems.rows).toEqual([]);
    }
    expect(model(undefined, detail({ ...list, id: 'list-b' })).metadata.rows).toEqual([]);
    expect(model(undefined, detail({ ...list, role: 'owner' })).visibleItems.rows).toEqual([]);
    expect(model(undefined, detail(list, [item], { listId: 'list-b' })).visibleItems.rows).toEqual([]);
    expect(model(undefined, detail(list, [item], { freshness: { status: 'fresh', asOfMs: now - 21 } })).visibleItems.rows).toEqual([]);
    const noDirectory = model(directory([], { coverage: 'page', hasMore: true }));
    expect(noDirectory.directory.status).toBe('partial');
    expect(noDirectory.visibleItems.status).toBe('ready');
    const revokedRole = model(directory([{ ...list, role: 'viewer' }]));
    expect(revokedRole.directory.rows[0].role).toBe('viewer');
    expect(revokedRole.visibleItems.reason).toBe('current-directory-role-contradicts-access');
  });

  it('suppresses selected detail on fresh role evidence before rejecting malformed or duplicated metadata in either order', () => {
    const malformedViewer = { ...list, role: 'viewer', name: null, updatedAt: NaN };
    const conflictingViewer = { ...list, role: 'viewer' };
    for (const rows of [
      [malformedViewer], [list, malformedViewer], [malformedViewer, list],
      [list, conflictingViewer], [conflictingViewer, list],
    ]) {
      const result = model(directory([...rows, secondList], { status: 'partial', coverage: 'page', hasMore: true }));
      expect(result.directory.rows).toEqual([expect.objectContaining({ id: 'list-b' })]);
      expect(result.metadata.reason).toBe('current-directory-role-contradicts-access');
      expect(result.visibleItems.reason).toBe('current-directory-role-contradicts-access');
      expect(result.visibleItems.rows).toEqual([]);
    }

    const nonEvidence = [
      directory([{ ...list, role: 'unrecognized' }]),
      directory([list, { ...list, name: null }]),
      directory([conflictingViewer], { freshness: { status: 'fresh', asOfMs: now - 21 } }),
      directory([conflictingViewer], { freshness: { status: 'stale', asOfMs: now - 5 } }),
      directory([], {
        rows: [{ data: conflictingViewer, displayStamp: { ...stamp, generation: 'old' } }],
      }),
      directory([{ ...conflictingViewer, id: 'list-other' }]),
      directory([], { coverage: 'page', hasMore: true }),
    ];
    for (const dir of nonEvidence) {
      expect(model(dir).visibleItems.rows[0].privateDetails?.merchant).toBe('Own merchant');
    }
  });

  it('never reuses a private proof when an item-N position is rebound by a fresh GET with the same timestamp and lease', () => {
    const first = { ...anonymousItem, id: 'item-0', privateDetails: item.privateDetails };
    const itemProof = { ...privateProof, itemId: 'item-0' };
    const observe = (data: unknown, detailObservationId: string | undefined, proof: OwnerPrivateItemProof) =>
      detail(list, [], {
        detailObservationId,
        items: [{ data, displayStamp: stamp, privateDetailProof: proof }],
      });
    expect(model(undefined, observe(first, firstDetailObservationId, itemProof)).visibleItems.rows[0]
      .privateDetails?.merchant).toBe('Own merchant');

    const second = {
      ...first,
      title: 'Different item now in position 0',
      privateDetails: { merchant: 'Different merchant' },
    };
    for (const observationId of ['provider-list-detail-read-2', undefined, ' ', 'x'.repeat(257)]) {
      const result = model(undefined, observe(second, observationId, itemProof));
      expect(result.metadata.status).toBe('ready');
      expect(result.visibleItems.status).toBe('ready');
      expect(result.visibleItems.rows[0].title).toBe(second.title);
      expect(result.visibleItems.rows[0].privateDetails).toBeNull();
    }
    let inspected = 0;
    const withPrivateAccessor = {
      ...second,
      get privateDetails() { inspected++; throw new Error('must not read a private accessor'); },
    };
    const currentObservationId = 'provider-list-detail-read-2';
    expect(model(undefined, observe(withPrivateAccessor, currentObservationId, itemProof))
      .visibleItems.rows[0].privateDetails).toBeNull();
    expect(inspected).toBe(0);

    const result = model(undefined, observe(second, currentObservationId,
      { ...itemProof, detailObservationId: currentObservationId }));
    expect(result.visibleItems.rows[0].privateDetails?.merchant).toBe('Different merchant');
    expect(JSON.stringify({ ...result.visibleItems.rows[0], amountMinor: '17' }))
      .not.toContain(currentObservationId);
  });

  it('rejects cross-actor or old A→B→A generation and item/observation path mismatches', () => {
    for (const override of [{ displayStamp: { ...stamp, scopeKey: 'other-actor' } },
      { displayStamp: { ...stamp, generation: 'generation-3' } }, { listId: 'list-b' }]) {
      expect(model(undefined, detail(list, [item], override)).visibleItems.rows).toEqual([]);
    }
    const returned = { ...stamp, generation: 'generation-3' };
    const rebound = { ...context, displayStamp: returned, access: { ...access, displayStamp: returned } };
    const result = model(undefined, undefined, rebound);
    expect(result.directory.rows).toEqual([]);
    expect(result.visibleItems.rows).toEqual([]);
    const staleRow = detail(list, [], { items: [{ data: item, displayStamp: returned, privateDetailProof: privateProof }] });
    expect(model(undefined, staleRow).visibleItems.rows).toEqual([]);
    expect(model(directory([list], { directory: 'archived' })).directory.rows).toEqual([]);
  });

  it('preserves personally archived selection, excludes archived-owner contradiction, and does not turn paging into complete directory truth', () => {
    const archived = { ...context, scope: { ...context.scope, directory: 'archived' as const } };
    const result = model(directory([list, secondList], {}, archived), detail(list, [item], {}, archived), archived);
    expect(result.directory.rows.map(row => row.id)).toEqual(['list-a']);
    expect(result.directory.coverage).toBe('partial');
    expect(result.metadata.rows[0].id).toBe('list-a');
    expect(model(directory([], { coverage: 'page', hasMore: true })).directory.status).toBe('partial');
    const empty = model(directory([], { status: 'empty' })).directory;
    expect(empty.status).toBe('empty');
    expect(empty.coverage).toBe('complete-returned-result');
    expect(model().directoryCompleteness).toBe('returned-provider-result-only');
    const knownEmpty = model(undefined, detail(list, [])).visibleItems;
    expect(knownEmpty.status).toBe('empty');
    expect(knownEmpty.coverage).toBe('complete-returned-result');
    expect(model(undefined, detail(list, [], { coverage: 'unknown' })).visibleItems.status).toBe('partial');
  });

  it('keeps exact positive signed64 amount with explicit currency/type, rejects malformed money and invalid dates', () => {
    const largest = model(undefined, detail(list, [{ ...anonymousItem, amountMinor: '9223372036854775807' }]));
    expect(largest.visibleItems.rows[0].amountMinor).toBe(9223372036854775807n);
    for (const amountMinor of ['-1', '-0', '0', '01', '1e3', '1\n', '1\u2028', '9223372036854775808', 1, 0n]) {
      expect(model(undefined, detail(list, [{ ...anonymousItem, amountMinor }])).visibleItems.rows).toEqual([]);
    }
    for (const currency of ['inr', 'US', null, 'USD ']) {
      expect(model(undefined, detail(list, [{ ...anonymousItem, currency }])).visibleItems.rows).toEqual([]);
    }
    const invalid = model(undefined, detail(list, [{ ...anonymousItem, occurredAt: 8_640_000_000_001 }]));
    expect(invalid.visibleItems.rows[0].occurredAt).toBeNull();
    expect(invalid.visibleItems.status).toBe('partial');
    expect(model(undefined, detail(list, [{ ...anonymousItem, occurredAt: 8_640_000_000_000 }])).visibleItems.rows[0].occurredAt).toBe(8_640_000_000_000);
  });

  it('retains unknown count rather than zero, accepts only safe actual icon/color tokens and no hidden share-link values', () => {
    const invalid = { ...list, transactionCount: NaN, icon: 'https://private/link', color: 'url(private-val)' };
    const result = model(directory([invalid]), detail(invalid, []));
    expect(result.directory.rows[0].reportedLinkedCount).toBeNull();
    expect(result.metadata.rows[0].reportedLinkedCount).toBeNull();
    expect(result.metadata.rows[0].icon).toBeNull();
    expect(result.metadata.rows[0].color).toBeNull();
    expect(result.metadata.status).toBe('partial');
    expect(result.visibleItems.status).toBe('empty');
  });

  it('invalidates any repeated same-stamped own list or item id even malformed second; hidden positions are not transaction IDs', () => {
    const result = model(directory([list, { ...list, name: undefined }, secondList]),
      detail(list, [item, { ...item, amountMinor: 'bad' }, anonymousItem]));
    expect(result.directory.rows.map(row => row.id)).toEqual(['list-b']);
    expect(result.directory.coverage).toBe('partial');
    expect(result.visibleItems.rows.map(row => row.title)).toEqual(['Books']);
    expect(result.visibleItems.coverage).toBe('partial');
    expect(model(undefined, detail(list, [{ ...anonymousItem, id: 'underlying-hidden-transaction' }])).visibleItems.rows).toEqual([]);
    expect(model(undefined, detail(list, [{ ...anonymousItem, id: 'item-01' }])).visibleItems.rows).toEqual([]);
  });

  it('separates stale/revoked/unknown/pending observations and malformed or hostile wrappers without invoking getters', () => {
    expect(model(directory([list], { freshness: { status: 'stale' } })).directory.status).toBe('unavailable');
    expect(model(undefined, detail(list, [item], { status: 'loading' })).metadata.status).toBe('loading');
    expect(model(undefined, detail(list, [item], { status: 'error' })).visibleItems.status).toBe('unavailable');
    const malformed = model(undefined, detail(list, [], { items: new Array(1) }));
    expect(malformed.metadata.status).toBe('ready');
    expect(malformed.visibleItems.status).toBe('unavailable');
    let calls = 0;
    const privateGetter = { ...item, get privateDetails() { calls++; throw new Error('getter'); } };
    const result = model(undefined, detail(list, [], { items: [{ data: privateGetter, displayStamp: stamp, privateDetailProof: privateProof }] }));
    expect(result.visibleItems.rows[0].privateDetails).toBeNull();
    expect(calls).toBe(0);
    const noList = { ...context, scope: { ...context.scope, listId: null }, access: null };
    const listOnly = model(directory([list], {}, noList), undefined, noList);
    expect(listOnly.directory.status).toBe('ready');
    expect(listOnly.metadata.status).toBe('unavailable');
  });
});
