import { internalMutation, mutation, type MutationCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { v } from 'convex/values';
import { requireUser } from '../shared/auth';
import { formatMinor } from '../shared/money';
import { assertCurrency, assertPositiveAmount } from '../shared/validators';
import {
  publishMutationResult,
  recordSyncChange,
  replayMutationResult,
  storeMutationReceipt,
} from '../sync/common';
import { createNotification } from '../notifications/mutations';
import { goalReminderEventKey } from './domain';

import { assertClientId, assertClientIdAvailable } from '../shared/clientId';
const priority = v.union(v.literal('low'), v.literal('medium'), v.literal('high'));
const reminderFrequency = v.union(v.literal('none'), v.literal('weekly'), v.literal('monthly'));

async function assertValidGoalAccount(
  ctx: MutationCtx,
  userId: Id<'users'>,
  accountId: Id<'accounts'>,
  currency: string,
) {
  const account = await ctx.db.get(accountId);
  if (!account || account.ownerId !== userId || account.archivedAt !== undefined)
    throw new Error('INSUFFICIENT_PERMISSION');
  if (account.currency !== currency) throw new Error('CURRENCY_MISMATCH');
}

async function sumGoalContributions(ctx: MutationCtx, goalId: Id<'goals'>): Promise<bigint> {
  const contributions = await ctx.db
    .query('goalContributions')
    .withIndex('by_goal', (query) => query.eq('goalId', goalId))
    .collect();
  return contributions.reduce((sum, entry) => sum + entry.amountMinor, 0n);
}

async function reconcileGoalCompletion(
  ctx: MutationCtx,
  userId: Id<'users'>,
  goal: Doc<'goals'>,
  now: number,
) {
  const saved = await sumGoalContributions(ctx, goal._id);
  const complete = goal.targetAmountMinor > 0n && saved >= goal.targetAmountMinor;
  if (complete && goal.completedAt === undefined) {
    await ctx.db.patch(goal._id, { completedAt: now, updatedAt: now });
    await recordSyncChange(ctx, userId, 'goals', String(goal._id), now, {
      ...goal,
      completedAt: now,
      updatedAt: now,
    });
    await createNotification(
      ctx,
      userId,
      `goal:${goal._id}:complete`,
      'goal',
      'goal',
      String(goal._id),
      `Goal reached: ${goal.name}`,
      'Your contributions hit the target. Nice work!',
    );
    return;
  }
  if (!complete && goal.completedAt !== undefined) {
    await ctx.db.patch(goal._id, { completedAt: undefined, updatedAt: now });
    const { completedAt: _cleared, ...activeGoal } = goal;
    await recordSyncChange(ctx, userId, 'goals', String(goal._id), now, {
      ...activeGoal,
      updatedAt: now,
    });
  }
}

export const create = mutation({
  args: {
    name: v.string(),
    targetAmountMinor: v.int64(),
    currency: v.string(),
    targetDate: v.optional(v.number()),
    icon: v.optional(v.string()),
    color: v.optional(v.string()),
    goalType: v.optional(v.string()),
    monthlyContributionMinor: v.optional(v.int64()),
    accountId: v.optional(v.id('accounts')),
    priority: v.optional(priority),
    notes: v.optional(v.string()),
    reminderFrequency: v.optional(reminderFrequency),
    clientMutationId: v.string(),
    clientId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    assertClientId(args.clientId);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(ctx, user._id, args.clientMutationId, 'goal.create');
    if (replay.found) {
      const id = ctx.db.normalizeId('goals', String(replay.result));
      if (!id) throw new Error('INVALID_MUTATION_RECEIPT');
      return id;
    }
    await assertClientIdAvailable(args.clientId, () =>
      ctx.db
        .query('goals')
        .withIndex('by_clientId', (query) => query.eq('clientId', args.clientId!))
        .unique(),
    );
    const name = args.name.trim();
    assertPositiveAmount(args.targetAmountMinor);
    assertCurrency(args.currency);
    if (args.monthlyContributionMinor !== undefined && args.monthlyContributionMinor < 0n)
      throw new Error('INVALID_GOAL');
    if (args.accountId !== undefined) {
      const account = await ctx.db.get(args.accountId);
      if (!account || account.ownerId !== user._id || account.archivedAt !== undefined)
        throw new Error('INSUFFICIENT_PERMISSION');
      if (account.currency !== args.currency) throw new Error('CURRENCY_MISMATCH');
    }
    if (
      (args.icon !== undefined && (args.icon.length === 0 || args.icon.length > 80)) ||
      (args.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(args.color))
    )
      throw new Error('INVALID_GOAL');
    if (
      !name ||
      (args.targetDate !== undefined &&
        (!Number.isFinite(args.targetDate) || args.targetDate <= Date.now()))
    )
      throw new Error('INVALID_GOAL');
    const now = Date.now();
    const record = {
      ownerId: user._id,
      clientId: args.clientId,
      name,
      targetAmountMinor: args.targetAmountMinor,
      currency: args.currency,
      targetDate: args.targetDate,
      createdAt: now,
      color: args.color,
      icon: args.icon,
      goalType: args.goalType,
      monthlyContributionMinor: args.monthlyContributionMinor,
      accountId: args.accountId,
      priority: args.priority,
      notes: args.notes,
      reminderFrequency: args.reminderFrequency,
      updatedAt: now,
    };
    const id = await ctx.db.insert('goals', record);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.create',
      id,
      'goals',
      String(id),
      now,
      { ...record, _id: id },
    );
    return id;
  },
});
export const setIcon = mutation({
  args: {
    goalId: v.id('goals'),
    icon: v.union(v.string(), v.null()),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(ctx, user._id, args.clientMutationId, 'goal.setIcon');
    if (replay.found) {
      const previousId = ctx.db.normalizeId('goals', String(replay.result));
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    const goal = await ctx.db.get(args.goalId);
    if (!goal || goal.ownerId !== user._id || goal.archivedAt !== undefined)
      throw new Error('INVALID_GOAL');
    if (args.icon !== null && (args.icon.length === 0 || args.icon.length > 80))
      throw new Error('INVALID_GOAL');
    const updatedAt = Date.now();
    await ctx.db.patch(args.goalId, { icon: args.icon ?? undefined, updatedAt });
    const updated = await ctx.db.get(args.goalId);
    if (!updated) throw new Error('INVALID_GOAL');
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.setIcon',
      args.goalId,
      'goals',
      String(args.goalId),
      updatedAt,
      { ...updated, _id: args.goalId },
    );
    return args.goalId;
  },
});

export const update = mutation({
  args: {
    goalId: v.id('goals'),
    name: v.string(),
    targetAmountMinor: v.int64(),
    targetDate: v.optional(v.union(v.number(), v.null())),
    icon: v.optional(v.union(v.string(), v.null())),
    color: v.optional(v.union(v.string(), v.null())),
    goalType: v.optional(v.union(v.string(), v.null())),
    monthlyContributionMinor: v.optional(v.union(v.int64(), v.null())),
    accountId: v.optional(v.union(v.id('accounts'), v.null())),
    priority: v.optional(priority),
    notes: v.optional(v.union(v.string(), v.null())),
    reminderFrequency: v.optional(reminderFrequency),
    clientMutationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(ctx, user._id, args.clientMutationId, 'goal.update');
    if (replay.found) {
      const id = ctx.db.normalizeId('goals', String(replay.result));
      if (!id) throw new Error('INVALID_MUTATION_RECEIPT');
      return id;
    }
    const goal = await ctx.db.get(args.goalId);
    if (!goal || goal.ownerId !== user._id || goal.archivedAt !== undefined)
      throw new Error('INVALID_GOAL');
    const name = args.name.trim();
    assertPositiveAmount(args.targetAmountMinor);
    if (
      args.monthlyContributionMinor !== undefined &&
      args.monthlyContributionMinor !== null &&
      args.monthlyContributionMinor < 0n
    )
      throw new Error('INVALID_GOAL');
    if (args.accountId !== undefined && args.accountId !== null) {
      await assertValidGoalAccount(ctx, user._id, args.accountId, goal.currency);
    }
    const isUnchangedPastDate =
      args.targetDate !== undefined &&
      args.targetDate !== null &&
      goal.targetDate !== undefined &&
      args.targetDate === goal.targetDate;
    if (
      !name ||
      (args.targetDate !== undefined &&
        args.targetDate !== null &&
        (!Number.isFinite(args.targetDate) ||
          (!isUnchangedPastDate && args.targetDate <= Date.now()))) ||
      (args.icon !== undefined &&
        args.icon !== null &&
        (args.icon.length === 0 || args.icon.length > 80)) ||
      (args.color !== undefined && args.color !== null && !/^#[0-9a-fA-F]{6}$/.test(args.color))
    )
      throw new Error('INVALID_GOAL');
    const updatedAt = Date.now();
    const saved = await sumGoalContributions(ctx, args.goalId);
    const nextCompletedAt =
      saved >= args.targetAmountMinor ? (goal.completedAt ?? updatedAt) : undefined;
    await ctx.db.patch(args.goalId, {
      name,
      targetAmountMinor: args.targetAmountMinor,
      completedAt: nextCompletedAt,
      ...(args.targetDate !== undefined ? { targetDate: args.targetDate ?? undefined } : {}),
      ...(args.icon !== undefined ? { icon: args.icon ?? undefined } : {}),
      ...(args.color !== undefined ? { color: args.color ?? undefined } : {}),
      ...(args.goalType !== undefined ? { goalType: args.goalType ?? undefined } : {}),
      ...(args.monthlyContributionMinor !== undefined
        ? { monthlyContributionMinor: args.monthlyContributionMinor ?? undefined }
        : {}),
      ...(args.accountId !== undefined ? { accountId: args.accountId ?? undefined } : {}),
      ...(args.priority !== undefined ? { priority: args.priority } : {}),
      ...(args.notes !== undefined ? { notes: args.notes ?? undefined } : {}),
      ...(args.reminderFrequency !== undefined
        ? { reminderFrequency: args.reminderFrequency }
        : {}),
      updatedAt,
    });
    const updated = await ctx.db.get(args.goalId);
    if (!updated) throw new Error('INVALID_GOAL');
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.update',
      args.goalId,
      'goals',
      String(args.goalId),
      updatedAt,
      { ...updated, _id: args.goalId },
    );
    if (nextCompletedAt !== undefined && goal.completedAt === undefined) {
      await createNotification(
        ctx,
        user._id,
        `goal:${goal._id}:complete`,
        'goal',
        'goal',
        String(goal._id),
        `Goal reached: ${name}`,
        'Your contributions hit the target. Nice work!',
      );
    }
    return args.goalId;
  },
});

export const archive = mutation({
  args: {
    goalId: v.id('goals'),
    clientMutationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(ctx, user._id, args.clientMutationId, 'goal.archive');
    if (replay.found) {
      const id = ctx.db.normalizeId('goals', String(replay.result));
      if (!id) throw new Error('INVALID_MUTATION_RECEIPT');
      return id;
    }
    const goal = await ctx.db.get(args.goalId);
    if (!goal || goal.ownerId !== user._id) throw new Error('INVALID_GOAL');
    const updatedAt = Date.now();
    const archivedAt = goal.archivedAt ?? updatedAt;
    await ctx.db.patch(args.goalId, { archivedAt, trashedAt: updatedAt, updatedAt });
    const updated = await ctx.db.get(args.goalId);
    if (!updated) throw new Error('INVALID_GOAL');
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.archive',
      args.goalId,
      'goals',
      String(args.goalId),
      updatedAt,
      { ...updated, _id: args.goalId },
    );
    return args.goalId;
  },
});

export const contribute = mutation({
  args: {
    goalId: v.id('goals'),
    amountMinor: v.int64(),
    accountId: v.optional(v.id('accounts')),
    clientMutationId: v.string(),
    clientId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertClientId(args.clientId);
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.contribute',
    );
    if (replay.found) {
      const id = ctx.db.normalizeId('goalContributions', String(replay.result));
      if (!id) throw new Error('INVALID_MUTATION_RECEIPT');
      return id;
    }
    await assertClientIdAvailable(args.clientId, () =>
      ctx.db
        .query('goalContributions')
        .withIndex('by_clientId', (query) => query.eq('clientId', args.clientId!))
        .unique(),
    );
    const goal = await ctx.db.get(args.goalId);
    if (!goal || goal.ownerId !== user._id || goal.archivedAt !== undefined)
      throw new Error('INSUFFICIENT_PERMISSION');
    assertPositiveAmount(args.amountMinor);
    if (args.accountId !== undefined) {
      await assertValidGoalAccount(ctx, user._id, args.accountId, goal.currency);
    }
    const now = Date.now();
    const record = {
      goalId: goal._id,
      clientId: args.clientId,
      ownerId: user._id,
      amountMinor: args.amountMinor,
      currency: goal.currency,
      ...(args.accountId !== undefined ? { accountId: args.accountId } : {}),
      occurredAt: now,
      createdAt: now,
    };
    const id = await ctx.db.insert('goalContributions', record);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.contribute',
      id,
      'goalContributions',
      String(id),
      now,
      { ...record, _id: id },
    );
    await reconcileGoalCompletion(ctx, user._id, goal, now);
    return id;
  },
});

export const updateContribution = mutation({
  args: {
    contributionId: v.id('goalContributions'),
    amountMinor: v.int64(),
    accountId: v.optional(v.union(v.id('accounts'), v.null())),
    occurredAt: v.optional(v.number()),
    clientMutationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.updateContribution',
    );
    if (replay.found) {
      const id = ctx.db.normalizeId('goalContributions', String(replay.result));
      if (!id) throw new Error('INVALID_MUTATION_RECEIPT');
      return id;
    }
    const contribution = await ctx.db.get(args.contributionId);
    if (!contribution || contribution.ownerId !== user._id)
      throw new Error('INSUFFICIENT_PERMISSION');
    const goal = await ctx.db.get(contribution.goalId);
    if (!goal || goal.ownerId !== user._id || goal.archivedAt !== undefined)
      throw new Error('INSUFFICIENT_PERMISSION');
    assertPositiveAmount(args.amountMinor);
    if (args.occurredAt !== undefined && !Number.isFinite(args.occurredAt))
      throw new Error('INVALID_GOAL');
    if (args.accountId !== undefined && args.accountId !== null) {
      await assertValidGoalAccount(ctx, user._id, args.accountId, goal.currency);
    }
    const now = Date.now();
    await ctx.db.patch(args.contributionId, {
      amountMinor: args.amountMinor,
      ...(args.accountId !== undefined ? { accountId: args.accountId ?? undefined } : {}),
      ...(args.occurredAt !== undefined ? { occurredAt: args.occurredAt } : {}),
    });
    const updated = await ctx.db.get(args.contributionId);
    if (!updated) throw new Error('INVALID_GOAL');
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.updateContribution',
      args.contributionId,
      'goalContributions',
      String(args.contributionId),
      now,
      { ...updated, _id: args.contributionId },
    );
    await reconcileGoalCompletion(ctx, user._id, goal, now);
    return args.contributionId;
  },
});

export const removeContribution = mutation({
  args: {
    contributionId: v.string(),
    clientMutationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.removeContribution',
    );
    if (replay.found) return replay.result as { deleted: boolean };
    const contributionId = ctx.db.normalizeId('goalContributions', args.contributionId);
    const contribution = contributionId ? await ctx.db.get(contributionId) : null;
    if (contribution && contribution.ownerId !== user._id)
      throw new Error('INSUFFICIENT_PERMISSION');
    const goal = contribution ? await ctx.db.get(contribution.goalId) : null;
    if (contribution && (!goal || goal.ownerId !== user._id || goal.archivedAt !== undefined))
      throw new Error('INSUFFICIENT_PERMISSION');
    const now = Date.now();
    let revision: bigint | undefined;
    if (contribution) {
      await ctx.db.delete(contribution._id);
      revision = await recordSyncChange(
        ctx,
        user._id,
        'goalContributions',
        String(contribution._id),
        now,
        undefined,
        now,
        args.clientMutationId,
      );
      if (goal) await reconcileGoalCompletion(ctx, user._id, goal, now);
    }
    const state = await ctx.db
      .query('userSyncState')
      .withIndex('by_user', (query) => query.eq('userId', user._id))
      .unique();
    const result = { deleted: Boolean(contribution) };
    await storeMutationReceipt(
      ctx,
      user._id,
      args.clientMutationId,
      'goal.removeContribution',
      result,
      args.contributionId,
      revision ?? state?.revision ?? 1n,
      now,
    );
    return result;
  },
});

/** Sends deduplicated weekly and monthly goal reminder notifications for active goals. */
export const sendReminders = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ sent: number; skipped: number }> => {
    const now = args.now ?? Date.now();
    const goals = await ctx.db
      .query('goals')
      .withIndex('by_archivedAt', (query) => query.eq('archivedAt', undefined))
      .collect();
    let sent = 0;
    let skipped = 0;
    for (const goal of goals) {
      if (goal.completedAt !== undefined) {
        skipped += 1;
        continue;
      }
      if (goal.reminderFrequency !== 'weekly' && goal.reminderFrequency !== 'monthly') {
        skipped += 1;
        continue;
      }
      const saved = await sumGoalContributions(ctx, goal._id);
      if (goal.targetAmountMinor > 0n && saved >= goal.targetAmountMinor) {
        skipped += 1;
        continue;
      }
      const remaining = goal.targetAmountMinor > saved ? goal.targetAmountMinor - saved : 0n;
      const eventKey = goalReminderEventKey(String(goal._id), goal.reminderFrequency, now);
      const scheduleLabel = goal.reminderFrequency === 'weekly' ? 'Weekly' : 'Monthly';
      const title = `${scheduleLabel} goal reminder: ${goal.name}`;
      const body =
        goal.monthlyContributionMinor !== undefined && goal.monthlyContributionMinor > 0n
          ? `Planned ${formatMinor(goal.monthlyContributionMinor, goal.currency)}/mo · ${formatMinor(remaining, goal.currency)} left to reach your target.`
          : `${formatMinor(remaining, goal.currency)} left to reach your target. Record a contribution when you save.`;
      const created = await createNotification(
        ctx,
        goal.ownerId,
        eventKey,
        'goal',
        'goal',
        String(goal._id),
        title,
        body,
      );
      if (created) sent += 1;
      else skipped += 1;
    }
    return { sent, skipped };
  },
});
