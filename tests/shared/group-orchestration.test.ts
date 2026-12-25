import { beforeEach, describe, expect, it, vi } from 'vitest';

const hookState: unknown[] = [];
let hookCursor = 0;

function resetHookState() {
  hookState.length = 0;
  hookCursor = 0;
}

function renderHook<T>(render: () => T): T {
  hookCursor = 0;
  return render();
}

vi.mock('react', () => {
  const useState = <T>(initial: T | (() => T)) => {
    const index = hookCursor++;
    if (!(index in hookState)) {
      hookState[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
    }
    const setState = (next: T | ((current: T) => T)) => {
      hookState[index] =
        typeof next === 'function' ? (next as (current: T) => T)(hookState[index] as T) : next;
    };
    return [hookState[index] as T, setState] as const;
  };
  const useCallback = <T extends (...args: never[]) => unknown>(fn: T) => fn;
  const useMemo = <T>(factory: () => T, deps?: readonly unknown[]) => {
    const index = hookCursor++;
    const previous = hookState[index] as { value: T; deps?: readonly unknown[] } | undefined;
    const sameDeps =
      previous !== undefined &&
      deps !== undefined &&
      previous.deps !== undefined &&
      deps.length === previous.deps.length &&
      deps.every((dep, idx) => Object.is(dep, previous.deps![idx]));
    if (sameDeps) return previous.value;
    const value = factory();
    hookState[index] = { value, deps };
    return value;
  };
  return {
    default: { useState, useCallback, useMemo },
    useState,
    useCallback,
    useMemo,
  };
});

import {
  createGroupExpenseActions,
  type GroupExpenseActionsAdapter,
  type GroupExpenseUpdateRequest,
  type LocalRecord,
} from '../../packages/ui/src/finance/groupExpenseActions';
import {
  useLateJoiners,
  type UseLateJoinersOptions,
} from '../../packages/ui/src/finance/useLateJoiners';
import { useUndoSettlement } from '../../packages/ui/src/finance/useUndoSettlement';

function createMockAdapter(
  overrides: Partial<GroupExpenseActionsAdapter> = {},
): GroupExpenseActionsAdapter {
  return {
    getMappedCloudId: vi.fn(async () => null),
    listOutbox: vi.fn(async () => []),
    readLocal: vi.fn(async () => []),
    commitLocalWrite: vi.fn(async () => 'queued-id'),
    randomUUID: vi.fn(() => 'uuid-123'),
    mutateUpdateExpense: vi.fn(async () => undefined),
    mutateDeleteExpense: vi.fn(async () => undefined),
    ...overrides,
  };
}

function sampleUpdateRequest(
  overrides: Partial<GroupExpenseUpdateRequest> = {},
): GroupExpenseUpdateRequest {
  return {
    transaction: {
      id: 'local-tx-1',
      cloudId: 'cloud-tx-1',
      accountId: 'local-acc-1',
      ownerId: 'u1',
      version: 2,
    },
    payerRows: [{ transactionId: 'local-tx-1', userId: 'u1', amountMinor: 2000n }],
    participantRows: [
      { transactionId: 'local-tx-1', userId: 'u1', amountMinor: 1000n, method: 'equal' },
      { transactionId: 'local-tx-1', userId: 'u2', amountMinor: 1000n, method: 'equal' },
    ],
    account: { id: 'local-acc-1', cloudId: 'cloud-acc-1' },
    category: { id: 'local-cat-1', cloudId: 'cloud-cat-1' },
    title: 'Dinner',
    amountMinor: 2000n,
    currency: 'USD',
    occurredAt: 1_700_000_000_000,
    participants: [
      { userId: 'u1', amountMinor: 1000n, method: 'equal' },
      { userId: 'u2', amountMinor: 1000n, method: 'equal' },
    ],
    payers: [{ userId: 'u1', amountMinor: 2000n }],
    ...overrides,
  };
}

describe('createGroupExpenseActions', () => {
  it('sends updateGroupExpense directly when online with no pending writes', async () => {
    const adapter = createMockAdapter();
    const actions = createGroupExpenseActions(adapter);
    const refresh = vi.fn();

    const result = await actions.updateGroupExpense(
      { userId: 'u1', online: true, refresh },
      sampleUpdateRequest(),
    );

    expect(result).toEqual({ queued: false });
    expect(adapter.mutateUpdateExpense).toHaveBeenCalledTimes(1);
    expect(adapter.mutateUpdateExpense).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', online: true }),
      expect.objectContaining({
        transactionId: 'cloud-tx-1',
        accountId: 'cloud-acc-1',
        categoryId: 'cloud-cat-1',
        clientMutationId: 'uuid-123',
        expectedVersion: 2,
      }),
    );
    expect(adapter.commitLocalWrite).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('falls back to local outbox when pending writes exist for the transaction', async () => {
    const adapter = createMockAdapter({
      listOutbox: vi.fn(async () => [
        { entityType: 'transaction', recordId: 'local-tx-1', status: 'pending' },
      ]),
    });
    const actions = createGroupExpenseActions(adapter);
    const refresh = vi.fn();

    const result = await actions.updateGroupExpense(
      { userId: 'u1', online: true, refresh },
      sampleUpdateRequest(),
    );

    expect(result).toEqual({ queued: true });
    expect(adapter.mutateUpdateExpense).not.toHaveBeenCalled();
    expect(adapter.commitLocalWrite).toHaveBeenCalledWith(
      'u1',
      'transaction',
      'group.updateExpense',
      expect.objectContaining({ id: 'local-tx-1', title: 'Dinner' }),
      expect.objectContaining({ transactionId: 'local-tx-1' }),
      expect.objectContaining({ recordId: 'local-tx-1' }),
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it('sends deleteGroupExpense directly when online and resolves mapped cloud id', async () => {
    const adapter = createMockAdapter({
      getMappedCloudId: vi.fn(async (_userId, entity, localId) =>
        entity === 'transaction' && localId === 'local-tx-2' ? 'mapped-cloud-tx-2' : null,
      ),
      listOutbox: vi.fn(async () => [
        { entityType: 'transaction', recordId: 'local-tx-2', status: 'synced' },
      ]),
    });
    const actions = createGroupExpenseActions(adapter);
    const refresh = vi.fn();

    const result = await actions.deleteGroupExpense(
      { userId: 'u1', online: true, refresh },
      { id: 'local-tx-2', version: 3 },
    );

    expect(result).toEqual({ queued: false });
    expect(adapter.mutateDeleteExpense).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', online: true }),
      expect.objectContaining({
        transactionId: 'mapped-cloud-tx-2',
        expectedVersion: 3,
        clientMutationId: 'uuid-123',
      }),
    );
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('queues deleteGroupExpense when offline or cloud id is missing', async () => {
    const adapter = createMockAdapter();
    const actions = createGroupExpenseActions(adapter);
    const refresh = vi.fn();

    const offlineResult = await actions.deleteGroupExpense(
      { userId: 'u1', online: false, refresh },
      { id: 'local-tx-3', cloudId: 'cloud-tx-3' },
    );
    const unsyncedResult = await actions.deleteGroupExpense(
      { userId: 'u1', online: true, refresh },
      { id: 'local-tx-4' },
    );

    expect(offlineResult).toEqual({ queued: true });
    expect(unsyncedResult).toEqual({ queued: true });
    expect(adapter.mutateDeleteExpense).not.toHaveBeenCalled();
    expect(adapter.commitLocalWrite).toHaveBeenCalledTimes(2);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('throws SETTLEMENT_NOT_FOUND when settlement id cannot be found locally', async () => {
    const adapter = createMockAdapter({
      readLocal: vi.fn(async () => [{ id: 's-other', cloudId: 'cloud-s-other' }]),
    });
    const actions = createGroupExpenseActions(adapter);

    await expect(
      actions.removeSettlement({ userId: 'u1', online: true, refresh: vi.fn() }, 'missing-id'),
    ).rejects.toThrow('SETTLEMENT_NOT_FOUND');
    expect(adapter.commitLocalWrite).not.toHaveBeenCalled();
  });

  it('returns queued: false for already-deleted settlements and refreshes only synced ones online', async () => {
    const syncedSettlement: LocalRecord = { id: 's-1', cloudId: 'cloud-s-1' };
    const localOnlySettlement: LocalRecord = { id: 's-2' };
    const deletedSettlement: LocalRecord = { id: 's-3', deletedAt: 1234 };
    const adapter = createMockAdapter({
      readLocal: vi.fn(async () => [syncedSettlement, localOnlySettlement, deletedSettlement]),
    });
    const actions = createGroupExpenseActions(adapter);
    const refresh = vi.fn();

    expect(await actions.removeSettlement({ userId: 'u1', online: true, refresh }, 's-3')).toEqual({
      queued: false,
    });
    expect(adapter.commitLocalWrite).not.toHaveBeenCalled();

    expect(
      await actions.removeSettlement({ userId: 'u1', online: true, refresh }, 'cloud-s-1'),
    ).toEqual({ queued: true });
    expect(refresh).toHaveBeenCalledTimes(1);

    expect(
      await actions.removeSettlement({ userId: 'u1', online: true, refresh }, localOnlySettlement),
    ).toEqual({ queued: true });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('useLateJoiners', () => {
  beforeEach(() => {
    resetHookState();
  });

  function baseLateJoinerOptions(
    overrides: Partial<UseLateJoinersOptions> = {},
  ): UseLateJoinersOptions {
    return {
      cloudGroupId: 'cloud-group-1',
      currency: 'USD',
      expenses: [
        {
          id: 'exp-1',
          cloudId: 'cloud-exp-1',
          title: 'Hotel',
          amountMinor: 10_000n,
          occurredAt: 1_000,
          ownerId: 'u1',
        },
        {
          id: 'exp-2',
          cloudId: 'cloud-exp-2',
          title: 'Flights',
          amountMinor: 20_000n,
          occurredAt: 2_000,
          ownerId: 'u1',
        },
      ],
      participants: [
        { transactionId: 'exp-1', userId: 'u1', amountMinor: 10_000n, method: 'equal' },
        { transactionId: 'exp-2', userId: 'u1', amountMinor: 20_000n, method: 'equal' },
      ],
      members: [
        { userId: 'u1', name: 'Alice', joinedAt: 500 },
        { userId: 'u2', name: 'Bob', joinedAt: 5_000 },
      ],
      meId: 'u1',
      isAdmin: true,
      isConnected: true,
      recordId: (record) => String(record.id ?? ''),
      recordIds: (record) =>
        [record.id, record.cloudId].filter((value): value is string => typeof value === 'string'),
      addMembers: vi.fn(async () => 2),
      onSuccess: vi.fn(),
      ...overrides,
    };
  }

  it('confirms late joiner inclusion online, notifies success, and closes the sheet', async () => {
    const addMembers = vi.fn(async () => 2);
    const onSuccess = vi.fn();
    const options = baseLateJoinerOptions({ addMembers, onSuccess });

    let state = renderHook(() => useLateJoiners(options));
    expect(state.banners).toEqual([{ userId: 'u2', name: 'Bob', missedCount: 2 }]);
    expect(state.sheet.visible).toBe(false);

    state.open('u2');
    state = renderHook(() => useLateJoiners(options));
    expect(state.sheet.visible).toBe(true);
    expect(state.sheet.memberName).toBe('Bob');

    state.sheet.onConfirm(['exp-1', 'exp-2']);
    await vi.waitFor(() => expect(addMembers).toHaveBeenCalledTimes(1));

    expect(addMembers).toHaveBeenCalledWith({
      groupId: 'cloud-group-1',
      expenseIds: ['cloud-exp-2', 'cloud-exp-1'],
      userIds: ['u2'],
    });
    expect(onSuccess).toHaveBeenCalledWith('Bob added to 2 expenses', {
      description: 'Shares were recomputed for everyone on those expenses.',
    });

    state = renderHook(() => useLateJoiners(options));
    expect(state.sheet.visible).toBe(false);
    expect(state.sheet.busy).toBe(false);
  });

  it('uses singular toast copy when 1 expense is updated and surfaces offline/mutation errors', async () => {
    const addMembers = vi.fn(async () => 1);
    const onSuccess = vi.fn();

    const offlineOptions = baseLateJoinerOptions({ isConnected: false, addMembers, onSuccess });
    let state = renderHook(() => useLateJoiners(offlineOptions));
    state.open('u2');
    state = renderHook(() => useLateJoiners(offlineOptions));
    state.sheet.onConfirm(['exp-1']);
    state = renderHook(() => useLateJoiners(offlineOptions));
    expect(state.sheet.error).toBe('You are offline. Reconnect to update past expenses.');
    expect(addMembers).not.toHaveBeenCalled();

    const onlineOptions = baseLateJoinerOptions({ addMembers, onSuccess });
    state = renderHook(() => useLateJoiners(onlineOptions));
    state.sheet.onConfirm(['exp-1']);
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onSuccess).toHaveBeenCalledWith('Bob added to 1 expense', {
      description: 'Shares were recomputed for everyone on those expenses.',
    });

    const failingOptions = baseLateJoinerOptions({
      addMembers: vi.fn(async () => {
        throw new Error('SETTLEMENT_CONFLICT');
      }),
    });
    state = renderHook(() => useLateJoiners(failingOptions));
    state.open('u2');
    state = renderHook(() => useLateJoiners(failingOptions));
    state.sheet.onConfirm(['exp-1']);
    await vi.waitFor(() => {
      state = renderHook(() => useLateJoiners(failingOptions));
      expect(state.sheet.error).toBe('Could not update those expenses.');
    });
  });

  it('skips late-joiner computation when enabled is false and reuses memoized outputs across re-renders', () => {
    const recordIds = vi.fn((record: Record<string, unknown>) =>
      [record.id, record.cloudId].filter((value): value is string => typeof value === 'string'),
    );
    const disabledOptions = baseLateJoinerOptions({ enabled: false, recordIds });
    const disabledState = renderHook(() => useLateJoiners(disabledOptions));
    expect(disabledState.joins).toEqual([]);
    expect(disabledState.banners).toEqual([]);
    expect(disabledState.sheet.visible).toBe(false);
    expect(disabledState.sheet.expenses).toEqual([]);
    expect(recordIds).not.toHaveBeenCalled();

    resetHookState();
    const activeRecordIds = vi.fn((record: Record<string, unknown>) =>
      [record.id, record.id, record.cloudId].filter(
        (value): value is string => typeof value === 'string',
      ),
    );
    const options = baseLateJoinerOptions({
      recordIds: activeRecordIds,
      participants: [
        { transactionId: 'exp-1', userId: 'u1', amountMinor: 10_000n, method: 'equal' },
        { transactionId: 'cloud-exp-2', userId: 'u1', amountMinor: 20_000n, method: 'equal' },
      ],
    });
    const first = renderHook(() => useLateJoiners(options));
    expect(activeRecordIds).toHaveBeenCalledTimes(2);
    expect(first.banners).toEqual([{ userId: 'u2', name: 'Bob', missedCount: 2 }]);

    const second = renderHook(() => useLateJoiners(options));
    expect(activeRecordIds).toHaveBeenCalledTimes(2);
    expect(second.banners).toBe(first.banners);
    expect(second.joins).toBe(first.joins);

    second.open('u2');
    const opened = renderHook(() => useLateJoiners(options));
    expect(opened.sheet.visible).toBe(true);
    expect(opened.sheet.expenses.map((expense) => [expense.id, expense.preview])).toEqual([
      ['exp-2', { eligible: true, beforeMinor: 20_000n, afterMinor: 10_000n, participantCount: 2 }],
      ['exp-1', { eligible: true, beforeMinor: 10_000n, afterMinor: 5_000n, participantCount: 2 }],
    ]);
  });
});

describe('useUndoSettlement', () => {
  beforeEach(() => {
    resetHookState();
  });

  it('returns false when userId or localIds are missing', async () => {
    const removeSettlement = vi.fn(async () => ({ queued: false }));
    const toast = { info: vi.fn(), error: vi.fn() };

    const undoWithoutUser = renderHook(() =>
      useUndoSettlement({ userId: null, removeSettlement, toast }),
    );
    expect(await undoWithoutUser(['s-1'])).toBe(false);

    const undoEmpty = renderHook(() =>
      useUndoSettlement({ userId: 'u1', removeSettlement, toast }),
    );
    expect(await undoEmpty([])).toBe(false);
    expect(removeSettlement).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('runs removeSettlement sequentially and emits singular/plural queued and online toasts', async () => {
    const order: string[] = [];
    const removeSettlement = vi.fn(async (id: string) => {
      order.push(id);
      return { queued: id === 's-2' };
    });
    const toast = { info: vi.fn(), error: vi.fn() };

    const undo = renderHook(() => useUndoSettlement({ userId: 'u1', removeSettlement, toast }));

    expect(await undo(['s-1'])).toBe(true);
    expect(toast.info).toHaveBeenLastCalledWith('Payment undone', {
      description: 'The balance is open again.',
    });

    expect(await undo(['s-1', 's-2'])).toBe(true);
    expect(order).toEqual(['s-1', 's-1', 's-2']);
    expect(toast.info).toHaveBeenLastCalledWith('Payments undone', {
      description: 'Undone on this device. It syncs when you are back online.',
    });
  });

  it('shows error toast and returns false when removeSettlement throws', async () => {
    const removeSettlement = vi.fn(async () => {
      throw new Error('SETTLEMENT_NOT_FOUND');
    });
    const toast = { info: vi.fn(), error: vi.fn() };

    const undo = renderHook(() => useUndoSettlement({ userId: 'u1', removeSettlement, toast }));
    expect(await undo(['missing'])).toBe(false);
    expect(toast.error).toHaveBeenCalledWith('Could not undo the payment', {
      description: 'Try again.',
    });
  });
});
