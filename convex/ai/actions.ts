/**
 * Writes FinAI proposes. A tool stores a pending action and shows a confirmation card; nothing
 * changes until the requesting user presses Confirm. `confirm` runs in that user's own action,
 * so the write goes through the same public mutation the app uses, with their auth, limits and
 * validation. Each action runs at most once (pending → running → done | failed).
 */
import { v } from 'convex/values';
import { api, internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  action,
  internalMutation,
  mutation,
  type ActionCtx,
  type QueryCtx,
} from '../_generated/server';
import { requireUser } from '../shared/auth';
import { activeLinkById, getListAccess } from '../lists/access';
import { allocateParticipants } from '../splits/domain';
import { toolErrorCode } from './agent';
import { executeManageAction, isManageKind } from './manageActions';
import { executeImport } from './importTools';
import { finaiAgent } from './config';
import { finaiActionKind, finaiActionStatus, finaiScopeType } from './validators';
import { resolveFinaiSettings, type FinaiSettings } from '../shared/finaiSettings';

export const propose = internalMutation({
  args: {
    userId: v.id('users'),
    scopeType: finaiScopeType,
    scopeId: v.string(),
    messageId: v.string(),
    kind: finaiActionKind,
    payload: v.string(),
    title: v.string(),
    ttlMs: v.number(),
  },
  handler: async (ctx, { ttlMs, ...args }): Promise<Id<'finaiActions'>> => {
    const now = Date.now();
    const existing = await ctx.db
      .query('finaiActions')
      .withIndex('by_message', (q) => q.eq('messageId', args.messageId))
      .collect();
    if (existing.length >= finaiAgent.maxProposals) throw new Error('TOO_MANY_PROPOSALS');
    const actionId = await ctx.db.insert('finaiActions', {
      ...args,
      status: 'pending',
      createdAt: now,
      expiresAt: now + ttlMs,
    });
    // Flip the row at its deadline so subscribed cards stop offering Confirm on their own.
    await ctx.scheduler.runAt(now + ttlMs, internal.ai.actions.expire, { actionId });
    return actionId;
  },
});

/** Marks a still-pending action expired once its deadline has passed. */
export const expire = internalMutation({
  args: { actionId: v.id('finaiActions') },
  handler: async (ctx, { actionId }) => {
    const row = await ctx.db.get(actionId);
    if (!row || row.status !== 'pending' || row.expiresAt > Date.now()) return;
    await ctx.db.patch(actionId, { status: 'expired', decidedAt: Date.now() });
  },
});

/**
 * A confirmation interrupted after `claim` (worker restart, timeout) stays `running`. After
 * this long it may be confirmed again; the action id is the idempotency key, so a retry can't
 * apply twice.
 */
const isStaleRunning = (row: Doc<'finaiActions'>, now: number) =>
  row.status === 'running' && (row.decidedAt ?? row.createdAt) + finaiAgent.staleRunningMs <= now;

const isListAction = (kind: Doc<'finaiActions'>['kind']) => kind.startsWith('list.');

async function listActionsEnabled(ctx: QueryCtx, userId: Id<'users'>) {
  const row = await ctx.db
    .query('finaiSettings')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();
  const settings = resolveFinaiSettings(row?.settings as Partial<FinaiSettings> | undefined);
  return settings.enabled && settings.allowActions && settings.dataScopes.lists;
}

export type FinaiActionView = {
  id: Id<'finaiActions'>;
  title: string;
  status: Doc<'finaiActions'>['status'];
  errorCode?: string;
  /** Whether the viewer may confirm a pending action or retry a failed import. */
  canDecide: boolean;
  /** False for an interrupted confirmation or retry whose write may already have happened. */
  canCancel: boolean;
  /** Available only to the action requester while they still have owner access to this live link. */
  resultUrl?: string;
};

async function ownerLinkResultUrl(
  ctx: QueryCtx,
  row: Doc<'finaiActions'>,
  viewerId: Id<'users'>,
): Promise<string | undefined> {
  if (
    row.userId !== viewerId ||
    row.status !== 'done' ||
    row.resultId === undefined ||
    (row.kind !== 'list.createLink' && row.kind !== 'list.rotateLink')
  )
    return undefined;
  let payload: unknown;
  try {
    payload = JSON.parse(row.payload);
  } catch {
    return undefined;
  }
  if (!payload || typeof payload !== 'object' || !('listId' in payload)) return undefined;
  const listId = ctx.db.normalizeId('transactionLists', String(payload.listId));
  const linkId = ctx.db.normalizeId('transactionListLinks', row.resultId);
  if (!listId || !linkId) return undefined;
  const [user, link, linkRecord] = await Promise.all([
    ctx.db.get(viewerId),
    activeLinkById(ctx, linkId),
    ctx.db.get(linkId),
  ]);
  if (
    !user ||
    !link ||
    link.listId !== listId ||
    !linkRecord ||
    linkRecord.listId !== listId ||
    linkRecord.createdBy !== viewerId
  )
    return undefined;
  const access = await getListAccess(ctx, listId, user);
  if (!access || access.role !== 'owner' || access.source === 'link') return undefined;
  return `https://fin.neeraj.fyi/list/shared/${link.token}`;
}

/** Action states for reply messages, keyed by message id, as the viewer sees them. */
export async function actionViews(
  ctx: QueryCtx,
  messageIds: readonly string[],
  viewerId: Id<'users'>,
): Promise<Map<string, FinaiActionView[]>> {
  const now = Date.now();
  const entries = await Promise.all(
    messageIds.map(async (messageId) => {
      const rows = await ctx.db
        .query('finaiActions')
        .withIndex('by_message', (q) => q.eq('messageId', messageId))
        .collect();
      const canUseListActions = rows.some((row) => isListAction(row.kind))
        ? await listActionsEnabled(ctx, viewerId)
        : true;
      const actions = await Promise.all(
        rows.map(async (row): Promise<FinaiActionView> => {
          const interruptedListAction = isStaleRunning(row, now) && isListAction(row.kind);
          const status = interruptedListAction
            ? 'failed'
            : isStaleRunning(row, now)
              ? 'pending'
              : row.status === 'pending' && row.expiresAt <= now
                ? 'expired'
                : row.status;
          const retryableImport = row.kind === 'transaction.import' && row.status === 'failed';
          const canDecide =
            (status === 'pending' || retryableImport) &&
            row.userId === viewerId &&
            (!isListAction(row.kind) || canUseListActions) &&
            !interruptedListAction;
          const resultUrl = canUseListActions
            ? await ownerLinkResultUrl(ctx, row, viewerId)
            : undefined;
          return {
            id: row._id,
            title: row.title,
            status,
            ...(interruptedListAction
              ? { errorCode: 'LIST_ACTION_INTERRUPTED' }
              : row.errorCode
                ? { errorCode: row.errorCode }
                : {}),
            canDecide,
            canCancel: canDecide && row.status === 'pending',
            ...(resultUrl ? { resultUrl } : {}),
          };
        }),
      );
      return [messageId, actions] as const;
    }),
  );
  return new Map(entries.filter(([, rows]) => rows.length > 0));
}

export const cancel = mutation({
  args: { actionId: v.id('finaiActions') },
  handler: async (ctx, { actionId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const row = await ctx.db.get(actionId);
    if (!row || row.userId !== user._id) throw new Error('ACTION_NOT_FOUND');
    // An interrupted confirmation may already have written: it can be retried, not cancelled.
    if (row.status !== 'pending') return row.status;
    await ctx.db.patch(actionId, { status: 'cancelled', decidedAt: Date.now() });
    return 'cancelled' as const;
  },
});

/** Moves a pending, unexpired action of the caller to `running` and returns it. */
export const claim = internalMutation({
  args: { actionId: v.id('finaiActions') },
  handler: async (ctx, { actionId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const row = await ctx.db.get(actionId);
    if (!row || row.userId !== user._id) throw new Error('ACTION_NOT_FOUND');
    const now = Date.now();
    if (isListAction(row.kind)) {
      if (!(await listActionsEnabled(ctx, user._id))) throw new Error('LIST_ACTIONS_DISABLED');
      // The list mutations do not accept an idempotency key. If a worker stopped after a
      // write but before `finish`, don't replay a create/share/rotate action and duplicate it.
      if (isStaleRunning(row, now)) throw new Error('LIST_ACTION_INTERRUPTED');
    }
    // Imports can retry a recorded failure because each row mutation is idempotent.
    if (
      isStaleRunning(row, now) ||
      (row.kind === 'transaction.import' && row.status === 'failed')
    ) {
      await ctx.db.patch(actionId, { status: 'running', decidedAt: now });
      return { kind: row.kind, payload: row.payload, userId: row.userId };
    }
    if (row.status !== 'pending') throw new Error('ACTION_ALREADY_DECIDED');
    if (row.expiresAt <= now) {
      await ctx.db.patch(actionId, { status: 'expired', decidedAt: now });
      throw new Error('ACTION_EXPIRED');
    }
    await ctx.db.patch(actionId, { status: 'running', decidedAt: now });
    return { kind: row.kind, payload: row.payload, userId: row.userId };
  },
});

export const finish = internalMutation({
  args: {
    actionId: v.id('finaiActions'),
    status: finaiActionStatus,
    resultId: v.optional(v.string()),
    errorCode: v.optional(v.string()),
  },
  handler: async (ctx, { actionId, ...patch }) => {
    // The conversation may have been deleted while the write ran.
    if (await ctx.db.get(actionId)) await ctx.db.patch(actionId, patch);
  },
});

type Payload = Record<string, unknown>;
const text = (payload: Payload, key: string) =>
  typeof payload[key] === 'string' ? (payload[key] as string) : undefined;
const minor = (payload: Payload, key: string) => {
  const value = text(payload, key);
  if (!value || !/^\d{1,19}$/.test(value)) throw new Error('INVALID_ACTION_PAYLOAD');
  return BigInt(value);
};

/** The caller's account for a currency: their default account if it matches, else the first. */
async function accountFor(ctx: ActionCtx, currency: string, preferred?: string) {
  const [accounts, me] = await Promise.all([
    ctx.runQuery(api.accounts.queries.list, {}),
    ctx.runQuery(api.users.queries.current, {}),
  ]);
  const inCurrency = accounts.filter((account) => account.currency === currency);
  const chosen =
    (preferred && inCurrency.find((account) => String(account.id) === preferred)) ||
    inCurrency.find((account) => String(account.id) === String(me?.defaultAccountId)) ||
    inCurrency[0];
  if (!chosen) throw new Error('NO_ACCOUNT_IN_CURRENCY');
  return chosen.id as Id<'accounts'>;
}

/** Runs one confirmed action through the app's own public mutations, as the caller. */
export async function executeAction(
  ctx: ActionCtx,
  kind: Doc<'finaiActions'>['kind'],
  payload: Payload,
  clientMutationId: string,
  userId?: Id<'users'>,
): Promise<string | undefined> {
  if (kind === 'transaction.import') return executeImport(ctx, payload, clientMutationId);
  if (isManageKind(kind)) {
    if (!userId) throw new Error('AUTH_REQUIRED');
    return executeManageAction(ctx, userId, kind, payload, clientMutationId);
  }
  switch (kind) {
    case 'transaction.create': {
      const currency = text(payload, 'currency')!;
      const type = text(payload, 'type') === 'income' ? 'income' : 'expense';
      const id = await ctx.runMutation(api.transactions.mutations.create, {
        accountId: await accountFor(ctx, currency, text(payload, 'accountId')),
        type,
        amountMinor: minor(payload, 'amountMinor'),
        currency,
        title: text(payload, 'title')!,
        categoryId: text(payload, 'categoryId') as Id<'categories'> | undefined,
        merchant: text(payload, 'merchant'),
        note: text(payload, 'note'),
        occurredAt: Number(payload.occurredAt) || Date.now(),
        clientMutationId,
      });
      return String(id);
    }
    case 'group.expense.create': {
      const currency = text(payload, 'currency')!;
      const total = minor(payload, 'amountMinor');
      const participantIds = Array.isArray(payload.participantIds)
        ? (payload.participantIds as string[])
        : [];
      const shares = allocateParticipants(total, participantIds, 'equal');
      const id = await ctx.runMutation(api.groups.mutations.addExpense, {
        groupId: text(payload, 'groupId') as Id<'groups'>,
        accountId: await accountFor(ctx, currency),
        title: text(payload, 'title')!,
        amountMinor: total,
        currency,
        occurredAt: Number(payload.occurredAt) || Date.now(),
        note: text(payload, 'note'),
        participants: shares.map((share) => ({
          userId: share.userId as Id<'users'>,
          amountMinor: share.amountMinor,
          method: 'equal' as const,
        })),
        clientMutationId,
      });
      return id ? String(id) : undefined;
    }
    case 'settlement.create': {
      const currency = text(payload, 'currency')!;
      const id = await ctx.runMutation(api.settlements.mutations.create, {
        groupId: text(payload, 'groupId') as Id<'groups'>,
        fromUserId: text(payload, 'fromUserId') as Id<'users'>,
        toUserId: text(payload, 'toUserId') as Id<'users'>,
        accountId: await accountFor(ctx, currency),
        amountMinor: minor(payload, 'amountMinor'),
        currency,
        occurredAt: Date.now(),
        note: text(payload, 'note'),
        clientMutationId,
      });
      return id ? String(id) : undefined;
    }
    case 'goal.contribute': {
      await ctx.runMutation(api.goals.mutations.contribute, {
        goalId: text(payload, 'goalId') as Id<'goals'>,
        amountMinor: minor(payload, 'amountMinor'),
        clientMutationId,
      });
      return undefined;
    }
    case 'group.nudge': {
      await ctx.runMutation(api.notifications.mutations.nudge, {
        groupId: text(payload, 'groupId') as Id<'groups'>,
        userId: text(payload, 'userId') as Id<'users'>,
      });
      return undefined;
    }
  }
}

export const confirm = action({
  args: { actionId: v.id('finaiActions') },
  handler: async (
    ctx,
    { actionId },
  ): Promise<{ status: 'done' | 'failed'; errorCode?: string; resultId?: string }> => {
    const claimed = await ctx.runMutation(internal.ai.actions.claim, { actionId });
    try {
      const payload = JSON.parse(claimed.payload) as Payload;
      // The action id doubles as the idempotency key, so a retried confirm cannot apply twice.
      const resultId = await executeAction(
        ctx,
        claimed.kind,
        payload,
        `finai:${actionId}`,
        claimed.userId,
      );
      await ctx.runMutation(internal.ai.actions.finish, { actionId, status: 'done', resultId });
      return { status: 'done', ...(resultId ? { resultId } : {}) };
    } catch (error) {
      const errorCode = toolErrorCode(error);
      console.warn('[ai] FinAI action failed', claimed.kind, errorCode);
      await ctx.runMutation(internal.ai.actions.finish, {
        actionId,
        status: 'failed',
        errorCode,
      });
      return { status: 'failed', errorCode };
    }
  },
});
