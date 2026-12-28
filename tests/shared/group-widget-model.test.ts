import { describe, expect, it } from 'vitest';
import { buildGroupWidgetModel, type GroupWidgetContext, type GroupWidgetSnapshot } from '../../packages/ui/src/widgets/groups/model';

const now = 1_800_000_000_000, day = 86_400_000, maxTimestamp = 8_640_000_000_000;
const window = { startAt: now - 10 * day, endAt: now - day };
const stamp = { scopeKey: 'actor-profile-grant-authorization-a', generation: 'generation-1' };
const group = { groupId: 'group-a', currency: 'INR', window, expenseId: 'expense-a' };
const context: GroupWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', providerSubjectId: 'viewer',
  scope: { kind: 'all-accounts', accountLabel: 'FinApp', group },
  displayStamp: stamp, scopes: ['groups:read', 'splits:read'],
  membership: { proof: 'verified-current-active-group-membership', displayStamp: stamp, groupId: 'group-a',
    viewerUserId: 'viewer', role: 'member', currency: 'INR', checkedAtMs: now - 20, validUntilMs: now + 100 },
};
const groupData = { id: 'group-a', name: 'Travel', currency: 'INR', memberRole: 'member', updatedAt: now - 100 };
const otherGroup = { ...groupData, id: 'group-b', currency: 'USD' };
const viewer = { id: 'viewer', displayName: 'Viewer', role: 'member', joinedAt: now - day };
const other = { id: 'other', displayName: 'Other', role: 'owner', joinedAt: now - day };
const total = '9007199254740993';
const expense = { id: 'expense-a', title: 'Train', type: 'expense', currency: 'INR', amountMinor: total,
  occurredAt: window.startAt, createdById: 'other', version: 2, accountId: 'private-other-account', categoryId: 'private-category' };
const payers = [{ userId: 'other', displayName: 'Other', amountMinor: total },
  { userId: 'former', displayName: 'Former member', amountMinor: '0' }];
const participants = [{ userId: 'viewer', displayName: 'Viewer', amountMinor: '17', method: 'exact', basisValue: '17' },
  { userId: 'other', displayName: 'Other', amountMinor: '9007199254740976', method: 'exact', basisValue: '9007199254740976' }];
const detail = { ...expense, status: 'posted', deleted: false, group: { id: 'group-a', name: 'Travel', version: 2, payers, participants },
  items: [{ id: 'line-1', title: 'Ticket', amountMinor: total, quantity: 2, participantIds: ['viewer', 'other'] }],
  note: 'private-detail-note', accountName: 'Never copy this' };
const balances = { currency: 'INR', status: 'ready',
  members: [
    { userId: 'viewer', displayName: 'Viewer', current: true, amountMinor: '-9007199254740993' },
    { userId: 'former', displayName: 'Former member', current: false, amountMinor: total },
    { userId: 'other', displayName: 'Other', current: true, amountMinor: '0' },
  ],
  transfers: [{ fromUserId: 'viewer', toUserId: 'former', amountMinor: total }] };
const settlement = { id: 'settlement-a', currency: 'INR', fromUserId: 'viewer', toUserId: 'former',
  amountMinor: '17', occurredAt: window.endAt - 1, accountId: 'private-settlement-account' };

function snapshot(resource: GroupWidgetSnapshot['resource'], values: readonly unknown[],
  patch: Partial<GroupWidgetSnapshot> = {}, expected: GroupWidgetContext = context): GroupWidgetSnapshot {
  return {
    resource, connection: 'connected', scope: expected.scope, displayStamp: expected.displayStamp,
    groupId: resource === 'groups' ? null : expected.scope.group?.groupId ?? null,
    ...(resource === 'expense-detail' ? { expenseId: expected.scope.group?.expenseId } : {}),
    ...(resource === 'group-expenses' || resource === 'group-settlements' ? { window: expected.scope.group?.window } : {}),
    status: 'ready', freshness: { status: 'fresh', asOfMs: now - 5 }, coverage: 'complete',
    hasMore: false, items: values.map(data => ({ displayStamp: expected.displayStamp, data })), ...patch,
  };
}
function observations() {
  return {
    groups: snapshot('groups', [groupData, otherGroup]),
    groupDetail: snapshot('group-detail', [groupData]),
    members: snapshot('group-members', [viewer, other]),
    balances: snapshot('group-balances', [balances]),
    expenses: snapshot('group-expenses', [expense]),
    expenseDetail: snapshot('expense-detail', [detail]),
    settlements: snapshot('group-settlements', [settlement]),
  };
}
function model(patch = {}, expected: unknown = context, clock = now) {
  return buildGroupWidgetModel(expected, { ...observations(), ...patch }, clock);
}

describe('normal group expense sharing widget model', () => {
  it('uses actual group and member list fields, controls group detail independently, and accepts exact minor currency amounts', () => {
    const result = model();
    expect(result.groups.rows.map(row => row.currency)).toEqual(['INR', 'USD']);
    expect(result.groupDetail.rows[0]).toEqual({ ...groupData, description: null, groupType: null });
    expect(result.members.rows[0]).toEqual({ userId: 'viewer', displayName: 'Viewer', role: 'member',
      joinedAt: viewer.joinedAt, isViewer: true });
    expect(result.expenses.rows[0]).toEqual({ id: 'expense-a', title: 'Train', currency: 'INR',
      amountMinor: 9007199254740993n, occurredAt: window.startAt, createdById: 'other', version: 2, status: 'unknown' });
    expect(result.expenseDetail.rows[0].status).toBe('posted');
    expect(result.expenseDetail.rows[0].payers?.[1].amountMinor).toBe(0n);
    expect(result.expenseDetail.rows[0].shares?.map(row => row.amountMinor)).toEqual([17n, 9007199254740976n]);
    expect(result.expenseDetail.rows[0].items?.[0].amountMinor).toBe(9007199254740993n);
    expect(result.expenseDetail.rows[0].allocationStatus).toBe('exact-returned-totals');
    expect(result.analytics).toBeNull();
  });

  it('never copies private account/category IDs, owner details, receipt URLs or arbitrary nested fields', () => {
    let calls = 0;
    const foreign = { ...expense, get accountId() { calls++; throw new Error('private read'); } };
    const result = model({ expenses: snapshot('group-expenses', [foreign]),
      expenseDetail: snapshot('expense-detail', [{ ...detail, receipts: ['private-url'], creatorEmail: 'private-email',
        get accountName() { calls++; return 'private-account'; } }]) });
    const visible = JSON.stringify(result, (_, value) => typeof value === 'bigint' ? String(value) : value);
    for (const secret of ['private-other-account', 'private-category', 'private-settlement-account', 'private-detail-note',
      'private-url', 'private-email', 'accountId', 'accountName', 'private-account']) expect(visible).not.toContain(secret);
    expect(calls).toBe(0);
    expect(result.expenseDetail.rows[0].pairwiseDebt).toBeNull();
  });

  it('projects provider-authoritative net balances including former members and explicitly suggestion-only transfers', () => {
    const result = model();
    const row = result.balances.rows[0];
    expect(row.ledgerStatus).toBe('ready');
    expect(row.members?.map(member => [member.current, member.amountMinor])).toEqual([
      [true, -9007199254740993n], [false, 9007199254740993n], [true, 0n],
    ]);
    expect(row.suggestions).toEqual([{ kind: 'suggestion-only', fromUserId: 'viewer', toUserId: 'former',
      amountMinor: 9007199254740993n, currency: 'INR' }]);
    expect(row.pairwiseDebt).toBeNull();
    expect(result.settlements.rows[0]).toEqual({ kind: 'recorded-settlement', id: 'settlement-a',
      fromUserId: 'viewer', toUserId: 'former', amountMinor: 17n, currency: 'INR', occurredAt: window.endAt - 1 });
    expect(JSON.stringify(Object.keys(row))).not.toContain('pay');
  });

  it('never uses groups read for splits or splits read for group metadata, and supports matching write-implies-read only', () => {
    const groupsOnly = model({}, { ...context, scopes: ['groups:read'] });
    expect(groupsOnly.balances.status).toBe('ready');
    expect(groupsOnly.expenses.reason).toBe('resource-scope-not-granted');
    expect(groupsOnly.expenseDetail.rows).toEqual([]);
    expect(groupsOnly.settlements.rows).toEqual([]);
    const splitsOnly = model({}, { ...context, scopes: ['splits:read'] });
    expect(splitsOnly.groups.rows).toEqual([]);
    expect(splitsOnly.groupDetail.rows).toEqual([]);
    expect(splitsOnly.members.rows).toEqual([]);
    expect(splitsOnly.balances.rows).toEqual([]);
    expect(splitsOnly.expenseDetail.status).toBe('ready');
    expect(splitsOnly.settlements.status).toBe('ready');
    const writes = model({}, { ...context, scopes: ['groups:write', 'splits:write'] });
    expect(writes.balances.status).toBe('ready');
    expect(writes.expenseDetail.status).toBe('ready');
  });

  it('fails closed on selected-account, offline, unverified or old grant context', () => {
    for (const expected of [
      { ...context, scope: { ...context.scope, kind: 'selected-account', accountId: 'account-a' } },
      { ...context, connection: 'offline' }, { ...context, proof: 'legacy-broad-token' },
      { ...context, providerSubjectId: '' }, { ...context, scopes: ['groups:read', 'groups:read'] },
    ]) {
      const result = model({}, expected);
      expect(result.scope).toBeNull();
      expect(result.groups.rows).toEqual([]);
      expect(result.expenses.rows).toEqual([]);
      expect(result.balances.rows).toEqual([]);
    }
  });

  it('requires current trusted active group membership on all group reads including splits-only, separate from group list', () => {
    for (const membership of [null, { ...context.membership, role: 'viewer' },
      { ...context.membership, proof: 'client-selection-only' }, { ...context.membership, viewerUserId: 'foreign' },
      { ...context.membership, groupId: 'group-b' }, { ...context.membership, currency: 'USD' },
      { ...context.membership, displayStamp: { ...stamp, generation: 'previous' } },
      { ...context.membership, validUntilMs: now }, { ...context.membership, checkedAtMs: now + 1 }]) {
      const result = model({}, { ...context, membership });
      expect(result.groups.status).toBe('ready');
      for (const observation of [result.groupDetail, result.members, result.balances, result.expenses,
        result.expenseDetail, result.settlements]) {
        expect(observation.status).toBe('unavailable');
        expect(observation.rows).toEqual([]);
      }
    }
    const staleObservation = model({ expenseDetail: snapshot('expense-detail', [detail],
      { freshness: { status: 'fresh', asOfMs: now - 21 } }) });
    expect(staleObservation.expenseDetail.status).toBe('unavailable');
    expect(staleObservation.expenses.status).toBe('ready');
  });

  it('rejects foreign actor/profile/generation, other group or expense path and stale A→B→A payloads', () => {
    for (const override of [{ displayStamp: { ...stamp, scopeKey: 'foreign' } },
      { displayStamp: { ...stamp, generation: 'generation-3' } }, { groupId: 'group-b' },
      { expenseId: 'expense-b' }, { resource: 'group-expenses' as const }]) {
      expect(model({ expenseDetail: snapshot('expense-detail', [detail], override) }).expenseDetail.rows).toEqual([]);
    }
    const changed = { ...stamp, generation: 'generation-3' };
    const result = model({}, { ...context, displayStamp: changed, membership: { ...context.membership, displayStamp: changed } });
    expect(result.groups.rows).toEqual([]);
    expect(result.expenses.rows).toEqual([]);
    const staleRow = snapshot('group-expenses', [], { items: [{ displayStamp: changed, data: expense }] });
    expect(model({ expenses: staleRow }).expenses.rows).toEqual([]);
    expect(model({ expenseDetail: snapshot('expense-detail', [{ ...detail, group: { ...detail.group, id: 'group-b' } }]) }).expenseDetail.rows).toEqual([]);
  });

  it('rejects invalid scope currency, role, missing complete viewer membership and cross-group payloads', () => {
    expect(model({ groupDetail: snapshot('group-detail', [{ ...groupData, currency: 'USD' }]) }).groupDetail.rows).toEqual([]);
    expect(model({ groupDetail: snapshot('group-detail', [{ ...groupData, memberRole: 'owner' }]) }).groupDetail.rows).toEqual([]);
    expect(model({ members: snapshot('group-members', [other]) }).members.status).toBe('unavailable');
    const result = model({ expenses: snapshot('group-expenses', [{ ...expense, groupId: 'group-b' },
      { ...expense, id: 'wrong-currency', currency: 'USD' }]) });
    expect(result.expenses.rows).toEqual([]);
    expect(result.expenses.coverage).toBe('partial');
    expect(model({ settlements: snapshot('group-settlements', [{ ...settlement, groupId: 'group-b' }]) }).settlements.rows).toEqual([]);
  });

  it('suppresses selected group resources on explicit complete current roster contradiction, not absent/partial/ungranted roster', () => {
    for (const roster of [[other], [{ ...viewer, role: 'admin' }, other]]) {
      const result = model({ members: snapshot('group-members', roster) });
      expect(result.groups.status).toBe('ready');
      expect(result.members.status).toBe('unavailable');
      for (const observation of [result.groupDetail, result.balances, result.expenses, result.expenseDetail, result.settlements]) {
        expect(observation.reason).toBe('current-group-membership-contradicted');
        expect(observation.rows).toEqual([]);
      }
    }
    for (const members of [null, snapshot('group-members', [other], { coverage: 'page', hasMore: true }),
      snapshot('group-members', [other], { freshness: { status: 'stale', asOfMs: now - 5 } })]) {
      const result = model({ members });
      expect(result.expenseDetail.status).toBe('ready');
      expect(result.balances.status).toBe('ready');
    }
    const noGroupScope = model({}, { ...context, scopes: ['splits:read'] });
    expect(noGroupScope.members.status).toBe('unavailable');
    expect(noGroupScope.expenseDetail.status).toBe('ready');
  });

  it('preserves incomplete ledger as unknown, independently rejects inconsistent member balances and invalid transfer plans', () => {
    const incomplete = model({ balances: snapshot('group-balances', [{ ...balances, status: 'incomplete' }]) }).balances;
    expect(incomplete.status).toBe('partial');
    expect(incomplete.rows[0].members).toBeNull();
    expect(incomplete.rows[0].suggestions).toBeNull();
    for (const members of [[{ ...balances.members[0], amountMinor: '-1' }, ...balances.members.slice(1)],
      [{ ...balances.members[0], current: false }, ...balances.members.slice(1)],
      [...balances.members, balances.members[0]]]) {
      expect(model({ balances: snapshot('group-balances', [{ ...balances, members }]) }).balances.rows).toEqual([]);
    }
    for (const transfers of [[], [{ ...balances.transfers[0], amountMinor: '1' }],
      [{ ...balances.transfers[0], fromUserId: 'other' }], [{ ...balances.transfers[0], toUserId: 'foreign' }],
      [balances.transfers[0], balances.transfers[0]]]) {
      const observation = model({ balances: snapshot('group-balances', [{ ...balances, transfers }]) }).balances;
      expect(observation.rows[0].members?.length).toBe(3);
      expect(observation.rows[0].suggestions).toBeNull();
      expect(observation.status).toBe('partial');
    }
    const zero = { ...balances, members: balances.members.map(row => ({ ...row, amountMinor: '0' })), transfers: [] };
    expect(model({ balances: snapshot('group-balances', [zero]) }).balances.rows[0].suggestions).toEqual([]);
  });

  it('keeps exact paid and shares independently unknown when totals or duplicate identities are invalid; never estimates shares', () => {
    for (const invalidShares of [[], undefined, [participants[0]], [...participants, participants[0]],
      [{ ...participants[0], method: 'unknown' }, participants[1]], [{ ...participants[0], amountMinor: '-1' }, participants[1]]]) {
      const detailObservation = model({ expenseDetail: snapshot('expense-detail', [{ ...detail,
        group: { ...detail.group, participants: invalidShares } }]) }).expenseDetail;
      expect(detailObservation.status).toBe('partial');
      const row = detailObservation.rows[0];
      expect(row.payers?.[0].amountMinor).toBe(9007199254740993n);
      expect(row.shares).toBeNull();
      expect(row.items).toBeNull();
      expect(row.pairwiseDebt).toBeNull();
    }
    const noPayers = model({ expenseDetail: snapshot('expense-detail', [{ ...detail, group: { ...detail.group, payers: [] } }]) }).expenseDetail.rows[0];
    expect(noPayers.payers).toBeNull();
    expect(noPayers.shares?.[0].amountMinor).toBe(17n);
    const noItems = model({ expenseDetail: snapshot('expense-detail', [{ ...detail, items: undefined }]) }).expenseDetail.rows[0];
    expect(noItems.items).toEqual([]);
    const invalidItem = model({ expenseDetail: snapshot('expense-detail', [{ ...detail,
      items: [{ ...detail.items[0], participantIds: ['foreign'] }] }]) }).expenseDetail.rows[0];
    expect(invalidItem.items).toBeNull();
    expect(invalidItem.shares?.length).toBe(2);
  });

  it('marks mixed stored split methods and missing itemized items incomplete without inventing allocations, checks method basis syntax', () => {
    const mixed = [{ ...participants[0], method: 'percentage', basisValue: '1' }, participants[1]];
    const mixedResult = model({ expenseDetail: snapshot('expense-detail', [{ ...detail, group: { ...detail.group, participants: mixed } }]) }).expenseDetail;
    expect(mixedResult.status).toBe('partial');
    expect(mixedResult.rows[0].allocationStatus).toBe('incomplete');
    expect(mixedResult.rows[0].shares?.map(row => row.amountMinor)).toEqual([17n, 9007199254740976n]);
    expect(mixedResult.rows[0].payers?.[0].amountMinor).toBe(9007199254740993n);
    for (const patch of [{ method: 'equal', basisValue: '1' }, { method: 'itemized', basisValue: '1' },
      { method: 'exact', basisValue: undefined }, { method: 'percentage', basisValue: '-1' },
      { method: 'shares', basisValue: '1.5' }, { method: 'exact', basisValue: '1\n' }]) {
      const invalid = [{ ...participants[0], ...patch }, participants[1]];
      const result = model({ expenseDetail: snapshot('expense-detail', [{ ...detail, group: { ...detail.group, participants: invalid } }]) }).expenseDetail;
      expect(result.rows[0].shares).toBeNull();
      expect(result.rows[0].allocationStatus).toBe('incomplete');
      expect(result.rows[0].payers?.length).toBe(2);
    }
    const itemized = participants.map(row => ({ ...row, method: 'itemized', basisValue: undefined }));
    const missingItems = model({ expenseDetail: snapshot('expense-detail', [{ ...detail, items: undefined,
      group: { ...detail.group, participants: itemized } }]) }).expenseDetail.rows[0];
    expect(missingItems.items).toBeNull();
    expect(missingItems.shares?.map(row => row.amountMinor)).toEqual([17n, 9007199254740976n]);
    expect(missingItems.allocationStatus).toBe('incomplete');
    const items = [{ id: 'viewer-line', title: 'Viewer share', amountMinor: '17', participantIds: ['viewer'] },
      { id: 'other-line', title: 'Other share', amountMinor: '9007199254740976', participantIds: ['other'] }];
    const exact = model({ expenseDetail: snapshot('expense-detail', [{ ...detail, items,
      group: { ...detail.group, participants: itemized } }]) }).expenseDetail.rows[0];
    expect(exact.allocationStatus).toBe('exact-returned-totals');
    expect(exact.items?.map(row => row.amountMinor)).toEqual([17n, 9007199254740976n]);
    const notItemized = model({ expenseDetail: snapshot('expense-detail', [{ ...detail, items: undefined }]) }).expenseDetail.rows[0];
    expect(notItemized.items).toEqual([]);
    expect(notItemized.allocationStatus).toBe('exact-returned-totals');
  });

  it('does not treat pending list rows as posted spend; deleted and voided detail unavailable; detail independently selected', () => {
    expect(model({ expenseDetail: snapshot('expense-detail', [{ ...detail, status: 'pending' }]) }).expenseDetail.rows[0].status).toBe('pending');
    for (const patch of [{ deleted: true }, { status: 'voided' }, { status: undefined }, { id: 'another-expense' }, { group: null }]) {
      expect(model({ expenseDetail: snapshot('expense-detail', [{ ...detail, ...patch }]) }).expenseDetail.rows).toEqual([]);
    }
    expect(model({ expenses: snapshot('group-expenses', [{ ...expense, status: 'pending' }]) }).expenses.rows[0].status).toBe('unknown');
    expect(model({ expenses: snapshot('group-expenses', [{ ...expense, status: 'voided' }]) }).expenses.rows).toEqual([]);
    expect(model({ expenses: snapshot('group-expenses', [], { coverage: 'page', hasMore: true }) }).expenseDetail.status).toBe('ready');
    expect(model().analytics).toBeNull();
  });

  it('validates signed64 and numeric/date boundaries, including REST window maximum and no half-open endpoint confusion', () => {
    const signed = { ...balances, members: [
      { ...balances.members[0], amountMinor: '-9223372036854775808' },
      { ...balances.members[1], amountMinor: '9223372036854775807' },
      { ...balances.members[2], amountMinor: '1' }],
      transfers: [{ fromUserId: 'viewer', toUserId: 'former', amountMinor: '9223372036854775807' },
        { fromUserId: 'viewer', toUserId: 'other', amountMinor: '1' }] };
    expect(model({ balances: snapshot('group-balances', [signed]) }).balances.rows[0].members?.[0].amountMinor).toBe(-9223372036854775808n);
    for (const amountMinor of ['0', '01', '-1', '1e3', '1\n', '1\u2028', 1, '9223372036854775808']) {
      expect(model({ expenses: snapshot('group-expenses', [{ ...expense, amountMinor }]) }).expenses.rows).toEqual([]);
    }
    expect(model({ expenses: snapshot('group-expenses', [{ ...expense, occurredAt: window.endAt }]) }).expenses.rows).toEqual([]);
    expect(model({ settlements: snapshot('group-settlements', [{ ...settlement, occurredAt: window.startAt - 1 }]) }).settlements.rows).toEqual([]);
    for (const requested of [{ startAt: 0, endAt: 366 * day + 1 }, { startAt: maxTimestamp - 1, endAt: maxTimestamp + 1 }]) {
      expect(model({}, { ...context, scope: { ...context.scope, group: { ...group, window: requested } } }).scope).toBeNull();
    }
    const allowedScope = { ...context.scope, group: { ...group, window: { startAt: 0, endAt: 366 * day } } };
    expect(model({}, { ...context, scope: allowedScope }).scope?.group?.window.endAt).toBe(366 * day);
    expect(model({ expenses: snapshot('group-expenses', [expense], { window: { ...window, endAt: window.endAt + 1 } }) }).expenses.rows).toEqual([]);
  });

  it('preserves independent completeness, rejects malformed singleton and page claims, duplicate invalid identity and accessors', () => {
    const incomplete = model({ expenses: snapshot('group-expenses', [], { coverage: 'page', hasMore: true }) });
    expect(incomplete.expenses.status).toBe('partial');
    expect(incomplete.expenses.hasMore).toBe(true);
    expect(incomplete.balances.status).toBe('ready');
    expect(model({ expenses: snapshot('group-expenses', [], { status: 'empty' }) }).expenses.status).toBe('empty');
    expect(model({ balances: snapshot('group-balances', [balances], { coverage: 'page', hasMore: true }) }).balances.rows).toEqual([]);
    expect(model({ groupDetail: snapshot('group-detail', [groupData, otherGroup]) }).groupDetail.rows).toEqual([]);
    const duplicate = model({ expenses: snapshot('group-expenses', [expense, { ...expense, amountMinor: 'invalid' },
      { ...expense, id: 'other-expense' }]) }).expenses;
    expect(duplicate.rows.map(row => row.id)).toEqual(['other-expense']);
    expect(duplicate.status).toBe('partial');
    let calls = 0;
    const bad = { ...expense, get id() { calls++; return 'expense-a'; } };
    expect(model({ expenses: snapshot('group-expenses', [bad]) }).expenses.rows).toEqual([]);
    expect(calls).toBe(0);
    const sparse = new Array(1);
    expect(model({ expenses: snapshot('group-expenses', [], { items: sparse }) }).expenses.status).toBe('unavailable');
  });

  it('handles list-only selection, freshness, and independently malformed resource without fallback', () => {
    const listOnly = { ...context, scope: { ...context.scope, group: null }, membership: null };
    const result = model({ groups: snapshot('groups', [groupData], {}, listOnly) }, listOnly);
    expect(result.groups.status).toBe('ready');
    expect(result.groupDetail.rows).toEqual([]);
    expect(result.expenses.rows).toEqual([]);
    const stale = model({ expenses: snapshot('group-expenses', [expense], { freshness: { status: 'stale', asOfMs: now - 5 } }) });
    expect(stale.expenses.status).toBe('unavailable');
    expect(stale.settlements.status).toBe('ready');
    const future = model({ settlements: snapshot('group-settlements', [settlement], { freshness: { status: 'fresh', asOfMs: now + 1 } }) });
    expect(future.settlements.rows).toEqual([]);
    expect(future.expenses.status).toBe('ready');
  });
});
