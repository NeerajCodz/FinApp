import { describe, expect, it, vi } from 'vitest';
import { buildGroupExpensePresentation } from '../../packages/ui/src/widgets/groups/expensesPresentation';
import type { GroupWidgetContext, GroupWidgetSnapshot } from '../../packages/ui/src/widgets/groups/model';
import { formatMinor } from '../../convex/shared/money';

const now = Date.UTC(2027, 0, 1);
const stamp = { scopeKey: 'private-profile-grant-stamp', generation: 'private-read-generation' };
const window = { startAt: 0, endAt: 86_400_000 };
const group = { groupId: 'PRIVATE_GROUP_ID', currency: 'INR', window };
const context: GroupWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', providerSubjectId: 'PRIVATE_VIEWER_ID',
  scope: { kind: 'all-accounts', accountLabel: 'Private account display name', group },
  displayStamp: stamp, scopes: ['groups:read', 'splits:read'],
  membership: {
    proof: 'verified-current-active-group-membership', displayStamp: stamp, groupId: group.groupId,
    viewerUserId: 'PRIVATE_VIEWER_ID', role: 'member', currency: 'INR', checkedAtMs: now - 60, validUntilMs: now + 100,
  },
};
const expense = {
  id: 'PRIVATE_EXPENSE_ID', title: 'Synthetic train ticket', type: 'expense', currency: 'INR',
  amountMinor: '900719925474099301', occurredAt: 0, createdById: 'PRIVATE_CREATOR_ID', version: 9,
  categoryId: 'PRIVATE_CATEGORY_ID', accountId: 'PRIVATE_ACCOUNT_ID',
  items: [{ id: 'PRIVATE_LINE_ID' }],
};
const viewer = { id: 'PRIVATE_VIEWER_ID', displayName: 'Private roster name', role: 'member', joinedAt: 0 };
function page(items: readonly unknown[] = [expense], patch: Partial<GroupWidgetSnapshot> = {}): GroupWidgetSnapshot {
  return {
    resource: 'group-expenses', connection: 'connected', scope: context.scope, displayStamp: stamp,
    groupId: group.groupId, window, status: 'ready', freshness: { status: 'fresh', asOfMs: now - 10 },
    coverage: 'complete', hasMore: false, items: items.map(data => ({ displayStamp: stamp, data })), ...patch,
  };
}
function roster(items: readonly unknown[], patch: Partial<GroupWidgetSnapshot> = {}): GroupWidgetSnapshot {
  const { window: _window, ...base } = page(items);
  return { ...base, resource: 'group-members', ...patch };
}

function present(snapshot: unknown = page(), options: {
  current?: unknown; members?: unknown; clock?: number;
  formatter?: (amount: bigint, currency: string) => string;
} = {}) {
  return buildGroupExpensePresentation(options.current ?? context, snapshot, options.members,
    options.clock ?? now, options.formatter ?? formatMinor);
}

describe('normal windowed group expense rows presentation', () => {
  it('uses exact #518 positive amount format, reported UTC window and zero epoch, no raw identity', () => {
    const formatter = vi.fn(formatMinor);
    const result = present(page([{ ...expense, status: 'posted', groupName: 'Private group name',
      payer: 'Private payer', receipt: 'Private receipt', accountName: 'Private account display name' }]), {
      members: roster([viewer]), formatter,
    });
    expect(result.status).toBe('ready');
    expect(result.scopeLabel).toBe('All accounts grant · selected group');
    expect(result.windowLabel).toBe('Reported window: 1970-01-01 00:00:00.000 UTC inclusive to 1970-01-02 00:00:00.000 UTC exclusive');
    expect(result.asOfLabel).toBe('Observed at: 2026-12-31 23:59:59.990 UTC');
    expect(result.coverage).toBe('complete');
    expect(result.rows).toEqual([{
      key: 0, title: expense.title, secondary: 'Reported at: 1970-01-01 00:00:00.000 UTC · Currency: INR',
      amountText: '₹9,00,71,99,25,47,40,993.01',
    }]);
    expect(formatter).toHaveBeenCalledTimes(1);
    expect(formatter).toHaveBeenCalledWith(900719925474099301n, 'INR');
    const copy = JSON.stringify(result);
    for (const text of ['PRIVATE_', 'private-profile-grant-stamp', 'private-read-generation',
      'Private account display name', 'Private group name', 'Private payer', 'Private receipt', 'Private roster name',
      'createdById', 'version', 'accountId', 'categoryId', 'groupId', 'postingStatus', 'posted']) expect(copy).not.toContain(text);
  });

  it('includes exact window start and excludes end, non-expense, invalid currency or zero amount', () => {
    const formatter = vi.fn(formatMinor);
    const result = present(page([
      expense,
      { ...expense, id: 'end', title: 'Exclusive end', occurredAt: window.endAt },
      { ...expense, id: 'refund', title: 'Refund', type: 'refund' },
      { ...expense, id: 'wrong-currency', title: 'Wrong currency', currency: 'USD' },
      { ...expense, id: 'zero', title: 'Zero amount', amountMinor: '0' },
    ]), { formatter });
    expect(result.status).toBe('partial');
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.title).toBe(expense.title);
    expect(formatter).toHaveBeenCalledTimes(1);
    expect(formatter).toHaveBeenCalledWith(900719925474099301n, 'INR');
  });

  it('never formats ambiguous duplicate ids, stale wrappers or current-window mismatches', () => {
    const formatter = vi.fn(formatMinor);
    const result = present(page([expense, { ...expense, title: 'Malformed duplicate', amountMinor: 'invalid' }]), { formatter });
    expect(result.status).toBe('partial');
    expect(result.rows).toEqual([]);
    const foreign = page([], { items: [{ displayStamp: { ...stamp, generation: 'old' }, data: expense }] });
    expect(present(foreign, { formatter }).rows).toEqual([]);
    const mismatched = present(page([expense], { window: { startAt: 1, endAt: window.endAt + 1 } }), { formatter });
    expect(mismatched.status).toBe('unavailable');
    expect(mismatched.windowLabel).toBeNull();
    expect(formatter).not.toHaveBeenCalled();
  });

  it('preserves independent complete roster contradictions before expense formatting', () => {
    const formatter = vi.fn(formatMinor);
    const other = { id: 'other', displayName: 'Other person', role: 'owner', joinedAt: 0 };
    const missingViewer = present(page(), { members: roster([other]), formatter });
    const changedViewer = present(page(), { members: roster([{ ...viewer, role: 'admin' }]), formatter });
    for (const result of [missingViewer, changedViewer]) {
      expect(result.status).toBe('unavailable');
      expect(result.rows).toEqual([]);
      expect(result.scopeLabel).toBeNull();
      expect(result.windowLabel).toBeNull();
    }
    expect(formatter).not.toHaveBeenCalled();
    expect(present(page(), { members: roster([other], { coverage: 'page', hasMore: true }), formatter }).rows).toHaveLength(1);
    expect(present(page(), { formatter }).rows).toHaveLength(1);
    expect(present(page(), { members: roster([other]), current: { ...context, scopes: ['splits:read'] }, formatter }).rows).toHaveLength(1);
    expect(formatter).toHaveBeenCalledTimes(3);
  });

  it('distinguishes complete empty, filtered empty page, unknown coverage, loading and stale data', () => {
    const empty = present(page([], { status: 'empty' }));
    expect(empty.status).toBe('empty');
    expect(empty.message).toContain('complete response');
    expect(empty.hasMore).toBe(false);
    const filtered = present(page([], { status: 'empty', coverage: 'page', hasMore: true }));
    expect(filtered.status).toBe('partial');
    expect(filtered.coverage).toBe('partial');
    expect(filtered.hasMore).toBe(true);
    expect(filtered.message).not.toContain('No expense rows');
    const unknown = present(page([], { coverage: 'unknown' }));
    expect(unknown.status).toBe('partial');
    expect(unknown.coverage).toBe('unknown');
    expect(unknown.message).toContain('Coverage of returned');
    const loading = present(page([expense], { status: 'loading' }));
    expect(loading.status).toBe('loading');
    expect(loading.hasMore).toBeNull();
    expect(loading.rows).toEqual([]);
    const stale = present(page([expense], { freshness: { status: 'stale' } }));
    expect(stale.status).toBe('unavailable');
    expect(stale.message).toContain('earlier rows are hidden');
    expect(stale.rows).toEqual([]);
    expect(stale.windowLabel).toBeNull();
    expect(stale.asOfLabel).toBeNull();
  });

  it('hides all rows and scope/window when selected-account, grant, receipt, or generation is not current', () => {
    const formatter = vi.fn(formatMinor);
    for (const options of [
      { current: { ...context, scope: { ...context.scope, kind: 'selected-account', accountId: 'selected-private' } } },
      { current: { ...context, scopes: ['groups:read'] } },
      { current: { ...context, membership: null } },
      { current: { ...context, displayStamp: { ...stamp, generation: 'new-generation' } } },
      { clock: now + 100 },
    ]) {
      const result = present(page(), { ...options, formatter });
      expect(result.status).toBe('unavailable');
      expect(result.scopeLabel).toBeNull();
      expect(result.windowLabel).toBeNull();
      expect(result.rows).toEqual([]);
      expect(result.hasMore).toBeNull();
    }
    expect(formatter).not.toHaveBeenCalled();
  });

  it('makes formatter failure visible without raw fallback, inferred totals, or loss of valid rows', () => {
    for (const invalid of [() => { throw new Error('Private formatter detail'); }, () => '', () => '\u0000']) {
      const result = present(page([expense, { ...expense, id: 'second', title: 'Second expense', amountMinor: '1700' }]), {
        formatter: (amount, currency) => amount === 900719925474099301n ? invalid() : formatMinor(amount, currency),
      });
      expect(result.status).toBe('partial');
      expect(result.coverage).toBe('complete');
      expect(result.message).toContain('some reported amounts are unavailable');
      expect(result.rows.map(row => row.amountText)).toEqual([null, formatMinor(1700n, 'INR')]);
      const copy = JSON.stringify(result);
      for (const secret of [expense.amountMinor, 'Private formatter detail', 'PRIVATE_EXPENSE_ID']) expect(copy).not.toContain(secret);
    }
  });
});
