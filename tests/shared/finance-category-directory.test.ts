import { describe, expect, it } from 'vitest';
import { buildCategoryDirectoryPresentation } from '../../packages/ui/src/widgets/categories/presentation';
import type { CategoryBudgetDisplayContext, CategoryBudgetSnapshot } from '../../packages/ui/src/widgets/categories/model';

const now = Date.UTC(2026, 11, 28, 12);
const monthStart = Date.UTC(2026, 11, 1), monthEnd = Date.UTC(2027, 0, 1);
const displayStamp = { scopeKey: 'synthetic-profile-grant', generation: 'request-one' };
const scope = { kind: 'all-accounts', accountLabel: 'Synthetic profile', month: '2026-12',
  currency: { kind: 'mixed' } } as const;
const current: CategoryBudgetDisplayContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', scope,
  displayStamp, scopes: ['categories:read'],
};
const first = { id: 'raw-private-id', name: 'Coffee', icon: '☕', monthCurrency: 'USD' };
const second = { id: 'raw-other-id', name: 'Transport', monthCurrency: 'INR' };
function page(rows: readonly unknown[] = [first, second], patch: Partial<CategoryBudgetSnapshot> = {}): CategoryBudgetSnapshot {
  return {
    resource: 'categories', connection: 'connected', scope, displayStamp, status: 'ready',
    freshness: { status: 'fresh', asOfMs: now - 10 },
    coverage: 'complete', hasMore: false,
    items: rows.map(data => ({ displayStamp, data })), ...patch,
  };
}
const copy = (snapshot: unknown = page(), context: unknown = current, clock = now) =>
  buildCategoryDirectoryPresentation(context, snapshot, clock);

describe('ordinary category identity directory', () => {
  it('displays complete returned identity pages as metadata-only with actual reported icon and valuation currency', () => {
    expect(copy()).toEqual({
      scopeLabel: 'All accounts grant · Synthetic profile',
      status: 'metadata-only', message: 'All returned category identity pages received.',
      hasMore: false,
      rows: [
        { key: 0, name: 'Coffee', icon: '☕', valuationCurrencyLabel: 'Reported valuation currency: USD' },
        { key: 1, name: 'Transport', icon: null, valuationCurrencyLabel: 'Reported valuation currency: INR' },
      ],
    });
    expect(copy(page([{ ...first, icon: undefined, monthCurrency: undefined }])).rows[0]).toEqual({
      key: 0, name: 'Coffee', icon: null, valuationCurrencyLabel: 'Reported valuation currency: Unavailable',
    });
    const serialized = JSON.stringify(copy());
    for (const forbidden of [first.id, second.id, displayStamp.scopeKey, displayStamp.generation,
      scope.month, 'accountId', 'kind', 'amountMinor']) expect(serialized).not.toContain(forbidden);
  });

  it('never exposes rich classification, amounts, limit, count, date, account or activity even with attested synthetic amounts', () => {
    const rich = {
      ...first, kind: 'expense', monthSpentMinor: '-99', monthReceivedMinor: '500',
      monthlyLimitMinor: '10000', limitCurrency: 'USD', transactionCount: 16,
      lastActivityAt: now, accountId: 'private-account', ownerId: 'private-owner',
    };
    const metadataOnly = copy(page([rich]));
    const attested = copy(page([rich], {
      categoryWindow: { kind: 'provider-utc-month', startAt: monthStart, endAt: monthEnd },
    }));
    expect(attested).toEqual(metadataOnly);
    const serialized = JSON.stringify(attested);
    for (const forbidden of ['expense', '-99', '500', '10000', 'monthlyLimitMinor', 'limitCurrency',
      'transactionCount', String(now), 'private-account', 'private-owner', 'lastActivityAt']) {
      expect(serialized).not.toContain(forbidden);
    }
    let reads = 0;
    const excess = {
      ...first, get monthlyLimitMinor() { reads++; throw Error('ungranted budget'); },
      get monthSpentMinor() { reads++; throw Error('unattested amount'); },
      get transactions() { reads++; throw Error('private nested rows'); },
    };
    expect(copy(page([excess])).rows[0]?.name).toBe(first.name);
    expect(reads).toBe(0);
  });

  it('corrected parent rejects duplicate canonical identity before inspecting its labels; keeps unique identity only', () => {
    let read = 0;
    const dup = { ...first, get name() { read++; throw Error('ambiguous'); } };
    const view = copy(page([dup, { ...first, name: 'Ambiguous' }, second]));
    expect(view).toMatchObject({
      status: 'partial', message: 'Some returned category identities or pages may be incomplete.',
      rows: [{ key: 0, name: second.name, icon: null }],
    });
    expect(read).toBe(0);
    for (const forbidden of [first.id, second.id, first.name, 'Ambiguous']) expect(JSON.stringify(view)).not.toContain(forbidden);
  });

  it('distinguishes complete-empty, unknown/partial-empty, additional pages, loading and error', () => {
    expect(copy(page([]))).toMatchObject({
      status: 'empty', message: 'No category identity metadata returned in the complete response.', rows: [],
    });
    expect(copy(page([], { coverage: 'unknown' }))).toMatchObject({ status: 'partial', rows: [] });
    expect(copy(page([first], { status: 'partial', coverage: 'page', hasMore: true }))).toMatchObject({
      status: 'partial', hasMore: true, rows: [{ key: 0, name: first.name }],
    });
    expect(copy(page([first], { status: 'loading' }))).toMatchObject({ status: 'loading', rows: [] });
    expect(copy(page([first], { status: 'error' }))).toMatchObject({ status: 'unavailable', rows: [] });
  });

  it('fails closed on selected, wrong resource/scope/generation, stale or old-month context before rows', () => {
    let reads = 0;
    const hidden = { ...first, get name() { reads++; throw Error('old label'); } };
    const selected = { ...current, scope: {
      kind: 'selected-account', accountLabel: 'Specific account', accountId: 'private-selected',
      month: scope.month, currency: { kind: 'single', code: 'USD' },
    } };
    expect(copy(page([hidden]), selected)).toMatchObject({
      scopeLabel: null, status: 'unavailable', rows: [],
      message: 'Category metadata is not supported for the selected account.',
    });
    const stale = copy(page([hidden], { freshness: { status: 'stale' } }));
    expect(stale).toMatchObject({
      status: 'unavailable', rows: [], message: 'Category metadata is stale; earlier rows are hidden.',
    });
    for (const view of [
      copy(page([hidden]), null),
      copy(page([hidden]), { ...current, scopes: ['budgets:read'] }),
      copy(page([hidden], { resource: 'budgets' })),
      copy(page([hidden], { displayStamp: { ...displayStamp, generation: 'wrong' } })),
      copy(page([hidden]), current, monthEnd),
      copy(page([hidden], { freshness: { status: 'fresh', asOfMs: monthStart - 1 } })),
    ]) {
      expect(view.status).toBe('unavailable');
      expect(view.rows).toEqual([]);
      expect(JSON.stringify(view)).not.toContain(first.id);
    }
    expect(reads).toBe(0);
  });
});
