import { ConvexError } from 'convex/values';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const states: unknown[] = [];
const refs: { current: unknown }[] = [];
const effectDeps: (readonly unknown[] | undefined)[] = [];
let stateCursor = 0;
let refCursor = 0;
let effectCursor = 0;

function resetHooks() {
  states.length = 0;
  refs.length = 0;
  effectDeps.length = 0;
  stateCursor = 0;
  refCursor = 0;
  effectCursor = 0;
}

function renderHook<T>(render: () => T): T {
  stateCursor = 0;
  refCursor = 0;
  effectCursor = 0;
  return render();
}

vi.mock('react', () => {
  const useState = <T>(initial: T | (() => T)) => {
    const index = stateCursor++;
    if (!(index in states)) {
      states[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
    }
    const setState = (next: T | ((current: T) => T)) => {
      states[index] =
        typeof next === 'function' ? (next as (current: T) => T)(states[index] as T) : next;
    };
    return [states[index] as T, setState] as const;
  };
  const useRef = <T>(initial: T) => {
    const index = refCursor++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index] as { current: T };
  };
  const useEffect = (effect: () => void | (() => void), deps?: readonly unknown[]) => {
    const index = effectCursor++;
    const prev = effectDeps[index];
    const changed =
      !prev ||
      !deps ||
      prev.length !== deps.length ||
      deps.some((dep, i) => !Object.is(dep, prev[i]));
    if (changed) {
      effectDeps[index] = deps ? [...deps] : undefined;
      effect();
    }
  };
  const useCallback = <T extends (...args: never[]) => unknown>(fn: T) => fn;
  return {
    default: { useState, useRef, useEffect, useCallback },
    useState,
    useRef,
    useEffect,
    useCallback,
  };
});

import type { ExpenseLedger } from '../../packages/ui/src/finance/expenseImpact';
import {
  useGroupExpenseEditController,
  type GroupExpenseRecord,
} from '../../packages/ui/src/finance/useGroupExpenseEditController';
import { useSplitExpenseCreateController } from '../../packages/ui/src/finance/useSplitExpenseCreateController';
import {
  expenseCloudId,
  useGroupExpenseDetailController,
} from '../../packages/ui/src/finance/useGroupExpenseDetailController';

const recordId = (record: GroupExpenseRecord) => String(record.id ?? record._id ?? '');
const recordIds = (record: GroupExpenseRecord) =>
  [record.id, record._id, record.cloudId].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );

describe('useGroupExpenseEditController', () => {
  beforeEach(() => {
    resetHooks();
  });

  const group: GroupExpenseRecord = { id: 'g1', name: 'Trip', currency: 'INR' };
  const record: GroupExpenseRecord = {
    id: 'tx1',
    ownerId: 'u1',
    groupId: 'g1',
    title: 'Dinner',
    amountMinor: 10000n,
    currency: 'INR',
    occurredAt: Date.UTC(2026, 4, 10, 12),
    accountId: 'acc1',
    categoryId: 'cat-archived',
    merchant: 'Bistro',
    note: 'Nice food',
  };
  const payerRows: GroupExpenseRecord[] = [
    { id: 'p1', transactionId: 'tx1', userId: 'u1', amountMinor: 10000n },
  ];
  const participantRows: GroupExpenseRecord[] = [
    { id: 'pt1', transactionId: 'tx1', userId: 'u1', amountMinor: 5000n, method: 'equal' },
    { id: 'pt2', transactionId: 'tx1', userId: 'u-former', amountMinor: 5000n, method: 'equal' },
  ];
  const accounts: GroupExpenseRecord[] = [
    { id: 'acc1', ownerId: 'u1', currency: 'INR', name: 'Checking' },
    { id: 'acc2', ownerId: 'u1', currency: 'USD', name: 'Dollar' },
  ];
  const categories: GroupExpenseRecord[] = [
    { id: 'cat1', ownerId: 'u1', name: 'Food' },
    { id: 'cat-archived', ownerId: 'u1', name: 'Old Food', archivedAt: 100 },
  ];
  const ledger: ExpenseLedger = {
    group,
    transactions: [record],
    payers: payerRows,
    participants: participantRows,
    settlements: [],
  };

  it('hydrates Former member, defers init while waitForReady is true, preserves archived category, and handles TRANSACTION_CHANGED', async () => {
    let waitForReady = true;
    let reloadKey = 0;
    const updateGroupExpense = vi
      .fn()
      .mockRejectedValueOnce(new ConvexError({ code: 'TRANSACTION_CHANGED' }))
      .mockResolvedValueOnce({ queued: false });
    const onSaved = vi.fn();
    const onConflict = vi.fn(() => {
      reloadKey += 1;
    });

    const render = () =>
      renderHook(() =>
        useGroupExpenseEditController({
          userId: 'u1',
          record,
          group,
          members: [{ userId: 'u1', name: 'Alice' }],
          payerRows,
          participantRows,
          accounts,
          categories,
          ledger,
          recordId,
          recordIds,
          waitForReady,
          reloadKey,
          updateGroupExpense,
          onSaved,
          conflictMessage: 'Someone else changed this expense.',
          onConflict,
        }),
      );

    // While waitForReady is true, composer is not yet initialized.
    let state = render();
    expect(state.people).toEqual([
      { userId: 'u1', name: 'Alice' },
      { userId: 'u-former', name: 'Former member' },
    ]);
    expect(state.accounts.map((item) => item.id)).toEqual(['acc1']);
    expect(state.categories.map((item) => item.id)).toEqual(['cat1']);
    expect(state.composer.title).toBe('');

    // Once waitForReady flips to false, composer initializes from the record.
    waitForReady = false;
    render();
    state = render();
    expect(state.composer.title).toBe('Dinner');
    expect(state.composer.amount).toBe('100.00');
    expect(state.composer.categoryId).toBe('cat-archived');

    // Review computes impact projection and opens sheet.
    state.review();
    state = render();
    expect(state.reviewing).toBe(true);
    expect(state.impact?.status).toBe('ready');

    // First save hits TRANSACTION_CHANGED: sets inline conflict message and triggers onConflict.
    await state.save();
    state = render();
    expect(state.error).toBe('Someone else changed this expense.');
    expect(onConflict).toHaveBeenCalledTimes(1);
    expect(state.reviewing).toBe(false);

    // Second save succeeds and preserves the archived categoryId.
    await state.save();
    expect(updateGroupExpense).toHaveBeenLastCalledWith(
      expect.objectContaining({
        categoryId: 'cat-archived',
        title: 'Dinner',
        amountMinor: 10000n,
      }),
    );
    expect(onSaved).toHaveBeenCalledWith({ queued: false }, record);
  });
});

describe('useSplitExpenseCreateController', () => {
  beforeEach(() => {
    resetHooks();
  });

  it('preselects single group and account, filters categories by owner when enabled, trims title, and commits write + attachments', async () => {
    let groupId = '';
    const onGroupIdChange = vi.fn((next: string) => {
      groupId = next;
    });
    const commitWrite = vi.fn(async () => undefined);
    const commitAttachments = vi.fn(async () => undefined);
    const onSaved = vi.fn();
    let idSeq = 0;

    const groups: GroupExpenseRecord[] = [
      { id: 'g1', name: 'Flat', currency: 'INR' },
      { id: 'g2', name: 'Old', currency: 'INR', archivedAt: 10 },
    ];
    const accounts: GroupExpenseRecord[] = [
      { id: 'acc1', ownerId: 'u1', currency: 'INR', name: 'Wallet' },
    ];
    const categories: GroupExpenseRecord[] = [
      { id: 'cat1', ownerId: 'u1', name: 'Food' },
      { id: 'cat2', ownerId: 'u2', name: 'Other User Cat' },
    ];
    const members = [
      { userId: 'u1', name: 'Alice' },
      { userId: 'u2', name: 'Bob' },
    ];

    const render = (filterCategoriesByOwner: boolean, trimTitle: boolean) =>
      renderHook(() =>
        useSplitExpenseCreateController({
          userId: 'u1',
          isConnected: true,
          groupId,
          onGroupIdChange,
          group: groupId ? groups[0] : undefined,
          groups,
          members,
          accounts,
          categories,
          recordId,
          recordIds,
          createId: () => `id-${++idSeq}`,
          commitWrite,
          commitAccount: vi.fn().mockResolvedValue('quick-account'),
          commitAttachments,
          onSaved,
          filterCategoriesByOwner,
          trimTitle,
          formatError: (cause) => (cause instanceof Error ? cause.message : 'Failed'),
        }),
      );

    // First render preselects the only active group.
    let state = render(true, true);
    expect(onGroupIdChange).toHaveBeenCalledWith('g1');
    expect(state.visibleCategories.map((c) => c.id)).toEqual(['cat1']);

    // Next render with group selected initializes all participants and preselects the single account.
    state = render(false, true);
    expect(state.visibleCategories.map((c) => c.id)).toEqual(['cat1', 'cat2']);
    state = render(false, true);
    expect(state.composer.accountId).toBe('acc1');
    expect(state.composer.participantIds).toEqual(['u1', 'u2']);

    // Populate composer and save with trimTitle: true.
    state.composer.set('title', '  Groceries  ');
    state.composer.set('amount', '200');
    state = render(false, true);
    await state.save();

    expect(commitWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'group.addExpense',
        recordId: 'id-1',
        payload: expect.objectContaining({ title: 'Groceries', amountMinor: 20000n }),
      }),
      'id-2',
    );
    expect(commitAttachments).toHaveBeenCalledWith('id-1');
    expect(onSaved).toHaveBeenCalledWith({
      groupId: 'g1',
      title: 'Groceries',
      transactionId: 'id-1',
    });

    // chooseGroup resets accountId and clears error.
    state.chooseGroup('g2');
    state = render(false, true);
    expect(onGroupIdChange).toHaveBeenLastCalledWith('g2');
    expect(state.composer.accountId).toBe('');
  });
});

describe('useGroupExpenseDetailController', () => {
  beforeEach(() => {
    resetHooks();
  });

  it('derives Former member labels, deleteImpact with settled credit, history states, and runs delete callbacks', async () => {
    const group: GroupExpenseRecord = { id: 'g1', name: 'Trip', currency: 'INR' };
    const record: GroupExpenseRecord = {
      id: 'tx1',
      cloudId: 'cloud-tx1',
      groupId: 'g1',
      type: 'expense',
      status: 'posted',
      title: 'Hotel',
      amountMinor: 10000n,
      currency: 'INR',
      occurredAt: Date.UTC(2026, 4, 10, 12),
      categoryId: 'cat1',
    };
    const payerRows: GroupExpenseRecord[] = [
      { id: 'p1', transactionId: 'tx1', userId: 'u1', amountMinor: 10000n },
    ];
    const participantRows: GroupExpenseRecord[] = [
      { id: 'pt1', transactionId: 'tx1', userId: 'u1', amountMinor: 5000n, method: 'equal' },
      { id: 'pt2', transactionId: 'tx1', userId: 'u-former', amountMinor: 5000n, method: 'equal' },
    ];
    const ledger: ExpenseLedger = {
      group,
      transactions: [record],
      payers: payerRows,
      participants: participantRows,
      settlements: [
        {
          id: 's1',
          groupId: 'g1',
          fromUserId: 'u-former',
          toUserId: 'u1',
          amountMinor: 5000n,
          currency: 'INR',
        },
      ],
    };

    const deleteExpense = vi.fn(async () => ({ queued: true }));
    const onDeleted = vi.fn();
    const onDeleteError = vi.fn();

    expect(expenseCloudId(record)).toBe('cloud-tx1');

    const { screenProps, deleteImpact, remove } = renderHook(() =>
      useGroupExpenseDetailController({
        record,
        group,
        members: [{ userId: 'u1', name: 'Alice' }],
        payerRows,
        participantRows,
        categories: [{ id: 'cat1', name: 'Stay' }],
        ledger,
        isConnected: true,
        history: [
          {
            id: 'ev1',
            kind: 'expense.created',
            actorName: 'Alice',
            summary: 'Added Hotel',
            createdAt: 1000,
            balanceDeltas: { 'u-former': '-5000' },
          },
        ],
        canManage: true,
        loading: false,
        timeZone: 'UTC',
        recordId,
        recordIds,
        deleteExpense,
        onDeleted,
        onDeleteError,
        onBack: vi.fn(),
        onEdit: vi.fn(),
        onOpenGroup: vi.fn(),
      }),
    );

    expect(screenProps.category).toBe('Stay');
    expect(screenProps.shares.map((s) => s.name)).toEqual(['Alice', 'Former member']);
    expect(deleteImpact).toContain('balances change for 2 people');
    expect(deleteImpact).toContain('Former member already settled and will be owed');
    expect(screenProps.history).toEqual({
      status: 'ready',
      events: [
        expect.objectContaining({
          id: 'ev1',
          changes: [{ name: 'Former member', amountMinor: -5000n }],
        }),
      ],
    });

    await remove();
    expect(deleteExpense).toHaveBeenCalledWith(record);
    expect(onDeleted).toHaveBeenCalledWith({ queued: true });
    expect(onDeleteError).not.toHaveBeenCalled();
  });
});
