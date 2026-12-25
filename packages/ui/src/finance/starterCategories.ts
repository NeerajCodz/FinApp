import {
  DEFAULT_STARTER_EXPENSE_KEY,
  DEFAULT_STARTER_INCOME_KEY,
  STARTER_CATEGORIES,
  starterCategoryClientId,
  starterCategoryMutationId,
  starterDefaultCategoryMutationId,
} from '@convex/categories/starters';
import {
  belongsToOwner,
  type PersonalCategoryRecord,
  type PersonalProfileRecord,
} from './personalTransactionForm';

export {
  DEFAULT_STARTER_EXPENSE_KEY,
  DEFAULT_STARTER_INCOME_KEY,
  STARTER_CATEGORIES,
  starterCategoryClientId,
  starterCategoryMutationId,
  starterDefaultCategoryMutationId,
};

export type StarterSeedWriteEntity = 'category' | 'profile';

export type StarterSeedWriteOptions = {
  recordId?: string;
  clientMutationId?: string;
  dependencies?: readonly string[];
};

export type CommitStarterSeedWrite = (
  userId: string,
  entityType: StarterSeedWriteEntity,
  operation: string,
  record: Record<string, unknown> & { id?: string; _id?: string },
  payload: Record<string, unknown>,
  options?: StarterSeedWriteOptions,
) => Promise<string>;

export type SeedStarterCategoriesInput = {
  userId: string;
  existingCategories: readonly PersonalCategoryRecord[];
  profile: PersonalProfileRecord | undefined;
  profileRecordId: string;
  commitWrite: CommitStarterSeedWrite;
  now?: number;
};

export type SeedStarterCategoriesResult = {
  seededCount: number;
  defaultExpenseCategoryId?: string;
  defaultIncomeCategoryId?: string;
};

/**
 * Seeds editable starter expense and income categories once for a newly onboarded user
 * using deterministic per-user clientIds and clientMutationIds so offline retries and
 * multi-device sync never create duplicates or resurrect archived categories.
 */
export async function seedStarterCategoriesLocally({
  userId,
  existingCategories,
  profile,
  profileRecordId,
  commitWrite,
  now = Date.now(),
}: SeedStarterCategoriesInput): Promise<SeedStarterCategoriesResult> {
  // Never re-seed for users who already have any categories (including archived/trashed ones).
  const userCategories = existingCategories.filter((item) => belongsToOwner(item, userId));
  if (userCategories.length > 0) {
    return { seededCount: 0 };
  }

  let defaultExpenseId: string | undefined;
  let defaultIncomeId: string | undefined;
  let seededCount = 0;

  for (let index = 0; index < STARTER_CATEGORIES.length; index += 1) {
    const starter = STARTER_CATEGORIES[index]!;
    const clientId = starterCategoryClientId(userId, starter.key);
    const createdAt = now + index;
    const record = {
      id: clientId,
      ownerId: userId,
      name: starter.name,
      icon: starter.icon,
      kind: starter.kind,
      color: starter.color,
      isSystem: false,
      sortOrder: createdAt,
      createdAt,
      updatedAt: createdAt,
    };
    const payload = {
      name: starter.name,
      icon: starter.icon,
      kind: starter.kind,
      color: starter.color,
    };
    const localId = await commitWrite(userId, 'category', 'category.create', record, payload, {
      recordId: clientId,
      clientMutationId: starterCategoryMutationId(userId, starter.key),
    });
    seededCount += 1;
    if (starter.key === DEFAULT_STARTER_EXPENSE_KEY) defaultExpenseId = localId;
    if (starter.key === DEFAULT_STARTER_INCOME_KEY) defaultIncomeId = localId;
  }

  let nextProfile: Record<string, unknown> & { id?: string; _id?: string } = {
    ...(profile ?? {}),
    id: profileRecordId,
    ownerId: userId,
  };

  if (defaultExpenseId && !profile?.defaultExpenseCategoryId) {
    nextProfile = { ...nextProfile, defaultExpenseCategoryId: defaultExpenseId };
    await commitWrite(
      userId,
      'profile',
      'user.defaultCategory',
      nextProfile,
      { transactionType: 'expense', categoryId: defaultExpenseId },
      {
        recordId: profileRecordId,
        clientMutationId: starterDefaultCategoryMutationId(userId, 'expense'),
        dependencies: [`category:${defaultExpenseId}`],
      },
    );
  }

  if (defaultIncomeId && !profile?.defaultIncomeCategoryId) {
    nextProfile = { ...nextProfile, defaultIncomeCategoryId: defaultIncomeId };
    await commitWrite(
      userId,
      'profile',
      'user.defaultCategory',
      nextProfile,
      { transactionType: 'income', categoryId: defaultIncomeId },
      {
        recordId: profileRecordId,
        clientMutationId: starterDefaultCategoryMutationId(userId, 'income'),
        dependencies: [`category:${defaultIncomeId}`],
      },
    );
  }

  return {
    seededCount,
    defaultExpenseCategoryId: defaultExpenseId,
    defaultIncomeCategoryId: defaultIncomeId,
  };
}
