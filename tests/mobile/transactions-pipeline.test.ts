import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { transactionViews } from '@finapp/ui/finance';
import type { LocalRecord } from '../../apps/mobile/local/repository';
import {
  buildMobileRecordByIdMap,
  deriveMobileSelectableIds,
  filterActiveMobileTransactions,
  filterMobileTransactionRows,
  prepareMobileTransactionRows,
  summarizeMobileTransactions,
  summarizePreviousMobileTransactions,
} from '../../apps/mobile/lib/transactionsPipeline';

const { mockUseLocalSync, mockUseLocalRecords, mockUseLocalTransactionRange, mockScreenProps } =
  vi.hoisted(() => ({
    mockUseLocalSync: vi.fn(),
    mockUseLocalRecords: vi.fn(),
    mockUseLocalTransactionRange: vi.fn(),
    mockScreenProps: { current: null as Record<string, unknown> | null },
  }));

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  View: () => null,
}));

vi.mock('expo-router', () => ({
  router: { push: vi.fn(), canGoBack: vi.fn(() => false), back: vi.fn(), replace: vi.fn() },
}));

vi.mock('@finapp/ui/native', () => ({
  Typography: () => null,
}));

vi.mock('@finapp/ui/finance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@finapp/ui/finance')>();
  return {
    ...actual,
    TransactionsScreen: (props: Record<string, unknown>) => {
      mockScreenProps.current = props;
      return null;
    },
  };
});

vi.mock('@/local/commands', () => ({
  commitLocalWrite: vi.fn(),
}));

vi.mock('@/providers/LocalSyncProvider', () => ({
  useLocalSync: mockUseLocalSync,
}));

vi.mock('@/hooks/useLocalRecords', () => ({
  useLocalRecords: mockUseLocalRecords,
  useLocalTransactionRange: mockUseLocalTransactionRange,
}));

import TransactionsRoute from '../../apps/mobile/app/transactions';

function referenceDeriveMobile(params: {
  userId: string;
  query: string;
  typeFilter: string;
  transactions: LocalRecord[];
  previousData: LocalRecord[];
  previousCovered: boolean;
  accounts: LocalRecord[];
  categories: LocalRecord[];
  profiles: LocalRecord[];
}) {
  const { userId, query, typeFilter, accounts, categories, profiles } = params;
  const records = params.transactions.filter(
    (record) => record.deletedAt === undefined && record.status !== 'voided',
  );
  const currency = String(profiles[0]?.defaultCurrency ?? records[0]?.currency ?? 'INR');
  const expenses = records.filter(
    (r) => r.type === 'expense' && r.status === 'posted' && r.currency === currency,
  );
  const income = records.filter(
    (r) => r.type === 'income' && r.status === 'posted' && r.currency === currency,
  );
  const refunds = records.filter(
    (r) => r.type === 'refund' && r.status === 'posted' && r.currency === currency,
  );
  const previousRecords = params.previousCovered
    ? params.previousData.filter(
        (record) => record.deletedAt === undefined && record.status !== 'voided',
      )
    : undefined;
  const previousExpenses = previousRecords?.filter(
    (record) =>
      record.type === 'expense' &&
      record.status === 'posted' &&
      String(record.currency ?? profiles[0]?.defaultCurrency ?? 'INR') === currency,
  );
  const previousTotalExpense = previousRecords
    ?.filter(
      (record) =>
        (record.type === 'expense' || record.type === 'refund') &&
        record.status === 'posted' &&
        String(record.currency ?? profiles[0]?.defaultCurrency ?? 'INR') === currency,
    )
    .reduce(
      (sum, record) =>
        sum + (record.type === 'refund' ? -1n : 1n) * BigInt(String(record.amountMinor ?? 0)),
      0n,
    );
  const previousTotalIncome = previousRecords
    ?.filter(
      (record) =>
        record.type === 'income' &&
        record.status === 'posted' &&
        String(record.currency ?? profiles[0]?.defaultCurrency ?? 'INR') === currency,
    )
    .reduce((sum, record) => sum + BigInt(String(record.amountMinor ?? 0)), 0n);

  const items = transactionViews(
    records.slice().sort((a, b) => Number(b.occurredAt) - Number(a.occurredAt)),
    accounts,
    categories,
    typeof profiles[0]?.timezone === 'string' ? profiles[0].timezone : undefined,
  ).filter(
    (item) =>
      (typeFilter === 'all' || item.type === typeFilter) &&
      `${item.title} ${item.note ?? ''} ${item.merchant ?? ''} ${item.category} ${item.account ?? ''}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );

  const selectableIds = new Set(
    items.flatMap((item) => {
      const record = records.find(
        (candidate) => String(candidate.id ?? candidate._id ?? candidate.cloudId ?? '') === item.id,
      );
      return record?.ownerId === userId && record.groupId === undefined ? [item.id] : [];
    }),
  );

  return {
    items,
    selectableIds,
    totalExpense:
      expenses.reduce((sum, r) => sum + BigInt(String(r.amountMinor ?? 0)), 0n) -
      refunds.reduce((sum, r) => sum + BigInt(String(r.amountMinor ?? 0)), 0n),
    totalIncome: income.reduce((sum, r) => sum + BigInt(String(r.amountMinor ?? 0)), 0n),
    expenseCount: expenses.length,
    incomeCount: records.filter((r) => r.type === 'income').length,
    previousTotalExpense,
    previousTotalIncome,
    previousExpenseCount: previousExpenses?.length,
  };
}

describe('mobile transactions pipeline', () => {
  const userId = 'user-1';
  const accounts: LocalRecord[] = [
    { id: 'acc-1', cloudId: 'cloud-acc-1', ownerId: userId, name: 'Main Bank', currency: 'INR' },
  ];
  const categories: LocalRecord[] = [
    { id: 'cat-1', ownerId: userId, name: 'Groceries', icon: 'lucide:ShoppingCart' },
  ];
  const profiles: LocalRecord[] = [
    { id: 'prof-1', ownerId: userId, defaultCurrency: 'INR', timezone: 'Asia/Kolkata' },
  ];

  const txRecords: LocalRecord[] = [
    {
      id: 'tx-1',
      ownerId: userId,
      title: 'Organic Market',
      merchant: 'Fresh Mart',
      note: 'Weekly veggies',
      type: 'expense',
      status: 'posted',
      amountMinor: '85000',
      currency: 'INR',
      accountId: 'cloud-acc-1',
      categoryId: 'cat-1',
      occurredAt: Date.UTC(2026, 3, 12, 9, 0),
      hasTime: true,
    },
    {
      id: 'tx-2',
      ownerId: userId,
      title: 'Salary',
      type: 'income',
      status: 'posted',
      amountMinor: '10000000',
      currency: 'INR',
      accountId: 'acc-1',
      occurredAt: Date.UTC(2026, 3, 1, 8, 0),
    },
    {
      id: 'tx-3',
      ownerId: userId,
      title: 'Damaged item refund',
      type: 'refund',
      status: 'posted',
      amountMinor: '12000',
      currency: 'INR',
      accountId: 'acc-1',
      occurredAt: Date.UTC(2026, 3, 14, 10, 0),
    },
    {
      id: 'tx-group',
      ownerId: userId,
      groupId: 'grp-1',
      title: 'Shared dinner',
      type: 'expense',
      status: 'posted',
      amountMinor: '40000',
      currency: 'INR',
      accountId: 'acc-1',
      occurredAt: Date.UTC(2026, 3, 15, 19, 0),
    },
    {
      id: 'tx-pending-inc',
      ownerId: userId,
      title: 'Pending rebate',
      type: 'income',
      status: 'pending',
      amountMinor: '5000',
      currency: 'INR',
      occurredAt: Date.UTC(2026, 3, 16, 12, 0),
    },
    {
      id: 'tx-voided',
      ownerId: userId,
      title: 'Voided',
      type: 'expense',
      status: 'voided',
      amountMinor: '99999',
      currency: 'INR',
      occurredAt: Date.UTC(2026, 3, 11, 12, 0),
    },
  ];

  const previousData: LocalRecord[] = [
    {
      id: 'prev-1',
      ownerId: userId,
      title: 'Last month expense',
      type: 'expense',
      status: 'posted',
      amountMinor: '60000',
      occurredAt: Date.UTC(2026, 2, 10, 12, 0),
    },
    {
      id: 'prev-2',
      ownerId: userId,
      title: 'Last month refund',
      type: 'refund',
      status: 'posted',
      amountMinor: '10000',
      currency: 'INR',
      occurredAt: Date.UTC(2026, 2, 12, 12, 0),
    },
    {
      id: 'prev-3',
      ownerId: userId,
      title: 'Last month income',
      type: 'income',
      status: 'posted',
      amountMinor: '9500000',
      currency: 'INR',
      occurredAt: Date.UTC(2026, 2, 1, 12, 0),
    },
  ];

  it('matches reference derivation across queries, filters, and previous coverage states', () => {
    const scenarios = [
      { query: '', typeFilter: 'all', previousCovered: true },
      { query: 'organic', typeFilter: 'all', previousCovered: true },
      { query: 'main bank', typeFilter: 'expense', previousCovered: false },
      { query: 'salary', typeFilter: 'income', previousCovered: true },
    ];

    for (const scenario of scenarios) {
      const records = filterActiveMobileTransactions(txRecords);
      const defaultCurrency = profiles[0]?.defaultCurrency;
      const timeZone = typeof profiles[0]?.timezone === 'string' ? profiles[0].timezone : undefined;
      const currency = String(defaultCurrency ?? records[0]?.currency ?? 'INR');
      const prepared = prepareMobileTransactionRows(records, accounts, categories, timeZone);
      const items = filterMobileTransactionRows(prepared, scenario.query, scenario.typeFilter);
      const recordById = buildMobileRecordByIdMap(records);
      const selectableIds = deriveMobileSelectableIds(items, recordById, userId);
      const currentSummary = summarizeMobileTransactions(records, currency);
      const previousSummary = summarizePreviousMobileTransactions(
        previousData,
        scenario.previousCovered,
        currency,
        defaultCurrency,
      );

      const expected = referenceDeriveMobile({
        userId,
        query: scenario.query,
        typeFilter: scenario.typeFilter,
        transactions: txRecords,
        previousData,
        previousCovered: scenario.previousCovered,
        accounts,
        categories,
        profiles,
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

  it('keeps selection memoized but refreshes dates when the device timezone changes', () => {
    let profileRecords = profiles;
    const fetchTransactionRange = vi.fn(() => Promise.resolve());
    mockUseLocalSync.mockReturnValue({ userId, fetchTransactionRange });
    mockUseLocalTransactionRange.mockImplementation((_uid: string, start: number) => {
      // Distinguish current vs previous call order via simple check
      if (start > Date.UTC(2026, 2, 15)) {
        return { data: txRecords, loading: false, error: null, covered: true };
      }
      return { data: previousData, loading: false, error: null, covered: true };
    });
    mockUseLocalRecords.mockImplementation((_uid: string, entity: string) => {
      if (entity === 'account') return { data: accounts, loading: false, error: null };
      if (entity === 'category') return { data: categories, loading: false, error: null };
      return { data: profileRecords, loading: false, error: null };
    });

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

    function renderRoute() {
      stateIdx = 0;
      memoIdx = 0;
      effectIdx = 0;
      pendingEffects = [];
      const element = TransactionsRoute();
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
      return mockScreenProps.current!;
    }

    try {
      const initialProps = renderRoute();
      const selectableBefore = initialProps.selectableIds as Set<string>;
      const itemsBefore = initialProps.items;
      const pruningRunsBefore = effectSlots[0]!.runs;
      expect(selectableBefore.has('tx-1')).toBe(true);
      expect(selectableBefore.has('tx-group')).toBe(false);

      // Toggle selection on tx-1
      (initialProps.onToggleSelect as (id: string) => void)('tx-1');
      const afterSelectProps = renderRoute();

      expect(afterSelectProps.selectedIds).toEqual(['tx-1']);
      expect(afterSelectProps.selectableIds).toBe(selectableBefore);
      expect(afterSelectProps.items).toBe(itemsBefore);
      expect(effectSlots[0]!.runs).toBe(pruningRunsBefore);

      // Filter out tx-1 -> selectableIds updates and prunes selection
      (afterSelectProps.onQueryChange as (q: string) => void)('Salary');
      const afterFilterProps = renderRoute();
      expect(afterFilterProps.selectableIds).not.toBe(selectableBefore);
      expect(effectSlots[0]!.runs).toBe(pruningRunsBefore + 1);

      const afterPruneProps = renderRoute();
      expect(afterPruneProps.selectedIds).toEqual([]);

      profileRecords = [{ id: 'prof-1', ownerId: userId, defaultCurrency: 'INR' }];
      (afterPruneProps.onQueryChange as (q: string) => void)('');
      const expectedDate = (timeZone: string) =>
        new Intl.DateTimeFormat(undefined, {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone,
        }).format(Date.UTC(2026, 3, 12, 9));

      vi.stubEnv('TZ', 'UTC');
      expect(renderRoute().items).toContainEqual(
        expect.objectContaining({ id: 'tx-1', date: expectedDate('UTC') }),
      );

      vi.stubEnv('TZ', 'America/Los_Angeles');
      expect(renderRoute().items).toContainEqual(
        expect.objectContaining({ id: 'tx-1', date: expectedDate('America/Los_Angeles') }),
      );

      const resolveOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
      const unresolvedZone = vi
        .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
        .mockImplementation(function (this: Intl.DateTimeFormat) {
          return { ...resolveOptions.call(this), timeZone: '' };
        });
      try {
        expect(renderRoute().items).toContainEqual(
          expect.objectContaining({ id: 'tx-1', date: expectedDate('America/Los_Angeles') }),
        );
        vi.stubEnv('TZ', 'UTC');
        expect(renderRoute().items).toContainEqual(
          expect.objectContaining({ id: 'tx-1', date: expectedDate('UTC') }),
        );
      } finally {
        unresolvedZone.mockRestore();
      }

      profileRecords = [{ id: 'prof-1', ownerId: userId, defaultCurrency: 'INR', timezone: 'UTC' }];
      const originalFormatter = Intl.DateTimeFormat;
      let deviceLocale = 'en-US';
      const localeSpy = vi
        .spyOn(Intl, 'DateTimeFormat')
        .mockImplementation(function (locales, options) {
          return new originalFormatter(locales ?? deviceLocale, options);
        });
      const localizedDate = (locale: string) =>
        new originalFormatter(locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'UTC',
        }).format(Date.UTC(2026, 3, 12, 9));
      try {
        expect(renderRoute().items).toContainEqual(
          expect.objectContaining({ id: 'tx-1', date: localizedDate('en-US') }),
        );
        deviceLocale = 'fr-FR';
        expect(renderRoute().items).toContainEqual(
          expect.objectContaining({ id: 'tx-1', date: localizedDate('fr-FR') }),
        );
      } finally {
        localeSpy.mockRestore();
      }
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
