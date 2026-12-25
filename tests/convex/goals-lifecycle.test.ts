import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import { goalReminderPeriodKey } from '../../convex/goals/domain';

const modules = import.meta.glob('../../convex/**/*.ts');

async function createAuthedUser(t: ReturnType<typeof convexTest>, email = 'goals@example.com') {
  const userId = await t.run((ctx) =>
    ctx.db.insert('users', {
      emailVerificationTime: 1,
      email,
      name: 'Goals User',
    }),
  );
  const authed = t.withIdentity({
    subject: `${userId}|session-1`,
    email,
    name: 'Goals User',
  });
  return { userId, authed };
}

describe('goals contribution lifecycle, overdue edits, and reminders', () => {
  it('supports account-labeled contributions, inline updates, removals, and completedAt reconciliation', async () => {
    const t = convexTest(schema, modules);
    const { authed } = await createAuthedUser(t);

    const hdfcId = await authed.mutation(api.accounts.mutations.create, {
      name: 'HDFC Savings',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 500000n,
      isIncludedInTotal: true,
    });
    const iciciId = await authed.mutation(api.accounts.mutations.create, {
      name: 'ICICI Salary',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 200000n,
      isIncludedInTotal: true,
    });
    const usdId = await authed.mutation(api.accounts.mutations.create, {
      name: 'USD Travel',
      type: 'bank',
      currency: 'USD',
      openingBalanceMinor: 100000n,
      isIncludedInTotal: true,
    });

    const goalId = await authed.mutation(api.goals.mutations.create, {
      name: 'Emergency Fund',
      targetAmountMinor: 100000n,
      currency: 'INR',
      accountId: hdfcId,
      reminderFrequency: 'weekly',
      clientMutationId: 'goal-create-1',
    });

    // Rejects mismatched currency account on contribute.
    await expect(
      authed.mutation(api.goals.mutations.contribute, {
        goalId,
        amountMinor: 50000n,
        accountId: usdId,
        clientMutationId: 'contrib-bad-currency',
      }),
    ).rejects.toThrow('CURRENCY_MISMATCH');

    // Persists accountId on contribute and marks goal complete when target is reached.
    const contrib1Id = await authed.mutation(api.goals.mutations.contribute, {
      goalId,
      amountMinor: 60000n,
      accountId: hdfcId,
      clientMutationId: 'contrib-1',
    });
    const contrib2Id = await authed.mutation(api.goals.mutations.contribute, {
      goalId,
      amountMinor: 40000n,
      clientMutationId: 'contrib-2',
    });

    let goal = await t.run((ctx) => ctx.db.get(goalId));
    let contrib1 = await t.run((ctx) => ctx.db.get(contrib1Id));
    expect(contrib1?.accountId).toBe(hdfcId);
    expect(goal?.completedAt).toBeTypeOf('number');

    // Editing a contribution down below target clears completedAt and updates accountId.
    const updatedId = await authed.mutation(api.goals.mutations.updateContribution, {
      contributionId: contrib1Id,
      amountMinor: 30000n,
      accountId: iciciId,
      clientMutationId: 'contrib-update-1',
    });
    expect(updatedId).toBe(contrib1Id);

    // Idempotent replay returns the same contribution ID without error.
    const replayedUpdateId = await authed.mutation(api.goals.mutations.updateContribution, {
      contributionId: contrib1Id,
      amountMinor: 30000n,
      accountId: iciciId,
      clientMutationId: 'contrib-update-1',
    });
    expect(replayedUpdateId).toBe(contrib1Id);

    contrib1 = await t.run((ctx) => ctx.db.get(contrib1Id));
    goal = await t.run((ctx) => ctx.db.get(goalId));
    expect(contrib1?.amountMinor).toBe(30000n);
    expect(contrib1?.accountId).toBe(iciciId);
    expect(goal?.completedAt).toBeUndefined();

    // Editing up to target re-sets completedAt and clearing accountId sets it to undefined.
    await authed.mutation(api.goals.mutations.updateContribution, {
      contributionId: contrib1Id,
      amountMinor: 60000n,
      accountId: null,
      clientMutationId: 'contrib-update-2',
    });
    contrib1 = await t.run((ctx) => ctx.db.get(contrib1Id));
    goal = await t.run((ctx) => ctx.db.get(goalId));
    expect(contrib1?.accountId).toBeUndefined();
    expect(goal?.completedAt).toBeTypeOf('number');

    // Removing a contribution deletes the row, emits a tombstone sync change, and clears completedAt.
    const removed = await authed.mutation(api.goals.mutations.removeContribution, {
      contributionId: String(contrib2Id),
      clientMutationId: 'contrib-remove-1',
    });
    expect(removed).toEqual({ deleted: true });

    // Idempotent replay of removeContribution returns the stored receipt.
    const replayedRemove = await authed.mutation(api.goals.mutations.removeContribution, {
      contributionId: String(contrib2Id),
      clientMutationId: 'contrib-remove-1',
    });
    expect(replayedRemove).toEqual({ deleted: true });

    const deletedDoc = await t.run((ctx) => ctx.db.get(contrib2Id));
    expect(deletedDoc).toBeNull();
    goal = await t.run((ctx) => ctx.db.get(goalId));
    expect(goal?.completedAt).toBeUndefined();

    // Sync feed includes the deletion tombstone for goalContributions.
    const tombstone = await t.run(async (ctx) => {
      const changes = await ctx.db.query('syncChanges').collect();
      return changes.find(
        (c) =>
          c.entityType === 'goalContributions' &&
          c.documentId === String(contrib2Id) &&
          c.deletedAt !== undefined,
      );
    });
    expect(tombstone).toBeTruthy();
  });

  it('allows unchanged past targetDate on update and recomputes completedAt when target changes', async () => {
    const t = convexTest(schema, modules);
    const { userId, authed } = await createAuthedUser(t, 'overdue@example.com');

    const pastTargetDate = Date.now() - 10 * 86_400_000;
    const goalId = await t.run((ctx) =>
      ctx.db.insert('goals', {
        ownerId: userId,
        name: 'Vacation',
        targetAmountMinor: 50000n,
        currency: 'INR',
        targetDate: pastTargetDate,
        completedAt: Date.now() - 86_400_000,
        createdAt: Date.now() - 20 * 86_400_000,
        updatedAt: Date.now() - 86_400_000,
      }),
    );
    await t.run((ctx) =>
      ctx.db.insert('goalContributions', {
        goalId,
        ownerId: userId,
        amountMinor: 50000n,
        currency: 'INR',
        occurredAt: Date.now() - 86_400_000,
        createdAt: Date.now() - 86_400_000,
      }),
    );

    // Editing notes & raising target while preserving the unchanged past targetDate succeeds
    // and clears completedAt because saved (50000n) < new target (80000n).
    await authed.mutation(api.goals.mutations.update, {
      goalId,
      name: 'Vacation Updated',
      targetAmountMinor: 80000n,
      targetDate: pastTargetDate,
      notes: 'Extended trip budget',
      clientMutationId: 'goal-update-overdue-1',
    });

    let goal = await t.run((ctx) => ctx.db.get(goalId));
    expect(goal?.name).toBe('Vacation Updated');
    expect(goal?.targetDate).toBe(pastTargetDate);
    expect(goal?.completedAt).toBeUndefined();

    // Entering a different past targetDate is still rejected.
    await expect(
      authed.mutation(api.goals.mutations.update, {
        goalId,
        name: 'Vacation Updated',
        targetAmountMinor: 80000n,
        targetDate: pastTargetDate - 86_400_000,
        clientMutationId: 'goal-update-overdue-2',
      }),
    ).rejects.toThrow('INVALID_GOAL');

    // Lowering target back to saved amount marks goal complete again.
    await authed.mutation(api.goals.mutations.update, {
      goalId,
      name: 'Vacation Updated',
      targetAmountMinor: 50000n,
      targetDate: pastTargetDate,
      clientMutationId: 'goal-update-overdue-3',
    });
    goal = await t.run((ctx) => ctx.db.get(goalId));
    expect(goal?.completedAt).toBeTypeOf('number');
  });

  it('sends deduplicated weekly and monthly goal reminder notifications', async () => {
    const t = convexTest(schema, modules);
    const { userId, authed } = await createAuthedUser(t, 'reminders@example.com');

    const weeklyGoalId = await authed.mutation(api.goals.mutations.create, {
      name: 'Emergency Fund',
      targetAmountMinor: 500000n,
      currency: 'INR',
      monthlyContributionMinor: 25000n,
      reminderFrequency: 'weekly',
      clientMutationId: 'rem-goal-1',
    });
    const monthlyGoalId = await authed.mutation(api.goals.mutations.create, {
      name: 'New Laptop',
      targetAmountMinor: 150000n,
      currency: 'INR',
      reminderFrequency: 'monthly',
      clientMutationId: 'rem-goal-2',
    });
    // Goal with reminderFrequency 'none' should not notify.
    await authed.mutation(api.goals.mutations.create, {
      name: 'No Reminder Goal',
      targetAmountMinor: 50000n,
      currency: 'INR',
      reminderFrequency: 'none',
      clientMutationId: 'rem-goal-3',
    });
    // Completed goal should not notify.
    const completedGoalId = await authed.mutation(api.goals.mutations.create, {
      name: 'Done Goal',
      targetAmountMinor: 10000n,
      currency: 'INR',
      reminderFrequency: 'weekly',
      clientMutationId: 'rem-goal-4',
    });
    await authed.mutation(api.goals.mutations.contribute, {
      goalId: completedGoalId,
      amountMinor: 10000n,
      clientMutationId: 'rem-goal-4-contrib',
    });

    const week1 = Date.UTC(2026, 11, 14, 9, 0, 0); // Monday 2026-12-14 (ISO week 2026-W51)
    expect(goalReminderPeriodKey('weekly', week1)).toBe('2026-W51');
    expect(goalReminderPeriodKey('monthly', week1)).toBe('2026-12');

    const firstRun = await t.mutation(internal.goals.mutations.sendReminders, { now: week1 });
    expect(firstRun).toEqual({ sent: 2, skipped: 2 });

    // Running again later the same week sends 0 new notifications (deduplicated).
    const sameWeek = Date.UTC(2026, 11, 16, 9, 0, 0);
    const secondRun = await t.mutation(internal.goals.mutations.sendReminders, { now: sameWeek });
    expect(secondRun).toEqual({ sent: 0, skipped: 4 });

    // Running next week (still December) sends only the weekly goal reminder.
    const nextWeekSameMonth = Date.UTC(2026, 11, 21, 9, 0, 0);
    const thirdRun = await t.mutation(internal.goals.mutations.sendReminders, {
      now: nextWeekSameMonth,
    });
    expect(thirdRun).toEqual({ sent: 1, skipped: 3 });

    // Verify stored notifications belong to the user and link to the goals.
    const notifications = await t.run((ctx) =>
      ctx.db
        .query('notifications')
        .withIndex('by_recipient_createdAt', (q) => q.eq('recipientId', userId))
        .collect(),
    );
    const reminderNotifs = notifications.filter((n) => n.eventKey?.includes(':reminder:'));
    expect(reminderNotifs).toHaveLength(3);
    expect(reminderNotifs.map((n) => n.entityId).sort()).toEqual(
      [String(monthlyGoalId), String(weeklyGoalId), String(weeklyGoalId)].sort(),
    );
  });
});
