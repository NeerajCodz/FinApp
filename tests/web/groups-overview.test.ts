import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as splitsDomain from '@convex/splits/domain';
import * as money from '@convex/shared/money';
import * as financeUi from '@finapp/ui/finance';

const {
  useQueryMock,
  useBrowserSyncMock,
  useLocalRecordsMock,
  isGroupRangeCoveredMock,
  readLocalMock,
} = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  useBrowserSyncMock: vi.fn(),
  useLocalRecordsMock: vi.fn(),
  isGroupRangeCoveredMock: vi.fn(),
  readLocalMock: vi.fn(),
}));

vi.mock('convex/react', () => ({
  useQuery: useQueryMock,
}));

vi.mock('@/lib/offline/BrowserSyncProvider', () => ({
  useBrowserSync: useBrowserSyncMock,
}));

vi.mock('@/lib/offline/hooks', () => ({
  useLocalRecords: useLocalRecordsMock,
}));

vi.mock('@/lib/offline/repository', () => ({
  isGroupRangeCovered: isGroupRangeCoveredMock,
  readLocal: readLocalMock,
}));

import { useGroupsOverview } from '@/lib/groups/useGroupsOverview';

type HookHarness<T> = {
  current: () => T;
  rerender: () => void;
  flush: (rounds?: number) => Promise<void>;
  unmount: () => void;
  renderCount: () => number;
};

function depsChanged(prev: readonly unknown[] | undefined, next: readonly unknown[] | undefined) {
  if (!prev || !next || prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

function mountHook<T>(renderCallback: () => T): HookHarness<T> {
  const slots: unknown[] = [];
  const effectSlots = new Map<
    number,
    { deps?: readonly unknown[]; cleanup?: void | (() => void) }
  >();
  let pendingEffects: Array<{ index: number; effect: () => void | (() => void) }> = [];
  let cursor = 0;
  let result!: T;
  let renders = 0;
  let scheduled = false;
  let mounted = true;

  const scheduleRender = () => {
    if (scheduled || !mounted) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (mounted) render();
    });
  };

  const spies = [
    vi.spyOn(React, 'useState').mockImplementation(((initial?: unknown) => {
      const idx = cursor++;
      if (!(idx in slots)) {
        slots[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      const setState = (next: unknown) => {
        const prev = slots[idx];
        const value = typeof next === 'function' ? (next as (p: unknown) => unknown)(prev) : next;
        if (!Object.is(prev, value)) {
          slots[idx] = value;
          scheduleRender();
        }
      };
      return [slots[idx], setState] as [never, never];
    }) as typeof React.useState),
    vi.spyOn(React, 'useRef').mockImplementation(((initial: unknown) => {
      const idx = cursor++;
      if (!(idx in slots)) {
        slots[idx] = { current: initial };
      }
      return slots[idx] as React.RefObject<never>;
    }) as typeof React.useRef),
    vi.spyOn(React, 'useMemo').mockImplementation(((
      factory: () => unknown,
      deps?: readonly unknown[],
    ) => {
      const idx = cursor++;
      const existing = slots[idx] as { value: unknown; deps?: readonly unknown[] } | undefined;
      if (!existing || depsChanged(existing.deps, deps)) {
        const value = factory();
        slots[idx] = { value, deps };
        return value;
      }
      return existing.value;
    }) as typeof React.useMemo),
    vi.spyOn(React, 'useEffect').mockImplementation(((
      effect: () => void | (() => void),
      deps?: readonly unknown[],
    ) => {
      const idx = cursor++;
      const existing = effectSlots.get(idx);
      if (!existing || depsChanged(existing.deps, deps)) {
        effectSlots.set(idx, { deps, cleanup: existing?.cleanup });
        pendingEffects.push({ index: idx, effect });
      }
    }) as typeof React.useEffect),
  ];

  const render = () => {
    cursor = 0;
    pendingEffects = [];
    renders += 1;
    result = renderCallback();
    const toRun = pendingEffects;
    pendingEffects = [];
    for (const { index, effect } of toRun) {
      const slot = effectSlots.get(index);
      if (typeof slot?.cleanup === 'function') slot.cleanup();
      const cleanup = effect();
      effectSlots.set(index, { deps: slot?.deps, cleanup });
    }
  };

  render();

  return {
    current: () => result,
    rerender: () => render(),
    flush: async (rounds = 8) => {
      for (let i = 0; i < rounds; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    },
    unmount: () => {
      mounted = false;
      for (const slot of effectSlots.values()) {
        if (typeof slot.cleanup === 'function') slot.cleanup();
      }
      for (const spy of spies) spy.mockRestore();
    },
    renderCount: () => renders,
  };
}

describe('web useGroupsOverview performance and correctness', () => {
  const userId = 'user-1';
  let store: Record<string, Record<string, unknown>[]>;
  let fetchGroupRange: ReturnType<typeof vi.fn>;
  let harness: HookHarness<ReturnType<typeof useGroupsOverview>> | null = null;

  const configureStore = (
    nextStore: Record<string, Record<string, unknown>[]>,
    options: { isConnected?: boolean } = {},
  ) => {
    store = nextStore;
    fetchGroupRange = vi.fn(async () => {});
    useBrowserSyncMock.mockReturnValue({
      userId,
      isConnected: options.isConnected ?? true,
      fetchGroupRange,
    });
    useQueryMock.mockReturnValue([]);
    useLocalRecordsMock.mockImplementation((entity: string) => ({
      records: store[entity] ?? [],
      loading: false,
      error: undefined,
    }));
    readLocalMock.mockImplementation(async (_uid: string, entity: string) => store[entity] ?? []);
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    harness?.unmount();
    harness = null;
  });

  it('batches range checks, reads local tables exactly 4 times, builds ledger index once, and formats only top 8 activities', async () => {
    const groupCount = 6;
    const expensesPerGroup = 40; // 240 expenses + 12 settlements = 252 historical activities
    const groups: Record<string, unknown>[] = [];
    const members: Record<string, unknown>[] = [];
    const transactions: Record<string, unknown>[] = [];
    const payers: Record<string, unknown>[] = [];
    const participants: Record<string, unknown>[] = [];
    const settlements: Record<string, unknown>[] = [];

    for (let g = 0; g < groupCount; g += 1) {
      const localId = `g-local-${g}`;
      const cloudId = `g-cloud-${g}`;
      groups.push({ id: localId, _id: cloudId, cloudId, name: `Group ${g}`, currency: 'USD' });
      members.push(
        { id: `m-${g}-1`, groupId: localId, userId, displayName: 'Me', role: 'owner' },
        { id: `m-${g}-2`, groupId: cloudId, userId: `friend-${g}`, displayName: `Friend ${g}` },
      );
      for (let e = 0; e < expensesPerGroup; e += 1) {
        const idx = g * expensesPerGroup + e;
        const txId = `tx-${idx}`;
        transactions.push({
          id: txId,
          groupId: e % 2 === 0 ? localId : cloudId,
          type: 'expense',
          status: 'posted',
          currency: 'USD',
          amountMinor: 200n,
          occurredAt: 1_700_000_000_000 + idx * 1_000,
          hasTime: false,
          title: `Expense ${idx}`,
        });
        payers.push({ id: `p-${idx}`, transactionId: txId, userId, amountMinor: 200n });
        participants.push(
          { id: `r-${idx}-1`, transactionId: txId, userId, amountMinor: 100n },
          { id: `r-${idx}-2`, transactionId: txId, userId: `friend-${g}`, amountMinor: 100n },
        );
      }
      settlements.push(
        {
          id: `s-${g}-a`,
          groupId: cloudId,
          currency: 'USD',
          fromUserId: `friend-${g}`,
          toUserId: userId,
          amountMinor: 50n,
          occurredAt: 1_700_000_000_000 + g * 500,
        },
        {
          id: `s-${g}-b`,
          groupId: localId,
          currency: 'USD',
          fromUserId: `friend-${g}`,
          toUserId: userId,
          amountMinor: 50n,
          occurredAt: 1_700_001_000_000 + g * 1_000,
        },
      );
    }

    configureStore({
      group: groups,
      groupMember: members,
      transaction: transactions,
      expensePayer: payers,
      expenseParticipant: participants,
      settlement: settlements,
    });
    isGroupRangeCoveredMock.mockResolvedValue(true);

    const buildIndexSpy = vi.spyOn(splitsDomain, 'buildGroupLedgerIndex');
    const formatMinorSpy = vi.spyOn(money, 'formatMinor');
    const formatDateSpy = vi.spyOn(financeUi, 'formatTransactionDate');

    harness = mountHook(() => useGroupsOverview());
    await harness.flush();

    const state = harness.current();
    expect(state.balancesLoading).toBe(false);
    expect(state.groups).toHaveLength(groupCount);
    expect(state.summaries).toEqual([{ currency: 'USD', owed: '$234', owing: '$0' }]);
    expect(state.activities).toHaveLength(8);

    // readLocal must be invoked once per table (4 total), not 4 * groupCount (24).
    expect(readLocalMock).toHaveBeenCalledTimes(4);
    // buildGroupLedgerIndex must run once for the settled dataset, not once per group.
    expect(buildIndexSpy).toHaveBeenCalledTimes(1);
    // formatTransactionDate must run only for the top 8 returned activity rows.
    expect(formatDateSpy).toHaveBeenCalledTimes(8);
    // formatMinor runs once per group (6), twice per currency summary (2), and once per top-8 activity (8) = 16.
    expect(formatMinorSpy).toHaveBeenCalledTimes(groupCount + 2 + 8);

    // Top 8 activities must be sorted by occurredAt descending:
    // The 6 recent settlements (1_700_001_000_000 + 5000..0) followed by the 2 newest expenses (tx-239, tx-238).
    expect(state.activities.map((activity) => activity.id)).toEqual([
      'settlement:s-5-b',
      'settlement:s-4-b',
      'settlement:s-3-b',
      'settlement:s-2-b',
      'settlement:s-1-b',
      'settlement:s-0-b',
      'expense:tx-239',
      'expense:tx-238',
    ]);
    // Duplicate alias (_id === cloudId) must not double-count active members.
    expect(state.groups[0]!.memberCount).toBe(2);
  });

  it('resolves departed member names in settlement activities while excluding them from active rosters', async () => {
    configureStore({
      group: [{ id: 'g-1', _id: 'g-1-cloud', name: 'Trip', currency: 'USD' }],
      groupMember: [
        { id: 'm-1', groupId: 'g-1', userId, displayName: 'Me', role: 'owner' },
        {
          id: 'm-2',
          groupId: 'g-1-cloud',
          userId: 'departed-user',
          displayName: 'Alex Former',
          deletedAt: 1_700_000_000_500,
        },
        {
          id: 'm-3',
          groupId: 'g-1',
          userId: 'departed-handle',
          username: 'sam_left',
          deletedAt: 1_700_000_000_600,
        },
      ],
      transaction: [],
      expensePayer: [],
      expenseParticipant: [],
      settlement: [
        {
          id: 's-1',
          groupId: 'g-1-cloud',
          currency: 'USD',
          fromUserId: 'departed-user',
          toUserId: userId,
          amountMinor: 1500n,
          occurredAt: 1_700_000_002_000,
        },
        {
          id: 's-2',
          groupId: 'g-1',
          currency: 'USD',
          fromUserId: userId,
          toUserId: 'departed-handle',
          amountMinor: 500n,
          occurredAt: 1_700_000_001_000,
        },
      ],
    });
    isGroupRangeCoveredMock.mockResolvedValue(true);

    harness = mountHook(() => useGroupsOverview());
    await harness.flush();

    const state = harness.current();
    expect(state.groups[0]!.memberCount).toBe(1);
    expect(state.groups[0]!.members?.map((m) => m.name)).toEqual(['Me']);
    expect(state.activities.map((a) => a.title)).toEqual([
      'Alex Former paid You',
      'You paid @sam_left',
    ]);
  });

  it('shows cached group balances and keeps summaries and activities empty on partial-offline fallback', async () => {
    configureStore(
      {
        group: [
          { id: 'g-cached', name: 'Cached Group', currency: 'USD' },
          { id: 'g-uncached', name: 'Uncached Group', currency: 'USD' },
        ],
        groupMember: [
          { id: 'm-1', groupId: 'g-cached', userId, displayName: 'Me' },
          { id: 'm-2', groupId: 'g-uncached', userId, displayName: 'Me' },
        ],
        transaction: [
          {
            id: 'tx-1',
            groupId: 'g-cached',
            type: 'expense',
            status: 'posted',
            currency: 'USD',
            amountMinor: 2000n,
            occurredAt: 1_700_000_001_000,
            title: 'Dinner',
          },
        ],
        expensePayer: [{ id: 'p-1', transactionId: 'tx-1', userId, amountMinor: 2000n }],
        expenseParticipant: [
          { id: 'r-1', transactionId: 'tx-1', userId, amountMinor: 1000n },
          { id: 'r-2', transactionId: 'tx-1', userId: 'friend-1', amountMinor: 1000n },
        ],
        settlement: [],
      },
      { isConnected: false },
    );
    isGroupRangeCoveredMock.mockImplementation(
      async (_uid: string, groupId: string) => groupId === 'g-cached',
    );

    harness = mountHook(() => useGroupsOverview());
    await harness.flush();

    const state = harness.current();
    expect(state.balancesLoading).toBe(false);
    expect(readLocalMock).toHaveBeenCalledTimes(4);
    expect(state.groups).toEqual([
      expect.objectContaining({
        id: 'g-cached',
        balance: '$10',
        balanceMeaning: 'Owed to you',
      }),
      expect.objectContaining({
        id: 'g-uncached',
        balance: 'Unavailable',
        balanceMeaning: 'Complete balance unavailable',
      }),
    ]);
    expect(state.summaries).toEqual([]);
    expect(state.activities).toEqual([]);
  });
});
