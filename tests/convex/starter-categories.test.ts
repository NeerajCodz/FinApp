import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import {
  DEFAULT_STARTER_EXPENSE_KEY,
  DEFAULT_STARTER_INCOME_KEY,
  STARTER_CATEGORIES,
  starterCategoryClientId,
  starterCategoryMutationId,
  starterDefaultCategoryMutationId,
} from '../../convex/categories/starters';
import { assertClientId } from '../../convex/shared/clientId';

const modules = import.meta.glob('../../convex/**/*.ts');

function identity(subject: string) {
  return { subject, email: `${subject}@example.com`, name: subject };
}

describe('starter categories seeding and idempotency', () => {
  it('generates deterministic valid UUIDv4 clientIds scoped per user and key', () => {
    const first = starterCategoryClientId('user-a', 'food');
    const second = starterCategoryClientId('user-a', 'food');
    const otherKey = starterCategoryClientId('user-a', 'groceries');
    const otherUser = starterCategoryClientId('user-b', 'food');

    expect(() => assertClientId(first)).not.toThrow();
    expect(first).toBe(second);
    expect(first).not.toBe(otherKey);
    expect(first).not.toBe(otherUser);

    const uniqueForUser = new Set(
      STARTER_CATEGORIES.map((item) => starterCategoryClientId('user-a', item.key)),
    );
    expect(uniqueForUser.size).toBe(STARTER_CATEGORIES.length);
  });

  it('creates editable starter categories idempotently across retries and second devices without resurrecting archived ones', async () => {
    const t = convexTest(schema, modules);
    const ownerIdentity = identity('starter-owner');
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: ownerIdentity.subject,
        email: ownerIdentity.email,
        displayName: ownerIdentity.name,
      }),
    );
    const owner = t.withIdentity(ownerIdentity);

    const foodStarter = STARTER_CATEGORIES.find(
      (item) => item.key === DEFAULT_STARTER_EXPENSE_KEY,
    )!;
    const foodClientId = starterCategoryClientId(String(userId), foodStarter.key);

    const firstId = await owner.mutation(api.categories.mutations.create, {
      name: foodStarter.name,
      icon: foodStarter.icon,
      kind: foodStarter.kind,
      color: foodStarter.color,
      clientId: foodClientId,
      clientMutationId: starterCategoryMutationId(String(userId), foodStarter.key),
    });

    const created = await owner.run((ctx) => ctx.db.get(firstId));
    expect(created?.isSystem).toBe(false);
    expect(created?.name).toBe(foodStarter.name);
    expect(created?.kind).toBe('expense');

    // Second device / retry with a different clientMutationId but same deterministic starter clientId
    const secondId = await owner.mutation(api.categories.mutations.create, {
      name: foodStarter.name,
      icon: foodStarter.icon,
      kind: foodStarter.kind,
      color: foodStarter.color,
      clientId: foodClientId,
      clientMutationId: 'second-device-retry-mutation',
    });
    expect(secondId).toBe(firstId);

    // User archives the starter category; another sync replay must NOT un-archive or duplicate it
    await owner.mutation(api.categories.mutations.archive, { categoryId: firstId });
    const afterArchive = await owner.run((ctx) => ctx.db.get(firstId));
    expect(afterArchive?.archivedAt).toBeDefined();

    const thirdId = await owner.mutation(api.categories.mutations.create, {
      name: foodStarter.name,
      icon: foodStarter.icon,
      kind: foodStarter.kind,
      color: foodStarter.color,
      clientId: foodClientId,
      clientMutationId: 'third-device-retry-mutation',
    });
    expect(thirdId).toBe(firstId);

    const allCategories = await owner.run((ctx) =>
      ctx.db
        .query('categories')
        .withIndex('by_owner', (q) => q.eq('ownerId', userId))
        .collect(),
    );
    expect(allCategories).toHaveLength(1);
    expect(allCategories[0]?.archivedAt).toBeDefined();
  });

  it('still rejects non-starter clientId collisions', async () => {
    const t = convexTest(schema, modules);
    const ownerIdentity = identity('collision-owner');
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: ownerIdentity.subject,
        email: ownerIdentity.email,
        displayName: ownerIdentity.name,
      }),
    );
    const owner = t.withIdentity(ownerIdentity);
    const customClientId = '11111111-1111-4111-8111-111111111111';

    await owner.mutation(api.categories.mutations.create, {
      name: 'Custom A',
      clientId: customClientId,
      clientMutationId: 'custom-create-1',
    });

    await expect(
      owner.mutation(api.categories.mutations.create, {
        name: 'Custom B',
        clientId: customClientId,
        clientMutationId: 'custom-create-2',
      }),
    ).rejects.toThrow('CLIENT_ID_COLLISION');
  });

  it('sets initial starter defaults without overwriting user choices or failing on archived starters', async () => {
    const t = convexTest(schema, modules);
    const ownerIdentity = identity('starter-defaults-owner');
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: ownerIdentity.subject,
        email: ownerIdentity.email,
        displayName: ownerIdentity.name,
      }),
    );
    const owner = t.withIdentity(ownerIdentity);

    const foodStarter = STARTER_CATEGORIES.find(
      (item) => item.key === DEFAULT_STARTER_EXPENSE_KEY,
    )!;
    const salaryStarter = STARTER_CATEGORIES.find(
      (item) => item.key === DEFAULT_STARTER_INCOME_KEY,
    )!;

    const foodId = await owner.mutation(api.categories.mutations.create, {
      name: foodStarter.name,
      kind: 'expense',
      clientId: starterCategoryClientId(String(userId), foodStarter.key),
    });
    const salaryId = await owner.mutation(api.categories.mutations.create, {
      name: salaryStarter.name,
      kind: 'income',
      clientId: starterCategoryClientId(String(userId), salaryStarter.key),
    });
    const customExpenseId = await owner.mutation(api.categories.mutations.create, {
      name: 'Custom Expense',
      kind: 'expense',
    });

    // User explicitly sets a custom expense default first
    await owner.mutation(api.users.mutations.setDefaultCategory, {
      transactionType: 'expense',
      categoryId: customExpenseId,
    });

    // Starter default seed must NOT overwrite the existing custom expense default
    await owner.mutation(api.users.mutations.setDefaultCategory, {
      transactionType: 'expense',
      categoryId: foodId,
      clientMutationId: starterDefaultCategoryMutationId(String(userId), 'expense'),
    });

    // Starter default seed DOES set the unset income default
    await owner.mutation(api.users.mutations.setDefaultCategory, {
      transactionType: 'income',
      categoryId: salaryId,
      clientMutationId: starterDefaultCategoryMutationId(String(userId), 'income'),
    });

    const userAfter = await owner.run((ctx) => ctx.db.get(userId));
    expect(userAfter?.defaultExpenseCategoryId).toBe(customExpenseId);
    expect(userAfter?.defaultIncomeCategoryId).toBe(salaryId);

    // If a starter category was already archived on a second user before default replay,
    // starter default mutation exits cleanly without throwing
    const archivedIdentity = identity('starter-archived-owner');
    const archivedUserId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: archivedIdentity.subject,
        email: archivedIdentity.email,
        displayName: archivedIdentity.name,
      }),
    );
    const archivedOwner = t.withIdentity(archivedIdentity);
    const archivedFoodId = await archivedOwner.mutation(api.categories.mutations.create, {
      name: foodStarter.name,
      kind: 'expense',
      clientId: starterCategoryClientId(String(archivedUserId), foodStarter.key),
    });
    await archivedOwner.mutation(api.categories.mutations.archive, { categoryId: archivedFoodId });
    await expect(
      archivedOwner.mutation(api.users.mutations.setDefaultCategory, {
        transactionType: 'expense',
        categoryId: archivedFoodId,
        clientMutationId: starterDefaultCategoryMutationId(String(archivedUserId), 'expense'),
      }),
    ).resolves.toBeNull();
  });
});
