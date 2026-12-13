import { mutation, type MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { v } from 'convex/values';
import { requireUser } from '../shared/auth';
import { assertCurrency, assertPositiveAmount } from '../shared/validators';
import {
  publishMutationResult,
  recordSyncChange,
  replayMutationResult,
  storeMutationReceipt,
} from '../sync/common';
import { assertClientId, assertClientIdAvailable } from '../shared/clientId';
import { applyTransactionBalanceDelta } from '../accounts/balance';
import { notifyCategoryLimit } from '../categories/alerts';
import { createNotification } from '../notifications/mutations';
import { nextOccurrence as advanceOccurrence, type Recurrence } from './domain';

const recurrence = v.union(
  v.literal('daily'),
  v.literal('weekly'),
  v.literal('monthly'),
  v.literal('yearly'),
);
const recurringType = v.union(v.literal('expense'), v.literal('income'));

type RecurringTemplate = {
  type?: 'expense' | 'income';
  title?: string;
  accountId?: Id<'accounts'> | string;
  amountMinor?: bigint | number | string;
  currency?: string;
  categoryId?: Id<'categories'> | string;
  note?: string;
};

async function validateCategory(
  ctx: MutationCtx,
  ownerId: Id<'users'>,
  categoryId: Id<'categories'> | undefined,
  type: 'expense' | 'income',
): Promise<Id<'categories'> | undefined> {
  if (!categoryId) return undefined;
  const category = await ctx.db.get(categoryId);
  if (
    !category ||
    category.ownerId !== ownerId ||
    category.archivedAt !== undefined ||
    (category.kind !== undefined && category.kind !== type)
  )
    throw new Error('INVALID_CATEGORY');
  return category._id;
}

export const create = mutation({
  args: {
    name: v.string(),
    type: v.optional(recurringType),
    amountMinor: v.int64(),
    currency: v.string(),
    accountId: v.id('accounts'),
    categoryId: v.optional(v.id('categories')),
    note: v.optional(v.string()),
    frequency: recurrence,
    interval: v.optional(v.number()),
    nextOccurrence: v.number(),
    clientMutationId: v.string(),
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
      'recurring.create',
    );
    if (replay.found) {
      const id = ctx.db.normalizeId('recurringRules', String(replay.result));
      if (!id) throw new Error('INVALID_MUTATION_RECEIPT');
      return id;
    }
    await assertClientIdAvailable(args.clientId, () =>
      ctx.db
        .query('recurringRules')
        .withIndex('by_clientId', (query) => query.eq('clientId', args.clientId!))
        .unique(),
    );
    const account = await ctx.db.get(args.accountId);
    if (!account || account.ownerId !== user._id || account.archivedAt !== undefined)
      throw new Error('INVALID_ACCOUNT');
    const type = args.type ?? 'expense';
    const categoryId = await validateCategory(ctx, user._id, args.categoryId, type);
    assertPositiveAmount(args.amountMinor);
    assertCurrency(args.currency);
    const interval = args.interval ?? 1;
    if (
      account.currency !== args.currency ||
      !args.name.trim() ||
      !Number.isInteger(interval) ||
      interval < 1 ||
      !Number.isFinite(args.nextOccurrence) ||
      args.nextOccurrence <= Date.now()
    )
      throw new Error('INVALID_RECURRING_RULE');
    const now = Date.now();
    const trimmedName = args.name.trim();
    const trimmedNote = args.note?.trim() || undefined;
    const record = {
      clientId: args.clientId,
      ownerId: user._id,
      name: trimmedName,
      template: {
        type,
        title: trimmedName,
        accountId: args.accountId,
        amountMinor: args.amountMinor,
        currency: args.currency,
        ...(categoryId ? { categoryId } : {}),
        ...(trimmedNote ? { note: trimmedNote } : {}),
      },
      frequency: args.frequency,
      interval,
      nextOccurrence: args.nextOccurrence,
      autoCreate: false,
      reminderSettings: { enabled: true },
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    const id = await ctx.db.insert('recurringRules', record);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'recurring.create',
      id,
      'recurringRules',
      String(id),
      now,
      { ...record, _id: id },
    );
    return id;
  },
});

export const update = mutation({
  args: {
    ruleId: v.id('recurringRules'),
    name: v.optional(v.string()),
    type: v.optional(recurringType),
    amountMinor: v.optional(v.int64()),
    currency: v.optional(v.string()),
    accountId: v.optional(v.id('accounts')),
    categoryId: v.optional(v.union(v.id('categories'), v.null())),
    note: v.optional(v.union(v.string(), v.null())),
    frequency: v.optional(recurrence),
    interval: v.optional(v.number()),
    nextOccurrence: v.optional(v.number()),
    clientMutationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'recurring.update',
    );
    if (replay.found) {
      const id = ctx.db.normalizeId('recurringRules', String(replay.result));
      if (!id) throw new Error('INVALID_MUTATION_RECEIPT');
      return id;
    }
    const rule = await ctx.db.get(args.ruleId);
    if (!rule || rule.ownerId !== user._id || rule.archivedAt !== undefined)
      throw new Error('INSUFFICIENT_PERMISSION');

    const currentTemplate = (rule.template ?? {}) as RecurringTemplate;
    const nextName = args.name !== undefined ? args.name.trim() : rule.name;
    const nextType: 'expense' | 'income' =
      args.type ?? (currentTemplate.type === 'income' ? 'income' : 'expense');
    const rawAccountId = args.accountId ?? currentTemplate.accountId;
    const accountId = rawAccountId ? ctx.db.normalizeId('accounts', String(rawAccountId)) : null;
    if (!accountId) throw new Error('INVALID_ACCOUNT');
    const account = await ctx.db.get(accountId);
    if (!account || account.ownerId !== user._id || account.archivedAt !== undefined)
      throw new Error('INVALID_ACCOUNT');

    const nextCurrency =
      args.currency ??
      (args.accountId ? account.currency : String(currentTemplate.currency ?? account.currency));
    assertCurrency(nextCurrency);
    if (account.currency !== nextCurrency) throw new Error('INVALID_RECURRING_RULE');

    const nextAmountMinor =
      args.amountMinor !== undefined
        ? args.amountMinor
        : currentTemplate.amountMinor !== undefined
          ? BigInt(currentTemplate.amountMinor)
          : 0n;
    assertPositiveAmount(nextAmountMinor);

    let nextCategoryId: Id<'categories'> | undefined;
    if (args.categoryId === null) {
      nextCategoryId = undefined;
    } else if (args.categoryId !== undefined) {
      nextCategoryId = await validateCategory(ctx, user._id, args.categoryId, nextType);
    } else if (currentTemplate.categoryId) {
      const existingCategoryId = ctx.db.normalizeId(
        'categories',
        String(currentTemplate.categoryId),
      );
      if (existingCategoryId) {
        nextCategoryId = await validateCategory(ctx, user._id, existingCategoryId, nextType);
      }
    }

    const nextNote =
      args.note === null
        ? undefined
        : args.note !== undefined
          ? args.note.trim() || undefined
          : currentTemplate.note?.trim() || undefined;

    const nextFrequency = args.frequency ?? rule.frequency;
    const nextInterval = args.interval ?? rule.interval;
    const nextDue = args.nextOccurrence ?? rule.nextOccurrence;
    if (
      !nextName ||
      !Number.isInteger(nextInterval) ||
      nextInterval < 1 ||
      !Number.isFinite(nextDue) ||
      nextDue <= 0
    )
      throw new Error('INVALID_RECURRING_RULE');

    const now = Date.now();
    const patch = {
      name: nextName,
      template: {
        type: nextType,
        title: nextName,
        accountId,
        amountMinor: nextAmountMinor,
        currency: nextCurrency,
        ...(nextCategoryId ? { categoryId: nextCategoryId } : {}),
        ...(nextNote ? { note: nextNote } : {}),
      },
      frequency: nextFrequency,
      interval: nextInterval,
      nextOccurrence: nextDue,
      updatedAt: now,
    };
    await ctx.db.patch(rule._id, patch);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'recurring.update',
      rule._id,
      'recurringRules',
      String(rule._id),
      now,
      { ...rule, ...patch },
    );
    return rule._id;
  },
});

export const recordOccurrence = mutation({
  args: {
    ruleId: v.id('recurringRules'),
    amountMinor: v.optional(v.int64()),
    occurredAt: v.optional(v.number()),
    note: v.optional(v.string()),
    clientMutationId: v.string(),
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
      'recurring.recordOccurrence',
    );
    if (replay.found) {
      const id = ctx.db.normalizeId('transactions', String(replay.result));
      if (!id) throw new Error('INVALID_MUTATION_RECEIPT');
      return id;
    }
    await assertClientIdAvailable(args.clientId, () =>
      ctx.db
        .query('transactions')
        .withIndex('by_clientId', (query) => query.eq('clientId', args.clientId!))
        .unique(),
    );
    const rule = await ctx.db.get(args.ruleId);
    if (!rule || rule.ownerId !== user._id || rule.archivedAt !== undefined)
      throw new Error('INSUFFICIENT_PERMISSION');

    const template = (rule.template ?? {}) as RecurringTemplate;
    const type: 'expense' | 'income' = template.type === 'income' ? 'income' : 'expense';
    const accountId = template.accountId
      ? ctx.db.normalizeId('accounts', String(template.accountId))
      : null;
    if (!accountId) throw new Error('INVALID_ACCOUNT');
    const account = await ctx.db.get(accountId);
    if (!account || account.ownerId !== user._id || account.archivedAt !== undefined)
      throw new Error('INVALID_ACCOUNT');

    const currency = String(template.currency ?? account.currency);
    assertCurrency(currency);
    if (account.currency !== currency) throw new Error('INVALID_CURRENCY');

    const amountMinor =
      args.amountMinor !== undefined
        ? args.amountMinor
        : template.amountMinor !== undefined
          ? BigInt(template.amountMinor)
          : 0n;
    assertPositiveAmount(amountMinor);

    const occurredAt = args.occurredAt ?? Date.now();
    if (!Number.isFinite(occurredAt) || occurredAt <= 0) throw new Error('INVALID_RECURRING_RULE');

    let categoryId: Id<'categories'> | undefined;
    if (template.categoryId) {
      const normalized = ctx.db.normalizeId('categories', String(template.categoryId));
      if (normalized) {
        const category = await ctx.db.get(normalized);
        if (
          category &&
          category.ownerId === user._id &&
          category.archivedAt === undefined &&
          (category.kind === undefined || category.kind === type)
        ) {
          categoryId = category._id;
        }
      }
    }

    const now = Date.now();
    const note =
      args.note !== undefined ? args.note.trim() || undefined : template.note?.trim() || undefined;
    const title = template.title?.trim() || rule.name;
    const transactionRecord = {
      ownerId: user._id,
      clientId: args.clientId,
      accountId,
      type,
      amountMinor,
      currency,
      ...(categoryId ? { categoryId } : {}),
      recurringRuleId: rule._id,
      title,
      ...(note ? { note } : {}),
      occurredAt,
      status: 'posted' as const,
      createdAt: now,
      updatedAt: now,
    };
    const transactionId = await ctx.db.insert('transactions', transactionRecord);
    await applyTransactionBalanceDelta(ctx, null, transactionRecord);

    const nextDue = advanceOccurrence(
      rule.nextOccurrence,
      rule.frequency as Recurrence,
      Math.max(1, rule.interval),
    );
    const rulePatch = { nextOccurrence: nextDue, updatedAt: now };
    await ctx.db.patch(rule._id, rulePatch);

    const revision = await recordSyncChange(
      ctx,
      user._id,
      'transactions',
      String(transactionId),
      now,
      { ...transactionRecord, _id: transactionId },
      undefined,
      args.clientMutationId,
    );
    await recordSyncChange(
      ctx,
      user._id,
      'recurringRules',
      String(rule._id),
      now,
      { ...rule, ...rulePatch },
      undefined,
      args.clientMutationId,
    );
    await storeMutationReceipt(
      ctx,
      user._id,
      args.clientMutationId,
      'recurring.recordOccurrence',
      transactionId,
      String(transactionId),
      revision,
      now,
    );

    if (type === 'expense') {
      await notifyCategoryLimit(ctx, user._id, {
        categoryId,
        currency,
        occurredAt,
        amountMinor,
      });
    }
    await createNotification(
      ctx,
      user._id,
      `transaction:${transactionId}`,
      'transaction',
      'transaction',
      String(transactionId),
      'Transaction recorded',
      title,
    );
    return transactionId;
  },
});

export const setEnabled = mutation({
  args: { ruleId: v.id('recurringRules'), enabled: v.boolean(), clientMutationId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'recurring.setEnabled',
    );
    if (replay.found) return replay.result;
    const rule = await ctx.db.get(args.ruleId);
    if (!rule || rule.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
    const now = Date.now();
    await ctx.db.patch(rule._id, { enabled: args.enabled, updatedAt: now });
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'recurring.setEnabled',
      rule._id,
      'recurringRules',
      String(rule._id),
      now,
      { ...rule, enabled: args.enabled, updatedAt: now },
    );
    return rule._id;
  },
});

/** Moves a recurring rule to Trash: it stops running until it's restored. */
export const remove = mutation({
  args: { ruleId: v.id('recurringRules'), clientMutationId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'recurring.remove',
    );
    if (replay.found) return replay.result;
    const rule = await ctx.db.get(args.ruleId);
    if (!rule || rule.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
    const now = Date.now();
    const patch = {
      archivedAt: now,
      trashedAt: now,
      enabled: false,
      enabledBeforeTrash: rule.archivedAt === undefined ? rule.enabled : rule.enabledBeforeTrash,
      updatedAt: now,
    };
    await ctx.db.patch(rule._id, patch);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'recurring.remove',
      rule._id,
      'recurringRules',
      String(rule._id),
      now,
      { ...rule, ...patch },
    );
    return rule._id;
  },
});
