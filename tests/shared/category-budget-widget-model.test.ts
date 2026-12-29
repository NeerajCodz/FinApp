import { describe, expect, it } from 'vitest';
import {
  deriveCategoryBudgetModel,
  type CategoryBudgetDisplayContext,
  type CategoryBudgetSnapshot,
} from '../../packages/ui/src/widgets/categories/model';

const startAt = Date.UTC(2026, 11, 1);
const endAt = Date.UTC(2027, 0, 1);
const now = Date.UTC(2026, 11, 28, 12);
const displayStamp = { scopeKey: 'verified-owner-all-accounts', generation: 'request-1' };
const scope = { kind: 'all-accounts', accountLabel: 'All accounts', month: '2026-12', currency: { kind: 'mixed' } } as const;
const current: CategoryBudgetDisplayContext = {
  connection: 'connected',
  proof: 'verified-provider-account-grant',
  scope,
  displayStamp,
  scopes: ['categories:read', 'budgets:read'],
};
const window = { kind: 'provider-utc-month', startAt, endAt } as const;

function snapshot(
  resource: 'categories' | 'budgets',
  rows: unknown[],
  patch: Partial<CategoryBudgetSnapshot> = {},
): CategoryBudgetSnapshot {
  return {
    resource, connection: 'connected', scope, displayStamp, status: 'ready',
    freshness: { status: 'fresh', asOfMs: now - 1 },
    coverage: 'complete', hasMore: false,
    items: rows.map((data) => ({ displayStamp, data })),
    ...patch,
  };
}
function category(id: string, patch: Record<string, unknown> = {}) {
  return {
    id, name: id, monthCurrency: 'INR', monthSpentMinor: '0', monthReceivedMinor: '0',
    monthlyLimitMinor: '10000', limitCurrency: 'INR', limitAlertPercent: 80,
    ...patch,
  };
}
function budget(categoryId: string, limit: bigint, spent: bigint, patch: Record<string, unknown> = {}) {
  const percent = Number((spent * 10000n) / limit) / 100;
  return {
    categoryId, name: categoryId, currency: 'INR', limitMinor: String(limit),
    spentMinor: String(spent), remainingMinor: String(limit - spent),
    percentUsed: percent, alertPercent: 80,
    status: spent >= limit ? 'exceeded' : percent >= 90 ? 'near-limit' : percent >= 80 ? 'warning' : 'normal',
    startAt, endAt, ...patch,
  };
}
function project(categories: unknown, budgets: unknown, context: unknown = current) {
  return deriveCategoryBudgetModel(context, categories, budgets, now);
}

describe('normal categories and budgets authority', () => {
  it('keeps independent actual type scopes and never treats category limit fields as budget authority', () => {
    const cat = snapshot('categories', [category('manual')], { categoryWindow: window });
    const bud = snapshot('budgets', [budget('manual', 1000n, 0n)]);
    const categoryOnly = project(cat, bud, { ...current, scopes: ['categories:read'] });
    expect(categoryOnly.categories.status).toBe('ready');
    expect(categoryOnly.categories.rows[0]?.monthSpentMinor).toBe(0n);
    expect('monthlyLimitMinor' in categoryOnly.categories.rows[0]!).toBe(false);
    expect(categoryOnly.budgets.status).toBe('unavailable');
    expect(categoryOnly.budgets.rows).toEqual([]);
    expect(categoryOnly.canRequestCategoryDetail).toBe(true);

    const budgetOnly = project(cat, bud, { ...current, scopes: ['budgets:read'] });
    expect(budgetOnly.categories.status).toBe('unavailable');
    expect(budgetOnly.budgets.rows[0]?.amounts?.spentMinor).toBe(0n);
    expect(budgetOnly.canRequestCategoryDetail).toBe(false);
    expect(project(cat, bud, { ...current, scopes: ['budgets:write'] }).budgets.status).toBe('ready');
    expect(project(cat, bud, { ...current, scopes: ['transactions:write'] }).budgets.status).toBe('unavailable');
  });

  it('blocks selected derived categories and budgets even with every type scope', () => {
    const selected = {
      kind: 'selected-account', accountLabel: 'Savings', accountId: 'account-a',
      month: '2026-12', currency: { kind: 'single', code: 'INR' },
    } as const;
    const ctx = { ...current, scope: selected, scopes: ['categories:write', 'budgets:write'] };
    const cat = snapshot('categories', [category('restricted')], { scope: selected, categoryWindow: window });
    const bud = snapshot('budgets', [budget('restricted', 1000n, 0n)], { scope: selected });
    const model = project(cat, bud, ctx);
    expect(model.scope).toBeNull();
    expect(model.categories.reason).toBe('selected-account-derived-unsupported');
    expect(model.categories.rows).toEqual([]);
    expect(model.budgets.rows).toEqual([]);
    expect(model.canRequestCategoryDetail).toBe(false);
    for (const proof of ['legacy', 'unverified', undefined]) {
      const result = project(cat, bud, { ...current, proof });
      expect(result.scope).toBeNull();
      expect(result.categories.rows).toEqual([]);
      expect(result.budgets.rows).toEqual([]);
    }
    expect(project(cat, bud, { ...current, connection: 'revoked' }).scope).toBeNull();
  });

  it('rejects stale scope, request generations, and old per-row stamps before projecting data', () => {
    const old = { scopeKey: displayStamp.scopeKey, generation: 'request-old' };
    const cat = snapshot('categories', [category('old')], { displayStamp: old, categoryWindow: window });
    const bud = snapshot('budgets', [budget('old', 1000n, 0n)], { displayStamp: old });
    expect(project(cat, bud).categories.rows).toEqual([]);
    expect(project(cat, bud).budgets.asOfMs).toBeNull();

    // Same scope A after visiting B still has a fresh committed generation.
    const again = { ...current, displayStamp: { ...displayStamp, generation: 'request-3' } };
    expect(project(snapshot('categories', [category('old-A')]), bud, again).categories.rows).toEqual([]);
    const mixed = snapshot('categories', [], {
      categoryWindow: window,
      items: [
        { displayStamp: old, data: category('stale') },
        { displayStamp, data: category('current') },
        { displayStamp: { scopeKey: 'another-owner', generation: displayStamp.generation }, data: category('foreign') },
      ],
    });
    const actual = project(mixed, null);
    expect(actual.categories.rows.map((row) => row.id)).toEqual(['current']);
    expect(actual.categories.coverage).toBe('partial');
    expect(actual.categories.status).toBe('partial');
    expect(actual.scope).not.toHaveProperty('displayStamp');
  });

  it('does not project stale, unknown, future or malformed resource observations', () => {
    for (const freshness of [
      { status: 'stale', asOfMs: now - 1000 },
      { status: 'unknown' },
      { status: 'fresh', asOfMs: now + 1 },
      { status: 'fresh', asOfMs: NaN },
      { status: 'fresh' },
    ] as const) {
      const result = project(null, snapshot('budgets', [budget('secret', 1000n, 0n)], { freshness }));
      expect(result.budgets.status).toBe('unavailable');
      expect(result.budgets.rows).toEqual([]);
      expect(result.budgets.asOfMs).toBeNull();
      expect(result.budgets.hasMore).toBe(false);
    }
    const loading = snapshot('budgets', [], { status: 'loading' });
    expect(project(null, loading).budgets.status).toBe('loading');
  });
});

describe('authoritative category observation', () => {
  it('keeps category identity but no invented month amounts without provider window', () => {
    const cat = snapshot('categories', [category('groceries')]);
    const row = project(cat, null).categories.rows[0]!;
    expect(row).toMatchObject({ id: 'groceries', currency: 'INR', kind: null });
    expect(row.monthSpentMinor).toBeNull();
    expect(row.monthReceivedMinor).toBeNull();
    expect(project(cat, null).categories.status).toBe('partial');
  });

  it('keeps exact signed spending, zero income, unknown currency and unknown kind separate', () => {
    const cat = snapshot('categories', [
      category('refund', { monthSpentMinor: '-9223372036854775808', monthReceivedMinor: '0' }),
      category('unknown', { monthCurrency: null, monthSpentMinor: '0', monthReceivedMinor: '0' }),
      category('usd', { monthCurrency: 'USD', monthSpentMinor: '1', monthReceivedMinor: '2' }),
    ], { categoryWindow: window });
    const rows = project(cat, null).categories.rows;
    expect(rows[0]?.monthSpentMinor).toBe(-9223372036854775808n);
    expect(rows[0]?.monthReceivedMinor).toBe(0n);
    expect(rows[0]?.kind).toBeNull();
    expect(rows[1]).toMatchObject({ currency: null, monthSpentMinor: null, monthReceivedMinor: null });
    expect(rows[2]).toMatchObject({ currency: 'USD', monthSpentMinor: 1n, monthReceivedMinor: 2n });
    expect(project(cat, null).categories.status).toBe('partial');
  });

  it('does not infer a historical or mismatched month and never mix currencies', () => {
    const singleScope = { ...scope, currency: { kind: 'single', code: 'INR' } } as const;
    const ctx = { ...current, scope: singleScope };
    const cat = snapshot('categories', [
      category('right'), category('different', { monthCurrency: 'USD' }),
    ], { scope: singleScope, categoryWindow: { ...window, endAt: endAt + 1 } });
    const actual = project(cat, null, ctx);
    expect(actual.categories.rows.map((row) => row.id)).toEqual(['right']);
    expect(actual.categories.rows[0]?.monthSpentMinor).toBeNull();
    expect(actual.categories.coverage).toBe('partial');

    const prior = { ...scope, month: '2026-11' };
    const oldCategory = snapshot('categories', [category('current-identity')], { scope: prior });
    const oldBudget = snapshot('budgets', [budget('old', 100n, 0n)], { scope: prior });
    const historical = project(oldCategory, oldBudget, { ...current, scope: prior });
    expect(historical.categories.reason).toBe('month-unavailable');
    expect(historical.categories.rows).toEqual([]);
    expect(historical.budgets.reason).toBe('month-unavailable');
    expect(historical.budgets.rows).toEqual([]);
  });
});

describe('provider current-month boundary', () => {
  it('rejects a fresh-stamped historical observation with matching historical window', () => {
    const historicalScope = { ...scope, month: '2026-11' };
    const historicalContext = { ...current, scope: historicalScope };
    const historicalStart = Date.UTC(2026, 10, 1), historicalEnd = startAt;
    const freshness = { status: 'fresh', asOfMs: historicalEnd - 1 } as const;
    const cat = snapshot('categories', [category('historical')], {
      scope: historicalScope, freshness,
      categoryWindow: { kind: 'provider-utc-month', startAt: historicalStart, endAt: historicalEnd },
    });
    const bud = snapshot('budgets', [
      budget('historical', 100n, 0n, { startAt: historicalStart, endAt: historicalEnd }),
    ], { scope: historicalScope, freshness });
    const result = project(cat, bud, historicalContext);
    expect(result.scope).toBeNull();
    expect(result.categories.reason).toBe('month-unavailable');
    expect(result.budgets.reason).toBe('month-unavailable');
    expect(result.categories.rows).toEqual([]);
    expect(result.budgets.rows).toEqual([]);
  });

  it('expires the previous month at the UTC boundary and accepts only the newly current month', () => {
    const oldCategories = snapshot('categories', [category('old')], {
      categoryWindow: window, freshness: { status: 'fresh', asOfMs: endAt - 1 },
    });
    const oldBudgets = snapshot('budgets', [budget('old', 100n, 0n)], {
      freshness: { status: 'fresh', asOfMs: endAt - 1 },
    });
    const expired = deriveCategoryBudgetModel(current, oldCategories, oldBudgets, endAt);
    expect(expired.scope).toBeNull();
    expect(expired.categories.reason).toBe('month-unavailable');
    expect(expired.budgets.reason).toBe('month-unavailable');
    expect(expired.categories.rows).toEqual([]);
    expect(expired.budgets.rows).toEqual([]);

    const nextScope = { ...scope, month: '2027-01' };
    const nextStamp = { ...displayStamp, generation: 'request-next-month' };
    const nextContext = { ...current, scope: nextScope, displayStamp: nextStamp };
    const nextEnd = Date.UTC(2027, 1, 1);
    const nextCategories = snapshot('categories', [], {
      scope: nextScope, displayStamp: nextStamp,
      freshness: { status: 'fresh', asOfMs: endAt },
      items: [{ displayStamp: nextStamp, data: category('new-month') }],
    });
    const nextBudgets = snapshot('budgets', [], {
      scope: nextScope, displayStamp: nextStamp,
      freshness: { status: 'fresh', asOfMs: endAt },
      items: [{ displayStamp: nextStamp, data: budget('new-month', 100n, 0n, { startAt: endAt, endAt: nextEnd }) }],
    });
    expect(deriveCategoryBudgetModel(nextContext, nextCategories, nextBudgets, endAt - 1).scope).toBeNull();
    const result = deriveCategoryBudgetModel(nextContext, nextCategories, nextBudgets, endAt);
    expect(result.categories.rows[0]?.id).toBe('new-month');
    expect(result.categories.rows[0]?.monthSpentMinor).toBeNull();
    expect(result.budgets.rows[0]?.amounts?.spentMinor).toBe(0n);
  });
});

describe('monthly limit data, coverage and exact arithmetic', () => {
  it('uses signed minor values, exact remaining and canonical alert thresholds', () => {
    const rows = project(null, snapshot('budgets', [
      budget('zero', 100n, 0n), budget('refunded', 100n, -10n),
      budget('warning', 100n, 80n), budget('near', 100n, 90n),
      budget('exact', 100n, 100n), budget('over', 100n, 110n),
      budget('int64', 9223372036854775807n, 9223372036854775807n),
    ])).budgets.rows;
    expect(rows[0]?.amounts).toMatchObject({ spentMinor: 0n, remainingMinor: 100n, status: 'normal' });
    expect(rows[1]?.amounts).toMatchObject({
      spentMinor: -10n, remainingMinor: 110n, usedBasisPoints: -1000n, meterBasisPoints: 0, status: 'normal',
    });
    expect(rows[2]?.amounts?.status).toBe('warning');
    expect(rows[3]?.amounts?.status).toBe('near-limit');
    expect(rows[4]?.amounts?.status).toBe('exceeded');
    expect(rows[5]?.amounts).toMatchObject({ remainingMinor: -10n, usedBasisPoints: 11000n, meterBasisPoints: 10000 });
    expect(rows[6]?.amounts).toMatchObject({ limitMinor: 9223372036854775807n, remainingMinor: 0n });
  });

  it('keeps unknown or out-of-range amounts unavailable and never manufactures valid budget totals', () => {
    const good = budget('good', 100n, 0n);
    const invalid = [
      { ...good, categoryId: 'overflow', limitMinor: '9223372036854775808' },
      { ...good, categoryId: 'unsafe-number', spentMinor: 0 },
      { ...good, categoryId: 'missing', remainingMinor: null },
      { ...good, categoryId: 'inconsistent', remainingMinor: '99' },
      { ...good, categoryId: 'wrong-status', status: 'exceeded' },
      { ...good, categoryId: 'wrong-percent', percentUsed: 1 },
      { ...good, categoryId: 'wrong-alert', alertPercent: 0 },
      { ...good, categoryId: 'zero-limit', limitMinor: '0', remainingMinor: '0' },
      budget('remaining-overflow', 9223372036854775807n, -1n),
      { ...good, categoryId: 'zero-prefixed', spentMinor: '00' },
      { ...good, categoryId: 'invalid-newline', spentMinor: '0\n' },
    ];
    const result = project(null, snapshot('budgets', invalid));
    expect(result.budgets.rows).toHaveLength(invalid.length);
    expect(result.budgets.rows.every((row) => row.amounts === null)).toBe(true);
    expect(result.budgets.status).toBe('partial');
  });

  it('requires matching provider month/currency and never presents page data as complete', () => {
    const cat = snapshot('categories', [category('first')], {
      coverage: 'page', hasMore: true, categoryWindow: window,
    });
    const bud = snapshot('budgets', [budget('first', 100n, 0n)], {
      coverage: 'unknown', hasMore: false,
    });
    expect(project(cat, bud).categories.coverage).toBe('partial');
    expect(project(cat, bud).budgets.coverage).toBe('unknown');
    expect(project(cat, bud).budgets.status).toBe('partial');

    const mixedWindow = snapshot('budgets', [
      budget('right', 100n, 0n), budget('wrong', 100n, 0n, { startAt: startAt - 1 }),
    ]);
    expect(project(null, mixedWindow).budgets.rows.map((row) => row.categoryId)).toEqual(['right']);
    expect(project(null, mixedWindow).budgets.coverage).toBe('partial');
    const emptyPage = snapshot('categories', [], { status: 'ready', coverage: 'page', hasMore: true });
    const emptyComplete = snapshot('budgets', [], { status: 'empty', hasMore: false });
    expect(project(emptyPage, emptyComplete).categories.status).toBe('partial');
    expect(project(emptyPage, emptyComplete).budgets.status).toBe('empty');
  });

  it('invalidates duplicated identities and does not infer zero from missing measurements', () => {
    const repeated = snapshot('budgets', [budget('same', 100n, 0n), budget('same', 100n, 0n)]);
    const result = project(null, repeated).budgets;
    expect(result.rows).toEqual([]);
    expect(result.status).toBe('partial');
    expect(result.coverage).toBe('partial');
    const unknown = snapshot('categories', [
      category('missing', { monthSpentMinor: undefined, monthReceivedMinor: null }),
      category('invalid', { monthSpentMinor: 0, monthReceivedMinor: '-1' }),
      category('too-large', { monthSpentMinor: '9223372036854775808' }),
    ], { categoryWindow: window });
    const rows = project(unknown, null).categories.rows;
    expect(rows[0]).toMatchObject({ monthSpentMinor: null, monthReceivedMinor: null });
    expect(rows[1]).toMatchObject({ monthSpentMinor: null, monthReceivedMinor: null });
    expect(rows[2]?.monthSpentMinor).toBeNull();
  });

  it('rejects identical, conflicting and malformed same-stamp category duplicates in either order', () => {
    const same = category('duplicate', { name: 'First report', monthSpentMinor: '12' });
    const variations = [
      category('duplicate', { name: 'First report', monthSpentMinor: '12' }),
      category('duplicate', { name: 'Conflicting report', monthSpentMinor: '34' }),
      category('duplicate', { name: undefined, monthCurrency: undefined }),
    ];
    const first = category('first');
    const middle = category('middle', { monthSpentMinor: '-8' });
    const last = category('last', { monthReceivedMinor: '20' });
    for (const alternate of variations) {
      for (const [a, b] of [[same, alternate], [alternate, same]]) {
        const result = project(snapshot('categories', [first, a, middle, b, last],
          { categoryWindow: window }), null).categories;
        expect(result.rows.map(row => row.id)).toEqual(['first', 'middle', 'last']);
        expect(result.rows.map(row => row.monthSpentMinor)).toEqual([0n, -8n, 0n]);
        expect(result.rows[2]?.monthReceivedMinor).toBe(20n);
        expect(result.status).toBe('partial');
        expect(result.coverage).toBe('partial');
      }
    }
  });

  it('rejects identical, conflicting and malformed same-stamp budget duplicates in either order without altering unique measures', () => {
    const same = budget('duplicate', 100n, 10n, { name: 'First report' });
    const variations = [
      budget('duplicate', 100n, 10n, { name: 'First report' }),
      budget('duplicate', 100n, 95n, { name: 'Conflicting report' }),
      budget('duplicate', 100n, 0n, { name: undefined, currency: undefined, remainingMinor: null }),
    ];
    const first = budget('first', 100n, 0n);
    const middle = budget('middle', 100n, -1n);
    const last = budget('last', 100n, 100n);
    for (const alternate of variations) {
      for (const [a, b] of [[same, alternate], [alternate, same]]) {
        const result = project(null, snapshot('budgets', [first, a, middle, b, last],
          { coverage: 'page', hasMore: true })).budgets;
        expect(result.rows.map(row => row.categoryId)).toEqual(['first', 'middle', 'last']);
        expect(result.rows.map(row => row.amounts?.spentMinor)).toEqual([0n, -1n, 100n]);
        expect(result.rows.map(row => row.amounts?.remainingMinor)).toEqual([100n, 101n, 0n]);
        expect(result.rows.map(row => row.amounts?.meterBasisPoints)).toEqual([0, 0, 10000]);
        expect(result.rows.map(row => row.amounts?.status)).toEqual(['normal', 'normal', 'exceeded']);
        expect(result.status).toBe('partial');
        expect(result.coverage).toBe('partial');
        expect(result.hasMore).toBe(true);
      }
    }
  });

  it('preflights all current canonical identities before consulting duplicate labels or amounts', () => {
    let reads = 0;
    function trap<T extends object>(row: T, key: 'id' | 'categoryId'): T {
      return new Proxy(row, {
        getOwnPropertyDescriptor(target, field) {
          if (field !== key) { reads++; throw new Error('Duplicate body must not be inspected'); }
          return Reflect.getOwnPropertyDescriptor(target, field);
        },
      });
    }
    const cat = category('same');
    const bud = budget('same', 100n, 0n);
    const trappedCategory = trap(cat, 'id');
    const trappedBudget = trap(bud, 'categoryId');
    for (const catRows of [[trappedCategory, cat, cat], [cat, cat, trappedCategory]]) {
      const result = project(snapshot('categories', catRows, { categoryWindow: window }), null).categories;
      expect(result.rows).toEqual([]);
      expect(result.coverage).toBe('partial');
    }
    for (const budgetRows of [[trappedBudget, bud, bud], [bud, bud, trappedBudget]]) {
      const result = project(null, snapshot('budgets', budgetRows)).budgets;
      expect(result.rows).toEqual([]);
      expect(result.coverage).toBe('partial');
    }
    expect(reads).toBe(0);
  });

  it('rejects foreign-stamp rows before their data descriptor and cannot let them shadow current identities', () => {
    let reads = 0;
    const old = { ...displayStamp, generation: 'old-generation' };
    const foreign = { scopeKey: 'foreign-scope', generation: displayStamp.generation };
    function trapped(stamp: typeof displayStamp, data: unknown) {
      return new Proxy({ displayStamp: stamp, data }, {
        getOwnPropertyDescriptor(target, field) {
          if (field === 'data') { reads++; throw new Error('Foreign row body must not be inspected'); }
          return Reflect.getOwnPropertyDescriptor(target, field);
        },
      });
    }
    const cat = category('same');
    const bud = budget('same', 100n, 0n);
    const currentCategory = { displayStamp, data: cat };
    const currentBudget = { displayStamp, data: bud };
    for (const wrong of [old, foreign]) {
      for (const catRows of [
        [trapped(wrong, cat), currentCategory], [currentCategory, trapped(wrong, cat)],
      ]) {
        const result = project(snapshot('categories', [], { categoryWindow: window, items: catRows }), null).categories;
        expect(result.rows.map(row => row.id)).toEqual(['same']);
        expect(result.status).toBe('partial');
        expect(result.coverage).toBe('partial');
      }
      for (const budgetRows of [
        [trapped(wrong, bud), currentBudget], [currentBudget, trapped(wrong, bud)],
      ]) {
        const result = project(null, snapshot('budgets', [], { items: budgetRows })).budgets;
        expect(result.rows.map(row => row.categoryId)).toEqual(['same']);
        expect(result.rows[0]?.amounts?.spentMinor).toBe(0n);
        expect(result.status).toBe('partial');
        expect(result.coverage).toBe('partial');
      }
    }
    expect(reads).toBe(0);
  });

  it('does not match an unidentifiable row by label or erase a distinct valid category or budget identity', () => {
    let reads = 0;
    const malformedCategory = {
      ...category('same'), get id() { reads++; return 'same'; },
    };
    const malformedBudget = {
      ...budget('same', 100n, 0n), get categoryId() { reads++; return 'same'; },
    };
    const categoryResult = project(snapshot('categories', [category('same'), malformedCategory,
      { ...category('same'), id: undefined }], { categoryWindow: window }), null).categories;
    const budgetResult = project(null, snapshot('budgets', [budget('same', 100n, 0n), malformedBudget,
      { ...budget('same', 100n, 0n), categoryId: undefined }])).budgets;
    expect(categoryResult.rows.map(row => row.id)).toEqual(['same']);
    expect(budgetResult.rows.map(row => row.categoryId)).toEqual(['same']);
    expect(categoryResult.coverage).toBe('partial');
    expect(budgetResult.coverage).toBe('partial');
    expect(reads).toBe(0);
  });

  it('rejects sparse, accessor, custom iterator and over-limit rows rather than invoking them', () => {
    let calls = 0;
    const malicious = { displayStamp, get data() { calls++; return category('unsafe'); } };
    const rows = snapshot('categories', [], {
      categoryWindow: window, items: [malicious],
    });
    expect(project(rows, null).categories.rows).toEqual([]);
    const sparse = Array(1) as CategoryBudgetSnapshot['items'];
    expect(project(snapshot('categories', [], { items: sparse }), null).categories.status).toBe('unavailable');
    const custom = Object.assign([], { [Symbol.iterator]() { calls++; return [][Symbol.iterator](); } });
    expect(project(snapshot('categories', [], { items: custom }), null).categories.status).toBe('unavailable');
    const tooMany = Array.from({ length: 1001 }, () => ({ displayStamp, data: category('large') }));
    expect(project(snapshot('categories', [], { items: tooMany }), null).categories.status).toBe('unavailable');
    expect(calls).toBe(0);
  });
});
