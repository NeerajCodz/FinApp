import { api } from '@convex/_generated/api';
import type {
  OfflineSyncConflict,
  OfflineSyncEntity,
  OfflineSyncRecord,
  OutboxEntryBase,
  SyncReceipt,
} from './syncOutbox';

export type MutationReceiptResult = {
  serverId?: string | null;
  revision?: string | bigint | null;
  updatedAt: number | null;
} | null;

export type MutationDispatcherAdapter<
  TEntry extends Pick<OutboxEntryBase, 'operation' | 'payload'> = Pick<
    OutboxEntryBase,
    'operation' | 'payload'
  >,
  TEntity extends string = OfflineSyncEntity,
> = {
  decodePayload: (payload: TEntry['payload']) => Record<string, unknown>;
  getMappedCloudId: (userId: string, entity: TEntity, localId: string) => Promise<string | null>;
  mutate: (mutation: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

export function createOutboxMutationDispatcher<
  TEntry extends Pick<OutboxEntryBase, 'operation' | 'payload'> = Pick<
    OutboxEntryBase,
    'operation' | 'payload'
  >,
  TEntity extends string = OfflineSyncEntity,
>(adapter: MutationDispatcherAdapter<TEntry, TEntity>) {
  return async function dispatchMutation(userId: string, entry: TEntry): Promise<unknown> {
    const payload = adapter.decodePayload(entry.payload);
    const mapId = async (entity: OfflineSyncEntity, id: unknown): Promise<string> => {
      const value = String(id ?? '');
      return (await adapter.getMappedCloudId(userId, entity as TEntity, value)) ?? value;
    };

    switch (entry.operation) {
      case 'account.create':
        return adapter.mutate(api.accounts.mutations.create, payload);
      case 'account.rename':
        return adapter.mutate(api.accounts.mutations.rename, {
          ...payload,
          accountId: await mapId('account', payload.accountId),
        });
      case 'account.updateDetails':
        return adapter.mutate(api.accounts.mutations.updateDetails, {
          ...payload,
          accountId: await mapId('account', payload.accountId),
        });
      case 'account.setIcon':
        return adapter.mutate(api.accounts.mutations.setIcon, {
          ...payload,
          accountId: await mapId('account', payload.accountId),
        });
      case 'account.setColor':
        return adapter.mutate(api.accounts.mutations.setColor, {
          ...payload,
          accountId: await mapId('account', payload.accountId),
        });
      case 'account.archive':
        return adapter.mutate(api.accounts.mutations.archive, {
          ...payload,
          accountId: await mapId('account', payload.accountId),
        });
      case 'category.create':
        return adapter.mutate(api.categories.mutations.create, {
          ...payload,
          ...(typeof payload.parentId === 'string'
            ? { parentId: await mapId('category', payload.parentId) }
            : {}),
        });
      case 'category.rename':
        return adapter.mutate(api.categories.mutations.rename, {
          ...payload,
          categoryId: await mapId('category', payload.categoryId),
        });
      case 'category.setIcon':
        return adapter.mutate(api.categories.mutations.setIcon, {
          ...payload,
          categoryId: await mapId('category', payload.categoryId),
        });
      case 'category.setPreferences':
        return adapter.mutate(api.categories.mutations.setPreferences, {
          ...payload,
          categoryId: await mapId('category', payload.categoryId),
        });
      case 'category.setLimit':
        return adapter.mutate(api.categories.mutations.setLimit, {
          ...payload,
          categoryId: await mapId('category', payload.categoryId),
        });
      case 'category.archive':
        return adapter.mutate(api.categories.mutations.archive, {
          ...payload,
          categoryId: await mapId('category', payload.categoryId),
        });
      // Budgets became category limits: budget changes queued by an older version are dropped.
      case 'budget.create':
      case 'budget.update':
      case 'budget.archive':
        return null;
      case 'transaction.create': {
        const categoryId = typeof payload.categoryId === 'string' ? payload.categoryId : null;
        const transferAccountId =
          typeof payload.transferAccountId === 'string' ? payload.transferAccountId : null;
        const [mappedAccountId, mappedCategoryId, mappedTransferAccountId] = await Promise.all([
          mapId('account', payload.accountId),
          categoryId ? mapId('category', categoryId) : Promise.resolve(null),
          transferAccountId ? mapId('account', transferAccountId) : Promise.resolve(null),
        ]);
        return adapter.mutate(api.transactions.mutations.create, {
          ...payload,
          accountId: mappedAccountId,
          ...(mappedCategoryId ? { categoryId: mappedCategoryId } : {}),
          ...(mappedTransferAccountId ? { transferAccountId: mappedTransferAccountId } : {}),
        });
      }
      case 'transaction.update': {
        const categoryId = typeof payload.categoryId === 'string' ? payload.categoryId : null;
        const transferAccountId =
          typeof payload.transferAccountId === 'string' ? payload.transferAccountId : null;
        const [mappedTransactionId, mappedAccountId, mappedCategoryId, mappedTransferAccountId] =
          await Promise.all([
            mapId('transaction', payload.transactionId),
            mapId('account', payload.accountId),
            categoryId ? mapId('category', categoryId) : Promise.resolve(null),
            transferAccountId ? mapId('account', transferAccountId) : Promise.resolve(null),
          ]);
        return adapter.mutate(api.transactions.mutations.update, {
          ...payload,
          transactionId: mappedTransactionId,
          accountId: mappedAccountId,
          ...(mappedCategoryId ? { categoryId: mappedCategoryId } : {}),
          ...(mappedTransferAccountId ? { transferAccountId: mappedTransferAccountId } : {}),
        });
      }
      case 'transaction.delete':
        return adapter.mutate(api.transactions.mutations.softDelete, {
          ...payload,
          transactionId: await mapId('transaction', payload.transactionId),
        });
      case 'group.create':
        return adapter.mutate(api.groups.mutations.create, payload);
      case 'group.update':
        return adapter.mutate(api.groups.mutations.updateSettings, {
          ...payload,
          groupId: await mapId('group', payload.groupId),
        });
      case 'group.setMemberRole':
        return adapter.mutate(api.groups.mutations.setMemberRole, {
          ...payload,
          groupId: await mapId('group', payload.groupId),
        });
      case 'group.addExpense': {
        const { accountId: rawAccountId, ...rest } = payload;
        const accountId =
          typeof rawAccountId === 'string' && rawAccountId ? rawAccountId : undefined;
        const categoryId = typeof payload.categoryId === 'string' ? payload.categoryId : undefined;
        const [mappedGroupId, mappedAccountId, mappedCategoryId] = await Promise.all([
          mapId('group', payload.groupId),
          accountId ? mapId('account', accountId) : Promise.resolve(undefined),
          categoryId !== undefined ? mapId('category', categoryId) : Promise.resolve(undefined),
        ]);
        return adapter.mutate(api.groups.mutations.addExpense, {
          ...rest,
          groupId: mappedGroupId,
          ...(mappedAccountId !== undefined ? { accountId: mappedAccountId } : {}),
          ...(mappedCategoryId !== undefined ? { categoryId: mappedCategoryId } : {}),
        });
      }
      case 'settlement.create': {
        const [mappedGroupId, mappedAccountId] = await Promise.all([
          mapId('group', payload.groupId),
          mapId('account', payload.accountId),
        ]);
        return adapter.mutate(api.settlements.mutations.create, {
          ...payload,
          groupId: mappedGroupId,
          accountId: mappedAccountId,
        });
      }
      case 'group.updateExpense': {
        const { accountId: rawAccountId, ...rest } = payload;
        const accountId =
          typeof rawAccountId === 'string' && rawAccountId ? rawAccountId : undefined;
        const categoryId = typeof payload.categoryId === 'string' ? payload.categoryId : undefined;
        const [mappedTransactionId, mappedAccountId, mappedCategoryId] = await Promise.all([
          mapId('transaction', payload.transactionId),
          accountId ? mapId('account', accountId) : Promise.resolve(undefined),
          categoryId !== undefined ? mapId('category', categoryId) : Promise.resolve(undefined),
        ]);
        return adapter.mutate(api.groups.mutations.updateExpense, {
          ...rest,
          transactionId: mappedTransactionId,
          ...(mappedAccountId !== undefined ? { accountId: mappedAccountId } : {}),
          ...(mappedCategoryId !== undefined ? { categoryId: mappedCategoryId } : {}),
        });
      }
      case 'group.deleteExpense':
        return adapter.mutate(api.groups.mutations.deleteExpense, {
          ...payload,
          transactionId: await mapId('transaction', payload.transactionId),
        });
      case 'settlement.remove':
        return adapter.mutate(api.settlements.mutations.remove, {
          ...payload,
          settlementId: await mapId('settlement', payload.settlementId),
        });
      case 'goal.create':
        return adapter.mutate(api.goals.mutations.create, {
          ...payload,
          ...(typeof payload.accountId === 'string'
            ? { accountId: await mapId('account', payload.accountId) }
            : {}),
        });
      case 'goal.setIcon':
        return adapter.mutate(api.goals.mutations.setIcon, {
          ...payload,
          goalId: await mapId('goal', payload.goalId),
        });
      case 'goal.update':
        return adapter.mutate(api.goals.mutations.update, {
          ...payload,
          goalId: await mapId('goal', payload.goalId),
          ...(typeof payload.accountId === 'string'
            ? { accountId: await mapId('account', payload.accountId) }
            : {}),
        });
      case 'goal.archive':
        return adapter.mutate(api.goals.mutations.archive, {
          ...payload,
          goalId: await mapId('goal', payload.goalId),
        });
      case 'goal.contribute':
        return adapter.mutate(api.goals.mutations.contribute, {
          ...payload,
          goalId: await mapId('goal', payload.goalId),
        });
      case 'goal.updateContribution':
        return adapter.mutate(api.goals.mutations.updateContribution, {
          ...payload,
          contributionId: await mapId('goalContribution', payload.contributionId),
          ...(typeof payload.accountId === 'string'
            ? { accountId: await mapId('account', payload.accountId) }
            : {}),
        });
      case 'goal.removeContribution':
        return adapter.mutate(api.goals.mutations.removeContribution, {
          ...payload,
          contributionId: await mapId('goalContribution', payload.contributionId),
        });
      case 'recurring.create':
        return adapter.mutate(api.recurring.mutations.create, {
          ...payload,
          accountId: await mapId('account', payload.accountId),
          ...(typeof payload.categoryId === 'string' && payload.categoryId
            ? { categoryId: await mapId('category', payload.categoryId) }
            : {}),
        });
      case 'recurring.update':
        return adapter.mutate(api.recurring.mutations.update, {
          ...payload,
          ruleId: await mapId('recurringRule', payload.ruleId),
          ...(typeof payload.accountId === 'string' && payload.accountId
            ? { accountId: await mapId('account', payload.accountId) }
            : {}),
          ...(typeof payload.categoryId === 'string' && payload.categoryId
            ? { categoryId: await mapId('category', payload.categoryId) }
            : {}),
        });
      case 'recurring.recordOccurrence':
        return adapter.mutate(api.recurring.mutations.recordOccurrence, {
          ...payload,
          ruleId: await mapId('recurringRule', payload.ruleId),
        });
      case 'recurring.setEnabled':
        return adapter.mutate(api.recurring.mutations.setEnabled, {
          ...payload,
          ruleId: await mapId('recurringRule', payload.ruleId),
        });
      case 'recurring.delete':
        return adapter.mutate(api.recurring.mutations.remove, {
          ...payload,
          ruleId: await mapId('recurringRule', payload.ruleId),
        });
      case 'notification.preferences':
        return adapter.mutate(api.notifications.mutations.setPreferences, payload);
      case 'notification.markRead':
        return adapter.mutate(api.notifications.mutations.markRead, {
          ...payload,
          notificationId: await mapId('notification', payload.notificationId),
        });
      case 'notification.markAllRead':
        return adapter.mutate(api.notifications.mutations.markAllRead, payload);
      case 'notification.markUnread':
        return adapter.mutate(api.notifications.mutations.markUnread, {
          ...payload,
          notificationId: await mapId('notification', payload.notificationId),
        });
      case 'notification.remove':
        return adapter.mutate(api.notifications.mutations.remove, {
          ...payload,
          notificationId: await mapId('notification', payload.notificationId),
        });
      case 'user.update':
        return adapter.mutate(api.users.mutations.update, payload);
      case 'user.defaultAccount':
        return adapter.mutate(api.users.mutations.setDefaultAccount, {
          ...payload,
          accountId:
            typeof payload.accountId === 'string'
              ? await mapId('account', payload.accountId)
              : null,
        });
      case 'user.defaultCategory':
        return adapter.mutate(api.users.mutations.setDefaultCategory, {
          ...payload,
          categoryId:
            typeof payload.categoryId === 'string'
              ? await mapId('category', payload.categoryId)
              : null,
        });
      default:
        throw new Error(`UNSUPPORTED_SYNC_OPERATION:${entry.operation}`);
    }
  };
}

export type OutboxEntryRunnerAdapter<
  TEntry extends Pick<OutboxEntryBase, 'operation' | 'payload' | 'clientMutationId'> = Pick<
    OutboxEntryBase,
    'operation' | 'payload' | 'clientMutationId'
  >,
  TEntity extends string = OfflineSyncEntity,
> = MutationDispatcherAdapter<TEntry, TEntity> & {
  queryReceipt: (clientMutationId: string) => Promise<MutationReceiptResult>;
  beforeMutation?: (userId: string, entry: TEntry) => Promise<SyncReceipt | null | undefined>;
};

export function createOutboxEntryRunner<
  TEntry extends Pick<OutboxEntryBase, 'operation' | 'payload' | 'clientMutationId'> = Pick<
    OutboxEntryBase,
    'operation' | 'payload' | 'clientMutationId'
  >,
  TEntity extends string = OfflineSyncEntity,
>(adapter: OutboxEntryRunnerAdapter<TEntry, TEntity>) {
  const dispatchMutation = createOutboxMutationDispatcher(adapter);

  return async function runOutboxEntry(userId: string, entry: TEntry): Promise<SyncReceipt> {
    if (adapter.beforeMutation) {
      const handled = await adapter.beforeMutation(userId, entry);
      if (handled) return handled;
    }
    await dispatchMutation(userId, entry);
    const receipt = await adapter.queryReceipt(entry.clientMutationId);
    if (!receipt?.serverId || !receipt.revision || receipt.updatedAt === null) {
      throw new Error('SYNC_RECEIPT_REQUIRED');
    }
    return {
      serverId: String(receipt.serverId),
      revision: String(receipt.revision),
      updatedAt: receipt.updatedAt,
    };
  };
}

export type ConflictRecordResolverAdapter<
  TRecord extends OfflineSyncRecord = OfflineSyncRecord,
  TEntity extends string = OfflineSyncEntity,
> = {
  pullChanges: (userId: string) => Promise<unknown>;
  readConflicts: (userId: string) => Promise<readonly OfflineSyncConflict<TRecord, TEntity>[]>;
  getLocalRecord: (userId: string, entityType: TEntity, id: string) => Promise<TRecord | null>;
};

export function createConflictRecordResolver<
  TEntry extends Pick<OutboxEntryBase, 'entityType' | 'recordId'> = Pick<
    OutboxEntryBase,
    'entityType' | 'recordId'
  >,
  TRecord extends OfflineSyncRecord = OfflineSyncRecord,
  TEntity extends string = OfflineSyncEntity,
>(adapter: ConflictRecordResolverAdapter<TRecord, TEntity>) {
  return async function resolveConflictRecord(
    userId: string,
    entry: TEntry,
  ): Promise<TRecord | null> {
    if (!entry.entityType || !entry.recordId) return null;
    try {
      await adapter.pullChanges(userId);
    } catch {
      /* Fall back to local snapshot if pulling latest cloud record fails. */
    }
    const openConflicts = (await adapter.readConflicts(userId)).filter(
      (conflict) => conflict.resolvedAt == null,
    );
    const matched = openConflicts.find(
      (conflict) =>
        conflict.entityType === entry.entityType && conflict.recordId === entry.recordId,
    );
    if (matched) return matched.cloudRecord;
    return adapter.getLocalRecord(userId, entry.entityType as TEntity, entry.recordId);
  };
}
