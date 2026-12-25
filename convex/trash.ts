/**
 * Trash: deleting a transaction, account, category, goal, recurring rule or list moves it here
 * (the record keeps `deletedAt` / `archivedAt`). Items can be restored or deleted for good;
 * a daily job deletes items older than the user's retention (Settings → Trash, default 30 days).
 * Budgets trashed before budgets became category limits stay listed; restoring one sets its
 * category's limit instead of bringing the budget back. Chat messages are not part of Trash.
 */
import { v } from 'convex/values';
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { getOptionalUser, requireUser } from './shared/auth';
import { deleteStorageIfUnused } from './shared/storage';
import { recordSyncChange } from './sync/common';
import { formatMinor } from './shared/money';
import { foldBudgets } from './categories/fromBudgets';
import {
  accumulateTransactionBalanceDelta,
  applyAccountBalanceDeltas,
  applyTransactionBalanceDelta,
} from './accounts/balance';
import { verifiedNormalizedEmail } from './lists/access';

export const TRASH_KINDS = [
  'transaction',
  'account',
  'category',
  'budget',
  'goal',
  'recurring',
  'list',
] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];
export const TRASH_RETENTION_OPTIONS = [1, 7, 14, 30, 60, 90, 0] as const;
export const DEFAULT_TRASH_RETENTION_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const LIST_LIMIT = 200;

type TableOf = {
  transaction: 'transactions';
  account: 'accounts';
  category: 'categories';
  budget: 'budgets';
  goal: 'goals';
  recurring: 'recurringRules';
  list: 'transactionLists';
};
const TABLE: TableOf = {
  transaction: 'transactions',
  account: 'accounts',
  category: 'categories',
  budget: 'budgets',
  goal: 'goals',
  recurring: 'recurringRules',
  list: 'transactionLists',
};

const kindValidator = v.union(
  v.literal('transaction'),
  v.literal('account'),
  v.literal('category'),
  v.literal('budget'),
  v.literal('goal'),
  v.literal('recurring'),
  v.literal('list'),
);

export type TrashItem = {
  kind: TrashKind;
  id: string;
  title: string;
  subtitle: string;
  deletedAt: number;
  /** When it will be deleted for good; null when retention is "never". */
  purgeAt: number | null;
};

export async function retentionDays(ctx: QueryCtx, userId: Id<'users'>): Promise<number> {
  const settings = await ctx.db
    .query('userSettings')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();
  const days = settings?.trashRetentionDays;
  return typeof days === 'number' && days >= 0 ? days : DEFAULT_TRASH_RETENTION_DAYS;
}

const deletedAtOf = (kind: TrashKind, doc: Record<string, unknown>) =>
  Number(
    (kind === 'transaction' ? doc.deletedAt : kind === 'list' ? doc.trashedAt : doc.archivedAt) ??
      0,
  );

function describe(
  kind: TrashKind,
  doc: Record<string, unknown>,
): { title: string; subtitle: string } {
  switch (kind) {
    case 'transaction': {
      const amount =
        typeof doc.amountMinor === 'bigint' && typeof doc.currency === 'string'
          ? formatMinor(doc.amountMinor, doc.currency)
          : '';
      const when = new Date(Number(doc.occurredAt ?? 0)).toISOString().slice(0, 10);
      return {
        title: String(doc.title || doc.merchant || 'Transaction'),
        subtitle: [amount, String(doc.type ?? ''), when].filter(Boolean).join(' · '),
      };
    }
    case 'account':
      return {
        title: String(doc.name ?? 'Account'),
        subtitle: `Account · ${String(doc.currency ?? '')}`,
      };
    case 'category':
      return {
        title: String(doc.name ?? 'Category'),
        subtitle: `Category · ${String(doc.kind ?? 'expense')}`,
      };
    case 'budget':
      // Budgets are now category limits: restoring one sets its category's limit.
      return {
        title: String(doc.name ?? 'Budget'),
        subtitle: 'Budget · restores as a category limit',
      };
    case 'goal': {
      const target =
        typeof doc.targetAmountMinor === 'bigint' && typeof doc.currency === 'string'
          ? formatMinor(doc.targetAmountMinor, doc.currency)
          : '';
      return {
        title: String(doc.name ?? 'Goal'),
        subtitle: ['Goal', target].filter(Boolean).join(' · '),
      };
    }
    case 'recurring':
      return {
        title: String(doc.name ?? 'Recurring'),
        subtitle: `Recurring · ${String(doc.frequency ?? '')}`,
      };
    case 'list':
      return {
        title: String(doc.name ?? 'List'),
        subtitle: `List · ${String(doc.transactionCount ?? 0)} transactions`,
      };
  }
}

async function trashedOfKind(ctx: QueryCtx, userId: Id<'users'>, kind: TrashKind, limit: number) {
  // Restrict to transactions without a group before applying limits or pagination.
  if (kind === 'transaction')
    return ctx.db
      .query('transactions')
      .withIndex('by_owner_group_deletedAt', (q) =>
        q.eq('ownerId', userId).eq('groupId', undefined).gt('deletedAt', 0),
      )
      .order('desc')
      .take(limit);
  if (kind === 'list') {
    const [owned, trashedBy] = await Promise.all([
      ctx.db
        .query('transactionLists')
        .withIndex('by_owner_trashedAt', (q) => q.eq('ownerId', userId).gt('trashedAt', 0))
        .order('desc')
        .take(limit),
      ctx.db
        .query('transactionLists')
        .withIndex('by_trashedBy_trashedAt', (q) => q.eq('trashedBy', userId).gt('trashedAt', 0))
        .order('desc')
        .take(limit),
    ]);
    const unique = new Map<string, Doc<'transactionLists'>>();
    for (const list of [...owned, ...trashedBy]) unique.set(String(list._id), list);
    return [...unique.values()]
      .sort((left, right) => right.trashedAt! - left.trashedAt!)
      .slice(0, limit);
  }
  const table = TABLE[kind] as 'accounts' | 'categories' | 'budgets' | 'goals' | 'recurringRules';
  return ctx.db
    .query(table)
    .withIndex('by_owner_archivedAt', (q) => q.eq('ownerId', userId).gt('archivedAt', 0))
    .order('desc')
    .take(limit);
}

/** Everything in your Trash, newest first, with when each item will be deleted for good. */
export const list = query({
  args: { kind: v.optional(kindValidator) },
  handler: async (ctx, { kind }) => {
    const user = await getOptionalUser(ctx);
    if (!user) return { items: [] as TrashItem[], retentionDays: DEFAULT_TRASH_RETENTION_DAYS };
    const days = await retentionDays(ctx, user._id);
    const kinds = kind ? [kind] : TRASH_KINDS;
    const items: TrashItem[] = [];
    for (const each of kinds) {
      const rows = await trashedOfKind(ctx, user._id, each, LIST_LIMIT);
      for (const row of rows) {
        const doc = row as unknown as Record<string, unknown>;
        const deletedAt = deletedAtOf(each, doc);
        const itemDays =
          each === 'list'
            ? await retentionDays(ctx, (row as Doc<'transactionLists'>).ownerId)
            : days;
        items.push({
          kind: each,
          id: String(row._id),
          ...describe(each, doc),
          deletedAt,
          purgeAt:
            itemDays > 0 && (each === 'transaction' || typeof doc.trashedAt === 'number')
              ? deletedAt + itemDays * DAY
              : null,
        });
      }
    }
    items.sort((a, b) => b.deletedAt - a.deletedAt);
    return { items: items.slice(0, LIST_LIMIT), retentionDays: days };
  },
});
/**
 * Returns one bounded page from one Trash kind. Convex allows only one paginated query in a
 * query execution, so an all-kinds cursor walks the kinds in order instead of merging sources.
 */
export const listPage = query({
  args: { kind: v.optional(kindValidator), cursor: v.optional(v.string()) },
  handler: async (ctx, { kind, cursor }) => {
    const user = await getOptionalUser(ctx);
    if (!user)
      return {
        items: [] as TrashItem[],
        retentionDays: DEFAULT_TRASH_RETENTION_DAYS,
        cursor: null,
      };
    const days = await retentionDays(ctx, user._id);
    const kinds = kind ? [kind] : TRASH_KINDS;
    let kindIndex = 0;
    let pageCursor: string | null = null;
    let listPhase: 'owner' | 'trasher' = 'owner';
    if (cursor) {
      try {
        const parsed: unknown = JSON.parse(cursor);
        if (
          parsed &&
          typeof parsed === 'object' &&
          'kind' in parsed &&
          parsed.kind === (kind ?? null) &&
          'kindIndex' in parsed &&
          typeof parsed.kindIndex === 'number' &&
          Number.isInteger(parsed.kindIndex) &&
          parsed.kindIndex >= 0 &&
          parsed.kindIndex < kinds.length &&
          'pageCursor' in parsed &&
          (parsed.pageCursor === null || typeof parsed.pageCursor === 'string') &&
          (!('listPhase' in parsed) ||
            parsed.listPhase === 'owner' ||
            parsed.listPhase === 'trasher')
        ) {
          kindIndex = parsed.kindIndex;
          pageCursor = parsed.pageCursor;
          if (
            'listPhase' in parsed &&
            (parsed.listPhase === 'owner' || parsed.listPhase === 'trasher')
          )
            listPhase = parsed.listPhase;
        } else {
          throw new Error('INVALID_CURSOR');
        }
      } catch {
        throw new Error('INVALID_CURSOR');
      }
    }

    const currentKind = kinds[kindIndex]!;
    const page =
      currentKind === 'list'
        ? listPhase === 'owner'
          ? await ctx.db
              .query('transactionLists')
              .withIndex('by_owner_trashedAt', (q) => q.eq('ownerId', user._id).gt('trashedAt', 0))
              .order('desc')
              .paginate({ numItems: 40, cursor: pageCursor })
          : await ctx.db
              .query('transactionLists')
              .withIndex('by_trashedBy_trashedAt', (q) =>
                q.eq('trashedBy', user._id).gt('trashedAt', 0),
              )
              .order('desc')
              .paginate({ numItems: 40, cursor: pageCursor })
        : currentKind === 'transaction'
          ? await ctx.db
              .query('transactions')
              .withIndex('by_owner_group_deletedAt', (q) =>
                q.eq('ownerId', user._id).eq('groupId', undefined).gt('deletedAt', 0),
              )
              .order('desc')
              .paginate({ numItems: 40, cursor: pageCursor })
          : await ctx.db
              .query(
                TABLE[currentKind] as
                  'accounts' | 'categories' | 'budgets' | 'goals' | 'recurringRules',
              )
              .withIndex('by_owner_archivedAt', (q) =>
                q.eq('ownerId', user._id).gt('archivedAt', 0),
              )
              .order('desc')
              .paginate({ numItems: 40, cursor: pageCursor });
    const items: TrashItem[] = [];
    const pageRows =
      currentKind === 'list' && listPhase === 'trasher'
        ? page.page.filter((row) => row.ownerId !== user._id)
        : page.page;
    for (const row of pageRows) {
      const doc = row as unknown as Record<string, unknown>;
      const deletedAt = deletedAtOf(currentKind, doc);
      const itemDays =
        currentKind === 'list'
          ? await retentionDays(ctx, (row as Doc<'transactionLists'>).ownerId)
          : days;
      items.push({
        kind: currentKind,
        id: String(row._id),
        ...describe(currentKind, doc),
        deletedAt,
        purgeAt: itemDays > 0 ? deletedAt + itemDays * DAY : null,
      });
    }

    let nextKindIndex = kindIndex;
    let nextPageCursor: string | null = page.continueCursor;
    let nextListPhase = listPhase;
    if (page.isDone) {
      if (currentKind === 'list' && listPhase === 'owner') {
        nextListPhase = 'trasher';
        nextPageCursor = null;
      } else {
        nextKindIndex++;
        nextListPhase = 'owner';
        nextPageCursor = null;
      }
    }
    const more = nextKindIndex < kinds.length;
    return {
      items,
      retentionDays: days,
      cursor: more
        ? JSON.stringify({
            kind: kind ?? null,
            kindIndex: nextKindIndex,
            pageCursor: nextPageCursor,
            ...(currentKind === 'list' && nextKindIndex === kindIndex
              ? { listPhase: nextListPhase }
              : {}),
          })
        : null,
    };
  },
});

export const setRetention = mutation({
  args: { days: v.number() },
  handler: async (ctx, { days }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    if (!(TRASH_RETENTION_OPTIONS as readonly number[]).includes(days))
      throw new Error('INVALID_RETENTION');
    const settings = await ctx.db
      .query('userSettings')
      .withIndex('by_user', (q) => q.eq('userId', user._id))
      .unique();
    if (!settings) throw new Error('SETTINGS_NOT_FOUND');
    const now = Date.now();
    await ctx.db.patch(settings._id, { trashRetentionDays: days, updatedAt: now });
    const updated = await ctx.db.get(settings._id);
    await recordSyncChange(ctx, user._id, 'userSettings', String(settings._id), now, updated);
    return days;
  },
});

async function owned(ctx: QueryCtx, userId: Id<'users'>, kind: TrashKind, id: string) {
  const table = TABLE[kind];
  const docId = ctx.db.normalizeId(table, id);
  if (!docId) return null;
  const doc = (await ctx.db.get(docId)) as
    (Doc<TableOf[TrashKind]> & { ownerId: Id<'users'> }) | null;
  if (!doc || doc.ownerId !== userId) return null;
  return doc;
}

async function isListOwner(ctx: MutationCtx, list: Doc<'transactionLists'>, userId: Id<'users'>) {
  if (list.ownerId === userId || (list.creatorId === userId && list.creatorLeftAt === undefined))
    return true;
  const grants = await ctx.db
    .query('transactionListShares')
    .withIndex('by_list', (q) => q.eq('listId', list._id))
    .collect();
  const user = await ctx.db.get(userId);
  const email = verifiedNormalizedEmail(user);
  return grants.some(
    (grant) =>
      grant.role === 'owner' &&
      (grant.userId === userId ||
        (!grant.userId && email !== undefined && grant.email?.trim().toLowerCase() === email)),
  );
}

async function purgeListRelations(ctx: MutationCtx, list: Doc<'transactionLists'>) {
  const [items, shares, links, states] = await Promise.all([
    ctx.db
      .query('transactionListItems')
      .withIndex('by_list_position', (q) => q.eq('listId', list._id))
      .collect(),
    ctx.db
      .query('transactionListShares')
      .withIndex('by_list', (q) => q.eq('listId', list._id))
      .collect(),
    ctx.db
      .query('transactionListLinks')
      .withIndex('by_list', (q) => q.eq('listId', list._id))
      .collect(),
    ctx.db
      .query('transactionListUserStates')
      .withIndex('by_list', (q) => q.eq('listId', list._id))
      .collect(),
  ]);
  for (const item of items) await ctx.db.delete(item._id);
  for (const share of shares) await ctx.db.delete(share._id);
  for (const link of links) await ctx.db.delete(link._id);
  for (const state of states) await ctx.db.delete(state._id);
  await ctx.db.delete(list._id);
}

const RESTORE_COMPANION_PAGE_SIZE = 50;
const ACCOUNT_TRANSACTION_PAGE_SIZE = 20;
const EXPIRY_PAGE_SIZE = 25;

type CompanionKind = 'account' | 'category';

async function restoreCompanionPage(
  ctx: MutationCtx,
  userId: Id<'users'>,
  kind: CompanionKind,
  parentId: string,
  cursor: string | null,
  now: number,
) {
  const table = kind === 'category' ? 'categories' : 'accounts';
  const normalizedId = ctx.db.normalizeId(table, parentId);
  if (!normalizedId) return 0;
  const parent = await ctx.db.get(normalizedId);
  if (!parent || parent.ownerId !== userId || parent.archivedAt !== undefined) return 0;
  const marker = `${kind}:${parentId}`;
  const page = await ctx.db
    .query('transactions')
    .withIndex('by_owner_trashedWith', (q) => q.eq('ownerId', userId).eq('trashedWith', marker))
    .paginate({ numItems: RESTORE_COMPANION_PAGE_SIZE, cursor });
  let restored = 0;
  const balanceDeltas = new Map<Id<'accounts'>, bigint>();
  for (const row of page.page) {
    if (row.deletedAt === undefined) continue;
    if (row.accountId) {
      const account = await ctx.db.get(row.accountId);
      if (!account || account.ownerId !== userId || account.archivedAt !== undefined) continue;
    }
    await ctx.db.patch(row._id, {
      deletedAt: undefined,
      trashedWith: undefined,
      updatedAt: now,
    });
    const updated = await ctx.db.get(row._id);
    accumulateTransactionBalanceDelta(ctx, balanceDeltas, row, updated);
    await recordSyncChange(ctx, userId, 'transactions', String(row._id), now, updated);
    restored += 1;
  }
  await applyAccountBalanceDeltas(ctx, balanceDeltas);
  if (!page.isDone)
    await ctx.scheduler.runAfter(0, internal.trash.continueRestoreCompanions, {
      userId,
      kind,
      parentId,
      cursor: page.continueCursor,
      now,
    });
  return restored;
}

export const continueRestoreCompanions = internalMutation({
  args: {
    userId: v.id('users'),
    kind: v.union(v.literal('account'), v.literal('category')),
    parentId: v.string(),
    cursor: v.union(v.string(), v.null()),
    now: v.number(),
  },
  handler: async (ctx, args) =>
    restoreCompanionPage(ctx, args.userId, args.kind, args.parentId, args.cursor, args.now),
});

async function purgeTransaction(
  ctx: MutationCtx,
  userId: Id<'users'>,
  transaction: Doc<'transactions'>,
  now: number,
) {
  const tags = await ctx.db
    .query('transactionTags')
    .withIndex('by_transaction', (q) => q.eq('transactionId', transaction._id))
    .collect();
  for (const tag of tags) {
    await recordSyncChange(ctx, userId, 'transactionTags', String(tag._id), now, undefined, now);
    await ctx.db.delete(tag._id);
  }
  const receipts = await ctx.db
    .query('receipts')
    .withIndex('by_transaction', (q) => q.eq('transactionId', transaction._id))
    .collect();
  for (const receipt of receipts) {
    await recordSyncChange(
      ctx,
      receipt.ownerId,
      'receipts',
      String(receipt._id),
      now,
      undefined,
      now,
    );
    await ctx.db.delete(receipt._id);
    await deleteStorageIfUnused(ctx, receipt.storageId);
  }
  await ctx.db.delete(transaction._id);
  await applyTransactionBalanceDelta(ctx, transaction, null);
  await recordSyncChange(ctx, userId, 'transactions', String(transaction._id), now, undefined, now);
}

type AccountPurgePage = {
  userId: Id<'users'>;
  accountId: Id<'accounts'>;
  phase: 'source' | 'transfer';
  cursor: string | null;
  now: number;
};

async function purgeAccountPage(ctx: MutationCtx, args: AccountPurgePage) {
  const account = await ctx.db.get(args.accountId);
  if (!account || account.ownerId !== args.userId || account.archivedAt === undefined)
    return { purged: 0, done: true };
  const page =
    args.phase === 'source'
      ? await ctx.db
          .query('transactions')
          .withIndex('by_account', (q) => q.eq('accountId', args.accountId))
          .paginate({ numItems: ACCOUNT_TRANSACTION_PAGE_SIZE, cursor: args.cursor })
      : await ctx.db
          .query('transactions')
          .withIndex('by_transferAccountId', (q) =>
            q.eq('transferAccountId', String(args.accountId)),
          )
          .paginate({ numItems: ACCOUNT_TRANSACTION_PAGE_SIZE, cursor: args.cursor });
  let purged = 0;
  for (const row of page.page) {
    if (row.ownerId !== args.userId || row.groupId !== undefined) continue;
    await purgeTransaction(ctx, args.userId, row, args.now);
    purged += 1;
  }
  if (!page.isDone || args.phase === 'source') {
    const phase = page.isDone ? 'transfer' : args.phase;
    await ctx.scheduler.runAfter(0, internal.trash.continueAccountPurge, {
      ...args,
      phase,
      cursor: page.isDone ? null : page.continueCursor,
    });
    return { purged, done: false };
  }
  await recordSyncChange(
    ctx,
    args.userId,
    'accounts',
    String(account._id),
    args.now,
    { ...account, purgedAt: args.now },
    args.now,
  );
  await ctx.db.delete(account._id);
  return { purged, done: true };
}

export const continueAccountPurge = internalMutation({
  args: {
    userId: v.id('users'),
    accountId: v.id('accounts'),
    phase: v.union(v.literal('source'), v.literal('transfer')),
    cursor: v.union(v.string(), v.null()),
    now: v.number(),
  },
  handler: async (ctx, args) => purgeAccountPage(ctx, args),
});

/** Moves a record out of Trash (and anything trashed together with it). */
export async function restoreItem(
  ctx: MutationCtx,
  userId: Id<'users'>,
  kind: TrashKind,
  id: string,
) {
  if (kind === 'list') {
    const listId = ctx.db.normalizeId('transactionLists', id);
    const list = listId ? await ctx.db.get(listId) : null;
    if (!list || list.trashedAt === undefined) throw new Error('NOT_FOUND');
    if (!(await isListOwner(ctx, list, userId))) throw new Error('INSUFFICIENT_PERMISSION');
    await ctx.db.patch(list._id, {
      deletedAt: undefined,
      trashedAt: undefined,
      trashedBy: undefined,
      updatedAt: Date.now(),
    });
    // Bearer links were revoked on trash and stay revoked after restoration.
    return { restored: 1 };
  }
  const doc = await owned(ctx, userId, kind, id);
  if (!doc) throw new Error('NOT_FOUND');
  const record = doc as unknown as Record<string, unknown>;
  if (!deletedAtOf(kind, record)) return { restored: 0 };
  if (kind === 'transaction' && record.groupId !== undefined) throw new Error('NOT_IN_TRASH');
  if (kind === 'budget') {
    // Budgets were folded into category limits: bring it back as its category's limit.
    await foldBudgets(ctx, userId, [doc as Doc<'budgets'>], { includeTrashed: true });
    return { restored: 1 };
  }
  const now = Date.now();
  if (kind === 'transaction' && record.accountId !== undefined) {
    const account = await ctx.db.get(record.accountId as Id<'accounts'>);
    if (!account || account.archivedAt !== undefined) throw new Error('ACCOUNT_IN_TRASH');
  }
  if (kind === 'account' && record.purgingAt !== undefined) throw new Error('PURGE_IN_PROGRESS');
  const category = kind === 'category' ? (doc as Doc<'categories'>) : null;
  const accountRecord = kind === 'account' ? (doc as Doc<'accounts'>) : null;
  const user =
    (category && (category.restoreDefaultExpense || category.restoreDefaultIncome)) ||
    (accountRecord?.restoreDefaultAccount ?? false)
      ? await ctx.db.get(userId)
      : null;
  const restoreDefaultExpense =
    category?.restoreDefaultExpense === true && user?.defaultExpenseCategoryId === undefined;
  const restoreDefaultIncome =
    category?.restoreDefaultIncome === true && user?.defaultIncomeCategoryId === undefined;
  const restoreDefaultAccount =
    accountRecord?.restoreDefaultAccount === true && user?.defaultAccountId === undefined;
  const patch: Record<string, unknown> =
    kind === 'transaction'
      ? { deletedAt: undefined, deletedBy: undefined, trashedWith: undefined, updatedAt: now }
      : kind === 'recurring'
        ? {
            archivedAt: undefined,
            trashedAt: undefined,
            enabled: record.enabledBeforeTrash ?? true,
            enabledBeforeTrash: undefined,
            updatedAt: now,
          }
        : kind === 'category'
          ? {
              archivedAt: undefined,
              trashedAt: undefined,
              trashTransactionsPending: undefined,
              restoreDefaultExpense: undefined,
              restoreDefaultIncome: undefined,
              updatedAt: now,
            }
          : {
              archivedAt: undefined,
              trashedAt: undefined,
              purgingAt: undefined,
              restoreDefaultAccount: undefined,
              updatedAt: now,
            };
  await ctx.db.patch(doc._id, patch as never);
  const updated = await ctx.db.get(doc._id);
  if (kind === 'transaction') {
    await applyTransactionBalanceDelta(
      ctx,
      doc as Doc<'transactions'>,
      updated as Doc<'transactions'> | null,
    );
  }
  await recordSyncChange(ctx, userId, TABLE[kind], String(doc._id), now, updated);
  if (user && (restoreDefaultExpense || restoreDefaultIncome || restoreDefaultAccount)) {
    const defaults = {
      ...(restoreDefaultExpense ? { defaultExpenseCategoryId: category!._id } : {}),
      ...(restoreDefaultIncome ? { defaultIncomeCategoryId: category!._id } : {}),
      ...(restoreDefaultAccount ? { defaultAccountId: accountRecord!._id } : {}),
      updatedAt: now,
    };
    await ctx.db.patch(user._id, defaults);
    await recordSyncChange(ctx, userId, 'users', String(user._id), now, { ...user, ...defaults });
  }
  let restored = 1;
  if (kind === 'category' || kind === 'account') {
    restored += await restoreCompanionPage(ctx, userId, kind, String(doc._id), null, now);
  }
  return { restored };
}

/** Deletes a trashed record for good (with dependents that can't exist without it). */
export async function purgeItem(
  ctx: MutationCtx,
  userId: Id<'users'>,
  kind: TrashKind,
  id: string,
) {
  if (kind === 'list') {
    const listId = ctx.db.normalizeId('transactionLists', id);
    const list = listId ? await ctx.db.get(listId) : null;
    if (!list || (list.ownerId !== userId && list.trashedBy !== userId)) return { purged: 0 };
    if (list.trashedAt === undefined) throw new Error('NOT_IN_TRASH');
    await purgeListRelations(ctx, list);
    return { purged: 1 };
  }
  const doc = await owned(ctx, userId, kind, id);
  if (!doc) return { purged: 0 };
  const record = doc as unknown as Record<string, unknown>;
  if (!deletedAtOf(kind, record) || (kind === 'transaction' && record.groupId !== undefined))
    throw new Error('NOT_IN_TRASH');
  const now = Date.now();
  if (kind === 'category' && record.trashTransactionsPending === true)
    throw new Error('CATEGORY_TRASH_IN_PROGRESS');
  if (kind === 'transaction') {
    await purgeTransaction(ctx, userId, doc as Doc<'transactions'>, now);
    return { purged: 1 };
  }
  if (kind === 'account') {
    if (record.purgingAt !== undefined) return { purged: 0, more: true };
    const accountId = doc._id as Id<'accounts'>;
    const [sourceGroup, transferGroup] = await Promise.all([
      ctx.db
        .query('transactions')
        .withIndex('by_account_deletedAt_groupId', (q) =>
          q.eq('accountId', accountId).eq('deletedAt', undefined).gt('groupId', ''),
        )
        .first(),
      ctx.db
        .query('transactions')
        .withIndex('by_transferAccountId_deletedAt_groupId', (q) =>
          q.eq('transferAccountId', String(accountId)).eq('deletedAt', undefined).gt('groupId', ''),
        )
        .first(),
    ]);
    if (sourceGroup || transferGroup) throw new Error('ACCOUNT_IN_USE_BY_GROUP_EXPENSE');
    await ctx.db.patch(accountId, { purgingAt: now, updatedAt: now });
    const result = await purgeAccountPage(ctx, {
      userId,
      accountId,
      phase: 'source',
      cursor: null,
      now,
    });
    return { purged: result.purged + 1, more: !result.done };
  }
  if (kind === 'goal') {
    const contributions = await ctx.db
      .query('goalContributions')
      .withIndex('by_goal', (q) => q.eq('goalId', doc._id as Id<'goals'>))
      .collect();
    for (const row of contributions) {
      await recordSyncChange(
        ctx,
        userId,
        'goalContributions',
        String(row._id),
        now,
        undefined,
        now,
      );
      await ctx.db.delete(row._id);
    }
  }
  await recordSyncChange(
    ctx,
    userId,
    TABLE[kind],
    String(doc._id),
    now,
    { ...doc, purgedAt: now },
    now,
  );
  await ctx.db.delete(doc._id);
  return { purged: 1 };
}

export const restore = mutation({
  args: { kind: kindValidator, id: v.string() },
  handler: async (ctx, { kind, id }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    return restoreItem(ctx, user._id, kind as TrashKind, id);
  },
});

export const purge = mutation({
  args: { kind: kindValidator, id: v.string() },
  handler: async (ctx, { kind, id }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    return purgeItem(ctx, user._id, kind as TrashKind, id);
  },
});

/** Deletes everything in Trash for good, up to 100 items per call. */
export const empty = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    let purged = 0;
    let more = false;
    let inProgress = false;
    for (const kind of TRASH_KINDS) {
      const rows = await trashedOfKind(ctx, user._id, kind, 100 - purged + 1);
      for (const row of rows) {
        if (purged >= 100) {
          more = true;
          break;
        }
        try {
          const result = await purgeItem(ctx, user._id, kind, String(row._id));
          if ('more' in result && result.more) {
            inProgress = true;
            continue;
          }
          if (result.purged > 0) purged += 1;
        } catch (error) {
          if (error instanceof Error && error.message === 'CATEGORY_TRASH_IN_PROGRESS') {
            inProgress = true;
            continue;
          }
          throw error;
        }
      }
      if (more) break;
    }
    return { purged, more, inProgress };
  },
});

/** Daily: deletes items whose owner's retention has passed, paging past retained items. */
export const purgeExpired = internalMutation({
  args: {
    kindIndex: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { kindIndex = 0, cursor = null }) => {
    const now = Date.now();
    const cutoff = now - DAY; // the shortest retention is one day
    const retention = new Map<string, number>();
    const kind = TRASH_KINDS[kindIndex];
    if (!kind) return { processed: 0 };
    const page =
      kind === 'transaction'
        ? await ctx.db
            .query('transactions')
            .withIndex('by_deletedAt', (q) => q.gt('deletedAt', 0).lt('deletedAt', cutoff))
            .paginate({ numItems: EXPIRY_PAGE_SIZE, cursor })
        : kind === 'list'
          ? await ctx.db
              .query('transactionLists')
              .withIndex('by_trashedAt', (q) => q.gt('trashedAt', 0).lt('trashedAt', cutoff))
              .paginate({ numItems: EXPIRY_PAGE_SIZE, cursor })
          : await ctx.db
              .query(
                TABLE[kind] as 'accounts' | 'categories' | 'budgets' | 'goals' | 'recurringRules',
              )
              .withIndex('by_archivedAt', (q) => q.gt('archivedAt', 0).lt('archivedAt', cutoff))
              .paginate({ numItems: EXPIRY_PAGE_SIZE, cursor });
    let processed = 0;
    for (const row of page.page) {
      const doc = row as unknown as Record<string, unknown>;
      if (kind === 'transaction' && doc.groupId !== undefined) continue;
      // Legacy archives have no Trash marker and remain indefinite.
      if (kind !== 'transaction' && typeof doc.trashedAt !== 'number') continue;
      const owner = String(doc.ownerId);
      if (!retention.has(owner))
        retention.set(owner, await retentionDays(ctx, doc.ownerId as Id<'users'>));
      const days = retention.get(owner)!;
      if (days <= 0 || deletedAtOf(kind, doc) > now - days * DAY) continue;
      try {
        await purgeItem(ctx, doc.ownerId as Id<'users'>, kind, String(row._id));
        processed += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (
          message !== 'ACCOUNT_IN_USE_BY_GROUP_EXPENSE' &&
          message !== 'CATEGORY_TRASH_IN_PROGRESS'
        )
          throw error;
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(1000, internal.trash.purgeExpired, {
        kindIndex,
        cursor: page.continueCursor,
      });
    } else if (kindIndex + 1 < TRASH_KINDS.length) {
      await ctx.scheduler.runAfter(1000, internal.trash.purgeExpired, {
        kindIndex: kindIndex + 1,
        cursor: null,
      });
    }
    return { processed };
  },
});
