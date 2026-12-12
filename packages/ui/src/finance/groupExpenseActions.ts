import {
  isSynced,
  localIdOf,
  planExpenseDelete,
  planExpenseUpdate,
  planSettlementRemoval,
  type ExpenseUpdatePlanInput,
  type QueuedEntity,
  type QueuedWritePlan,
} from './groupExpenseOutbox';

export type LocalRecord = Record<string, unknown> & { id?: string; _id?: string };
export type GroupActionEntity = 'transaction' | 'account' | 'category' | 'settlement';
export type GroupExpenseUpdateRequest = Omit<ExpenseUpdatePlanInput, 'now'>;
/** `queued`: saved on this device and waiting to sync; otherwise already applied in the cloud. */
export type GroupWriteResult = { queued: boolean };

export type GroupExpenseActionContext = {
  userId: string;
  /** True only when signed in and connected, so a direct call can be attempted. */
  online: boolean;
  /** Pulls cloud changes after a direct call so local records catch up. */
  refresh: () => void;
};

export type GroupExpenseOutboxEntry = {
  entityType?: string;
  recordId?: string;
  status: string;
};

export type GroupExpenseCommitOptions = {
  recordId: string;
  dependencies: readonly string[];
  relatedRecords: readonly { entityType: QueuedEntity; record: LocalRecord }[];
  removedRecords: readonly { entityType: QueuedEntity; record: LocalRecord }[];
};

export type GroupExpenseActionsAdapter<
  TContext extends GroupExpenseActionContext = GroupExpenseActionContext,
> = {
  getMappedCloudId: (
    userId: string,
    entity: GroupActionEntity,
    localId: string,
  ) => Promise<string | null>;
  listOutbox: (userId: string) => Promise<readonly GroupExpenseOutboxEntry[]>;
  readLocal: (userId: string, entity: 'settlement') => Promise<readonly LocalRecord[]>;
  commitLocalWrite: (
    userId: string,
    entityType: QueuedWritePlan['entityType'],
    operation: QueuedWritePlan['operation'],
    record: LocalRecord,
    payload: Record<string, unknown>,
    options: GroupExpenseCommitOptions,
  ) => Promise<string>;
  randomUUID: () => string;
  mutateUpdateExpense: (context: TContext, payload: Record<string, unknown>) => Promise<unknown>;
  mutateDeleteExpense: (context: TContext, payload: Record<string, unknown>) => Promise<unknown>;
};

export function createGroupExpenseActions<
  TContext extends GroupExpenseActionContext = GroupExpenseActionContext,
>(adapter: GroupExpenseActionsAdapter<TContext>) {
  async function cloudId(
    userId: string,
    entity: GroupActionEntity,
    record: LocalRecord | undefined,
    fallback?: string,
  ): Promise<string | null> {
    if (record) {
      if (typeof record.cloudId === 'string') return record.cloudId;
      if (typeof record._id === 'string') return record._id;
      return adapter.getMappedCloudId(userId, entity, localIdOf(record));
    }
    if (!fallback) return null;
    return (await adapter.getMappedCloudId(userId, entity, fallback)) ?? fallback;
  }

  async function hasPendingWrites(userId: string, entity: GroupActionEntity, recordId: string) {
    return (await adapter.listOutbox(userId)).some(
      (entry) =>
        entry.entityType === entity && entry.recordId === recordId && entry.status !== 'synced',
    );
  }

  function enqueue(userId: string, plan: QueuedWritePlan): Promise<string> {
    return adapter.commitLocalWrite(
      userId,
      plan.entityType,
      plan.operation,
      plan.record,
      plan.payload,
      {
        recordId: plan.recordId,
        dependencies: plan.dependencies,
        relatedRecords: plan.relatedRecords,
        removedRecords: plan.removedRecords,
      },
    );
  }

  /**
   * Edits a group expense. Online, the change goes straight to Convex so conflicts such as
   * TRANSACTION_CHANGED surface immediately; offline (or while earlier edits are still queued)
   * it is applied optimistically and queued.
   */
  async function updateGroupExpense(
    context: TContext,
    request: GroupExpenseUpdateRequest,
  ): Promise<GroupWriteResult> {
    const plan = planExpenseUpdate(request);
    const { userId } = context;
    if (context.online && !(await hasPendingWrites(userId, 'transaction', plan.recordId))) {
      const [transactionId, accountId, categoryId] = await Promise.all([
        cloudId(userId, 'transaction', request.transaction),
        typeof plan.payload.accountId === 'string'
          ? cloudId(userId, 'account', request.account, plan.payload.accountId)
          : Promise.resolve(null),
        plan.payload.categoryId
          ? cloudId(userId, 'category', request.category, String(plan.payload.categoryId))
          : Promise.resolve(null),
      ]);
      if (
        transactionId &&
        (!plan.payload.accountId || accountId) &&
        (!plan.payload.categoryId || categoryId)
      ) {
        await adapter.mutateUpdateExpense(context, {
          ...plan.payload,
          transactionId,
          ...(accountId ? { accountId } : {}),
          ...(categoryId ? { categoryId } : {}),
          clientMutationId: adapter.randomUUID(),
        });
        context.refresh();
        return { queued: false };
      }
    }
    await enqueue(userId, plan);
    return { queued: true };
  }

  async function deleteGroupExpense(
    context: TContext,
    transaction: LocalRecord,
  ): Promise<GroupWriteResult> {
    const plan = planExpenseDelete(transaction, context.userId);
    const { userId } = context;
    if (context.online && !(await hasPendingWrites(userId, 'transaction', plan.recordId))) {
      const transactionId = await cloudId(userId, 'transaction', transaction);
      if (transactionId) {
        await adapter.mutateDeleteExpense(context, {
          ...plan.payload,
          transactionId,
          clientMutationId: adapter.randomUUID(),
        });
        context.refresh();
        return { queued: false };
      }
    }
    await enqueue(userId, plan);
    return { queued: true };
  }

  /**
   * Undoes a recorded payment. Always applied optimistically and queued, so it works offline;
   * the reopened balance shows immediately. Accepts the settlement record or any of its ids.
   */
  async function removeSettlement(
    context: TContext,
    settlement: string | LocalRecord,
  ): Promise<GroupWriteResult> {
    const record =
      typeof settlement === 'string'
        ? (await adapter.readLocal(context.userId, 'settlement')).find((item) =>
            [item.id, item._id, item.cloudId].includes(settlement),
          )
        : settlement;
    if (!record) throw new Error('SETTLEMENT_NOT_FOUND');
    if (record.deletedAt !== undefined) return { queued: false };
    await enqueue(context.userId, planSettlementRemoval(record, context.userId));
    if (context.online && isSynced(record)) context.refresh();
    return { queued: true };
  }

  return {
    cloudId,
    hasPendingWrites,
    enqueue,
    updateGroupExpense,
    deleteGroupExpense,
    removeSettlement,
  };
}
