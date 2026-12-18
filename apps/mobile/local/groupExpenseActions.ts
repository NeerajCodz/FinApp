import * as Crypto from 'expo-crypto';
import type { ConvexReactClient } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  createGroupExpenseActions,
  type GroupExpenseActionContext,
  type GroupExpenseUpdateRequest,
  type GroupWriteResult,
} from '@finapp/ui/finance/group-expense-actions';
import { getMappedCloudId, listActiveOutbox, readLocal, type LocalRecord } from './repository';
import { commitLocalWrite } from './commands';

export type { GroupExpenseUpdateRequest, GroupWriteResult };

type Context = GroupExpenseActionContext & {
  convex: ConvexReactClient;
};

const actions = createGroupExpenseActions<Context>({
  getMappedCloudId,
  listOutbox: listActiveOutbox,
  readLocal: (userId, entity) => readLocal<LocalRecord>(userId, entity),
  commitLocalWrite,
  randomUUID: () => Crypto.randomUUID(),
  mutateUpdateExpense: (context, payload) =>
    context.convex.mutation(api.groups.mutations.updateExpense, payload as never),
  mutateDeleteExpense: (context, payload) =>
    context.convex.mutation(api.groups.mutations.deleteExpense, payload as never),
});

/**
 * Edits a group expense. Online, the change goes straight to Convex so conflicts such as
 * TRANSACTION_CHANGED surface immediately; offline (or while earlier edits are still queued)
 * it is applied optimistically and queued.
 */
export const updateGroupExpense = actions.updateGroupExpense;
export const deleteGroupExpense = actions.deleteGroupExpense;

/**
 * Undoes a recorded payment. Always applied optimistically and queued, so it works offline;
 * the reopened balance shows immediately. Accepts the settlement record or any of its ids.
 */
export const removeSettlement = actions.removeSettlement;
