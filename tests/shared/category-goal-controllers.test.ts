import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CATEGORY_ICON_ERROR,
  buildCategoryCreateWrite,
  buildCategoryEditWrites,
  computeCategoryMonthlySpentMinor,
  formatCategoryLimitInput,
  validateCategoryIcon,
  type CategoryRecord,
  type CategoryTransactionRecord,
} from '../../packages/ui/src/finance/categoryForm';
import {
  activeGoalAccounts,
  buildGoalArchiveWrite,
  buildGoalContributionCreateWrite,
  buildGoalContributionRemoveWrite,
  buildGoalContributionUpdateWrite,
  buildGoalCreateWrite,
  buildGoalEditorInitial,
  buildGoalInitialContributionWrite,
  buildGoalUpdateWrite,
  deriveGoalHistory,
  formatGoalReminderLabel,
  type GoalAccountRecord,
  type GoalRecord,
} from '../../packages/ui/src/finance/goalForm';
import { useCategoryCreateController } from '../../packages/ui/src/finance/useCategoryCreateController';
import { useCategoryEditController } from '../../packages/ui/src/finance/useCategoryEditController';
import { useGoalCreateController } from '../../packages/ui/src/finance/useGoalCreateController';
import { useGoalEditController } from '../../packages/ui/src/finance/useGoalEditController';

/** Minimal synchronous hook harness for testing React controller hooks in Vitest's node environment. */
function mountHook<T>(useHook: () => T) {
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const effectDeps: (readonly unknown[] | undefined)[] = [];
  let stateIndex = 0;
  let refIndex = 0;
  let effectIndex = 0;
  let latest!: T;

  const useStateSpy = vi.spyOn(React, 'useState').mockImplementation((initial?: unknown) => {
    const index = stateIndex++;
    if (!(index in states)) {
      states[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      states[index] =
        typeof next === 'function' ? (next as (prev: unknown) => unknown)(states[index]) : next;
    };
    return [states[index], setState] as [unknown, React.Dispatch<React.SetStateAction<unknown>>];
  });
  const useRefSpy = vi.spyOn(React, 'useRef').mockImplementation((initial?: unknown) => {
    const index = refIndex++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index] as React.RefObject<unknown>;
  });
  const useEffectSpy = vi
    .spyOn(React, 'useEffect')
    .mockImplementation((effect: React.EffectCallback, deps?: React.DependencyList) => {
      const index = effectIndex++;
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
    });

  const RenderHook = () => {
    stateIndex = 0;
    refIndex = 0;
    effectIndex = 0;
    latest = useHook();
    return latest;
  };
  RenderHook();

  return {
    get current() {
      return latest;
    },
    rerender: RenderHook,
    unmount() {
      useStateSpy.mockRestore();
      useRefSpy.mockRestore();
      useEffectSpy.mockRestore();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('categoryForm domain logic', () => {
  it('computes monthly spentMinor net of posted refunds in the active UTC month', () => {
    const now = new Date(Date.UTC(2026, 4, 15, 12, 0, 0));
    const category: CategoryRecord = { id: 'local-cat-1', _id: 'cat-1', cloudId: 'cloud-cat-1' };
    const transactions: CategoryTransactionRecord[] = [
      // Included: posted expense matching id
      {
        ownerId: 'u1',
        categoryId: 'local-cat-1',
        status: 'posted',
        type: 'expense',
        currency: 'INR',
        occurredAt: Date.UTC(2026, 4, 1, 0, 0, 0),
        amountMinor: 50000n,
      },
      // Included: posted refund matching cloudId -> subtracted
      {
        ownerId: 'u1',
        categoryId: 'cloud-cat-1',
        status: 'posted',
        type: 'refund',
        currency: 'INR',
        occurredAt: Date.UTC(2026, 4, 10, 9, 0, 0),
        amountMinor: 12500n,
      },
      // Excluded: pending refund
      {
        ownerId: 'u1',
        categoryId: 'cat-1',
        status: 'pending',
        type: 'refund',
        currency: 'INR',
        occurredAt: Date.UTC(2026, 4, 11, 0, 0, 0),
        amountMinor: 5000n,
      },
      // Excluded: deleted expense
      {
        ownerId: 'u1',
        categoryId: 'cat-1',
        status: 'posted',
        deletedAt: Date.UTC(2026, 4, 12, 0, 0, 0),
        type: 'expense',
        currency: 'INR',
        occurredAt: Date.UTC(2026, 4, 12, 0, 0, 0),
        amountMinor: 9000n,
      },
      // Excluded: different currency
      {
        ownerId: 'u1',
        categoryId: 'cat-1',
        status: 'posted',
        type: 'expense',
        currency: 'USD',
        occurredAt: Date.UTC(2026, 4, 12, 0, 0, 0),
        amountMinor: 1000n,
      },
      // Excluded: previous month and next month boundary
      {
        ownerId: 'u1',
        categoryId: 'cat-1',
        status: 'posted',
        type: 'expense',
        currency: 'INR',
        occurredAt: Date.UTC(2026, 3, 30, 23, 59, 59),
        amountMinor: 4000n,
      },
      {
        ownerId: 'u1',
        categoryId: 'cat-1',
        status: 'posted',
        type: 'expense',
        currency: 'INR',
        occurredAt: Date.UTC(2026, 5, 1, 0, 0, 0),
        amountMinor: 4000n,
      },
      // Excluded: different owner
      {
        ownerId: 'u2',
        categoryId: 'cat-1',
        status: 'posted',
        type: 'expense',
        currency: 'INR',
        occurredAt: Date.UTC(2026, 4, 5, 0, 0, 0),
        amountMinor: 7000n,
      },
    ];

    expect(
      computeCategoryMonthlySpentMinor(transactions, {
        category,
        currency: 'INR',
        userId: 'u1',
        now,
      }),
    ).toBe(37500n);
  });

  it('enforces the 1 to 32 character category icon rule for create and edit', () => {
    expect(() => validateCategoryIcon(undefined)).not.toThrow();
    expect(() => validateCategoryIcon('🍔')).not.toThrow();
    expect(() => validateCategoryIcon('a'.repeat(32))).not.toThrow();
    expect(() => validateCategoryIcon('')).toThrow(CATEGORY_ICON_ERROR);
    expect(() => validateCategoryIcon('a'.repeat(33))).toThrow(CATEGORY_ICON_ERROR);

    expect(() =>
      buildCategoryCreateWrite({
        userId: 'u1',
        name: 'Food',
        icon: '',
        kind: 'expense',
        notes: '',
        limitValue: '',
        alertValue: '',
        currency: 'INR',
      }),
    ).toThrow(CATEGORY_ICON_ERROR);

    expect(() =>
      buildCategoryEditWrites({
        category: { id: 'c1', name: 'Food', kind: 'expense' },
        name: 'Food',
        icon: 'x'.repeat(33),
        kind: 'expense',
        notes: '',
        limitValue: '',
        alertValue: '',
        currency: 'INR',
      }),
    ).toThrow(CATEGORY_ICON_ERROR);
  });

  it('validates positive limits and alert levels from 1 to 100', () => {
    expect(() =>
      buildCategoryCreateWrite({
        userId: 'u1',
        name: 'Dining',
        kind: 'expense',
        notes: '',
        limitValue: '0',
        alertValue: '',
        currency: 'INR',
      }),
    ).toThrow('Enter a positive monthly limit.');

    expect(() =>
      buildCategoryCreateWrite({
        userId: 'u1',
        name: 'Dining',
        kind: 'expense',
        notes: '',
        limitValue: '500',
        alertValue: '101',
        currency: 'INR',
      }),
    ).toThrow('Enter an alert level from 1 to 100%.');

    expect(formatCategoryLimitInput(12550n, 'USD')).toBe('125.50');
    expect(formatCategoryLimitInput(500n, 'JPY')).toBe('500');
  });

  it('builds the exact five-step category edit write sequence and dependencies', () => {
    const steps = buildCategoryEditWrites({
      category: {
        id: 'local-cat-1',
        name: 'Old Name',
        icon: '🍕',
        kind: 'expense',
        updatedAt: 1000,
      },
      profile: { id: 'prof-1', defaultCurrency: 'USD' },
      name: ' New Name ',
      icon: '🥗',
      kind: 'income',
      color: '#10b981',
      notes: ' Weekly budget ',
      limitValue: '250',
      alertValue: '80',
      currency: 'USD',
      defaultDraft: true,
    });

    expect(steps.map((s) => s.operation)).toEqual([
      'category.rename',
      'category.setIcon',
      'category.setPreferences',
      'category.setLimit',
      'user.defaultCategory',
    ]);
    expect(steps[0]!.options).toEqual({
      recordId: 'local-cat-1',
      dependencies: ['category:local-cat-1'],
      baseUpdatedAt: 1000,
    });
    expect(steps[0]!.payload).toEqual({ categoryId: 'local-cat-1', name: 'New Name' });
    expect(steps[1]!.payload).toEqual({ categoryId: 'local-cat-1', icon: '🥗' });
    expect(steps[2]!.payload).toEqual({
      categoryId: 'local-cat-1',
      kind: 'income',
      color: '#10b981',
      notes: 'Weekly budget',
    });
    expect(steps[3]!.payload).toEqual({
      categoryId: 'local-cat-1',
      amountMinor: 25000n,
      currency: 'USD',
      alertPercent: 80,
    });
    expect(steps[4]!.entityType).toBe('profile');
    expect(steps[4]!.payload).toEqual({
      transactionType: 'income',
      categoryId: 'local-cat-1',
    });
    expect(steps[4]!.options).toEqual({
      recordId: 'prof-1',
      dependencies: ['category:local-cat-1'],
    });
  });
});

describe('goalForm domain logic', () => {
  const now = Date.UTC(2026, 4, 15, 12, 0, 0);
  const accounts: GoalAccountRecord[] = [
    { id: 'acc-local', name: 'Savings', currency: 'INR' },
    { id: 'acc-usd', _id: 'cloud-usd', name: 'USD', currency: 'USD' },
    { id: 'acc-archived', name: 'Old', currency: 'INR', archivedAt: now - 1000 },
  ];

  it('validates goal create inputs and builds dependencies', () => {
    expect(activeGoalAccounts(accounts, 'INR')).toEqual([{ id: 'acc-local', name: 'Savings' }]);

    expect(() =>
      buildGoalCreateWrite({
        userId: 'u1',
        currency: 'INR',
        accounts,
        now,
        values: { name: 'Trip', target: '0', targetDate: '' },
      }),
    ).toThrow('Enter a positive target amount.');

    expect(() =>
      buildGoalCreateWrite({
        userId: 'u1',
        currency: 'INR',
        accounts,
        now,
        values: { name: 'Trip', target: '100', targetDate: '2020-01-01' },
      }),
    ).toThrow('Choose a future target date.');

    expect(() =>
      buildGoalCreateWrite({
        userId: 'u1',
        currency: 'INR',
        accounts,
        now,
        values: { name: 'Trip', target: '100', targetDate: '', accountId: 'acc-archived' },
      }),
    ).toThrow('Choose an active account.');

    expect(() =>
      buildGoalCreateWrite({
        userId: 'u1',
        currency: 'INR',
        accounts,
        now,
        values: { name: 'Trip', target: '100', targetDate: '', accountId: 'acc-usd' },
      }),
    ).toThrow('The linked account must use the goal currency.');

    const created = buildGoalCreateWrite({
      userId: 'u1',
      currency: 'INR',
      accounts,
      now,
      values: {
        name: ' Emergency Fund ',
        target: '1000',
        targetDate: '2027-01-01',
        initialSaved: '250',
        accountId: 'acc-local',
      },
    });
    expect(created.initialSavedMinor).toBe(25000n);
    expect(created.options.dependencies).toEqual(['account:acc-local']);
    expect(created.payload.name).toBe('Emergency Fund');

    const contrib = buildGoalInitialContributionWrite({
      userId: 'u1',
      goalId: 'goal-1',
      amountMinor: 25000n,
      currency: 'INR',
      occurredAt: now,
    });
    expect(contrib.options.dependencies).toEqual(['goal:goal-1']);
    expect(contrib.payload).toEqual({ goalId: 'goal-1', amountMinor: 25000n });
  });

  it('aggregates goal history and builds update and archive writes', () => {
    const goal: GoalRecord = {
      id: 'local-goal-1',
      name: 'House',
      targetAmountMinor: 500000n,
      currency: 'INR',
      updatedAt: 2000,
    };
    const { history, saved } = deriveGoalHistory(
      [
        { id: 'c1', goalId: 'local-goal-1', amountMinor: 10000n, occurredAt: 100 },
        { id: 'c2', goalId: 'local-goal-1', amountMinor: 25000n, occurredAt: 300 },
        { id: 'c3', goalId: 'other-goal', amountMinor: 99999n, occurredAt: 500 },
      ],
      goal,
    );
    expect(history.map((h) => h.id)).toEqual(['c2', 'c1']);
    expect(saved).toBe(35000n);
    expect(buildGoalEditorInitial(goal)).toMatchObject({ name: 'House', target: '5000.00' });

    const update = buildGoalUpdateWrite({
      goal,
      accounts,
      now,
      values: {
        name: 'Dream House',
        target: '6000',
        targetDate: '2027-06-01',
        accountId: 'acc-local',
      },
    });
    expect(update.options).toEqual({
      recordId: 'local-goal-1',
      dependencies: ['goal:local-goal-1', 'account:acc-local'],
      baseUpdatedAt: 2000,
    });

    const archive = buildGoalArchiveWrite(goal, now);
    expect(archive.payload).toEqual({ goalId: 'local-goal-1' });
    expect(archive.options).toEqual({
      recordId: 'local-goal-1',
      dependencies: ['goal:local-goal-1'],
      baseUpdatedAt: 2000,
    });
  });

  it('preserves unchanged past targetDate, formats reminder labels, and builds contribution lifecycle writes', () => {
    const pastDate = new Date('2026-01-15T23:59:59.000Z').getTime();
    const overdueGoal: GoalRecord = {
      id: 'local-goal-overdue',
      name: 'Overdue Goal',
      targetAmountMinor: 50000n,
      currency: 'INR',
      targetDate: pastDate,
      completedAt: now - 1000,
      updatedAt: 2000,
    };

    // Unchanged past targetDate is preserved and raising target clears completedAt locally.
    const updated = buildGoalUpdateWrite({
      goal: overdueGoal,
      accounts,
      savedMinor: 50000n,
      now,
      values: {
        name: 'Overdue Goal Edited',
        target: '800',
        targetDate: '2026-01-15',
        notes: 'Keep saving',
      },
    });
    expect(updated.payload.targetDate).toBe(pastDate);
    expect(updated.record.completedAt).toBeUndefined();

    // Entering a new past targetDate is rejected.
    expect(() =>
      buildGoalUpdateWrite({
        goal: overdueGoal,
        accounts,
        now,
        values: {
          name: 'Overdue Goal Edited',
          target: '800',
          targetDate: '2026-01-10',
        },
      }),
    ).toThrow('Choose a future target date.');

    // Reminder label formatting.
    expect(formatGoalReminderLabel('weekly')).toBe('Weekly reminder');
    expect(formatGoalReminderLabel('monthly')).toBe('Monthly reminder');
    expect(formatGoalReminderLabel('none')).toBe('No reminder');
    expect(formatGoalReminderLabel(undefined)).toBe('No reminder');

    // Contribution create, update, remove write builders & tombstone filtering.
    const createContrib = buildGoalContributionCreateWrite({
      userId: 'u1',
      goal: overdueGoal,
      amount: '150',
      accountId: 'acc-local',
      accounts,
      now,
    });
    expect(createContrib.payload).toEqual({
      goalId: 'local-goal-overdue',
      amountMinor: 15000n,
      accountId: 'acc-local',
    });
    expect(createContrib.options.dependencies).toEqual([
      'goal:local-goal-overdue',
      'account:acc-local',
    ]);

    const updateContrib = buildGoalContributionUpdateWrite({
      goal: overdueGoal,
      contribution: { id: 'c-local', goalId: 'local-goal-overdue', amountMinor: 15000n },
      amount: '200',
      accountId: undefined,
      accounts,
      now,
    });
    expect(updateContrib.payload).toEqual({
      contributionId: 'c-local',
      amountMinor: 20000n,
      accountId: null,
    });
    expect(updateContrib.options.dependencies).toEqual(['goalContribution:c-local']);

    const removeContrib = buildGoalContributionRemoveWrite(
      { id: 'c-local', goalId: 'local-goal-overdue', amountMinor: 20000n },
      now,
    );
    expect(removeContrib.record.deletedAt).toBe(now);
    expect(removeContrib.payload).toEqual({ contributionId: 'c-local' });

    const { history, saved } = deriveGoalHistory(
      [
        { id: 'c1', goalId: 'local-goal-overdue', amountMinor: 10000n, occurredAt: 100 },
        {
          id: 'c2',
          goalId: 'local-goal-overdue',
          amountMinor: 20000n,
          occurredAt: 200,
          deletedAt: now,
        },
      ],
      overdueGoal,
    );
    expect(history.map((h) => h.id)).toEqual(['c1']);
    expect(saved).toBe(10000n);
  });
});

describe('shared controller hooks', () => {
  it('useCategoryCreateController validates icon and navigates after category.create', async () => {
    const commitWrite = vi.fn(async (..._args: unknown[]) => 'cat-new');
    const onCreated = vi.fn();
    const hook = mountHook(() =>
      useCategoryCreateController({
        userId: 'u1',
        profiles: [{ defaultCurrency: 'USD' }],
        commitWrite,
        onCreated,
      }),
    );

    hook.current.formProps.onNameChange('Groceries');
    hook.current.formProps.onIconChange('');
    hook.rerender();
    await hook.current.submit();
    hook.rerender();
    expect(hook.current.error).toBe(CATEGORY_ICON_ERROR);
    expect(commitWrite).not.toHaveBeenCalled();

    hook.current.formProps.onIconChange('🛒');
    hook.rerender();
    await hook.current.submit();
    expect(commitWrite).toHaveBeenCalledTimes(1);
    expect(commitWrite.mock.calls[0]![2]).toBe('category.create');
    expect(onCreated).toHaveBeenCalledWith('cat-new');
    hook.unmount();
  });

  it('useCategoryEditController computes net-of-refund spentMinor and runs write sequence', async () => {
    const commitWrite = vi.fn(async (..._args: unknown[]) => 'cat-1');
    const onSaved = vi.fn();
    const now = Date.now();
    const hook = mountHook(() =>
      useCategoryEditController({
        userId: 'u1',
        routeId: 'cat-1',
        categories: [{ id: 'cat-1', _id: 'cat-1', name: 'Food', kind: 'expense', ownerId: 'u1' }],
        profiles: [{ id: 'p1', defaultCurrency: 'INR', ownerId: 'u1' }],
        transactions: [
          {
            id: 't1',
            ownerId: 'u1',
            categoryId: 'cat-1',
            status: 'posted',
            type: 'expense',
            currency: 'INR',
            occurredAt: now,
            amountMinor: 10000n,
          },
          {
            id: 't2',
            ownerId: 'u1',
            categoryId: 'cat-1',
            status: 'posted',
            type: 'refund',
            currency: 'INR',
            occurredAt: now,
            amountMinor: 3000n,
          },
        ],
        accounts: [],
        commitWrite,
        onSaved,
      }),
    );
    hook.rerender();

    expect(hook.current.spentMinor).toBe(7000n);
    hook.current.formProps.onNameChange('Dining');
    hook.rerender();
    await hook.current.save();
    expect(commitWrite.mock.calls.map((c) => c[2])).toEqual([
      'category.rename',
      'category.setPreferences',
    ]);
    expect(onSaved).toHaveBeenCalledWith('cat-1');
    hook.unmount();
  });

  it('useGoalCreateController writes goal.create + goal.contribute and prevents double submission', async () => {
    let resolveFirst!: (id: string) => void;
    const commitWrite = vi.fn(
      (_userId: string, _entity: string, operation: string, ..._rest: unknown[]) =>
        new Promise<string>((resolve) => {
          if (operation === 'goal.create') resolveFirst = resolve;
          else resolve('contrib-1');
        }),
    );
    const onCreated = vi.fn();
    const hook = mountHook(() =>
      useGoalCreateController({
        userId: 'u1',
        profiles: [{ defaultCurrency: 'USD' }],
        settings: [],
        accounts: [],
        commitWrite,
        onCreated,
      }),
    );

    const first = hook.current.save({
      name: 'Laptop',
      target: '1500',
      targetDate: '',
      initialSaved: '200',
    });
    // Concurrent call must be ignored by saveLock
    const second = hook.current.save({
      name: 'Laptop',
      target: '1500',
      targetDate: '',
      initialSaved: '200',
    });
    resolveFirst('goal-99');
    await Promise.all([first, second]);

    expect(commitWrite).toHaveBeenCalledTimes(2);
    expect(commitWrite.mock.calls[0]![2]).toBe('goal.create');
    expect(commitWrite.mock.calls[1]![2]).toBe('goal.contribute');
    expect(commitWrite.mock.calls[1]![5]).toEqual({ dependencies: ['goal:goal-99'] });
    expect(onCreated).toHaveBeenCalledWith('goal-99');
    hook.unmount();
  });

  it('useGoalEditController respects archive confirmation and surfaces errors', async () => {
    const commitWrite = vi.fn(async (..._args: unknown[]) => 'goal-1');
    const onSaved = vi.fn();
    const onArchived = vi.fn();
    let shouldConfirm = false;
    const hook = mountHook(() =>
      useGoalEditController({
        userId: 'u1',
        routeId: 'goal-1',
        goals: [{ id: 'goal-1', name: 'Car', targetAmountMinor: 100000n, currency: 'INR' }],
        accounts: [],
        contributions: [],
        commitWrite,
        confirmArchive: () => shouldConfirm,
        onSaved,
        onArchived,
      }),
    );

    await hook.current.archive();
    expect(commitWrite).not.toHaveBeenCalled();

    shouldConfirm = true;
    await hook.current.archive();
    expect(commitWrite).toHaveBeenCalledTimes(1);
    expect(commitWrite.mock.calls[0]![2]).toBe('goal.archive');
    expect(onArchived).toHaveBeenCalledTimes(1);

    commitWrite.mockRejectedValueOnce(new Error('Disk full'));
    await hook.current.save({ name: 'Car', target: '2000', targetDate: '' });
    hook.rerender();
    expect(hook.current.error).toBe('Could not update this goal.');
    expect(onSaved).not.toHaveBeenCalled();
    hook.unmount();
  });
});
