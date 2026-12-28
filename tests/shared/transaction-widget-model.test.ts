import { describe, expect, it, vi } from 'vitest';
import { formatMinor } from '../../convex/shared/money';
import {
  buildTransactionWidgetModel,
  type TransactionWidgetDisplayContext,
  type TransactionWidgetFormatter,
  type TransactionWidgetItem,
  type TransactionWidgetSnapshot,
} from '../../packages/ui/src/widgets/transactions/model';
import { MAX_TRANSACTION_WIDGET_ROWS } from '../../packages/ui/src/widgets/data';
import { resolveWidgetTheme } from '../../packages/ui/src/widgets/fontFamily';
import { FINANCE_WIDGET_CATALOG } from '../../packages/ui/src/widgets/catalog';

const format: TransactionWidgetFormatter = (value, currency) =>
  formatMinor(value, currency, 'en-US');

const scope = {
  kind: 'all-accounts',
  accountLabel: 'All example accounts',
  periodLabel: 'This month',
  currency: { kind: 'mixed' },
} as const;

const displayStamp = { scopeKey: 'profile-connection-all-december', generation: 'request-1' } as const;
const context = { scope, displayStamp } as const;

const freshness = { status: 'stale', asOfLabel: '28 December' } as const;

function item(
  id: string,
  fields: Partial<TransactionWidgetItem> = {},
): TransactionWidgetItem {
  return {
    id,
    displayStamp,
    title: `Fixture ${id}`,
    type: 'expense',
    amountMinor: '900719925474099301',
    currency: 'USD',
    accountLabel: 'Example checking',
    categoryLabel: 'Groceries',
    dateLabel: '28 Dec',
    ...fields,
  };
}

function snapshot(
  items: readonly TransactionWidgetItem[],
  hasMore = false,
): Extract<TransactionWidgetSnapshot, { connection: 'connected'; status: 'ready' | 'partial' }> {
  return { connection: 'connected', status: 'ready', scope, displayStamp, items, freshness, hasMore };
}

describe('normal FinApp transaction widget data', () => {
  it('uses exact FinApp signs, preserves order, and never combines currencies', () => {
    const model = buildTransactionWidgetModel(
      snapshot([
        item('expense'),
        item('refund', { type: 'refund', amountMinor: '345', currency: 'INR' }),
        item('zero', { type: 'income', amountMinor: 0n, currency: 'JPY' }),
        item('adjustment', { type: 'adjustment', amountMinor: '-1234', currency: 'KWD' }),
        item('transfer', { type: 'transfer', amountMinor: 100n, currency: 'USD' }),
      ]),
      context,
      format,
    );
    expect(model.rows.map((row) => row.id)).toEqual([
      'expense',
      'refund',
      'zero',
      'adjustment',
      'transfer',
    ]);
    expect(model.rows.map((row) => row.amount)).toEqual([
      '-$9,007,199,254,740,993.01',
      '₹3.45',
      '¥0',
      '-KWD1.234',
      '$1',
    ]);
    expect(model.rows.map((row) => row.currency)).toEqual(['USD', 'INR', 'JPY', 'KWD', 'USD']);
    expect(model.rows.every((row) => row.amountAvailable)).toBe(true);
    expect(model.rows[0]?.metadata).toContain('Expense · USD · Example checking · Groceries');
    expect(model.rows[1]?.metadata).toContain('Refund · INR');
    expect(model.scope).toEqual(scope);
    expect(model.freshnessMessage).toContain('Data may be out of date.');
    expect(model.statusMessage).toBe('5 transactions shown.');
  });

  it('distinguishes missing amounts from zero and guards malformed inputs', () => {
    const model = buildTransactionWidgetModel(
      snapshot([
        item('missing', { amountMinor: null }),
        item('malformed', { amountMinor: '1e30' }),
        item('currency', { currency: 'ZZZ', amountMinor: '0' }),
        item('unknown-type', { type: '__proto__' as unknown as TransactionWidgetItem['type'] }),
        item('zero', { amountMinor: '0' }),
        item('missing-account', {
          accountLabel: null,
          categoryLabel: null,
          dateLabel: null,
          amountMinor: '1',
        }),
      ]),
      context,
      format,
    );
    expect(model.rows.slice(0, 4).map((row) => row.amount)).toEqual([
      'Unavailable',
      'Unavailable',
      'Unavailable',
      'Unavailable',
    ]);
    expect(model.rows.slice(0, 4).every((row) => !row.amountAvailable)).toBe(true);
    expect(model.rows[4]?.amount).toBe('$0');
    expect(model.rows[4]?.amountAvailable).toBe(true);
    expect(model.rows[5]?.metadata).toContain('Account unavailable · Category unavailable');
    expect(model.rows[5]?.dateLabel).toBe('Date unavailable');
    expect(model.statusMessage).toContain('some transaction data is unavailable');
  });

  it('preserves an incomplete empty page and suppresses duplicate IDs', () => {
    const empty = buildTransactionWidgetModel(snapshot([], true), context, format);
    expect(empty.hasMore).toBe(true);
    expect(empty.statusMessage).toBe(
      'No transactions on this page; more results may be available.',
    );
    const complete = buildTransactionWidgetModel(snapshot([], false), context, format);
    expect(complete.hasMore).toBe(false);
    expect(complete.statusMessage).toBe('No transactions in this scope.');
    const duplicate = buildTransactionWidgetModel(
      snapshot([item('same'), item('same'), item('')]),
      context,
      format,
    );
    expect(duplicate.rows.map((row) => row.id)).toEqual(['same']);
    expect(duplicate.statusMessage).toContain('some transaction data is unavailable');
  });

  it('does not format or render stale records in inactive or non-display states', () => {
    const formatSpy = vi.fn(format);
    for (const connection of ['revoked', 'disconnected'] as const) {
      const invalidCallerSnapshot = {
        ...snapshot([item('stale')], true),
        connection,
        status: 'unavailable',
      } as unknown as TransactionWidgetSnapshot;
      const model = buildTransactionWidgetModel(invalidCallerSnapshot, context, formatSpy);
      expect(model.rows).toEqual([]);
      expect(model.scope).toBeNull();
      expect(model.freshnessMessage).toBeNull();
      expect(model.hasMore).toBe(false);
    }
    for (const status of ['loading', 'empty', 'error'] as const) {
      const model = buildTransactionWidgetModel(
        { ...snapshot([item('stale')], true), status } as unknown as TransactionWidgetSnapshot,
        context,
        formatSpy,
      );
      expect(model.rows).toEqual([]);
      expect(model.hasMore).toBe(false);
      expect(model.loading).toBe(status === 'loading');
    }
    expect(formatSpy).not.toHaveBeenCalled();
  });

  it('fails closed on unknown, missing or malformed current/received scopes', () => {
    const formatSpy = vi.fn(format);
    const rows = [item('sensitive', { title: 'Prior transaction', accountLabel: 'Prior account' })];
    const validSnapshot = snapshot(rows, true);
    const invalidContexts = [
      null,
      undefined,
      { ...context, scope: undefined },
      { ...context, scope: { ...scope, kind: 'unknown' } },
      { ...context, scope: { ...scope, currency: { kind: 'unknown' } } },
      { ...context, scope: { ...scope, currency: { kind: 'single', code: 'usd' } } },
      { ...context, scope: { ...scope, kind: 'selected-account', accountId: undefined } },
      { ...context, scope: { ...scope, kind: 'selected-account', accountId: 'a' } },
      { ...context, scope: { ...scope, accountId: 'not-all' } },
      { ...context, displayStamp: undefined },
      { ...context, displayStamp: { ...displayStamp, generation: '' } },
      { ...context, scope: Object.create(scope) },
    ];
    for (const invalid of invalidContexts) {
      const actual = invalid as unknown as TransactionWidgetDisplayContext;
      const currentInvalid = buildTransactionWidgetModel(validSnapshot, actual, formatSpy);
      const models = [currentInvalid];
      if (invalid != null) models.push(buildTransactionWidgetModel(
        { ...validSnapshot, ...invalid } as unknown as TransactionWidgetSnapshot,
        context,
        formatSpy,
      ));
      for (const model of models) {
        expect(model.rows).toEqual([]);
        expect(model.scope).toBeNull();
        expect(model.freshnessMessage).toBeNull();
        expect(model.hasMore).toBe(false);
        expect(JSON.stringify(model)).not.toContain('Prior');
      }
    }
    expect(formatSpy).not.toHaveBeenCalled();
  });

  it('checks selected account, currency and row request stamp before formatting or reading labels', () => {
    const current = {
      scope: {
        kind: 'selected-account',
        accountId: 'account-a',
        accountLabel: 'Selected A',
        periodLabel: 'This month',
        currency: { kind: 'single', code: 'USD' },
      },
      displayStamp: { scopeKey: 'profile-connection-account-a', generation: 'A3' },
    } as const satisfies TransactionWidgetDisplayContext;
    const eligible = item('eligible', {
      accountId: 'account-a',
      displayStamp: current.displayStamp,
      amountMinor: '100',
    });
    const unauthorizedRows = [
      item('foreign', { accountId: 'account-b', displayStamp: current.displayStamp, title: 'foreign secret' }),
      item('missing-id', { accountId: undefined, displayStamp: current.displayStamp, title: 'missing secret' }),
      item('currency', { accountId: 'account-a', displayStamp: current.displayStamp, currency: 'JPY', title: 'currency secret' }),
      item('malformed-currency', { accountId: 'account-a', displayStamp: current.displayStamp, currency: '', title: 'empty currency secret' }),
      item('stale', { accountId: 'account-a', displayStamp: { ...current.displayStamp, generation: 'A1' }, title: 'stale secret' }),
      { ...eligible, id: 'missing-stamp', displayStamp: undefined, title: 'stamp secret' } as unknown as TransactionWidgetItem,
    ];
    const formatSpy = vi.fn(format);
    const model = buildTransactionWidgetModel(
      { ...snapshot([eligible, ...unauthorizedRows]), ...current },
      current,
      formatSpy,
    );
    expect(model.rows.map((row) => row.id)).toEqual(['eligible']);
    expect(formatSpy).toHaveBeenCalledTimes(1);
    expect(model.statusMessage).toContain('some transaction data is unavailable');
    expect(JSON.stringify(model)).not.toContain('secret');
    expect(JSON.stringify(model.scope)).not.toContain('accountId');
    expect(JSON.stringify(model)).not.toContain('profile-connection-account-a');
  });

  it('rejects an old A response after A→B→A even when the account and scope are identical', () => {
    const scopeA = {
      kind: 'selected-account',
      accountId: 'account-a',
      accountLabel: 'Account A',
      periodLabel: 'December',
      currency: { kind: 'single', code: 'USD' },
    } as const;
    const a1 = { scope: scopeA, displayStamp: { scopeKey: 'profile-connection-A', generation: 'A1' } } as const;
    const b2 = {
      scope: { ...scopeA, accountId: 'account-b', accountLabel: 'Account B' },
      displayStamp: { scopeKey: 'profile-connection-B', generation: 'B2' },
    } as const;
    const a3 = { ...a1, displayStamp: { ...a1.displayStamp, generation: 'A3' } } as const;
    const prior = {
      ...snapshot([item('A1-row', { accountId: 'account-a', displayStamp: a1.displayStamp, title: 'Old A data' })], true),
      ...a1,
    };
    const spy = vi.fn(format);
    expect(buildTransactionWidgetModel(prior, a1, spy).rows).toHaveLength(1);
    spy.mockClear();
    for (const active of [b2, a3]) {
      const model = buildTransactionWidgetModel(prior, active, spy);
      expect(model.rows).toEqual([]);
      expect(model.scope).toBeNull();
      expect(model.freshnessMessage).toBeNull();
      expect(model.hasMore).toBe(false);
      expect(JSON.stringify(model)).not.toContain('Old A data');
    }
    expect(spy).not.toHaveBeenCalled();
    const fresh = {
      ...snapshot([item('A3-row', { accountId: 'account-a', displayStamp: a3.displayStamp })]),
      ...a3,
    };
    expect(buildTransactionWidgetModel(fresh, a3, spy).rows.map((row) => row.id)).toEqual(['A3-row']);
  });

  it('does not invoke accessors or custom iterators, and rejects sparse or oversized lists', () => {
    const getter = vi.fn(() => { throw new Error('Must not read accessor'); });
    const iterator = vi.fn(() => { throw new Error('Must not iterate custom list'); });
    const formatSpy = vi.fn(format);
    const recordWithGetter = { ...context.scope };
    Object.defineProperty(recordWithGetter, 'accountLabel', { get: getter });
    const invalidScope = { ...context, scope: recordWithGetter };
    const valid = snapshot([item('row')], true);
    expect(buildTransactionWidgetModel(valid, invalidScope as unknown as TransactionWidgetDisplayContext, formatSpy).scope).toBeNull();

    const indexedAccessor = [item('hidden')];
    Object.defineProperty(indexedAccessor, '0', { get: getter });
    const customIterator = [item('custom')];
    Object.defineProperty(customIterator, Symbol.iterator, { value: iterator });
    const sparse = new Array<TransactionWidgetItem>(2);
    sparse[1] = item('sparse');
    for (const items of [
      indexedAccessor,
      customIterator,
      sparse,
      new Array<TransactionWidgetItem>(MAX_TRANSACTION_WIDGET_ROWS + 1).fill(item('too-many')),
    ]) {
      const model = buildTransactionWidgetModel({ ...valid, items }, context, formatSpy);
      expect(model.scope).toBeNull();
      expect(model.rows).toEqual([]);
      expect(model.hasMore).toBe(false);
    }
    const rowWithAccessor = item('bad-stamp');
    Object.defineProperty(rowWithAccessor, 'displayStamp', { get: getter });
    const inherited = Object.create(item('inherited')) as TransactionWidgetItem;
    const skipped = buildTransactionWidgetModel(snapshot([rowWithAccessor, inherited]), context, formatSpy);
    expect(skipped.rows).toEqual([]);
    expect(formatSpy).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
    expect(iterator).not.toHaveBeenCalled();

    const validOwnRow = item('own-title');
    Object.defineProperty(validOwnRow, 'title', { get: getter });
    const safe = buildTransactionWidgetModel(snapshot([validOwnRow]), context, formatSpy);
    expect(safe.rows[0]?.title).toBe('Transaction');
    expect(getter).not.toHaveBeenCalled();
  });

  it('bounds wire amounts before BigInt and preserves the FinApp signed-int64 presentation boundary', () => {
    const spy = vi.fn(format);
    const model = buildTransactionWidgetModel(
      snapshot([
        item('max', { amountMinor: '9223372036854775807' }),
        item('min', { type: 'adjustment', amountMinor: '-9223372036854775808' }),
        item('min-expense', { amountMinor: '-9223372036854775808' }),
        item('too-large', { amountMinor: '9223372036854775808' }),
        item('too-small', { amountMinor: '-9223372036854775809' }),
        item('oversized-string', { amountMinor: '9'.repeat(1000) }),
        item('oversized-bigint', { amountMinor: 9223372036854775808n }),
      ]),
      context,
      spy,
    );
    expect(model.rows.map((row) => row.amount)).toEqual([
      '-$92,233,720,368,547,758.07',
      '-$92,233,720,368,547,758.08',
      '$92,233,720,368,547,758.08',
      'Unavailable',
      'Unavailable',
      'Unavailable',
      'Unavailable',
    ]);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('allows only bounded installed font names and safe FinApp theme values', () => {
    expect(resolveWidgetTheme({ mode: 'light', accent: '#112233', fontFamily: '"Custom Font", system-ui', brandFontFamily: 'Noto Sans, serif' })).toEqual({
      mode: 'light',
      accent: '#112233',
      fontFamily: "'Custom Font', system-ui",
      brandFontFamily: "'Noto Sans', serif",
    });
    for (const malicious of [
      'font; background:url(https://example.invalid/leak)',
      'url(https://example.invalid/leak)',
      'bad<style>',
      'bad\\name',
      "unbalanced'",
      'x'.repeat(241),
    ]) {
      const appearance = resolveWidgetTheme({
        mode: malicious,
        accent: malicious,
        fontFamily: malicious,
        brandFontFamily: malicious,
      });
      expect(appearance.mode).toBe('dark');
      expect(appearance.accent).toBe('volt');
      expect(appearance.fontFamily).toBe("'Manrope', system-ui, sans-serif");
      expect(appearance.brandFontFamily).toBe("'Space Grotesk', 'Avenir Next', sans-serif");
    }
    const getter = vi.fn(() => { throw new Error('Unexpected theme access'); });
    const theme = {};
    Object.defineProperty(theme, 'fontFamily', { get: getter });
    expect(resolveWidgetTheme(theme).fontFamily).toBe("'Manrope', system-ui, sans-serif");
    expect(getter).not.toHaveBeenCalled();
  });

  it('counts implemented normal widgets, not MCP resources or planned widgets', () => {
    expect(Object.keys(FINANCE_WIDGET_CATALOG)).toEqual(['transaction-list']);
    expect(FINANCE_WIDGET_CATALOG['transaction-list']).toEqual({
      id: 'transaction-list',
      title: 'Transactions',
      kind: 'widget',
      version: 1,
      platform: 'web',
    });
  });
});
