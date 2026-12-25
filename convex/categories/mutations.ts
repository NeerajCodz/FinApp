import { internalMutation, mutation, type MutationCtx } from '../_generated/server';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { v } from 'convex/values';
import { requireUser } from '../shared/auth';
import { assertCurrency, assertPositiveAmount } from '../shared/validators';
import { publishMutationResult, recordSyncChange, replayMutationResult } from '../sync/common';
import { assertClientId } from '../shared/clientId';
import { isStarterCategoryClientId } from './starters';
import { isValidAlertPercent } from './limits';
import { accumulateTransactionBalanceDelta, applyAccountBalanceDeltas } from '../accounts/balance';

function assertAlertPercent(value: number | null | undefined) {
  if (value !== undefined && value !== null && !isValidAlertPercent(value))
    throw new Error('INVALID_CATEGORY');
}

export const create = mutation({
  args: {
    name: v.string(),
    icon: v.optional(v.string()),
    color: v.optional(v.string()),
    kind: v.optional(v.union(v.literal('expense'), v.literal('income'))),
    parentId: v.optional(v.string()),
    notes: v.optional(v.string()),
    includeInBudgets: v.optional(v.boolean()),
    monthlyLimitMinor: v.optional(v.int64()),
    limitCurrency: v.optional(v.string()),
    /** Alert when this % of the monthly limit is spent (1-100, default 80). */
    limitAlertPercent: v.optional(v.number()),
    clientMutationId: v.optional(v.string()),
    clientId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    assertClientId(args.clientId);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'category.create',
    );
    if (replay.found) return replay.result as Id<'categories'>;
    if (args.clientId !== undefined) {
      const existingByClientId = await ctx.db
        .query('categories')
        .withIndex('by_clientId', (query) => query.eq('clientId', args.clientId!))
        .unique();
      if (existingByClientId) {
        if (
          existingByClientId.ownerId === user._id &&
          isStarterCategoryClientId(String(user._id), args.clientId)
        ) {
          await publishMutationResult(
            ctx,
            user._id,
            args.clientMutationId,
            'category.create',
            existingByClientId._id,
            'categories',
            existingByClientId._id,
            existingByClientId.updatedAt,
            existingByClientId,
          );
          return existingByClientId._id;
        }
        throw new Error('CLIENT_ID_COLLISION');
      }
    }
    const name = args.name.trim();
    if (!name) throw new Error('INVALID_CATEGORY');
    if (args.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(args.color))
      throw new Error('INVALID_CATEGORY');
    if (args.parentId !== undefined) {
      const parentId = ctx.db.normalizeId('categories', args.parentId);
      const parent = parentId ? await ctx.db.get(parentId) : null;
      if (!parent || parent.ownerId !== user._id || parent.archivedAt !== undefined)
        throw new Error('INVALID_CATEGORY');
    }
    if (args.monthlyLimitMinor !== undefined) assertPositiveAmount(args.monthlyLimitMinor);
    const limitCurrency =
      args.monthlyLimitMinor === undefined
        ? undefined
        : (args.limitCurrency ?? user.defaultCurrency);
    if (limitCurrency !== undefined) assertCurrency(limitCurrency);
    if (args.monthlyLimitMinor !== undefined && limitCurrency === undefined)
      throw new Error('INVALID_CURRENCY');
    assertAlertPercent(args.limitAlertPercent);
    const now = Date.now();
    const { clientMutationId, clientId, ...categoryFields } = args;
    const categoryId = await ctx.db.insert('categories', {
      ...categoryFields,
      name,
      limitCurrency,
      limitAlertPercent: args.monthlyLimitMinor === undefined ? undefined : args.limitAlertPercent,
      ownerId: user._id,
      clientId,
      isSystem: false,
      sortOrder: now,
      createdAt: now,
      updatedAt: now,
    });
    const category = await ctx.db.get(categoryId);
    if (!category) throw new Error('INVALID_CATEGORY');
    await publishMutationResult(
      ctx,
      user._id,
      clientMutationId,
      'category.create',
      categoryId,
      'categories',
      categoryId,
      now,
      category,
    );
    return categoryId;
  },
});

export const rename = mutation({
  args: {
    categoryId: v.id('categories'),
    name: v.string(),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, { categoryId, name, clientMutationId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(ctx, user._id, clientMutationId, 'category.rename');
    if (replay.found) return replay.result as typeof categoryId;
    const category = await ctx.db.get(categoryId);
    const trimmed = name.trim();
    if (
      !category ||
      category.ownerId !== user._id ||
      category.archivedAt !== undefined ||
      category.isSystem ||
      !trimmed
    )
      throw new Error('INVALID_CATEGORY');
    const updatedAt = Date.now();
    await ctx.db.patch(categoryId, { name: trimmed, updatedAt });
    const updated = await ctx.db.get(categoryId);
    if (!updated) throw new Error('INVALID_CATEGORY');
    await publishMutationResult(
      ctx,
      user._id,
      clientMutationId,
      'category.rename',
      categoryId,
      'categories',
      categoryId,
      updatedAt,
      updated,
    );
    return categoryId;
  },
});
export const setIcon = mutation({
  args: {
    categoryId: v.id('categories'),
    icon: v.union(v.string(), v.null()),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, { categoryId, icon, clientMutationId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('INVALID_CATEGORY');
    const replay = await replayMutationResult(ctx, user._id, clientMutationId, 'category.setIcon');
    if (replay.found) return replay.result as typeof categoryId;
    const category = await ctx.db.get(categoryId);
    if (!category || category.ownerId !== user._id || category.archivedAt !== undefined)
      throw new Error('INVALID_CATEGORY');
    if (icon !== null && (icon.length === 0 || icon.length > 32))
      throw new Error('INVALID_CATEGORY');
    const updatedAt = Date.now();
    await ctx.db.patch(categoryId, { icon: icon ?? undefined, updatedAt });
    const updated = await ctx.db.get(categoryId);
    if (!updated) throw new Error('INVALID_CATEGORY');
    await publishMutationResult(
      ctx,
      user._id,
      clientMutationId,
      'category.setIcon',
      categoryId,
      'categories',
      categoryId,
      updatedAt,
      updated,
    );
    return categoryId;
  },
});
export const setPreferences = mutation({
  args: {
    categoryId: v.id('categories'),
    kind: v.union(v.literal('expense'), v.literal('income')),
    color: v.union(v.string(), v.null()),
    notes: v.optional(v.union(v.string(), v.null())),
    includeInBudgets: v.optional(v.boolean()),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, { categoryId, kind, color, notes, includeInBudgets, clientMutationId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      clientMutationId,
      'category.setPreferences',
    );
    if (replay.found) return replay.result as typeof categoryId;
    const category = await ctx.db.get(categoryId);
    if (
      !category ||
      category.ownerId !== user._id ||
      category.archivedAt !== undefined ||
      category.isSystem
    )
      throw new Error('INVALID_CATEGORY');
    if (color !== null && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('INVALID_CATEGORY');
    const updatedAt = Date.now();
    await ctx.db.patch(categoryId, {
      kind,
      color: color ?? undefined,
      ...(notes !== undefined ? { notes: notes ?? undefined } : {}),
      ...(includeInBudgets !== undefined ? { includeInBudgets } : {}),
      updatedAt,
    });
    const updated = await ctx.db.get(categoryId);
    if (!updated) throw new Error('INVALID_CATEGORY');
    await publishMutationResult(
      ctx,
      user._id,
      clientMutationId,
      'category.setPreferences',
      categoryId,
      'categories',
      categoryId,
      updatedAt,
      updated,
    );
    return categoryId;
  },
});

/**
 * Sets, changes or removes (`amountMinor: null`) a category's monthly limit — its budget.
 * `alertPercent` sets the spending alert level (null resets it to the default 80%);
 * omitted keeps the current one. Removing the limit also clears the alert level.
 */
export const setLimit = mutation({
  args: {
    categoryId: v.id('categories'),
    amountMinor: v.union(v.int64(), v.null()),
    currency: v.optional(v.string()),
    alertPercent: v.optional(v.union(v.number(), v.null())),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, { categoryId, amountMinor, currency, alertPercent, clientMutationId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(ctx, user._id, clientMutationId, 'category.setLimit');
    if (replay.found) return replay.result as typeof categoryId;
    const category = await ctx.db.get(categoryId);
    if (!category || category.ownerId !== user._id || category.archivedAt !== undefined)
      throw new Error('INVALID_CATEGORY');
    if (currency !== undefined) assertCurrency(currency);
    if (amountMinor !== null) assertPositiveAmount(amountMinor);
    const limitCurrency =
      amountMinor === null
        ? undefined
        : (currency ?? category.limitCurrency ?? user.defaultCurrency);
    if (amountMinor !== null) {
      if (!limitCurrency) throw new Error('INVALID_CURRENCY');
      assertCurrency(limitCurrency);
    }
    assertAlertPercent(alertPercent);
    const updatedAt = Date.now();
    await ctx.db.patch(categoryId, {
      monthlyLimitMinor: amountMinor === null ? undefined : amountMinor,
      limitCurrency,
      limitAlertPercent:
        amountMinor === null
          ? undefined
          : alertPercent === undefined
            ? category.limitAlertPercent
            : (alertPercent ?? undefined),
      updatedAt,
    });
    const updated = await ctx.db.get(categoryId);
    if (!updated) throw new Error('INVALID_CATEGORY');
    await publishMutationResult(
      ctx,
      user._id,
      clientMutationId,
      'category.setLimit',
      categoryId,
      'categories',
      categoryId,
      updatedAt,
      updated,
    );
    return categoryId;
  },
});

const CATEGORY_TRANSACTION_PAGE_SIZE = 50;

type CategoryTrashPage = {
  userId: Id<'users'>;
  categoryId: Id<'categories'>;
  keys: string[];
  keyIndex: number;
  cursor: string | null;
  now: number;
  generation: number;
};

async function trashCategoryTransactionPage(ctx: MutationCtx, args: CategoryTrashPage) {
  const category = await ctx.db.get(args.categoryId);
  if (
    !category ||
    category.ownerId !== args.userId ||
    category.trashedAt !== args.now ||
    category.trashGeneration !== args.generation
  )
    return;
  const key = args.keys[args.keyIndex];
  if (key === undefined) return;
  const page = await ctx.db
    .query('transactions')
    .withIndex('by_owner_category_occurredAt', (q) =>
      q.eq('ownerId', args.userId).eq('categoryId', key),
    )
    .paginate({ numItems: CATEGORY_TRANSACTION_PAGE_SIZE, cursor: args.cursor });
  const balanceDeltas = new Map<Id<'accounts'>, bigint>();
  for (const row of page.page) {
    if (row.deletedAt !== undefined || row.groupId !== undefined) continue;
    await ctx.db.patch(row._id, {
      deletedAt: args.now,
      trashedWith: `category:${String(args.categoryId)}`,
      updatedAt: args.now,
    });
    const updated = await ctx.db.get(row._id);
    accumulateTransactionBalanceDelta(ctx, balanceDeltas, row, updated);
    await recordSyncChange(ctx, args.userId, 'transactions', String(row._id), args.now, updated);
  }
  await applyAccountBalanceDeltas(ctx, balanceDeltas);
  const keyIndex = page.isDone ? args.keyIndex + 1 : args.keyIndex;
  const cursor = page.isDone ? null : page.continueCursor;
  if (keyIndex < args.keys.length) {
    await ctx.scheduler.runAfter(0, internal.categories.mutations.continueTrashTransactions, {
      ...args,
      keyIndex,
      cursor,
    });
  } else {
    await ctx.db.patch(args.categoryId, { trashTransactionsPending: undefined });
  }
}

export const continueTrashTransactions = internalMutation({
  args: {
    userId: v.id('users'),
    categoryId: v.id('categories'),
    keys: v.array(v.string()),
    keyIndex: v.number(),
    cursor: v.union(v.string(), v.null()),
    now: v.number(),
    generation: v.number(),
  },
  handler: async (ctx, args) => trashCategoryTransactionPage(ctx, args),
});

export const archive = mutation({
  args: {
    categoryId: v.id('categories'),
    clientMutationId: v.optional(v.string()),
    /** Also move the category's transactions to Trash (restored with the category). */
    deleteTransactions: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('INSUFFICIENT_PERMISSION');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'category.archive',
    );
    if (replay.found) return replay.result as typeof args.categoryId;
    const category = await ctx.db.get(args.categoryId);
    if (!category || category.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
    const now = Date.now();
    const generation = (category.trashGeneration ?? 0) + 1;
    const restoreDefaultExpense =
      category.restoreDefaultExpense ?? user.defaultExpenseCategoryId === args.categoryId;
    const restoreDefaultIncome =
      category.restoreDefaultIncome ?? user.defaultIncomeCategoryId === args.categoryId;
    await ctx.db.patch(args.categoryId, {
      archivedAt: now,
      trashedAt: now,
      trashGeneration: generation,
      trashTransactionsPending: args.deleteTransactions ? true : undefined,
      restoreDefaultExpense: restoreDefaultExpense || undefined,
      restoreDefaultIncome: restoreDefaultIncome || undefined,
      updatedAt: now,
    });
    if (args.deleteTransactions) {
      const keys = [
        ...new Set(
          [String(args.categoryId), category.clientId].filter(
            (key): key is string => typeof key === 'string' && key.length > 0,
          ),
        ),
      ];
      await trashCategoryTransactionPage(ctx, {
        userId: user._id,
        categoryId: args.categoryId,
        keys,
        keyIndex: 0,
        cursor: null,
        now,
        generation,
      });
    }
    const updated = await ctx.db.get(args.categoryId);
    if (!updated) throw new Error('INSUFFICIENT_PERMISSION');
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'category.archive',
      args.categoryId,
      'categories',
      args.categoryId,
      now,
      updated,
    );
    if (
      user.defaultExpenseCategoryId === args.categoryId ||
      user.defaultIncomeCategoryId === args.categoryId
    ) {
      const updatedUser = {
        ...user,
        ...(user.defaultExpenseCategoryId === args.categoryId
          ? { defaultExpenseCategoryId: undefined }
          : {}),
        ...(user.defaultIncomeCategoryId === args.categoryId
          ? { defaultIncomeCategoryId: undefined }
          : {}),
        updatedAt: now,
      };
      await ctx.db.patch(user._id, {
        ...(user.defaultExpenseCategoryId === args.categoryId
          ? { defaultExpenseCategoryId: undefined }
          : {}),
        ...(user.defaultIncomeCategoryId === args.categoryId
          ? { defaultIncomeCategoryId: undefined }
          : {}),
        updatedAt: now,
      });
      await recordSyncChange(ctx, user._id, 'users', String(user._id), now, updatedUser);
    }
    return args.categoryId;
  },
});
