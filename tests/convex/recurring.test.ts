import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import { defaultNotificationPreferences } from '../../convex/notifications/domain';
import { nextOccurrence } from '../../convex/recurring/domain';

const modules = import.meta.glob('../../convex/**/*.ts');

async function setup() {
  const t = convexTest(schema, modules);
  const subject = 'recurring-owner';
  const userId = await t.run((ctx) =>
    ctx.db.insert('users', {
      identityId: subject,
      email: `${subject}@example.com`,
      emailVerificationTime: 1,
      displayName: 'Owner',
    }),
  );
  await t.run((ctx) =>
    ctx.db.insert('userSettings', {
      userId,
      currency: 'INR',
      timezone: 'UTC',
      firstDayOfWeek: 1,
      financialMonthStart: 1,
      language: 'en',
      appearance: 'system',
      notificationPreferences: defaultNotificationPreferences,
      appLockPreferences: { enabled: false, fallback: 'device-pin' },
      updatedAt: 1,
    }),
  );
  const me = t.withIdentity({ subject, email: `${subject}@example.com`, name: 'Owner' });
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const accountId = await ctx.db.insert('accounts', {
      ownerId: userId,
      name: 'Main Checking',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 100_000n,
      balanceMinor: 100_000n,
      isIncludedInTotal: true,
      createdAt: now,
      updatedAt: now,
    });
    const expenseCategoryId = await ctx.db.insert('categories', {
      ownerId: userId,
      name: 'Housing',
      kind: 'expense',
      isSystem: false,
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    });
    const incomeCategoryId = await ctx.db.insert('categories', {
      ownerId: userId,
      name: 'Salary',
      kind: 'income',
      isSystem: false,
      sortOrder: 2,
      createdAt: now,
      updatedAt: now,
    });
    return { accountId, expenseCategoryId, incomeCategoryId };
  });
  return { t, me, userId, ids };
}

describe('recurring mutations', () => {
  it('creates expense and income recurring rules with category, note, and custom first due date', async () => {
    const { t, me, ids } = await setup();
    const firstDue = Date.now() + 10 * 86_400_000;

    const expenseRuleId = await me.mutation(api.recurring.mutations.create, {
      name: 'Apartment Rent',
      type: 'expense',
      amountMinor: 25_000n,
      currency: 'INR',
      accountId: ids.accountId,
      categoryId: ids.expenseCategoryId,
      note: 'Pay via bank transfer',
      frequency: 'monthly',
      nextOccurrence: firstDue,
      clientMutationId: 'rec-create-1',
    });

    // Idempotent replay returns the same rule ID without duplicating
    const replayedId = await me.mutation(api.recurring.mutations.create, {
      name: 'Apartment Rent',
      type: 'expense',
      amountMinor: 25_000n,
      currency: 'INR',
      accountId: ids.accountId,
      categoryId: ids.expenseCategoryId,
      note: 'Pay via bank transfer',
      frequency: 'monthly',
      nextOccurrence: firstDue,
      clientMutationId: 'rec-create-1',
    });
    expect(replayedId).toBe(expenseRuleId);

    const incomeRuleId = await me.mutation(api.recurring.mutations.create, {
      name: 'Monthly Payroll',
      type: 'income',
      amountMinor: 500_000n,
      currency: 'INR',
      accountId: ids.accountId,
      categoryId: ids.incomeCategoryId,
      frequency: 'monthly',
      nextOccurrence: firstDue,
      clientMutationId: 'rec-create-2',
    });

    const [expenseRule, incomeRule] = await t.run(async (ctx) => [
      await ctx.db.get(expenseRuleId),
      await ctx.db.get(incomeRuleId),
    ]);

    expect(expenseRule).toMatchObject({
      name: 'Apartment Rent',
      frequency: 'monthly',
      interval: 1,
      nextOccurrence: firstDue,
      autoCreate: false,
      enabled: true,
      template: {
        type: 'expense',
        title: 'Apartment Rent',
        accountId: ids.accountId,
        amountMinor: 25_000n,
        currency: 'INR',
        categoryId: ids.expenseCategoryId,
        note: 'Pay via bank transfer',
      },
    });
    expect(incomeRule).toMatchObject({
      name: 'Monthly Payroll',
      autoCreate: false,
      template: {
        type: 'income',
        categoryId: ids.incomeCategoryId,
        amountMinor: 500_000n,
      },
    });
  });

  it('rejects category kind mismatches on create', async () => {
    const { me, ids } = await setup();
    const firstDue = Date.now() + 5 * 86_400_000;

    await expect(
      me.mutation(api.recurring.mutations.create, {
        name: 'Bad Category',
        type: 'income',
        amountMinor: 10_000n,
        currency: 'INR',
        accountId: ids.accountId,
        categoryId: ids.expenseCategoryId,
        frequency: 'monthly',
        nextOccurrence: firstDue,
        clientMutationId: 'rec-bad-cat',
      }),
    ).rejects.toThrow('INVALID_CATEGORY');
  });

  it('updates recurring rule fields and clears category/note with null idempotently', async () => {
    const { t, me, ids } = await setup();
    const firstDue = Date.now() + 7 * 86_400_000;
    const ruleId = await me.mutation(api.recurring.mutations.create, {
      name: 'Internet',
      type: 'expense',
      amountMinor: 5_000n,
      currency: 'INR',
      accountId: ids.accountId,
      categoryId: ids.expenseCategoryId,
      note: 'Fiber plan',
      frequency: 'monthly',
      nextOccurrence: firstDue,
      clientMutationId: 'rec-create-upd',
    });

    const newDue = Date.now() + 20 * 86_400_000;
    await me.mutation(api.recurring.mutations.update, {
      ruleId,
      name: 'Freelance Retainer',
      type: 'income',
      amountMinor: 120_000n,
      categoryId: ids.incomeCategoryId,
      note: null,
      frequency: 'weekly',
      interval: 2,
      nextOccurrence: newDue,
      clientMutationId: 'rec-upd-1',
    });

    // Replay returns same ruleId
    const replayed = await me.mutation(api.recurring.mutations.update, {
      ruleId,
      name: 'Ignored on replay',
      clientMutationId: 'rec-upd-1',
    });
    expect(replayed).toBe(ruleId);

    const updated = await t.run((ctx) => ctx.db.get(ruleId));
    expect(updated).toMatchObject({
      name: 'Freelance Retainer',
      frequency: 'weekly',
      interval: 2,
      nextOccurrence: newDue,
      template: {
        type: 'income',
        title: 'Freelance Retainer',
        amountMinor: 120_000n,
        categoryId: ids.incomeCategoryId,
      },
    });
    expect((updated?.template as { note?: string } | undefined)?.note).toBeUndefined();

    // Clear categoryId with null
    await me.mutation(api.recurring.mutations.update, {
      ruleId,
      categoryId: null,
      clientMutationId: 'rec-upd-2',
    });
    const cleared = await t.run((ctx) => ctx.db.get(ruleId));
    expect((cleared?.template as { categoryId?: string } | undefined)?.categoryId).toBeUndefined();
  });

  it('records an occurrence atomically, updates balance, advances nextOccurrence, and is idempotent', async () => {
    const { t, me, userId, ids } = await setup();
    const firstDue = Date.UTC(2027, 4, 1, 9, 0, 0);
    const ruleId = await me.mutation(api.recurring.mutations.create, {
      name: 'Apartment Rent',
      type: 'expense',
      amountMinor: 30_000n,
      currency: 'INR',
      accountId: ids.accountId,
      categoryId: ids.expenseCategoryId,
      note: 'May rent',
      frequency: 'monthly',
      nextOccurrence: firstDue,
      clientMutationId: 'rec-create-occ',
    });

    const occurredAt = Date.UTC(2027, 4, 1, 10, 0, 0);
    const txId = await me.mutation(api.recurring.mutations.recordOccurrence, {
      ruleId,
      occurredAt,
      clientMutationId: 'rec-record-1',
    });

    // Retry with same clientMutationId must not duplicate tx or advance nextOccurrence again
    const replayedTxId = await me.mutation(api.recurring.mutations.recordOccurrence, {
      ruleId,
      occurredAt,
      clientMutationId: 'rec-record-1',
    });
    expect(replayedTxId).toBe(txId);

    const expectedNext = nextOccurrence(firstDue, 'monthly', 1);
    const [tx, rule, account, linked] = await t.run(async (ctx) => [
      await ctx.db.get(txId),
      await ctx.db.get(ruleId),
      await ctx.db.get(ids.accountId),
      await ctx.db
        .query('transactions')
        .withIndex('by_owner_recurringRule_occurredAt', (q) =>
          q.eq('ownerId', userId).eq('recurringRuleId', ruleId),
        )
        .collect(),
    ]);

    expect(linked).toHaveLength(1);
    expect(tx).toMatchObject({
      ownerId: userId,
      accountId: ids.accountId,
      type: 'expense',
      amountMinor: 30_000n,
      currency: 'INR',
      categoryId: ids.expenseCategoryId,
      recurringRuleId: ruleId,
      title: 'Apartment Rent',
      note: 'May rent',
      occurredAt,
      status: 'posted',
    });
    expect(rule?.nextOccurrence).toBe(expectedNext);
    expect(account?.balanceMinor).toBe(70_000n);
  });

  it('credits account balance when recording an income occurrence with amount override', async () => {
    const { t, me, ids } = await setup();
    const firstDue = Date.UTC(2027, 5, 1, 9, 0, 0);
    const ruleId = await me.mutation(api.recurring.mutations.create, {
      name: 'Salary',
      type: 'income',
      amountMinor: 50_000n,
      currency: 'INR',
      accountId: ids.accountId,
      categoryId: ids.incomeCategoryId,
      frequency: 'monthly',
      nextOccurrence: firstDue,
      clientMutationId: 'rec-create-inc',
    });

    const txId = await me.mutation(api.recurring.mutations.recordOccurrence, {
      ruleId,
      amountMinor: 55_000n,
      note: 'Includes bonus',
      clientMutationId: 'rec-record-inc-1',
    });

    const [tx, account] = await t.run(async (ctx) => [
      await ctx.db.get(txId),
      await ctx.db.get(ids.accountId),
    ]);
    expect(tx).toMatchObject({
      type: 'income',
      amountMinor: 55_000n,
      note: 'Includes bonus',
      recurringRuleId: ruleId,
    });
    expect(account?.balanceMinor).toBe(155_000n);
  });
});
