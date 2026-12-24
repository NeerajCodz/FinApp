import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_TRANSACTION_AMOUNT_MINOR,
  aliasesOf,
  applyReceiptFormFields,
  buildTransactionCreateWrite,
  buildTransactionEditWrite,
  idOf,
  isValidOccurredAt,
  isValidTransferPair,
  localDependency,
  matchesId,
  parseTransactionAmountMinor,
  rescaleReceiptFormAmounts,
  resolveDefaultAccount,
  resolveDefaultCategory,
  toggleHasTimeTimestamp,
  type CommitTransactionWrite,
  type PersonalAccountRecord,
  type PersonalCategoryRecord,
  type PersonalProfileRecord,
  type PersonalTransactionRecord,
} from '../../packages/ui/src/finance/personalTransactionForm';
import { useTransactionCreateController } from '../../packages/ui/src/finance/useTransactionCreateController';
import { useTransactionEditController } from '../../packages/ui/src/finance/useTransactionEditController';

/** Minimal synchronous hook harness for testing React controller hooks in Vitest's node environment. */
function mountHook<T>(renderCallback: () => T) {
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

  const render = () => {
    stateIndex = 0;
    refIndex = 0;
    effectIndex = 0;
    latest = renderCallback();
    return latest;
  };
  render();

  return {
    get current() {
      return latest;
    },
    rerender: render,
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

const accounts: PersonalAccountRecord[] = [
  { id: 'local-acc-1', _id: 'cloud-acc-1', name: 'Checking', currency: 'USD', ownerId: 'u1' },
  { id: 'local-acc-2', name: 'Savings', currency: 'USD', ownerId: 'u1' },
  { id: 'local-acc-3', _id: 'cloud-acc-3', name: 'Rupee', currency: 'INR', ownerId: 'u1' },
];

const categories: PersonalCategoryRecord[] = [
  { id: 'local-cat-1', name: 'Food', icon: '🍔', ownerId: 'u1' },
  { id: 'local-cat-2', _id: 'cloud-cat-2', name: 'Salary', icon: '💼', ownerId: 'u1' },
];

const profile: PersonalProfileRecord = {
  id: 'prof-1',
  ownerId: 'u1',
  defaultCurrency: 'USD',
  defaultAccountId: 'cloud-acc-1',
  defaultExpenseCategoryId: 'local-cat-1',
  defaultIncomeCategoryId: 'cloud-cat-2',
};

describe('personalTransactionForm domain helpers', () => {
  it('resolves aliases, local dependencies, defaults, and alias-aware transfer validation', () => {
    expect(aliasesOf(accounts[0])).toEqual(['local-acc-1', 'cloud-acc-1']);
    expect(matchesId(accounts[0], 'cloud-acc-1')).toBe(true);
    expect(idOf(accounts[0]!)).toBe('local-acc-1');
    expect(localDependency('account', accounts[0]!)).toBeNull();
    expect(localDependency('account', accounts[1]!)).toBe('account:local-acc-2');

    // Transfer between different aliases of the SAME account must be rejected
    const sameAccountDifferentRef: PersonalAccountRecord = {
      id: 'cloud-acc-1',
      name: 'Checking',
      currency: 'USD',
    };
    expect(isValidTransferPair(accounts[0], sameAccountDifferentRef)).toBe(false);
    // Different currency rejected
    expect(isValidTransferPair(accounts[0], accounts[2])).toBe(false);
    // Different account, same currency accepted
    expect(isValidTransferPair(accounts[0], accounts[1])).toBe(true);

    expect(resolveDefaultAccount(accounts, profile, '')).toBe(accounts[0]);
    expect(resolveDefaultCategory(categories, profile, 'expense', '')).toBe(categories[0]);
    expect(resolveDefaultCategory(categories, profile, 'income', '')).toBe(categories[1]);
    // Transfers must not auto-resolve a category
    expect(resolveDefaultCategory(categories, profile, 'transfer', '')).toBeUndefined();
  });

  it('validates amounts, finite dates, hasTime toggles, and receipt field updates', () => {
    expect(parseTransactionAmountMinor('12.50', 'USD')).toBe(1250n);
    expect(parseTransactionAmountMinor('0', 'USD')).toBeNull();
    expect(parseTransactionAmountMinor('-5', 'USD')).toBeNull();
    expect(parseTransactionAmountMinor('99999999999999999999999', 'USD')).toBeNull();
    expect(parseTransactionAmountMinor('12.50', 'USD', 'Items mismatch')).toBeNull();
    expect(MAX_TRANSACTION_AMOUNT_MINOR).toBe(9_223_372_036_854_775_807n);

    expect(isValidOccurredAt(Date.now())).toBe(true);
    expect(isValidOccurredAt(Number.NaN)).toBe(false);
    expect(isValidOccurredAt(Number.POSITIVE_INFINITY)).toBe(false);

    const base = new Date(2026, 4, 15, 9, 30, 0, 0).getTime();
    const now = new Date(2026, 4, 15, 16, 45, 0, 0);
    const withTime = new Date(toggleHasTimeTimestamp(base, true, now));
    expect(withTime.getHours()).toBe(16);
    expect(withTime.getMinutes()).toBe(45);
    const withoutTime = new Date(toggleHasTimeTimestamp(withTime.getTime(), false, now));
    expect(withoutTime.getHours()).toBe(12);
    expect(withoutTime.getMinutes()).toBe(0);

    const patched = applyReceiptFormFields(
      {
        title: 'Cafe',
        merchant: 'Blue Bottle',
        occurredAt: 1_700_000_000_000,
        amount: '15.00',
        rows: [],
        categoryId: 'local-cat-1',
        review: [],
        reviewItemIds: [],
        warnings: [],
      },
      base,
      true,
      '',
    );
    expect(patched).toMatchObject({
      type: 'expense',
      title: 'Cafe',
      merchant: 'Blue Bottle',
      occurredAt: 1_700_000_000_000,
      hasTime: false,
      amount: '15.00',
      categoryId: 'local-cat-1',
    });

    const rescaled = rescaleReceiptFormAmounts('15.00', null, 'USD', 'JPY');
    expect(rescaled.items).toBeNull();
    expect(rescaled.amount).toBe('15');
  });

  it('builds create and edit writes while cleanly omitting empty optional fields', () => {
    const created = buildTransactionCreateWrite({
      userId: 'u1',
      type: 'expense',
      account: accounts[1],
      category: categories[0],
      destination: undefined,
      title: '  Lunch  ',
      amount: '25.50',
      merchant: '   ',
      note: '',
      occurredAt: 1_700_000_000_000,
      hasTime: false,
      items: null,
      now: 1_700_000_000_500,
    });
    expect(created.payload).toEqual({
      accountId: 'local-acc-2',
      type: 'expense',
      amountMinor: 2550n,
      currency: 'USD',
      categoryId: 'local-cat-1',
      title: 'Lunch',
      occurredAt: 1_700_000_000_000,
      hasTime: false,
    });
    expect('merchant' in created.payload).toBe(false);
    expect('note' in created.payload).toBe(false);
    expect(created.options.dependencies).toEqual(['account:local-acc-2', 'category:local-cat-1']);

    const edited = buildTransactionEditWrite({
      userId: 'u1',
      transaction: {
        id: 'local-tx-1',
        cloudId: 'cloud-tx-1',
        title: 'Old',
        type: 'expense',
        amountMinor: 1000n,
        currency: 'USD',
        accountId: 'local-acc-1',
        categoryId: 'local-cat-1',
        occurredAt: 1_700_000_000_000,
        updatedAt: 555,
      },
      type: 'expense',
      account: accounts[0],
      category: categories[0],
      destination: undefined,
      title: 'Updated Lunch',
      amount: '30',
      merchant: '  ',
      note: '  ',
      occurredAt: 1_700_000_000_000,
      hasTime: true,
      items: null,
    });
    expect('merchant' in edited.payload).toBe(false);
    expect('note' in edited.payload).toBe(false);
    expect(edited.options).toEqual({
      recordId: 'local-tx-1',
      dependencies: ['category:local-cat-1'],
      baseUpdatedAt: 555,
    });
    expect(edited.attachmentTarget).toEqual({
      cloudId: 'cloud-tx-1',
      localId: 'local-tx-1',
    });
  });
});

describe('useTransactionCreateController', () => {
  it('validates transfer conflicts and non-finite dates, and prevents double submit', async () => {
    let resolveCommit!: (id: string) => void;
    const commitWrite = vi.fn<CommitTransactionWrite>(
      () =>
        new Promise<string>((resolve) => {
          resolveCommit = resolve;
        }),
    );
    const commitAttachments = vi.fn(async () => undefined);
    const onCreated = vi.fn();

    const hook = mountHook(() =>
      useTransactionCreateController({
        userId: 'u1',
        accounts,
        categories,
        profile,
        loading: false,
        filterByOwner: true,
        commitWrite,
        commitAttachments,
        onCreated,
      }),
    );
    hook.rerender();

    // Switch to transfer: categoryId must stay empty (no auto-population for transfers)
    hook.current.formProps.onTypeChange('transfer');
    hook.current.formProps.onAmountChange('50');
    hook.current.formProps.onDestinationChange('cloud-acc-1'); // same account via alias!
    hook.rerender();

    expect(hook.current.formProps.categoryId).toBe('');
    expect(hook.current.submitDisabled).toBe(true);
    expect(await hook.current.save()).toBe(false);
    hook.rerender();
    expect(hook.current.error).toBe(
      'Choose a different destination account with the same currency.',
    );

    // Pick valid destination but set non-finite date
    hook.current.formProps.onDestinationChange('local-acc-2');
    hook.current.formProps.onDateChange(Number.NaN);
    hook.rerender();
    expect(await hook.current.save()).toBe(false);
    hook.rerender();
    expect(hook.current.error).toBe('Choose a valid transaction date.');

    // Fix date and submit concurrently -> saveLock allows only one commitWrite
    hook.current.formProps.onDateChange(1_700_000_000_000);
    hook.rerender();
    const first = hook.current.save();
    const second = hook.current.save();
    resolveCommit('tx-new-1');
    const [ok1, ok2] = await Promise.all([first, second]);

    expect(ok1).toBe(true);
    expect(ok2).toBe(false);
    expect(commitWrite).toHaveBeenCalledTimes(1);
    expect(commitWrite.mock.calls[0]![2]).toBe('transaction.create');
    expect(commitAttachments).toHaveBeenCalledWith({ localId: 'tx-new-1' });
    expect(onCreated).toHaveBeenCalledWith('tx-new-1', 'transfer');
    hook.unmount();
  });
});

describe('useTransactionEditController', () => {
  it('hydrates existing transaction, validates errors inline, and saves updates', async () => {
    const commitWrite = vi.fn<CommitTransactionWrite>(async () => 'tx-1');
    const commitAttachments = vi.fn(async () => undefined);
    const onSaved = vi.fn();
    const transactions: PersonalTransactionRecord[] = [
      {
        id: 'tx-1',
        cloudId: 'cloud-tx-1',
        ownerId: 'u1',
        title: 'Coffee',
        type: 'expense',
        amountMinor: 450n,
        currency: 'USD',
        accountId: 'cloud-acc-1',
        categoryId: 'local-cat-1',
        merchant: 'Roastery',
        note: 'Morning',
        occurredAt: 1_700_000_000_000,
        hasTime: true,
        status: 'posted',
        updatedAt: 100,
      },
    ];

    const hook = mountHook(() =>
      useTransactionEditController({
        userId: 'u1',
        routeId: 'cloud-tx-1',
        transactions,
        accounts,
        categories,
        loading: false,
        filterByOwner: true,
        commitWrite,
        commitAttachments,
        onSaved,
      }),
    );
    hook.rerender();

    expect(hook.current.formProps.title).toBe('Coffee');
    expect(hook.current.formProps.amount).toBe('4.50');
    expect(hook.current.formProps.hasTime).toBe(true);

    // Reject empty title inline
    hook.current.formProps.onTitleChange('   ');
    hook.rerender();
    expect(await hook.current.save()).toBe(false);
    hook.rerender();
    expect(hook.current.error).toBe('Enter a transaction title.');

    // Reject non-finite date inline
    hook.current.formProps.onTitleChange('Espresso');
    hook.current.formProps.onDateChange(Number.NaN);
    hook.rerender();
    expect(await hook.current.save()).toBe(false);
    hook.rerender();
    expect(hook.current.error).toBe('Choose a valid transaction date.');

    // Valid edit commits update and attachments
    hook.current.formProps.onDateChange(1_700_000_123_000);
    hook.current.formProps.onNoteChange('   ');
    hook.rerender();
    expect(await hook.current.save()).toBe(true);
    expect(commitWrite).toHaveBeenCalledTimes(1);
    expect(commitWrite.mock.calls[0]![2]).toBe('transaction.update');
    expect('note' in commitWrite.mock.calls[0]![4]).toBe(false);
    expect(commitAttachments).toHaveBeenCalledWith({
      cloudId: 'cloud-tx-1',
      localId: 'tx-1',
    });
    expect(onSaved).toHaveBeenCalledWith('tx-1');
    hook.unmount();
  });

  it('reports unavailableMessage for group or unsupported transactions', () => {
    const hook = mountHook(() =>
      useTransactionEditController({
        userId: 'u1',
        routeId: 'tx-group',
        transactions: [
          {
            id: 'tx-group',
            ownerId: 'u1',
            groupId: 'grp-1',
            type: 'expense',
            status: 'posted',
          },
        ],
        accounts,
        categories,
        loading: false,
        commitWrite: vi.fn(async () => 'tx-group'),
      }),
    );
    expect(hook.current.unavailableMessage).toContain('cannot be edited here');
    hook.unmount();
  });
});
