import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as splitsDomain from '@convex/splits/domain';
import * as money from '@convex/shared/money';
import * as financeUi from '@finapp/ui/finance';

const {
  useLocalSyncMock,
  useGroupRecordsMock,
  useLocalRecordsMock,
  isRangeCoveredMock,
  recordCoverageMock,
  upsertCloudPageMock,
} = vi.hoisted(() => ({
  useLocalSyncMock: vi.fn(),
  useGroupRecordsMock: vi.fn(),
  useLocalRecordsMock: vi.fn(),
  isRangeCoveredMock: vi.fn(),
  recordCoverageMock: vi.fn(),
  upsertCloudPageMock: vi.fn(),
}));

vi.mock('@/providers/LocalSyncProvider', () => ({
  useLocalSync: useLocalSyncMock,
}));

vi.mock('@/hooks/useGroupRecords', () => ({
  useGroupRecords: useGroupRecordsMock,
}));

vi.mock('@/hooks/useLocalRecords', () => ({
  useLocalRecords: useLocalRecordsMock,
}));

vi.mock('@/local/repository', () => ({
  isRangeCovered: isRangeCoveredMock,
  recordCoverage: recordCoverageMock,
  upsertCloudPage: upsertCloudPageMock,
}));

import { useGroupsOverview } from '@/hooks/useGroupsOverview';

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

describe('mobile useGroupsOverview performance and correctness', () => {
  const userId = 'user-1';
  let store: Record<string, Record<string, unknown>[]>;
  let fetchGroupRange: ReturnType<typeof vi.fn>;
  let harness: HookHarness<ReturnType<typeof useGroupsOverview>> | null = null;

  const configureStore = (
    nextStore: Record<string, Record<string, unknown>[]>,
    options: {
      isConnected?: boolean;
      groupDetails?: Record<string, unknown>;
    } = {},
  ) => {
    store = nextStore;
    fetchGroupRange = vi.fn(async () => ({
      records: {},
      transactionsDone: true,
      settlementsDone: true,
      transactionCursor: null,
      settlementCursor: null,
    }));
    useLocalSyncMock.mockReturnValue({
      userId,
      isConnected: options.isConnected ?? true,
      fetchGroupRange,
    });
    useGroupRecordsMock.mockReturnValue({
      data: store.group ?? [],
      groupDetails: options.groupDetails ?? {},
      loading: false,
      error: undefined,
    });
    useLocalRecordsMock.mockImplementation((_uid: string | null, entity: string) => ({
      data: store[entity] ?? [],
      error: undefined,
    }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    harness?.unmount();
    harness = null;
  });

  it('batches range settlement, builds ledger index once, and formats only top 8 activities', async () => {
    const groupCount = 6;
    const expensesPerGroup = 40;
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
    isRangeCoveredMock.mockResolvedValue(true);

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

    // buildGroupLedgerIndex runs once on initial load and must NOT rebuild when rangeStates settles.
    expect(buildIndexSpy).toHaveBeenCalledTimes(1);
    // formatTransactionDate runs only on the top 8 activities.
    expect(formatDateSpy).toHaveBeenCalledTimes(8);
    // formatMinor runs once per group (6), twice per currency summary (2), and once per top-8 activity (8).
    expect(formatMinorSpy).toHaveBeenCalledTimes(groupCount + 2 + 8);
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
  });

  it('preserves groupDetails roster fallback and departed member settlement labels (including memberId)', async () => {
    configureStore(
      {
        group: [
          { id: 'g-1', _id: 'g-1-cloud', cloudId: 'g-1-cloud', name: 'Trip', currency: 'USD' },
        ],
        groupMember: [
          {
            id: 'm-departed-1',
            groupId: 'g-1-cloud',
            userId: 'departed-user',
            displayName: 'Alex Former',
            deletedAt: 1_700_000_000_500,
          },
          {
            id: 'm-departed-2',
            groupId: 'g-1',
            memberId: 'departed-member-id',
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
            toUserId: 'departed-member-id',
            amountMinor: 500n,
            occurredAt: 1_700_000_001_000,
          },
        ],
      },
      {
        groupDetails: {
          'detail:g-1-cloud': {
            members: [
              { id: userId, displayName: 'Me Cloud', role: 'admin' },
              { id: 'active-cloud', displayName: 'Active Cloud', role: 'member' },
            ],
          },
        },
      },
    );
    isRangeCoveredMock.mockResolvedValue(true);

    harness = mountHook(() => useGroupsOverview());
    await harness.flush();

    const state = harness.current();
    expect(state.groups[0]!.memberCount).toBe(2);
    expect(state.groups[0]!.role).toBe('admin');
    expect(state.groups[0]!.members?.map((m) => m.name)).toEqual(['Me Cloud', 'Active Cloud']);
    expect(state.activities.map((a) => a.title)).toEqual([
      'Alex Former paid You',
      'You paid @sam_left',
    ]);
  });

  it('shows cached balances and keeps summaries and activities empty on partial-offline fallback', async () => {
    configureStore(
      {
        group: [
          { id: 'g-cached', cloudId: 'g-cached', name: 'Cached Group', currency: 'USD' },
          { id: 'g-uncached', cloudId: 'g-uncached', name: 'Uncached Group', currency: 'USD' },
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
    isRangeCoveredMock.mockImplementation(
      async (_uid: string, scope: string) => scope === 'group:g-cached',
    );

    harness = mountHook(() => useGroupsOverview());
    await harness.flush();

    const state = harness.current();
    expect(state.balancesLoading).toBe(false);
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
