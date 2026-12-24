import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { formatMinor } from '@convex/shared/money';
import { formatTransactionDate, type TransactionType } from '@finapp/ui/finance';
import {
  buildAliasMap,
  buildWebTransactionByIdMap,
  deriveWebSelectableIds,
  filterAndSortWebTransactions,
  filterWebTransactionRows,
  prepareWebTransactionRows,
  summarizePreviousWebTransactions,
  summarizeWebTransactions,
  type WebEntityRecord,
  type WebTransactionRecord,
} from '../../apps/web/lib/transactionsPipeline';
import { aliasesOf, asMinor, belongsToUser, idOf } from '../../apps/web/app/(finance)/_personal';

const { mockUseRouter, mockUseBrowserSync, mockUseLocalRecords, mockTransactionsScreenProps } =
  vi.hoisted(() => ({
    mockUseRouter: vi.fn(() => ({ push: vi.fn() })),
    mockUseBrowserSync: vi.fn(),
    mockUseLocalRecords: vi.fn(),
    mockTransactionsScreenProps: { current: null as Record<string, unknown> | null },
  }));

vi.mock('next/navigation', () => ({
  useRouter: mockUseRouter,
}));

vi.mock('@/lib/offline/BrowserSyncProvider', () => ({
  useBrowserSync: mockUseBrowserSync,
}));

vi.mock('@/lib/offline/hooks', () => ({
  useLocalRecords: mockUseLocalRecords,
}));

vi.mock('@finapp/ui/finance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@finapp/ui/finance')>();
  return {
    ...actual,
    TransactionsScreen: (props: Record<string, unknown>) => {
      mockTransactionsScreenProps.current = props;
      return null;
    },
  };
});

vi.mock('@finapp/ui/web', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@finapp/ui/web')>();
  return {
    ...actual,
    useConfirm: () => vi.fn(() => Promise.resolve(false)),
  };
});

import TransactionsPage from '../../apps/web/app/(finance)/transactions/screen';

const validTypes: Record<TransactionType, true> = {
  expense: true,
  income: true,
  transfer: true,
  refund: true,
  adjustment: true,
};

function referenceDeriveWeb(params: {
  userId: string;
  startAt: number;
  endAt: number;
  previousStartAt: number;
  query: string;
  typeFilter: string;
  accounts: WebEntityRecord[];
  categories: WebEntityRecord[];
  transactions: WebTransactionRecord[];
  previousRecords?: WebTransactionRecord[];
  profile?: { defaultCurrency?: string; timezone?: string };
}) {
  const { userId, startAt, endAt, previousStartAt, query, typeFilter, profile } = params;
  const accounts = params.accounts.filter((record) => userId && belongsToUser(record, userId));
  const categories = params.categories.filter((record) => userId && belongsToUser(record, userId));
  const transactions = params.transactions
    .filter(
      (record) =>
        userId &&
        belongsToUser(record, userId) &&
        record.deletedAt === undefined &&
        record.status !== 'voided' &&
        Number.isFinite(Number(record.occurredAt)) &&
        Number(record.occurredAt) >= startAt &&
        Number(record.occurredAt) < endAt,
    )
    .sort((left, right) => Number(right.occurredAt) - Number(left.occurredAt));

  const items = transactions.flatMap((record) => {
    const id = idOf(record);
    const type = validTypes[record.type as TransactionType]
      ? (record.type as TransactionType)
      : null;
    if (!id || !type) return [];
    const account = accounts.find(
      (candidate) =>
        typeof record.accountId === 'string' && aliasesOf(candidate).includes(record.accountId),
    );
    const category = categories.find(
      (candidate) =>
        typeof record.categoryId === 'string' && aliasesOf(candidate).includes(record.categoryId),
    );
    const currency = String(
      record.currency ?? account?.currency ?? profile?.defaultCurrency ?? 'INR',
    );
    const searchText = [
      record.title,
      record.merchant,
      record.note,
      account?.name,
      category?.name,
      formatMinor(asMinor(record.amountMinor), currency),
    ]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    if (query.trim() && !searchText.includes(query.trim().toLocaleLowerCase())) return [];
    if (typeFilter !== 'all' && type !== typeFilter) return [];
    return [
      {
        id,
        title: String(record.title ?? record.merchant ?? 'Transaction'),
        category: String(
          category?.name ??
            (record.groupId ? 'Split expense' : type === 'transfer' ? 'Transfer' : 'Uncategorized'),
        ),
        categoryIcon: typeof category?.icon === 'string' ? category.icon : undefined,
        account: account?.name,
        merchant: typeof record.merchant === 'string' ? record.merchant : undefined,
        note: typeof record.note === 'string' ? record.note : undefined,
        date: formatTransactionDate(Number(record.occurredAt), record.hasTime, profile?.timezone),
        amountMinor: asMinor(record.amountMinor),
        currency,
        type,
      },
    ];
  });

  const selectableIds = new Set(
    items.flatMap((item) => {
      const record = transactions.find((candidate) => idOf(candidate) === item.id);
      return record?.ownerId === userId && record.groupId === undefined ? [item.id] : [];
    }),
  );

  const currency = String(profile?.defaultCurrency ?? transactions[0]?.currency ?? 'INR');
  const previousTransactions = params.previousRecords?.filter(
    (record) =>
      userId &&
      belongsToUser(record, userId) &&
      record.deletedAt === undefined &&
      record.status !== 'voided' &&
      Number.isFinite(Number(record.occurredAt)) &&
      Number(record.occurredAt) >= previousStartAt &&
      Number(record.occurredAt) < startAt,
  );
  const previousExpenses = previousTransactions?.filter(
    (record) =>
      record.type === 'expense' &&
      record.status === 'posted' &&
      String(record.currency ?? profile?.defaultCurrency ?? 'INR') === currency,
  );
  const previousTotalExpense = previousTransactions
    ?.filter(
      (record) =>
        (record.type === 'expense' || record.type === 'refund') &&
        record.status === 'posted' &&
        String(record.currency ?? profile?.defaultCurrency ?? 'INR') === currency,
    )
    .reduce(
      (sum, record) =>
        sum +
        (record.type === 'refund' ? -asMinor(record.amountMinor) : asMinor(record.amountMinor)),
      0n,
    );
  const previousTotalIncome = previousTransactions
    ?.filter(
      (record) =>
        record.type === 'income' &&
        record.status === 'posted' &&
        String(record.currency ?? profile?.defaultCurrency ?? 'INR') === currency,
    )
    .reduce((sum, record) => sum + asMinor(record.amountMinor), 0n);

  const totalExpense = transactions.reduce(
    (sum, record) =>
      (record.type === 'expense' || record.type === 'refund') &&
      record.status === 'posted' &&
      String(record.currency ?? profile?.defaultCurrency ?? 'INR') === currency
        ? sum +
          (record.type === 'refund' ? -asMinor(record.amountMinor) : asMinor(record.amountMinor))
        : sum,
    0n,
  );
  const totalIncome = transactions.reduce(
    (sum, record) =>
      record.type === 'income' &&
      record.status === 'posted' &&
      String(record.currency ?? profile?.defaultCurrency ?? 'INR') === currency
        ? sum + asMinor(record.amountMinor)
        : sum,
    0n,
  );
  const expenseCount = transactions.filter(
    (record) =>
      record.type === 'expense' &&
      record.status === 'posted' &&
      String(record.currency ?? profile?.defaultCurrency ?? 'INR') === currency,
  ).length;
  const incomeCount = transactions.filter((record) => record.type === 'income').length;

  return {
    items,
    selectableIds,
    totalExpense,
    totalIncome,
    expenseCount,
    incomeCount,
    previousTotalExpense,
    previousTotalIncome,
    previousExpenseCount: previousExpenses?.length,
  };
}

describe('web transactions pipeline', () => {
  const userId = 'user-1';
  const previousStartAt = new Date(2026, 2, 1).getTime();
  const startAt = new Date(2026, 3, 1).getTime();
  const endAt = new Date(2026, 4, 1).getTime();
  const profile = { defaultCurrency: 'INR', timezone: 'Asia/Kolkata' };

  const accounts: WebEntityRecord[] = [
    { id: 'acc-1', cloudId: 'cloud-acc-1', ownerId: userId, name: 'HDFC Bank', currency: 'INR' },
    { id: 'acc-2', _id: 'mongo-acc-2', ownerId: userId, name: 'Travel Card', currency: 'USD' },
    { id: 'acc-other', ownerId: 'user-2', name: 'Other Account', currency: 'INR' },
  ];

  const categories: WebEntityRecord[] = [
    { id: 'cat-1', cloudId: 'cloud-cat-1', ownerId: userId, name: 'Dining', icon: 'lucide:Coffee' },
    { id: 'cat-2', ownerId: userId, name: 'Salary', icon: 'lucide:Briefcase' },
  ];

  const transactions: WebTransactionRecord[] = [
    {
      id: 'tx-1',
      ownerId: userId,
      title: 'Blue Tokai Coffee',
      merchant: 'Blue Tokai',
      note: 'Morning espresso',
      type: 'expense',
      status: 'posted',
      amountMinor: 45000n,
      currency: 'INR',
      accountId: 'cloud-acc-1',
      categoryId: 'cloud-cat-1',
      occurredAt: new Date(2026, 3, 12, 9, 30).getTime(),
      hasTime: true,
    },
    {
      id: 'tx-2',
      ownerId: userId,
      title: 'Monthly Salary',
      type: 'income',
      status: 'posted',
      amountMinor: '15000000',
      currency: 'INR',
      accountId: 'acc-1',
      categoryId: 'cat-2',
      occurredAt: new Date(2026, 3, 1, 10, 0).getTime(),
      hasTime: false,
    },
    {
      id: 'tx-3',
      ownerId: userId,
      title: 'Coffee Refund',
      type: 'refund',
      status: 'posted',
      amountMinor: 15000,
      currency: 'INR',
      accountId: 'acc-1',
      occurredAt: new Date(2026, 3, 14, 11, 0).getTime(),
    },
    {
      id: 'tx-group',
      ownerId: userId,
      groupId: 'grp-1',
      title: 'Team Lunch',
      type: 'expense',
      status: 'posted',
      amountMinor: 120000n,
      currency: 'INR',
      accountId: 'acc-1',
      occurredAt: new Date(2026, 3, 15, 13, 0).getTime(),
    },
    {
      id: 'tx-usd',
      ownerId: userId,
      title: 'Flight Lounge',
      type: 'expense',
      status: 'posted',
      amountMinor: 4550n,
      accountId: 'mongo-acc-2',
      occurredAt: new Date(2026, 3, 16, 8, 0).getTime(),
    },
    {
      id: 'tx-pending-income',
      ownerId: userId,
      title: 'Pending Bonus',
      type: 'income',
      status: 'pending',
      amountMinor: 50000n,
      currency: 'INR',
      occurredAt: new Date(2026, 3, 18, 8, 0).getTime(),
    },
    {
      id: 'tx-voided',
      ownerId: userId,
      title: 'Voided Entry',
      type: 'expense',
      status: 'voided',
      amountMinor: 99900n,
      currency: 'INR',
      occurredAt: new Date(2026, 3, 10, 8, 0).getTime(),
    },
    {
      id: 'tx-deleted',
      ownerId: userId,
      title: 'Deleted Entry',
      type: 'expense',
      status: 'posted',
      deletedAt: Date.now(),
      amountMinor: 99900n,
      currency: 'INR',
      occurredAt: new Date(2026, 3, 10, 8, 0).getTime(),
    },
    {
      id: 'tx-out-of-range',
      ownerId: userId,
      title: 'March Rent',
      type: 'expense',
      status: 'posted',
      amountMinor: 2500000n,
      currency: 'INR',
      occurredAt: new Date(2026, 2, 15, 8, 0).getTime(),
    },
  ];

  const previousRecords: WebTransactionRecord[] = [
    ...transactions,
    {
      id: 'prev-refund',
      ownerId: userId,
      title: 'March Refund',
      type: 'refund',
      status: 'posted',
      amountMinor: 50000n,
      currency: 'INR',
      occurredAt: new Date(2026, 2, 20, 8, 0).getTime(),
    },
    {
      id: 'prev-income',
      ownerId: userId,
      title: 'March Salary',
      type: 'income',
      status: 'posted',
      amountMinor: 14000000n,
      currency: 'INR',
      occurredAt: new Date(2026, 2, 1, 8, 0).getTime(),
    },
  ];

  it('matches reference derivation across empty, text, amount, and type queries', () => {
    const scenarios = [
      { query: '', typeFilter: 'all', previous: previousRecords },
      { query: 'blue tokai', typeFilter: 'all', previous: previousRecords },
      { query: '₹450', typeFilter: 'all', previous: previousRecords },
      { query: '$45.50', typeFilter: 'expense', previous: undefined },
      { query: 'dining ₹450', typeFilter: 'expense', previous: [] },
      { query: 'hdfc', typeFilter: 'income', previous: previousRecords },
    ];

    for (const scenario of scenarios) {
      const userAccounts = accounts.filter((r) => belongsToUser(r, userId));
      const userCategories = categories.filter((r) => belongsToUser(r, userId));
      const sorted = filterAndSortWebTransactions(transactions, userId, startAt, endAt);
      const prepared = prepareWebTransactionRows(
        sorted,
        buildAliasMap(userAccounts),
        buildAliasMap(userCategories),
        profile.defaultCurrency,
        profile.timezone,
      );
      const items = filterWebTransactionRows(prepared, scenario.query, scenario.typeFilter);
      const byId = buildWebTransactionByIdMap(sorted);
      const selectableIds = deriveWebSelectableIds(items, byId, userId);
      const currency = String(profile.defaultCurrency ?? sorted[0]?.currency ?? 'INR');
      const currentSummary = summarizeWebTransactions(sorted, currency, profile.defaultCurrency);
      const previousSummary = summarizePreviousWebTransactions(
        scenario.previous,
        userId,
        previousStartAt,
        startAt,
        currency,
        profile.defaultCurrency,
      );

      const expected = referenceDeriveWeb({
        userId,
        startAt,
        endAt,
        previousStartAt,
        query: scenario.query,
        typeFilter: scenario.typeFilter,
        accounts,
        categories,
        transactions,
        previousRecords: scenario.previous,
        profile,
      });

      expect(items).toEqual(expected.items);
      expect([...selectableIds]).toEqual([...expected.selectableIds]);
      expect(currentSummary.totalExpense).toBe(expected.totalExpense);
      expect(currentSummary.totalIncome).toBe(expected.totalIncome);
      expect(currentSummary.expenseCount).toBe(expected.expenseCount);
      expect(currentSummary.incomeCount).toBe(expected.incomeCount);
      expect(previousSummary?.totalExpense).toBe(expected.previousTotalExpense);
      expect(previousSummary?.totalIncome).toBe(expected.previousTotalIncome);
      expect(previousSummary?.expenseCount).toBe(expected.previousExpenseCount);
    }
  });

  it('skips formatMinor when query is empty and evaluates it lazily only on plain-text misses', () => {
    const userAccounts = accounts.filter((r) => belongsToUser(r, userId));
    const userCategories = categories.filter((r) => belongsToUser(r, userId));
    const sorted = filterAndSortWebTransactions(transactions, userId, startAt, endAt);
    const prepared = prepareWebTransactionRows(
      sorted,
      buildAliasMap(userAccounts),
      buildAliasMap(userCategories),
      profile.defaultCurrency,
      profile.timezone,
    );

    const formatSpy = vi.fn((amount: bigint, curr: string) => formatMinor(amount, curr));

    // Empty / whitespace query never calls formatMinor
    filterWebTransactionRows(prepared, '   ', 'all', formatSpy);
    expect(formatSpy).not.toHaveBeenCalled();

    // Plain-text match on every matching row skips formatMinor for those rows
    const salaryOnly = prepared.filter((row) => row.item.id === 'tx-2');
    const matched = filterWebTransactionRows(salaryOnly, 'salary', 'all', formatSpy);
    expect(matched).toHaveLength(1);
    expect(formatSpy).not.toHaveBeenCalled();

    // Formatted amount query invokes formatMinor lazily and matches
    const amountMatched = filterWebTransactionRows(prepared, '$45.50', 'all', formatSpy);
    expect(amountMatched.map((item) => item.id)).toEqual(['tx-usd']);
    expect(formatSpy).toHaveBeenCalled();
  });

  it('keeps selection memoized but refreshes dates when the device timezone changes', () => {
    let stableTxRecords = transactions;
    const stableAccountRecords = accounts;
    const stableCategoryRecords = categories;
    let stableProfileRecords: WebEntityRecord[] = [{ id: 'p-1', ownerId: userId, ...profile }];
    const fetchTransactionRange = vi.fn(() => Promise.resolve());

    mockUseBrowserSync.mockReturnValue({
      userId,
      isConnected: false,
      fetchTransactionRange,
    });
    mockUseLocalRecords.mockImplementation((entity: string) => {
      if (entity === 'transaction')
        return { records: stableTxRecords, loading: false, error: null };
      if (entity === 'account')
        return { records: stableAccountRecords, loading: false, error: null };
      if (entity === 'category')
        return { records: stableCategoryRecords, loading: false, error: null };
      return { records: stableProfileRecords, loading: false, error: null };
    });

    // Deterministic minimal React hooks runner to execute TransactionsPage across renders
    const stateSlots: unknown[] = [];
    const memoSlots: { deps: readonly unknown[]; value: unknown }[] = [];
    const effectSlots: { deps: readonly unknown[] | undefined; runs: number }[] = [];
    let stateIdx = 0;
    let memoIdx = 0;
    let effectIdx = 0;
    let pendingEffects: (() => void)[] = [];

    const depsEqual = (a?: readonly unknown[], b?: readonly unknown[]) =>
      a !== undefined &&
      b !== undefined &&
      a.length === b.length &&
      a.every((value, idx) => Object.is(value, b[idx]));

    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial?: unknown) => {
      const idx = stateIdx++;
      if (!(idx in stateSlots)) {
        stateSlots[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      const setState = (next: unknown) => {
        stateSlots[idx] =
          typeof next === 'function' ? (next as (prev: unknown) => unknown)(stateSlots[idx]) : next;
      };
      return [stateSlots[idx], setState];
    }) as typeof React.useState);

    const useMemoSpy = vi.spyOn(React, 'useMemo').mockImplementation((factory, deps) => {
      const idx = memoIdx++;
      const prev = memoSlots[idx];
      if (prev && deps && depsEqual(prev.deps, deps)) {
        return prev.value;
      }
      const value = factory();
      memoSlots[idx] = { deps: deps ?? [], value };
      return value;
    });

    const useEffectSpy = vi.spyOn(React, 'useEffect').mockImplementation((effect, deps) => {
      const idx = effectIdx++;
      const prev = effectSlots[idx];
      if (!prev || !depsEqual(prev.deps, deps)) {
        const nextRuns = (prev?.runs ?? 0) + 1;
        effectSlots[idx] = { deps, runs: nextRuns };
        pendingEffects.push(() => {
          effect();
        });
      }
    });

    const useContextSpy = vi.spyOn(React, 'useContext').mockImplementation(() => null);
    const useCallbackSpy = vi.spyOn(React, 'useCallback').mockImplementation(((
      fn: unknown,
      deps: readonly unknown[],
    ) => {
      const idx = memoIdx++;
      const prev = memoSlots[idx];
      if (prev && deps && depsEqual(prev.deps, deps)) {
        return prev.value;
      }
      memoSlots[idx] = { deps: deps ?? [], value: fn };
      return fn;
    }) as typeof React.useCallback);

    function renderPage() {
      stateIdx = 0;
      memoIdx = 0;
      effectIdx = 0;
      pendingEffects = [];
      const element = TransactionsPage();
      // Invoke the returned TransactionsScreen element to capture props
      if (
        element &&
        typeof element === 'object' &&
        'type' in element &&
        typeof element.type === 'function'
      ) {
        (element.type as (props: Record<string, unknown>) => unknown)(
          element.props as Record<string, unknown>,
        );
      }
      const effects = pendingEffects;
      pendingEffects = [];
      for (const run of effects) run();
      return mockTransactionsScreenProps.current!;
    }

    try {
      // Initial render (force month to 2026-04 to match fixture timestamps)
      const initialProps = renderPage();
      (initialProps.onMonthChange as (m: string) => void)('2026-04');
      const aprilProps = renderPage();

      const selectableBefore = aprilProps.selectableIds as Set<string>;
      const itemsBefore = aprilProps.items;
      // Effect slot 2 is the selectableIds pruning effect (0: previousRecords, 1: fetchRange, 2: prune)
      const pruningRunsBefore = effectSlots[2]!.runs;
      expect(selectableBefore.has('tx-1')).toBe(true);
      expect(selectableBefore.has('tx-group')).toBe(false);

      // Toggle checkbox selection on tx-1
      (aprilProps.onToggleSelect as (id: string) => void)('tx-1');
      const afterSelectProps = renderPage();

      expect(afterSelectProps.selectedIds).toEqual(['tx-1']);
      expect(afterSelectProps.selectableIds).toBe(selectableBefore);
      expect(afterSelectProps.items).toBe(itemsBefore);
      expect(effectSlots[2]!.runs).toBe(pruningRunsBefore);

      // Filtering out tx-1 changes selectableIds and triggers pruning effect
      (afterSelectProps.onQueryChange as (q: string) => void)('Monthly Salary');
      const afterFilterProps = renderPage();
      expect(afterFilterProps.selectableIds).not.toBe(selectableBefore);
      expect(effectSlots[2]!.runs).toBe(pruningRunsBefore + 1);

      // Next render reflects pruned selectedIds
      const afterPruneRender = renderPage();
      expect(afterPruneRender.selectedIds).toEqual([]);

      // The October range boundaries are identical in these zones, but their
      // DST transitions differ inside the range. Records and range stay stable.
      const timestamp = Date.UTC(2026, 9, 23, 23, 30);
      stableTxRecords = [{ ...transactions[0]!, occurredAt: timestamp }];
      stableProfileRecords = [{ id: 'p-1', ownerId: userId, defaultCurrency: 'INR' }];
      (afterPruneRender.onMonthChange as (m: string) => void)('2026-10');
      (afterPruneRender.onQueryChange as (q: string) => void)('');
      const expectedDate = (timeZone: string) =>
        new Intl.DateTimeFormat(undefined, {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone,
        }).format(timestamp);

      vi.stubEnv('TZ', 'Asia/Gaza');
      expect(renderPage().items).toContainEqual(
        expect.objectContaining({ id: 'tx-1', date: expectedDate('Asia/Gaza') }),
      );

      vi.stubEnv('TZ', 'Asia/Jerusalem');
      expect(renderPage().items).toContainEqual(
        expect.objectContaining({ id: 'tx-1', date: expectedDate('Asia/Jerusalem') }),
      );
    } finally {
      vi.unstubAllEnvs();
      useStateSpy.mockRestore();
      useMemoSpy.mockRestore();
      useEffectSpy.mockRestore();
      useContextSpy.mockRestore();
      useCallbackSpy.mockRestore();
    }
  });
});
