import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../packages/ui/src/web/index';
import {
  QuickAccountSheet,
  SettleUpHub,
  GroupExpenseFormScreen,
  buildQuickAccountCreateWrite,
  type ExpenseComposer,
} from '../../packages/ui/src/finance/web/index';
import { planExpenseCreate } from '../../packages/ui/src/finance/groupExpenseOutbox';
import { commitLocalWrite, getLocalRecord, listOutbox } from '@/lib/offline/repository';

const withTheme = (node: React.ReactElement) =>
  React.createElement(ThemeProvider, { forcedMode: 'dark', children: node });

describe('QuickAccountSheet and inline account creation flows', () => {
  it('renders QuickAccountSheet with locked currency pill, default bank type, and zero opening balance copy', () => {
    const html = renderToStaticMarkup(
      withTheme(
        React.createElement(QuickAccountSheet, {
          visible: true,
          currency: 'EUR',
          onClose: vi.fn(),
          onCreateAccount: vi.fn(async () => 'acc-local-1'),
        }),
      ),
    );

    expect(html).toContain('New EUR account');
    expect(html).toContain('Currency: EUR (locked to group)');
    expect(html).toContain('Account name');
    expect(html).toContain('Account type');
    expect(html).toContain('Cash');
    expect(html).toContain('Bank');
    expect(html).toContain('Card');
    expect(html).toContain('Wallet');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('Opening balance starts at');
    expect(html).toContain('Create and select account');
  });

  it('renders Add EUR account in SettleUpHub account section and SettlementEditor blocked notice when accounts is empty', () => {
    const html = renderToStaticMarkup(
      withTheme(
        React.createElement(SettleUpHub, {
          groups: [{ id: 'g1', name: 'Europe Trip', currency: 'EUR' }],
          selectedGroupId: 'g1',
          onSelectGroup: vi.fn(),
          accounts: [],
          onSelectAccount: vi.fn(),
          onCreateAccount: vi.fn(async () => 'acc-local-1'),
          status: 'ready',
          meId: 'u1',
          currency: 'EUR',
          balances: { u1: -8450n, u2: 8450n },
          people: [
            { id: 'u1', name: 'You' },
            { id: 'u2', name: 'Alex' },
          ],
          initialMemberId: 'u2',
          blockedReason: 'Add an active EUR account to record settlements.',
          saving: false,
          onRecord: vi.fn(),
          onDone: vi.fn(),
          onAnother: vi.fn(),
          onBack: vi.fn(),
        }),
      ),
    );

    expect(html).toContain('Record in account · EUR');
    expect(html).toContain('Add an active EUR account to record settlements.');
    const matches = html.match(/Add EUR account/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it('renders inline Add EUR account next to No EUR account in GroupExpenseFormScreen', () => {
    const composer = {
      amount: '42.50',
      title: 'Tapas dinner',
      categoryId: '',
      accountId: '',
      method: 'equal',
      note: 'Table 4',
      merchant: 'Bar Central',
      occurredAt: Date.now(),
      payerIds: ['u1'],
      participantIds: ['u1', 'u2'],
      itemize: false,
      items: [],
      itemErrors: {},
      basis: {},
      payerAmounts: {},
      validation: 'Choose an account in the group currency.',
      stepErrors: { amount: '', details: '', paid: '', split: '' },
      draft: {
        totalMinor: 4250n,
        preview: [
          { userId: 'u1', amountMinor: 2125n },
          { userId: 'u2', amountMinor: 2125n },
        ],
        allocation: { tone: 'positive', label: 'Balanced' },
      },
      payerDraft: {
        payers: [{ userId: 'u1', amountMinor: 4250n }],
        allocation: { tone: 'positive', label: 'Balanced' },
      },
      set: vi.fn(),
      setMethod: vi.fn(),
      setBasis: vi.fn(),
      setPayerAmount: vi.fn(),
      togglePayer: vi.fn(),
      toggleParticipant: vi.fn(),
      setAllParticipants: vi.fn(),
      setItemize: vi.fn(),
      setItems: vi.fn(),
      reset: vi.fn(),
    } as unknown as ExpenseComposer;

    const html = renderToStaticMarkup(
      withTheme(
        React.createElement(GroupExpenseFormScreen, {
          signedIn: true,
          groups: [{ id: 'g1', name: 'Europe Trip', currency: 'EUR' }],
          selectedGroupId: 'g1',
          currency: 'EUR',
          accounts: [],
          members: [
            { userId: 'u1', name: 'You' },
            { userId: 'u2', name: 'Alex' },
          ],
          currentUserId: 'u1',
          composer,
          onSubmit: vi.fn(),
          onBack: vi.fn(),
          onCreateAccount: vi.fn(async () => 'acc-local-1'),
        }),
      ),
    );

    expect(html).toContain('No EUR account.');
    expect(html).toContain('Add EUR account');
    expect(html).toContain('Tapas dinner');
    expect(html).toContain('Bar Central');
    expect(html).toContain('Table 4');
  });

  it('commits a local EUR account offline and preserves account:<localId> dependency for splits and settlements', async () => {
    const userId = 'user-offline-1';
    const write = buildQuickAccountCreateWrite({
      ownerId: userId,
      name: 'Euro Travel Cash',
      type: 'cash',
      currency: 'EUR',
    });

    const localAccountId = await commitLocalWrite(
      userId,
      'account',
      'account.create',
      write.record,
      write.payload,
    );

    const createdAccount = await getLocalRecord(userId, 'account', localAccountId);
    expect(createdAccount).toBeDefined();
    expect(createdAccount?.currency).toBe('EUR');
    expect(createdAccount?.openingBalanceMinor).toBe(0n);

    // Queue a split expense referencing the newly created local account
    const expensePlan = planExpenseCreate({
      transactionId: 'tx-offline-1',
      ownerId: userId,
      group: { id: 'group-1', cloudId: 'cloud-group-1', currency: 'EUR' },
      account: createdAccount!,
      title: 'Train tickets',
      amountMinor: 5000n,
      currency: 'EUR',
      occurredAt: Date.now(),
      participants: [
        { userId, amountMinor: 2500n, method: 'equal' },
        { userId: 'user-2', amountMinor: 2500n, method: 'equal' },
      ],
      payers: [{ userId, amountMinor: 5000n }],
    });
    expect(expensePlan.dependencies).toContain(`account:${localAccountId}`);

    await commitLocalWrite(
      userId,
      expensePlan.entityType,
      expensePlan.operation,
      expensePlan.record,
      expensePlan.payload,
      {
        recordId: expensePlan.recordId,
        dependencies: expensePlan.dependencies,
        relatedRecords: expensePlan.relatedRecords,
      },
    );

    // Queue a settlement referencing the newly created local account
    await commitLocalWrite(
      userId,
      'settlement',
      'settlement.create',
      {
        groupId: 'cloud-group-1',
        fromUserId: userId,
        toUserId: 'user-2',
        accountId: localAccountId,
        amountMinor: 2500n,
        currency: 'EUR',
        occurredAt: Date.now(),
        createdAt: Date.now(),
      },
      {
        groupId: 'cloud-group-1',
        fromUserId: userId,
        toUserId: 'user-2',
        accountId: localAccountId,
        amountMinor: 2500n,
        currency: 'EUR',
        occurredAt: Date.now(),
      },
      {
        dependencies: [`account:${localAccountId}`],
      },
    );

    const outbox = await listOutbox(userId);
    expect(outbox.map((entry) => entry.operation)).toEqual([
      'account.create',
      'group.addExpense',
      'settlement.create',
    ]);
    expect(outbox[1]?.dependencies).toContain(`account:${localAccountId}`);
    expect(outbox[2]?.dependencies).toContain(`account:${localAccountId}`);
  });
});
