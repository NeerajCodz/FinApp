import { describe, expect, it, vi } from 'vitest';
import { api } from '@convex/_generated/api';
import {
  createConflictRecordResolver,
  createOutboxEntryRunner,
  createOutboxMutationDispatcher,
} from '../../packages/ui/src/finance/syncDispatcher';
import type { OfflineSyncEntity } from '../../packages/ui/src/finance/syncOutbox';

const MAPPED_IDS: Record<string, string> = {
  'account:local-acct': 'cloud-acct',
  'account:local-xfer': 'cloud-xfer',
  'category:local-cat': 'cloud-cat',
  'category:local-parent': 'cloud-parent',
  'transaction:local-txn': 'cloud-txn',
  'group:local-group': 'cloud-group',
  'settlement:local-settle': 'cloud-settle',
  'goal:local-goal': 'cloud-goal',
  'recurringRule:local-rule': 'cloud-rule',
  'notification:local-notif': 'cloud-notif',
};

describe('shared syncDispatcher', () => {
  it('dispatches all 42 outbox operations with uniform mapId resolution', async () => {
    const calls: Array<{ mutation: unknown; args: Record<string, unknown> }> = [];
    const dispatch = createOutboxMutationDispatcher<
      { operation: string; payload: string },
      OfflineSyncEntity
    >({
      decodePayload: (raw) => JSON.parse(raw) as Record<string, unknown>,
      getMappedCloudId: async (_userId, entity, localId) =>
        MAPPED_IDS[`${entity}:${localId}`] ?? null,
      mutate: async (mutation, args) => {
        calls.push({ mutation, args });
        return 'ok';
      },
    });

    const cases: Array<{
      operation: string;
      payload: Record<string, unknown>;
      expectedMutation: unknown | null;
      expectedArgs?: Record<string, unknown>;
    }> = [
      {
        operation: 'account.create',
        payload: { name: 'Checking' },
        expectedMutation: api.accounts.mutations.create,
        expectedArgs: { name: 'Checking' },
      },
      {
        operation: 'account.rename',
        payload: { accountId: 'local-acct', name: 'Main' },
        expectedMutation: api.accounts.mutations.rename,
        expectedArgs: { accountId: 'cloud-acct', name: 'Main' },
      },
      {
        operation: 'account.updateDetails',
        payload: { accountId: 'local-acct', notes: 'Primary' },
        expectedMutation: api.accounts.mutations.updateDetails,
        expectedArgs: { accountId: 'cloud-acct', notes: 'Primary' },
      },
      {
        operation: 'account.setIcon',
        payload: { accountId: 'local-acct', icon: 'wallet' },
        expectedMutation: api.accounts.mutations.setIcon,
        expectedArgs: { accountId: 'cloud-acct', icon: 'wallet' },
      },
      {
        operation: 'account.setColor',
        payload: { accountId: 'local-acct', color: '#111111' },
        expectedMutation: api.accounts.mutations.setColor,
        expectedArgs: { accountId: 'cloud-acct', color: '#111111' },
      },
      {
        operation: 'account.archive',
        payload: { accountId: 'local-acct' },
        expectedMutation: api.accounts.mutations.archive,
        expectedArgs: { accountId: 'cloud-acct' },
      },
      {
        operation: 'category.create',
        payload: { name: 'Coffee', parentId: 'local-parent' },
        expectedMutation: api.categories.mutations.create,
        expectedArgs: { name: 'Coffee', parentId: 'cloud-parent' },
      },
      {
        operation: 'category.rename',
        payload: { categoryId: 'local-cat', name: 'Dining' },
        expectedMutation: api.categories.mutations.rename,
        expectedArgs: { categoryId: 'cloud-cat', name: 'Dining' },
      },
      {
        operation: 'category.setIcon',
        payload: { categoryId: 'local-cat', icon: 'coffee' },
        expectedMutation: api.categories.mutations.setIcon,
        expectedArgs: { categoryId: 'cloud-cat', icon: 'coffee' },
      },
      {
        operation: 'category.setPreferences',
        payload: { categoryId: 'local-cat', pinned: true },
        expectedMutation: api.categories.mutations.setPreferences,
        expectedArgs: { categoryId: 'cloud-cat', pinned: true },
      },
      {
        operation: 'category.setLimit',
        payload: { categoryId: 'local-cat', limitMinor: '5000' },
        expectedMutation: api.categories.mutations.setLimit,
        expectedArgs: { categoryId: 'cloud-cat', limitMinor: '5000' },
      },
      {
        operation: 'category.archive',
        payload: { categoryId: 'local-cat' },
        expectedMutation: api.categories.mutations.archive,
        expectedArgs: { categoryId: 'cloud-cat' },
      },
      { operation: 'budget.create', payload: {}, expectedMutation: null },
      { operation: 'budget.update', payload: {}, expectedMutation: null },
      { operation: 'budget.archive', payload: {}, expectedMutation: null },
      {
        operation: 'transaction.create',
        payload: {
          accountId: 'local-acct',
          categoryId: 'local-cat',
          transferAccountId: 'local-xfer',
          amountMinor: '1200',
        },
        expectedMutation: api.transactions.mutations.create,
        expectedArgs: {
          accountId: 'cloud-acct',
          categoryId: 'cloud-cat',
          transferAccountId: 'cloud-xfer',
          amountMinor: '1200',
        },
      },
      {
        operation: 'transaction.update',
        payload: {
          transactionId: 'local-txn',
          accountId: 'local-acct',
          categoryId: 'local-cat',
          transferAccountId: 'local-xfer',
        },
        expectedMutation: api.transactions.mutations.update,
        expectedArgs: {
          transactionId: 'cloud-txn',
          accountId: 'cloud-acct',
          categoryId: 'cloud-cat',
          transferAccountId: 'cloud-xfer',
        },
      },
      {
        operation: 'transaction.delete',
        payload: { transactionId: 'local-txn' },
        expectedMutation: api.transactions.mutations.softDelete,
        expectedArgs: { transactionId: 'cloud-txn' },
      },
      {
        operation: 'group.create',
        payload: { name: 'Trip' },
        expectedMutation: api.groups.mutations.create,
        expectedArgs: { name: 'Trip' },
      },
      {
        operation: 'group.update',
        payload: { groupId: 'local-group', name: 'Ski Trip' },
        expectedMutation: api.groups.mutations.updateSettings,
        expectedArgs: { groupId: 'cloud-group', name: 'Ski Trip' },
      },
      {
        operation: 'group.setMemberRole',
        payload: { groupId: 'local-group', memberId: 'u2', role: 'admin' },
        expectedMutation: api.groups.mutations.setMemberRole,
        expectedArgs: { groupId: 'cloud-group', memberId: 'u2', role: 'admin' },
      },
      {
        operation: 'group.addExpense',
        payload: {
          groupId: 'local-group',
          accountId: '',
          categoryId: 'local-cat',
          title: 'Dinner',
        },
        expectedMutation: api.groups.mutations.addExpense,
        expectedArgs: { groupId: 'cloud-group', categoryId: 'cloud-cat', title: 'Dinner' },
      },
      {
        operation: 'settlement.create',
        payload: { groupId: 'local-group', accountId: 'local-acct', amountMinor: '500' },
        expectedMutation: api.settlements.mutations.create,
        expectedArgs: { groupId: 'cloud-group', accountId: 'cloud-acct', amountMinor: '500' },
      },
      {
        operation: 'group.updateExpense',
        payload: {
          transactionId: 'local-txn',
          accountId: 'local-acct',
          categoryId: 'local-cat',
        },
        expectedMutation: api.groups.mutations.updateExpense,
        expectedArgs: {
          transactionId: 'cloud-txn',
          accountId: 'cloud-acct',
          categoryId: 'cloud-cat',
        },
      },
      {
        operation: 'group.deleteExpense',
        payload: { transactionId: 'local-txn' },
        expectedMutation: api.groups.mutations.deleteExpense,
        expectedArgs: { transactionId: 'cloud-txn' },
      },
      {
        operation: 'settlement.remove',
        payload: { settlementId: 'local-settle' },
        expectedMutation: api.settlements.mutations.remove,
        expectedArgs: { settlementId: 'cloud-settle' },
      },
      {
        operation: 'goal.create',
        payload: { name: 'Emergency', accountId: 'local-acct' },
        expectedMutation: api.goals.mutations.create,
        expectedArgs: { name: 'Emergency', accountId: 'cloud-acct' },
      },
      {
        operation: 'goal.setIcon',
        payload: { goalId: 'local-goal', icon: 'target' },
        expectedMutation: api.goals.mutations.setIcon,
        expectedArgs: { goalId: 'cloud-goal', icon: 'target' },
      },
      {
        operation: 'goal.update',
        payload: { goalId: 'local-goal', accountId: 'local-acct' },
        expectedMutation: api.goals.mutations.update,
        expectedArgs: { goalId: 'cloud-goal', accountId: 'cloud-acct' },
      },
      {
        operation: 'goal.archive',
        payload: { goalId: 'local-goal' },
        expectedMutation: api.goals.mutations.archive,
        expectedArgs: { goalId: 'cloud-goal' },
      },
      {
        operation: 'goal.contribute',
        payload: { goalId: 'local-goal', amountMinor: '1000' },
        expectedMutation: api.goals.mutations.contribute,
        expectedArgs: { goalId: 'cloud-goal', amountMinor: '1000' },
      },
      {
        operation: 'recurring.create',
        payload: { accountId: 'local-acct', title: 'Rent' },
        expectedMutation: api.recurring.mutations.create,
        expectedArgs: { accountId: 'cloud-acct', title: 'Rent' },
      },
      {
        operation: 'recurring.setEnabled',
        payload: { ruleId: 'local-rule', enabled: false },
        expectedMutation: api.recurring.mutations.setEnabled,
        expectedArgs: { ruleId: 'cloud-rule', enabled: false },
      },
      {
        operation: 'recurring.delete',
        payload: { ruleId: 'local-rule' },
        expectedMutation: api.recurring.mutations.remove,
        expectedArgs: { ruleId: 'cloud-rule' },
      },
      {
        operation: 'notification.preferences',
        payload: { digest: true },
        expectedMutation: api.notifications.mutations.setPreferences,
        expectedArgs: { digest: true },
      },
      {
        operation: 'notification.markRead',
        payload: { notificationId: 'local-notif' },
        expectedMutation: api.notifications.mutations.markRead,
        expectedArgs: { notificationId: 'cloud-notif' },
      },
      {
        operation: 'notification.markAllRead',
        payload: { before: 1234 },
        expectedMutation: api.notifications.mutations.markAllRead,
        expectedArgs: { before: 1234 },
      },
      {
        operation: 'notification.markUnread',
        payload: { notificationId: 'local-notif' },
        expectedMutation: api.notifications.mutations.markUnread,
        expectedArgs: { notificationId: 'cloud-notif' },
      },
      {
        operation: 'notification.remove',
        payload: { notificationId: 'local-notif' },
        expectedMutation: api.notifications.mutations.remove,
        expectedArgs: { notificationId: 'cloud-notif' },
      },
      {
        operation: 'user.update',
        payload: { name: 'Alex' },
        expectedMutation: api.users.mutations.update,
        expectedArgs: { name: 'Alex' },
      },
      {
        operation: 'user.defaultAccount',
        payload: { accountId: 'local-acct' },
        expectedMutation: api.users.mutations.setDefaultAccount,
        expectedArgs: { accountId: 'cloud-acct' },
      },
      {
        operation: 'user.defaultCategory',
        payload: { categoryId: null, transactionType: 'expense' },
        expectedMutation: api.users.mutations.setDefaultCategory,
        expectedArgs: { categoryId: null, transactionType: 'expense' },
      },
    ];

    expect(cases).toHaveLength(42);
    for (const testCase of cases) {
      calls.length = 0;
      const result = await dispatch('user-1', {
        operation: testCase.operation,
        payload: JSON.stringify(testCase.payload),
      });
      if (testCase.expectedMutation === null) {
        expect(result).toBeNull();
        expect(calls).toHaveLength(0);
      } else {
        expect(calls).toHaveLength(1);
        expect(calls[0]).toEqual({
          mutation: testCase.expectedMutation,
          args: testCase.expectedArgs,
        });
      }
    }

    await expect(dispatch('user-1', { operation: 'unknown.op', payload: '{}' })).rejects.toThrow(
      'UNSUPPORTED_SYNC_OPERATION:unknown.op',
    );
  });

  it('validates receipts and supports platform pre-handlers in createOutboxEntryRunner', async () => {
    const mutate = vi.fn(async () => undefined);
    const queryReceipt = vi.fn(async () => ({
      serverId: 'cloud-1',
      revision: 42n,
      updatedAt: 123456,
    }));
    const run = createOutboxEntryRunner<{
      operation: string;
      payload: Record<string, unknown>;
      clientMutationId: string;
    }>({
      decodePayload: (payload) => payload,
      getMappedCloudId: async () => null,
      mutate,
      queryReceipt,
      beforeMutation: async (userId, entry) => {
        if (entry.operation === 'sync.bootstrap') {
          return { serverId: userId, revision: '0', updatedAt: 999 };
        }
        return null;
      },
    });

    const preHandled = await run('user-1', {
      operation: 'sync.bootstrap',
      payload: { days: 30 },
      clientMutationId: 'mut-boot',
    });
    expect(preHandled).toEqual({ serverId: 'user-1', revision: '0', updatedAt: 999 });
    expect(mutate).not.toHaveBeenCalled();

    const normal = await run('user-1', {
      operation: 'user.update',
      payload: { name: 'Sam' },
      clientMutationId: 'mut-1',
    });
    expect(normal).toEqual({ serverId: 'cloud-1', revision: '42', updatedAt: 123456 });
    expect(mutate).toHaveBeenCalledTimes(1);

    queryReceipt.mockResolvedValueOnce({ serverId: '', revision: '', updatedAt: null } as never);
    await expect(
      run('user-1', {
        operation: 'user.update',
        payload: { name: 'Sam' },
        clientMutationId: 'mut-missing',
      }),
    ).rejects.toThrow('SYNC_RECEIPT_REQUIRED');
  });

  it('resolves conflict records with pull fallback, open-conflict filtering, and local fallback', async () => {
    const pullChanges = vi.fn(async () => {
      throw new Error('offline');
    });
    const readConflicts = vi.fn(async () => [
      {
        id: 'c-resolved',
        entityType: 'transaction' as OfflineSyncEntity,
        recordId: 'txn-1',
        localRecord: { id: 'txn-1', note: 'old local' },
        cloudRecord: { id: 'txn-1', note: 'resolved cloud' },
        localUpdatedAt: 1,
        cloudUpdatedAt: 2,
        createdAt: 3,
        resolvedAt: 99,
      },
      {
        id: 'c-open',
        entityType: 'transaction' as OfflineSyncEntity,
        recordId: 'txn-1',
        localRecord: { id: 'txn-1', note: 'local' },
        cloudRecord: { id: 'txn-1', note: 'open cloud' },
        localUpdatedAt: 4,
        cloudUpdatedAt: 5,
        createdAt: 6,
        resolvedAt: null,
      },
    ]);
    const getLocalRecord = vi.fn(async () => ({
      id: 'txn-2',
      note: 'local fallback',
    }));
    const resolve = createConflictRecordResolver({
      pullChanges,
      readConflicts,
      getLocalRecord,
    });

    expect(await resolve('user-1', { entityType: undefined, recordId: undefined })).toBeNull();
    expect(await resolve('user-1', { entityType: 'transaction', recordId: 'txn-1' })).toEqual({
      id: 'txn-1',
      note: 'open cloud',
    });
    expect(await resolve('user-1', { entityType: 'transaction', recordId: 'txn-2' })).toEqual({
      id: 'txn-2',
      note: 'local fallback',
    });
  });
});
