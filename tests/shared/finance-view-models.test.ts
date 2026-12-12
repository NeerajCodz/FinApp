import { describe, expect, it, vi } from 'vitest';
import { formDateLabel } from '../../packages/ui/src/finance/datetime';
import { formatMinorSafe } from '../../packages/ui/src/finance/money';
import type { ExpenseComposer } from '../../packages/ui/src/finance/useExpenseComposer';
import {
  deriveGroupExpenseFormViewModel,
  splitMethodMeta,
  type GroupExpenseFormScreenProps,
} from '../../packages/ui/src/finance/useGroupExpenseFormViewModel';
import {
  deriveTransactionFormViewModel,
  type TransactionFormScreenProps,
} from '../../packages/ui/src/finance/useTransactionFormViewModel';
import {
  dedupeExpensePeople,
  deriveGroupExpenseDetailViewModel,
  formatHistoryChangePill,
  formatHistoryEventView,
  formatShareStatus,
  type GroupExpenseDetailScreenProps,
} from '../../packages/ui/src/finance/useGroupExpenseDetailViewModel';
import {
  deriveSettleUpHubViewModel,
  type SettleUpHubProps,
} from '../../packages/ui/src/finance/useSettleUpHubViewModel';

describe('formDateLabel', () => {
  const now = new Date(2026, 4, 15, 14, 30, 0);

  it('labels today and yesterday with optional time', () => {
    const todayTs = new Date(2026, 4, 15, 9, 15, 0).getTime();
    const yesterdayTs = new Date(2026, 4, 14, 18, 45, 0).getTime();

    expect(formDateLabel(todayTs, false, now)).toBe('Today');
    expect(formDateLabel(todayTs, true, now)).toContain('Today, ');
    expect(formDateLabel(yesterdayTs, false, now)).toBe('Yesterday');
    expect(formDateLabel(yesterdayTs, true, now)).toContain('Yesterday, ');
  });

  it('omits year for dates in the current year and includes year for other years', () => {
    const sameYearTs = new Date(2026, 1, 10, 10, 0, 0).getTime();
    const prevYearTs = new Date(2025, 10, 5, 10, 0, 0).getTime();

    expect(formDateLabel(sameYearTs, false, now)).not.toContain('2026');
    expect(formDateLabel(prevYearTs, false, now)).toContain('2025');
  });

  it('does not mutate the supplied reference Date', () => {
    const ref = new Date(2026, 4, 15, 12, 0, 0);
    const before = ref.getTime();
    formDateLabel(before, false, ref);
    expect(ref.getTime()).toBe(before);
  });
});

describe('formatMinorSafe', () => {
  it('returns an em dash for nullish values', () => {
    expect(formatMinorSafe(null, 'USD')).toBe('—');
    expect(formatMinorSafe(undefined, 'INR')).toBe('—');
  });

  it('formats valid minor amounts and falls back to string for invalid currency codes', () => {
    expect(formatMinorSafe(12500n, 'USD')).toContain('125');
    expect(formatMinorSafe(4200n, 'INVALID_CURRENCY')).toBe('4200');
  });
});

describe('deriveGroupExpenseFormViewModel', () => {
  const makeComposer = (overrides: Partial<ExpenseComposer> = {}): ExpenseComposer =>
    ({
      amount: '100',
      title: 'Dinner',
      categoryId: 'cat-1',
      accountId: 'acc-1',
      method: 'equal',
      note: '',
      merchant: '',
      occurredAt: Date.now(),
      payerIds: ['u1'],
      participantIds: ['u1', 'u2'],
      itemize: false,
      items: [],
      itemErrors: {},
      basis: {},
      payerAmounts: {},
      validation: '',
      stepErrors: { amount: 'Bad amount', details: '', paid: '', split: '' },
      draft: {
        totalMinor: 10000n,
        preview: [
          { userId: 'u1', amountMinor: 5000n },
          { userId: 'u2', amountMinor: 5000n },
        ],
        allocation: { tone: 'positive', label: 'Balanced' },
      },
      ...overrides,
    }) as unknown as ExpenseComposer;

  const baseProps = (
    overrides: Partial<GroupExpenseFormScreenProps> = {},
  ): GroupExpenseFormScreenProps => ({
    signedIn: true,
    mode: 'create',
    groups: [{ id: 'g1', name: 'Trip', currency: 'USD' }],
    selectedGroupId: 'g1',
    currency: 'USD',
    accounts: [{ id: 'acc-1', name: 'Checking' }],
    categories: [{ id: 'cat-1', name: 'Food', icon: 'lucide:Utensils' }],
    members: [
      { userId: 'u1', name: 'Asha Rao', avatarId: 'AV1' },
      { userId: 'u2', name: 'Ravi Kumar', avatarUrl: 'https://example.com/ravi.png' },
    ],
    currentUserId: 'u1',
    composer: makeComposer(),
    payerEditable: true,
    onSubmit: vi.fn(),
    onBack: vi.fn(),
    ...overrides,
  });

  it('derives member lookups, payer labels, shares, and gated errors', () => {
    const vm = deriveGroupExpenseFormViewModel(baseProps(), {
      tried: false,
      extras: { note: false, merchant: false },
    });

    expect(splitMethodMeta).toHaveLength(5);
    expect(vm.heading).toBe('New expense');
    expect(vm.blocked).toBe(false);
    expect(vm.groupReady).toBe(true);
    expect(vm.selectedGroup?.name).toBe('Trip');
    expect(vm.category?.name).toBe('Food');
    expect(vm.account?.name).toBe('Checking');
    expect(vm.methodMeta).toEqual({ value: 'equal', label: 'Equal' });
    expect(vm.nameOf('u1')).toBe('You');
    expect(vm.nameOf('u2')).toBe('Ravi Kumar');
    expect(vm.nameOf('missing')).toBe('Member');
    expect(vm.payerLabel).toBe('You');
    expect(vm.firstPayer?.userId).toBe('u1');
    expect(vm.shareOf('u2')).toBe(5000n);
    expect(vm.people).toHaveLength(2);
    expect(vm.err('amount')).toBe('');
    expect(vm.submitLabel).toBe('Add expense');
    expect(vm.submitDisabled).toBe(false);
  });

  it('surfaces errors after trying submit and handles multiple payers, edit mode, and review flags', () => {
    const vm = deriveGroupExpenseFormViewModel(
      baseProps({
        mode: 'edit',
        saving: true,
        composer: makeComposer({ payerIds: ['u1', 'u2'], note: 'Split evenly', method: 'shares' }),
        review: { fields: ['amount', 'occurredAt'], itemIds: [], warnings: [] },
      }),
      { tried: true, extras: { note: false, merchant: true } },
    );

    expect(vm.heading).toBe('Edit');
    expect(vm.payerLabel).toBe('2 payers');
    expect(vm.methodMeta).toEqual({ value: 'shares', label: 'Shares' });
    expect(vm.err('amount')).toBe('Bad amount');
    expect(vm.flagged('amount')).toBe(true);
    expect(vm.flagged('merchant')).toBe(false);
    expect(vm.showNote).toBe(true);
    expect(vm.showMerchant).toBe(true);
    expect(vm.submitLabel).toBe('Saving…');
    expect(vm.submitDisabled).toBe(true);
  });

  it('computes blocked messages for signed-out, loading, and error states', () => {
    expect(
      deriveGroupExpenseFormViewModel(baseProps({ signedIn: false }), {
        tried: false,
        extras: { note: false, merchant: false },
      }),
    ).toMatchObject({ blocked: true, blockedMessage: 'Sign in to split an expense.' });

    expect(
      deriveGroupExpenseFormViewModel(baseProps({ loading: true }), {
        tried: false,
        extras: { note: false, merchant: false },
      }),
    ).toMatchObject({ blocked: true, blockedMessage: 'Loading…' });

    expect(
      deriveGroupExpenseFormViewModel(baseProps({ dataError: 'Network down' }), {
        tried: false,
        extras: { note: false, merchant: false },
      }),
    ).toMatchObject({ blocked: true, blockedMessage: 'Network down' });
  });
});

describe('deriveTransactionFormViewModel', () => {
  const baseProps = (
    overrides: Partial<TransactionFormScreenProps<() => void>> = {},
  ): TransactionFormScreenProps<() => void> => ({
    mode: 'create',
    type: 'expense',
    title: 'Coffee',
    amount: '12.50',
    merchant: '',
    note: '',
    occurredAt: Date.now(),
    hasTime: false,
    currency: 'USD',
    accounts: [
      { id: 'a1', name: 'Wallet', currency: 'USD' },
      { id: 'a2', name: 'Savings', currency: 'USD' },
      { id: 'a3', name: 'Euro Bank', currency: 'EUR' },
    ],
    categories: [{ id: 'c1', name: 'Dining' }],
    accountId: 'a1',
    categoryId: 'c1',
    destinationId: 'a2',
    onTypeChange: vi.fn(),
    onTitleChange: vi.fn(),
    onAmountChange: vi.fn(),
    onMerchantChange: vi.fn(),
    onNoteChange: vi.fn(),
    onAccountChange: vi.fn(),
    onCategoryChange: vi.fn(),
    onDestinationChange: vi.fn(),
    onDateChange: vi.fn(),
    onHasTimeChange: vi.fn(),
    onSubmit: vi.fn(),
    onBack: vi.fn(),
    ...overrides,
  });

  it('filters destinations by currency and derives heading, types, and extras', () => {
    const vm = deriveTransactionFormViewModel(
      baseProps({ type: 'transfer', onSplitExpense: vi.fn() }),
      { note: false, merchant: true, more: false },
    );

    expect(vm.heading).toBe('New transfer');
    expect(vm.destinations.map((d) => d.id)).toEqual(['a2']);
    expect(vm.types).toEqual(['expense', 'income', 'transfer', 'split']);
    expect(vm.showMerchant).toBe(false);
    expect(vm.canItemize).toBe(false);
    expect(vm.hasMore).toBe(false);
    expect(vm.submitLabel).toBe('Add');
  });

  it('toggles line items on and collapses itemized totals back into amount', () => {
    const onItemsChange = vi.fn();
    const onAmountChange = vi.fn();

    const startVm = deriveTransactionFormViewModel(
      baseProps({ items: null, onItemsChange, onAmountChange }),
      { note: false, merchant: false, more: false },
    );
    expect(startVm.canItemize).toBe(true);
    startVm.toggleItems();
    expect(onItemsChange).toHaveBeenCalledWith([
      expect.objectContaining({ title: 'Coffee', amount: '12.50' }),
    ]);

    const stopVm = deriveTransactionFormViewModel(
      baseProps({
        mode: 'edit',
        items: [
          { id: '1', title: 'Latte', amount: '5.50', quantity: '1', participantIds: null },
          { id: '2', title: 'Bagel', amount: '4.50', quantity: '1', participantIds: null },
        ],
        onItemsChange,
        onAmountChange,
      }),
      { note: false, merchant: false, more: false },
    );
    expect(stopVm.itemizedTotal).toContain('10');
    expect(stopVm.hasMore).toBe(true);
    expect(stopVm.submitLabel).toBe('Save');
    stopVm.toggleItems();
    expect(onAmountChange).toHaveBeenCalledWith('10.00');
    expect(onItemsChange).toHaveBeenCalledWith(null);
  });
});

describe('GroupExpenseDetail view model helpers', () => {
  it('deduplicates payers and shares while keeping first occurrence', () => {
    const people = dedupeExpensePeople(
      [{ userId: 'u1', name: 'Asha', amountMinor: 1000n }],
      [
        { userId: 'u1', name: 'Asha', amountMinor: 500n, status: 'paid' },
        { userId: 'u2', name: 'Ravi', amountMinor: 500n, status: 'owes' },
      ],
    );
    expect(people.map((p) => p.userId)).toEqual(['u1', 'u2']);
  });

  it('formats share statuses with and without group balance', () => {
    expect(formatShareStatus({ status: null }, 'USD')).toBeUndefined();
    expect(formatShareStatus({ status: 'paid' }, 'USD')).toEqual({ label: 'Paid', tone: 'income' });
    expect(formatShareStatus({ status: 'settled' }, 'USD')).toEqual({
      label: 'Settled up',
      tone: 'settlement',
    });
    expect(formatShareStatus({ status: 'owes', balanceMinor: -2500n }, 'USD')).toEqual({
      label: 'Owes $25 in group',
      tone: 'expense',
    });
    expect(formatShareStatus({ status: 'owed', balanceMinor: 2500n }, 'USD')).toEqual({
      label: 'Owed $25 in group',
      tone: 'income',
    });
  });

  it('formats history event views and change pills', () => {
    expect(formatHistoryEventView('expense.created')).toMatchObject({
      tone: 'income',
      verb: 'added this expense',
    });
    expect(formatHistoryEventView('unknown.kind')).toMatchObject({
      tone: 'neutral',
      verb: 'changed it',
    });
    expect(formatHistoryChangePill({ name: 'Asha', amountMinor: 1500n }, 'USD')).toEqual({
      label: 'Asha +$15',
      tone: 'income',
    });
    expect(formatHistoryChangePill({ name: 'Ravi', amountMinor: -1500n }, 'USD')).toEqual({
      label: 'Ravi −$15',
      tone: 'expense',
    });
  });

  it('derives shared-by label, avatar people, and delete description', () => {
    const props: GroupExpenseDetailScreenProps = {
      title: 'Hotel',
      amountMinor: 20000n,
      currency: 'USD',
      date: 'May 15',
      payers: [{ userId: 'u1', name: 'Asha', amountMinor: 20000n }],
      shares: [{ userId: 'u1', name: 'Asha', amountMinor: 20000n, status: 'paid' }],
      history: { status: 'ready', events: [] },
      canManage: true,
      onBack: vi.fn(),
      onEdit: vi.fn(),
      onDelete: vi.fn(),
    };
    const vm = deriveGroupExpenseDetailViewModel(props);
    expect(vm.sharedByLabel).toBe('Shared by 1 person');
    expect(vm.avatarPeople).toHaveLength(1);
    expect(vm.deleteDescription).toContain('balances are recalculated');
  });
});

describe('deriveSettleUpHubViewModel', () => {
  const baseProps = (overrides: Partial<SettleUpHubProps> = {}): SettleUpHubProps => ({
    groups: [{ id: 'g1', name: 'Goa', currency: 'INR' }],
    selectedGroupId: 'g1',
    onSelectGroup: vi.fn(),
    accounts: [{ id: 'a1', name: 'Bank' }],
    selectedAccountId: 'a1',
    onSelectAccount: vi.fn(),
    status: 'ready',
    meId: 'u1',
    currency: 'INR',
    balances: { u1: -5000n, u2: 5000n },
    people: [
      { id: 'u1', name: 'Asha' },
      { id: 'u2', name: 'Ravi' },
      { id: 'user_987654', name: 'Ex Member', leftAt: 1000 },
    ],
    saving: false,
    onRecord: vi.fn(),
    onDone: vi.fn(),
    onAnother: vi.fn(),
    onBack: vi.fn(),
    ...overrides,
  });

  it('auto-selects sole counterpart, filters active people, and resolves names', () => {
    const vm = deriveSettleUpHubViewModel(baseProps());
    expect(vm.plan?.direction).toBe('pay');
    expect(vm.selected?.userId).toBe('u2');
    expect(vm.allMine).toHaveLength(1);
    expect(vm.selectedGroup?.name).toBe('Goa');
    expect(vm.activePeople.map((p) => p.id)).toEqual(['u1', 'u2']);
    expect(vm.nameOf('u2')).toBe('Ravi');
    expect(vm.nameOf('user_123456')).toBe('Member 123456');
    expect(vm.blocked).toBe(false);
  });

  it('requires explicit selection when multiple counterparts exist and respects blocked/saving flags', () => {
    const props = baseProps({
      balances: { u1: -5000n, u2: 3000n, u3: 2000n },
      people: [
        { id: 'u1', name: 'Asha' },
        { id: 'u2', name: 'Ravi' },
        { id: 'u3', name: 'Maya' },
      ],
      blockedReason: 'No INR account',
    });

    expect(deriveSettleUpHubViewModel(props).selected).toBeUndefined();
    expect(deriveSettleUpHubViewModel(props, 'u3').selected?.userId).toBe('u3');
    expect(deriveSettleUpHubViewModel(props).blocked).toBe(true);
    expect(deriveSettleUpHubViewModel(baseProps({ meId: null })).plan).toBeNull();
  });
});
