import { describe, expect, it } from 'vitest';
import { buildBudgetDirectoryPresentation, type BudgetDirectoryFormatter } from '../../packages/ui/src/widgets/budgets/presentation';
import type { CategoryBudgetDisplayContext, CategoryBudgetSnapshot } from '../../packages/ui/src/widgets/categories/model';
// Gate: use exact reviewed #518 formatter when composing/running this test.
import { formatMinor } from '../../convex/shared/money';

const now = Date.UTC(2026, 11, 28, 12);
const startAt = Date.UTC(2026, 11, 1), endAt = Date.UTC(2027, 0, 1);
const displayStamp = { scopeKey: 'synthetic-profile-grant', generation: 'request-one' };
const scope = { kind: 'all-accounts', accountLabel: 'Synthetic profile',
  month: '2026-12', currency: { kind: 'mixed' } } as const;
const current: CategoryBudgetDisplayContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', scope,
  displayStamp, scopes: ['budgets:read'],
};

function budget(categoryId: string, name: string, limit: bigint, spent: bigint, currency = 'USD') {
  const basis = spent * 10000n / limit;
  const status = spent >= limit ? 'exceeded' : basis >= 9000n ? 'near-limit'
    : basis >= 8000n ? 'warning' : 'normal';
  return {
    categoryId, name, currency, limitMinor: limit.toString(), spentMinor: spent.toString(),
    remainingMinor: (limit - spent).toString(), percentUsed: Number(basis) / 100,
    alertPercent: 80, status, startAt, endAt,
  };
}
const first = budget('raw-budget-id', 'Food budget', 10000n, 0n);
function page(rows: readonly unknown[] = [first], patch: Partial<CategoryBudgetSnapshot> = {}): CategoryBudgetSnapshot {
  return {
    resource: 'budgets', connection: 'connected', scope, displayStamp, status: 'ready',
    freshness: { status: 'fresh', asOfMs: now - 10 },
    coverage: 'complete', hasMore: false,
    items: rows.map(data => ({ displayStamp, data })), ...patch,
  };
}
const copy = (snapshot: unknown = page(), context: unknown = current, clock = now,
  formatter: BudgetDirectoryFormatter = formatMinor) =>
  buildBudgetDirectoryPresentation(context, snapshot, clock, formatter);

describe('normal current monthly budget usage', () => {
  it('keeps exact zero, explicit currency and provider UTC month; ordinal only and no aggregate', () => {
    const large = budget('raw-precise-id', 'Large INR example', 900719925474099301n, 0n, 'INR');
    const result = copy(page([first, large]));
    expect(result.status).toBe('ready');
    expect(result.rows[0]).toEqual({
      key: 0, name: first.name, icon: null,
      currencyLabel: 'Reported currency: USD', monthLabel: 'Reported UTC month: 2026-12',
      amounts: {
        limitText: formatMinor(10000n, 'USD'), spentText: formatMinor(0n, 'USD'),
        remainingText: formatMinor(10000n, 'USD'), usageLabel: 'Usage: 0%',
        statusLabel: 'Reported status: Normal', meterTone: 'income', meterBasisPoints: 0,
      },
    });
    expect(result.rows[1]?.key).toBe(1);
    expect(result.rows[1]?.amounts?.limitText).toBe('₹9,00,71,99,25,47,40,993.01');
    expect(result.rows[1]?.amounts?.remainingText).toBe(formatMinor(900719925474099301n, 'INR'));
    const serialized = JSON.stringify(result);
    for (const forbidden of [first.categoryId, large.categoryId, displayStamp.scopeKey,
      displayStamp.generation, 'categoryId', 'totalLimit', 'projection', 'rollover']) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('preserves net refunds, fractional signed basis points, thresholds and exact at-limit versus over', () => {
    const values = [
      budget('r1', 'Refund', 10000n, -123n),
      budget('r2', 'Warning', 10000n, 8000n),
      budget('r3', 'Near', 10000n, 9000n),
      budget('r4', 'At', 10000n, 10000n),
      budget('r5', 'Over', 10000n, 11001n),
      budget('r6', 'Fraction', 300n, 100n),
    ];
    const amount = copy(page(values)).rows.map(row => row.amounts);
    expect(amount[0]).toMatchObject({
      spentText: formatMinor(-123n, 'USD'), remainingText: formatMinor(10123n, 'USD'),
      usageLabel: 'Usage: −1.23%', meterTone: 'income', meterBasisPoints: 0,
    });
    expect(amount[1]).toMatchObject({ statusLabel: 'Reported status: Warning', meterTone: 'warning', meterBasisPoints: 8000 });
    expect(amount[2]).toMatchObject({ statusLabel: 'Reported status: Near limit', meterTone: 'warning', meterBasisPoints: 9000 });
    expect(amount[3]).toMatchObject({
      statusLabel: 'Reported status: At limit', remainingText: formatMinor(0n, 'USD'),
      usageLabel: 'Usage: 100%', meterTone: 'expense', meterBasisPoints: 10000,
    });
    expect(amount[4]).toMatchObject({
      statusLabel: 'Reported status: Over limit', remainingText: formatMinor(-1001n, 'USD'),
      usageLabel: 'Usage: 110.01%', meterTone: 'expense', meterBasisPoints: 10000,
    });
    expect(amount[5]).toMatchObject({ usageLabel: 'Usage: 33.33%', meterBasisPoints: 3333 });
  });

  it('invalid provider amounts/status and failed or malformed formatter output hide all money/status/meter', () => {
    const invalid = copy(page([
      { ...first, remainingMinor: '9999' },
      { ...first, categoryId: 'wrong-status', status: 'exceeded' },
      { ...first, categoryId: 'missing-limit', limitMinor: undefined },
    ]));
    expect(invalid).toMatchObject({
      status: 'partial', message: 'Returned budget pages received; some amounts are unavailable.',
      rows: [{ amounts: null }, { amounts: null }, { amounts: null }],
    });
    let calls: bigint[] = [];
    const failed = copy(page(), current, now, (minor, currency) => {
      calls.push(minor);
      if (minor === 0n) throw Error('formatter failure');
      return formatMinor(minor, currency);
    });
    expect(calls).toEqual([10000n, 0n, 10000n]);
    expect(failed).toMatchObject({ status: 'partial', rows: [{ amounts: null }] });
    for (const formatter of [() => '', () => ' ', () => 'bad\nvalue']) {
      expect(copy(page(), current, now, formatter).rows[0]?.amounts).toBeNull();
    }
    for (const label of ['meterBasisPoints', 'spentText', 'limitText', 'remainingText', 'statusLabel']) {
      expect(JSON.stringify(failed)).not.toContain(label);
    }
  });

  it('distinguishes returned complete-empty, partial/unknown, available more pages and current loading/error', () => {
    expect(copy(page([]))).toMatchObject({
      status: 'empty', message: 'No budget rows returned in the complete response.', rows: [],
    });
    expect(copy(page([], { coverage: 'unknown' }))).toMatchObject({ status: 'partial', rows: [] });
    expect(copy(page([first], { coverage: 'page', status: 'partial', hasMore: true }))).toMatchObject({
      status: 'partial', hasMore: true, rows: [{ key: 0, name: first.name }],
    });
    expect(copy(page([first], { status: 'loading' }))).toMatchObject({ status: 'loading', rows: [] });
    expect(copy(page([first], { status: 'error' }))).toMatchObject({ status: 'unavailable', rows: [] });
  });

  it('denies unsupported selected, stale, category resource, wrong scope or UTC window before formatting old rows', () => {
    let reads = 0, formatting = 0;
    const hidden = { ...first, get name() { reads++; throw Error('old row'); } };
    const formatter = (minor: bigint, currency: string) => { formatting++; return formatMinor(minor, currency); };
    const selected = { ...current, scope: {
      kind: 'selected-account', accountLabel: 'Specific account', accountId: 'private-selected',
      month: scope.month, currency: { kind: 'single', code: 'USD' },
    } };
    expect(copy(page([hidden]), selected, now, formatter)).toMatchObject({
      scopeLabel: null, status: 'unavailable', rows: [],
      message: 'Budget usage is not supported for the selected account.',
    });
    const denied = [
      copy(page([hidden]), null, now, formatter),
      copy(page([hidden]), { ...current, scopes: ['categories:read'] }, now, formatter),
      copy(page([hidden], { resource: 'categories' }), current, now, formatter),
      copy(page([hidden], { displayStamp: { ...displayStamp, generation: 'wrong' } }), current, now, formatter),
      copy(page([hidden], { freshness: { status: 'stale' } }), current, now, formatter),
      copy(page([hidden]), current, endAt, formatter),
      copy(page([hidden], { freshness: { status: 'fresh', asOfMs: startAt - 1 } }), current, now, formatter),
    ];
    for (const view of denied) {
      expect(view.status).toBe('unavailable');
      expect(view.rows).toEqual([]);
      expect(JSON.stringify(view)).not.toContain(first.categoryId);
    }
    expect(reads).toBe(0);
    expect(formatting).toBe(0);
  });

  it('corrected model omits ambiguous identities and does not inspect their labels; unrelated unique record remains', () => {
    let reads = 0;
    const duplicate = { ...first, get name() { reads++; throw Error('ambiguous'); } };
    const unique = budget('raw-unique-id', 'Unique', 1000n, 500n);
    const result = copy(page([duplicate, { ...first, name: 'Conflict' }, unique]));
    expect(result).toMatchObject({ status: 'partial', rows: [{ key: 0, name: unique.name }] });
    expect(reads).toBe(0);
    for (const forbidden of [first.categoryId, unique.categoryId, first.name, 'Conflict']) {
      expect(JSON.stringify(result)).not.toContain(forbidden);
    }
  });
});
