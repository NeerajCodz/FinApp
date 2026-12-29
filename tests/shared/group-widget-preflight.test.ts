import { describe, expect, it } from 'vitest';
import {
  buildGroupWidgetModel,
  type GroupWidgetContext,
  type GroupWidgetSnapshot,
} from '../../packages/ui/src/widgets/groups/model';

const now = 1_800_000_000_000, day = 86_400_000;
const window = { startAt: now - 10 * day, endAt: now - day };
const stamp = { scopeKey: 'synthetic-actor-profile-grant', generation: 'current-generation' };
const group = { groupId: 'synthetic-group', currency: 'INR', window };
const context: GroupWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', providerSubjectId: 'viewer',
  scope: { kind: 'all-accounts', accountLabel: 'Synthetic profile', group },
  displayStamp: stamp, scopes: ['groups:read', 'splits:read'],
  membership: { proof: 'verified-current-active-group-membership', displayStamp: stamp,
    groupId: group.groupId, viewerUserId: 'viewer', role: 'member', currency: group.currency,
    checkedAtMs: now - 20, validUntilMs: now + 100 },
};
const oldStamp = { ...stamp, generation: 'old-generation' };
function expense(id: string, title: string, amountMinor = '9007199254740993') {
  return { id, title, amountMinor, currency: 'INR', type: 'expense', occurredAt: window.startAt,
    createdById: 'synthetic-author', version: 2 };
}
const a = expense('expense-a', 'Example A'), b = expense('expense-b', 'Example B', '17');
function snapshot(resource: GroupWidgetSnapshot['resource'], values: readonly unknown[] = [],
  patch: Partial<GroupWidgetSnapshot> = {}): GroupWidgetSnapshot {
  return {
    resource, connection: 'connected', scope: context.scope, displayStamp: stamp,
    groupId: resource === 'groups' ? null : group.groupId,
    ...(resource === 'group-expenses' || resource === 'group-settlements' ? { window } : {}),
    status: 'ready', freshness: { status: 'fresh', asOfMs: now - 5 },
    coverage: 'complete', hasMore: false, items: values.map(data => ({ displayStamp: stamp, data })), ...patch,
  };
}
const model = (expenses: unknown, expected: unknown = context, members?: unknown) =>
  buildGroupWidgetModel(expected, { expenses, members }, now);

describe('current group observation projection preflight', () => {
  it('preflights every row stamp before any data descriptor; foreign rows do not shadow a current identity', () => {
    const events: string[] = [];
    function watch(label: string, rowStamp: unknown, data: unknown) {
      return new Proxy({ displayStamp: rowStamp as typeof stamp, data }, {
        getOwnPropertyDescriptor(target, key) {
          if (key === 'displayStamp') events.push(label + ':stamp');
          if (key === 'data') events.push(label + ':data');
          return Reflect.getOwnPropertyDescriptor(target, key);
        },
      });
    }
    const result = model(snapshot('group-expenses', [], {
      items: [
        watch('first', stamp, a),
        watch('foreign', oldStamp, { ...a, title: 'stale label' }),
        watch('malformed', null, b),
        watch('last', stamp, b),
      ],
    })).expenses;
    expect(events).toEqual([
      'first:stamp', 'foreign:stamp', 'malformed:stamp', 'last:stamp', 'first:data', 'last:data',
    ]);
    expect(result.status).toBe('partial');
    expect(result.coverage).toBe('partial');
    expect(result.rows.map(row => [row.id, row.title, row.amountMinor])).toEqual([
      [a.id, a.title, 9007199254740993n], [b.id, b.title, 17n],
    ]);
  });

  it('rejects every occurrence of a duplicate expense identity before any label or amount descriptor', () => {
    let bodyReads = 0;
    const duplicate = (data: Record<string, unknown>) => new Proxy(data, {
      getOwnPropertyDescriptor(target, key) {
        if (key !== 'id') bodyReads++;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    for (const rows of [
      [duplicate(a), duplicate({ ...a, amountMinor: 'invalid' }), b],
      [duplicate({ ...a, title: null }), duplicate(a), b],
      [duplicate(a), b, duplicate(a), duplicate({ ...a, version: null })],
    ]) {
      const result = model(snapshot('group-expenses', rows)).expenses;
      expect(result.status).toBe('partial');
      expect(result.coverage).toBe('partial');
      expect(result.reason).toBe('some-records-unverified-or-incomplete');
      expect(result.rows.map(row => row.id)).toEqual([b.id]);
      expect(result.rows[0]?.amountMinor).toBe(17n);
      expect(bodyReads).toBe(0);
    }
  });

  it('preflights all current row identities first, including valid distinct rows, before projecting data', () => {
    const events: string[] = [];
    const watch = (label: string, data: Record<string, unknown>) => new Proxy(data, {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'id') events.push(label + ':id');
        if (key === 'title' || key === 'amountMinor') events.push(label + ':' + String(key));
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const result = model(snapshot('group-expenses', [watch('first', a), watch('second', b)])).expenses;
    expect(events.slice(0, 2)).toEqual(['first:id', 'second:id']);
    expect(result.status).toBe('ready');
    expect(result.coverage).toBe('complete');
    expect(result.rows.map(row => ({ id: row.id, title: row.title, status: row.status }))).toEqual([
      { id: a.id, title: a.title, status: 'unknown' },
      { id: b.id, title: b.title, status: 'unknown' },
    ]);
  });

  it('the same preflight preserves independent current membership and partial roster contradiction semantics', () => {
    const viewer = { id: 'viewer', displayName: 'Synthetic viewer', role: 'member', joinedAt: now - day };
    const other = { id: 'other', displayName: 'Synthetic other', role: 'owner', joinedAt: now - day };
    let duplicateBodyReads = 0;
    const duplicate = (row: Record<string, unknown>) => new Proxy(row, {
      getOwnPropertyDescriptor(target, key) {
        if (key !== 'id') duplicateBodyReads++;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const partialRoster = snapshot('group-members', [duplicate(viewer), duplicate(viewer), other]);
    const partial = model(snapshot('group-expenses', [a]), context, partialRoster);
    expect(partial.members.status).toBe('partial');
    expect(partial.members.rows.map(row => row.userId)).toEqual([other.id]);
    expect(partial.expenses.status).toBe('ready'); // incomplete roster is not revocation
    expect(duplicateBodyReads).toBe(0);

    let dataReads = 0;
    const watched = new Proxy({ displayStamp: stamp, data: a }, {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'data') dataReads++;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const contradicted = model(snapshot('group-expenses', [], { items: [watched] }), context,
      snapshot('group-members', [other]));
    expect(contradicted.expenses.reason).toBe('current-group-membership-contradicted');
    expect(contradicted.expenses.rows).toEqual([]);
    expect(dataReads).toBe(0);
  });

  it('keeps unsupported account scope, expired membership and wrong window behind existing resource gates', () => {
    let descriptors = 0;
    const watched = new Proxy({ displayStamp: stamp, data: a }, {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'displayStamp' || key === 'data') descriptors++;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const snap = snapshot('group-expenses', [], { items: [watched] });
    const selected = { ...context, scope: { ...context.scope, kind: 'selected-account', accountId: 'account-a' } };
    for (const r of [
      model(snap, selected).expenses,
      model(snap, { ...context, membership: { ...context.membership, validUntilMs: now } }).expenses,
      model(snap, { ...context, scopes: ['groups:read'] }).expenses,
      model({ ...snap, window: { ...window, startAt: window.startAt + 1 } }).expenses,
    ]) {
      expect(r.status).toBe('unavailable');
      expect(r.rows).toEqual([]);
    }
    expect(descriptors).toBe(0);
  });

  it('preserves cursor/unknown coverage and complete-empty semantics without fabricating posted status', () => {
    const partial = model(snapshot('group-expenses', [a], { coverage: 'page', hasMore: true })).expenses;
    expect(partial).toMatchObject({
      status: 'partial', coverage: 'partial', hasMore: true,
      rows: [{ id: a.id, status: 'unknown', amountMinor: 9007199254740993n }],
    });
    expect(model(snapshot('group-expenses', [], { coverage: 'unknown' })).expenses)
      .toMatchObject({ status: 'partial', coverage: 'unknown', rows: [] });
    expect(model(snapshot('group-expenses', [])).expenses)
      .toMatchObject({ status: 'empty', coverage: 'complete', hasMore: false, rows: [] });
    const wrongCurrency = model(snapshot('group-expenses', [{ ...a, currency: 'USD' }, b])).expenses;
    expect(wrongCurrency).toMatchObject({ status: 'partial', rows: [{ id: b.id, amountMinor: 17n }] });
  });
});
